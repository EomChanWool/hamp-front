import { useState, useMemo, useEffect, useCallback, type CSSProperties } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { type ColumnDef } from "@tanstack/react-table";
import { CusTable } from "@/components/table/CusTable";
import { Badge } from "@/components/common/Badge";
import Spinner from "@/components/common/Spinner";
import {
  ShipmentOrderApi,
  type ShipmentOrderResponse,
  type ShipmentOrderLineResponse,
  type ShipmentOrderStatus,
} from "@/api/ioSeed/ShipmentOrder";
import "@/pages/page/food/Food.css";
// 진행상태 배지 / 프로그레스 바 스타일(statusBadge, seedProgressBar 등) 재사용
import "@/pages/page/ioSeed/ioSeed.css";
// 상세 레이아웃(스테퍼 / 수주 카드) — 인피 출고지시서 상세 구조를 씨드용으로 옮긴 것
import "@/pages/page/ioSeed/SeedOutbound.css";

/* ==========================================================================
   상태 정규화
   ========================================================================== */

type ShipStatus = ShipmentOrderStatus;

const normalizeStatus = (status?: string): ShipStatus | null => {
  switch (status?.trim()) {
    case "DONE":
    case "완료":
      return "DONE";
    // 전량 스캔 확정, 관리자 승인 전 (완료 아님)
    case "CONFIRMED":
    case "승인대기":
      return "CONFIRMED";
    case "PROGRESS":
    case "진행중":
      return "PROGRESS";
    case "DELAY":
    case "지연":
      return "DELAY";
    case "WAIT":
    case "대기":
      return "WAIT";
    default:
      return null;
  }
};

/** 상태 코드 → 뱃지 변환 */
const getStatusBadge = (status?: string) => {
  switch (normalizeStatus(status)) {
    case "DONE":
      return <Badge tone="good">완료</Badge>;
    case "CONFIRMED":
      return <Badge tone="warn">승인대기</Badge>;
    case "PROGRESS":
      return <Badge tone="info">진행중</Badge>;
    case "DELAY":
      return <Badge tone="danger">지연</Badge>;
    case "WAIT":
      return <Badge tone="muted">대기</Badge>;
    default:
      return <Badge tone="muted">{status || "-"}</Badge>;
  }
};

/* ==========================================================================
   라인 진행률
   ========================================================================== */

type LineProgressKey = "wait" | "progress" | "done";

const LINE_PROGRESS_META: Record<LineProgressKey, { label: string; badgeClass: string; barClass: string }> = {
  wait: {
    label: "대기",
    badgeClass: "statusBadge statusBadge--unreported",
    barClass: "progressFill progressFill--unreported",
  },
  progress: {
    label: "진행중",
    badgeClass: "statusBadge statusBadge--partial",
    barClass: "progressFill progressFill--partial",
  },
  done: {
    label: "완료",
    badgeClass: "statusBadge statusBadge--completed",
    barClass: "progressFill progressFill--completed",
  },
};

const getLineProgress = (line: ShipmentOrderLineResponse) => {
  const instructQty = line.instructQty ?? 0;

  const rawScanned = line.scannedQty;
  const rawRemaining = line.remainingQty;

  let scannedQty: number;
  if (rawScanned != null) {
    scannedQty = rawScanned;
  } else if (rawRemaining != null) {
    scannedQty = instructQty - rawRemaining;
  } else {
    scannedQty = 0;
  }
  scannedQty = Math.min(Math.max(scannedQty, 0), instructQty > 0 ? instructQty : Math.max(scannedQty, 0));

  const remainingQty = rawRemaining ?? Math.max(instructQty - scannedQty, 0);

  const percent = instructQty > 0 ? Math.min((scannedQty / instructQty) * 100, 100) : 0;

  let key: LineProgressKey = "wait";
  if (instructQty > 0 && scannedQty >= instructQty) key = "done";
  else if (scannedQty > 0) key = "progress";

  return { instructQty, scannedQty, remainingQty, percent, meta: LINE_PROGRESS_META[key] };
};

/* ==========================================================================
   진행 스테퍼
   ========================================================================== */

type StepState = "done" | "now" | "late" | "off";

interface StepItem {
  title: string;
  sub: string;
  state: StepState;
}

const buildSteps = (params: {
  status: ShipStatus;
  percent: number;
  scannedQty: number;
  instructQty: number;
  unitLabel: string;
  shipDate?: string;
  dueDate?: string;
}): StepItem[] => {
  const { status, percent, scannedQty, instructQty, unitLabel, shipDate, dueDate } = params;
  const pct = Math.round(percent);
  const qtyText = `${scannedQty.toLocaleString()} / ${instructQty.toLocaleString()}${unitLabel ? ` ${unitLabel}` : ""}`;

  const scanStep: StepItem = (() => {
    switch (status) {
      case "DONE":
      case "CONFIRMED":
        return { title: "현장 스캔", sub: `스캔 완료 · ${qtyText}`, state: "done" };
      case "DELAY":
        return { title: "현장 스캔", sub: `지연 · ${pct}% (${qtyText})`, state: "late" };
      case "PROGRESS":
        return { title: "현장 스캔", sub: `${pct}% 진행 · ${qtyText}`, state: "now" };
      case "WAIT":
      default:
        return { title: "현장 스캔", sub: "스캔 대기 중", state: "now" };
    }
  })();

  const finishStep: StepItem = (() => {
    switch (status) {
      case "DONE":
        return { title: "출고 완료", sub: "출고 완료", state: "done" };
      case "CONFIRMED":
        return { title: "출고 완료", sub: "관리자 승인 대기 중", state: "now" };
      default:
        return { title: "출고 완료", sub: dueDate ? `납기 ${dueDate}` : "-", state: "off" };
    }
  })();

  return [
    {
      title: "출고지시 등록",
      sub: shipDate ? `출고일자 ${shipDate}` : "등록됨",
      state: "done",
    },
    scanStep,
    finishStep,
  ];
};

/* ==========================================================================
   페이지
   ========================================================================== */

export function SeedOutboundManageDetailPage() {
  const navigate = useNavigate();
  const { shipId } = useParams<{ shipId: string }>();

  // 목록에서 넘어온 검색조건(쿼리스트링) — 목록 복귀 시 그대로 되돌려준다
  const [searchParams] = useSearchParams();

  const [isLoading, setIsLoading] = useState(false);
  const [shipment, setShipment] = useState<ShipmentOrderResponse | null>(null);

  /** 목록 페이지로 이동 (검색조건 유지) */
  const goToList = useCallback(() => {
    const queryString = searchParams.toString();
    navigate(`/io-seed/outbound-manage${queryString ? `?${queryString}` : ""}`);
  }, [navigate, searchParams]);

  // ------------------------------------------
  // 출고지시서 단건 조회
  // ------------------------------------------
  const fetchShipmentDetail = useCallback(async () => {
    if (!shipId) return;

    setIsLoading(true);
    try {
      const response = await ShipmentOrderApi.getDetail(shipId);
      setShipment(response.data);
    } catch (error) {
      console.error("출고지시서 상세 조회 실패:", error);
      window.alert("출고지시서 상세 정보를 불러오는 중 오류가 발생했습니다.");
    } finally {
      setIsLoading(false);
    }
  }, [shipId]);

  useEffect(() => {
    fetchShipmentDetail();
  }, [fetchShipmentDetail]);

  const lines = useMemo(() => shipment?.lines ?? [], [shipment]);

  // ------------------------------------------
  // 합계 (지시 / 스캔 / 잔여) + 단위
  // ------------------------------------------
  const totals = useMemo(() => {
    let instructQty = 0;
    let scannedQty = 0;
    let remainingQty = 0;
    const units = new Set<string>();

    lines.forEach((line) => {
      const p = getLineProgress(line);
      instructQty += p.instructQty;
      scannedQty += p.scannedQty;
      remainingQty += p.remainingQty;
      if (line.unit) units.add(line.unit);
    });

    // 단위가 섞여 있으면 수량 합계는 의미가 없으므로 단위 표시 안 함
    const isMixedUnit = units.size > 1;
    const unitLabel = units.size === 1 ? [...units][0] : "";
    const percent = instructQty > 0 ? Math.min((scannedQty / instructQty) * 100, 100) : 0;

    return { instructQty, scannedQty, remainingQty, unitLabel, isMixedUnit, percent };
  }, [lines]);

  // 상태: 서버 값 우선, 알 수 없으면 진행률로 추정
  // (전량 스캔이어도 관리자 승인 전이므로 DONE 으로 추정하지 않는다)
  const shipStatus: ShipStatus = useMemo(() => {
    const normalized = normalizeStatus(shipment?.status);
    if (normalized) return normalized;
    if (totals.instructQty > 0 && totals.scannedQty >= totals.instructQty) return "CONFIRMED";
    if (totals.scannedQty > 0) return "PROGRESS";
    return "WAIT";
  }, [shipment?.status, totals]);

  const steps = useMemo(
    () =>
      buildSteps({
        status: shipStatus,
        percent: totals.percent,
        scannedQty: totals.scannedQty,
        instructQty: totals.instructQty,
        unitLabel: totals.isMixedUnit ? "" : totals.unitLabel,
        shipDate: shipment?.shipDate,
        dueDate: shipment?.dueDate,
      }),
    [shipStatus, totals, shipment?.shipDate, shipment?.dueDate],
  );

  const managerText = shipment?.managerNm
    ? `${shipment.managerNm} (${shipment.managerId})`
    : shipment?.managerId || "-";

  // ------------------------------------------
  // 출고지시 라인 테이블 컬럼
  // ------------------------------------------
  const columns = useMemo<ColumnDef<ShipmentOrderLineResponse>[]>(
    () => [
      {
        accessorKey: "salesOrderLineId",
        header: "연결 수주라인",
        cell: ({ row }) => (
          <div className="food-cell-flex-wrap">
            <span className="food-cell-order-code">{shipment?.orderCode ?? "-"}</span>
            <span className="food-cell-line-badge">{row.original.salesOrderLineId}</span>
          </div>
        ),
      },
      {
        accessorKey: "itemNm",
        header: "품목",
        cell: ({ row }) => (
          <span className="food-cell-item-name">
            {row.original.itemNm || "-"}
            {row.original.itemCode && <span className="food-cell-item-code">({row.original.itemCode})</span>}
          </span>
        ),
      },
      {
        accessorKey: "instructQty",
        header: "지시수량",
        cell: ({ row }) => (
          <div className="shipment-qty-unit">
            <span className="shipment-qty-value">{(row.original.instructQty ?? 0).toLocaleString()}</span>
            <span className="shipment-qty-unit-label">{row.original.unit ?? ""}</span>
          </div>
        ),
      },
      {
        id: "progress",
        header: "진행상태",
        meta: { width: "250px" },
        enableSorting: false,
        cell: ({ row }) => {
          const { instructQty, scannedQty, remainingQty, percent, meta } = getLineProgress(row.original);
          const unitVal = row.original.unit ? ` ${row.original.unit}` : "";

          return (
            <div className="reportStatusCell">
              <div className="reportStatusCell__head">
                <span className={meta.badgeClass}>
                  <span className="statusBadge__dot" />
                  {meta.label}
                </span>
                <span
                  className="reportStatusCell__count"
                  title={`잔여 ${remainingQty.toLocaleString()}${unitVal}`}
                >
                  <strong>{scannedQty.toLocaleString()}</strong> / {instructQty.toLocaleString()}
                  {unitVal}
                </span>
              </div>
              <div
                className="seedProgressBar"
                role="progressbar"
                aria-label="스캔 진행률"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(percent)}
              >
                <div className={`seedProgressFill ${meta.barClass}`} style={{ width: `${percent}%` }} />
              </div>
            </div>
          );
        },
      },
    ],
    [shipment?.orderCode],
  );

  const pctRounded = Math.round(totals.percent);

  return (
    <section className="screenStack relative min-h-[400px] shipment-detail-page">
      {/* 로딩 오버레이 */}
      {isLoading && (
        <div className="absolute inset-0 bg-white/60 z-50 flex items-center justify-center">
          <Spinner />
        </div>
      )}

      <div className="createCard food-detail-card">
        {/* 헤더: 제목 + 상태 (씨드는 인쇄/바코드 없음) */}
        <div className="food-detail-header">
          <div>
            <h1 className="food-detail-title">출고지시 상세</h1>
            <span className="food-detail-subtitle">
              {shipment?.orderCode ? `수주번호 ${shipment.orderCode}` : ""}
            </span>
          </div>
          <div className="sodHeadStatus">{getStatusBadge(shipment?.status)}</div>
        </div>

        {/* 진행 스테퍼 */}
        <ol className="sodStepper" style={{ "--steps": steps.length } as CSSProperties} aria-label="출고 진행 단계">
          {steps.map((step, idx) => (
            <li
              key={step.title}
              className={`sodStep is-${step.state}`}
              aria-current={step.state === "now" || step.state === "late" ? "step" : undefined}
            >
              <span className="sodStep__dot">{step.state === "done" ? "✓" : idx + 1}</span>
              <div className="sodStep__body">
                <b>{step.title}</b>
                <span>{step.sub}</span>
              </div>
            </li>
          ))}
        </ol>

        {/* 수주 카드: 식별 정보 + KPI */}
        <div className="sodOrder">
          <div className="sodOrder__id">
            <div className="sodOrder__item">
              <span className="sodOrder__label">출고지시번호</span>
              <span className="sodOrder__code">{shipment?.shipId ?? shipId}</span>
              <span className="sodOrder__sub">담당자 {managerText}</span>
            </div>
            <div className="sodOrder__item">
              <span className="sodOrder__label">거래처</span>
              <span className="sodOrder__name">{shipment?.bpNm || "-"}</span>
              <span className="sodOrder__sub">수주번호 {shipment?.orderCode || "-"}</span>
            </div>
          </div>

          <dl className="sodOrder__kpis">
            <div>
              <dt>지시수량</dt>
              {totals.isMixedUnit ? (
                <dd>
                  <b>{lines.length}</b>
                  <small>라인 · 단위 혼합</small>
                </dd>
              ) : (
                <dd>
                  <b>{totals.instructQty.toLocaleString()}</b>
                  <small>{totals.unitLabel}</small>
                </dd>
              )}
            </div>
            <div>
              <dt>스캔 진행</dt>
              <dd>
                <b>{pctRounded}</b>
                <small>%</small>
              </dd>
              <span
                className={`sodBar${shipStatus === "DELAY" ? " is-late" : ""}${pctRounded >= 100 ? " is-done" : ""}`}
                role="progressbar"
                aria-label="전체 스캔 진행률"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pctRounded}
              >
                <span style={{ width: `${totals.percent}%` }} />
              </span>
            </div>
            <div>
              <dt>납기일자</dt>
              <dd className={`is-date${shipStatus === "DELAY" ? " is-late" : ""}`}>{shipment?.dueDate || "-"}</dd>
            </div>
          </dl>
        </div>

        {/* 출고지시 라인 */}
        <div className="sodSection">
          <div className="food-section-header">
            <h2 className="food-section-title">
              출고지시 라인 <span className="sodCount">{lines.length}건</span>
            </h2>
          </div>

          <CusTable
            data={lines}
            columns={columns}
            noDataMessage="등록된 출고지시 라인이 없습니다."
            getRowId={(line) => String(line.shipOrderLineId)}
          />

          {lines.length > 0 && !totals.isMixedUnit && (
            <div className="sodTotalBar">
              <span>합계</span>
              <span>
                스캔 <b>{totals.scannedQty.toLocaleString()}</b> / 지시 {totals.instructQty.toLocaleString()}
                {totals.unitLabel ? ` ${totals.unitLabel}` : ""}
                <em>
                  잔여 {totals.remainingQty.toLocaleString()}
                  {totals.unitLabel ? ` ${totals.unitLabel}` : ""}
                </em>
              </span>
            </div>
          )}
        </div>

        {/* 하단 버튼 (수정/삭제 API 가 생기면 여기에 추가) */}
        <div className="food-detail-footer">
          <div />
          <div className="food-footer-btn-group">
            <button type="button" className="ghostButton" onClick={goToList}>
              목록
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
