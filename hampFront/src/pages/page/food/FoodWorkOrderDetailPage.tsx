import { useState, useMemo, useEffect, useCallback, useRef, type MouseEvent, type CSSProperties } from "react";
import { useNavigate, useParams } from "react-router-dom";
import axios from "axios";
import { type ColumnDef } from "@tanstack/react-table";
import { ChevronDownIcon } from "@heroicons/react/20/solid";
import { CusTable } from "@/components/table/CusTable";
import { Badge } from "@/components/common/Badge";
import Spinner from "@/components/common/Spinner";
import { SelectBox, type SelectBoxOption } from "@/components/common/SelectBox";
import { WorkOrderApi, type WorkOrderRoutingStepResponse, type WorkOrderRoutingStepMaterialResponse } from "@/api/WorkOrder";
import { UserApi, type UserOptionResponse } from "@/api/User";
import { SalesOrderApi, type SalesOrderDetailResponse } from "@/api/sales/SalesOrder";
import { unitText } from "@/utils/workOrderCalc";
import {
  FoodWorkOrderLineEditor,
  resolveInputUnit,
  type EditorInitialLine,
  type EditorResult,
} from "@/pages/page/food/FoodWorkOrderLineEditor";
import "@/pages/layout/Layout.css";
import "@/pages/page/food/Food.css";
import "@/pages/page/ioInpi/InpiOutbound.css";

// ==========================================
// 타입
// ==========================================
type WorkOrderStatus = "WAIT" | "PROGRESS" | "DONE" | "DELAY";

interface WorkOrderLine {
  id: string;
  salesOrderLineId: number;
  orderCode: string;
  lineId: string;
  bpCode?: string;
  bpNm?: string;
  dueDate?: string;
  itemCode: string;
  itemNm: string;
  instructQty: number;
  unit: string; // 산출 품목 단위
  /**
   * 투입량(=지시수량) 단위
   * - 백엔드가 안 주는 경우가 많아, 연결 수주의 배분 그룹으로 계산한 값(resolveInputUnit)을 넣는다.
   *   (수정 모드 편집기와 같은 규칙 → 읽기/수정 모드 단위가 같게 나온다)
   */
  inputUnit: string;
}

interface WorkOrderMaster {
  workOrderNo: string;
  title: string;
  workDate: string;
  status: WorkOrderStatus;
  managerId: string;
  managerNm: string;
  orderCode: string; // 연결 수주 (수주 하나 = 작업지시 하나)
  lines: WorkOrderLine[];
}

const STATUS_META: Record<WorkOrderStatus, { label: string; tone: "good" | "info" | "danger" | "muted" }> = {
  WAIT: { label: "대기", tone: "muted" },
  PROGRESS: { label: "진행중", tone: "info" },
  DONE: { label: "완료", tone: "good" },
  DELAY: { label: "지연", tone: "danger" },
};

const STATUS_OPTIONS: SelectBoxOption[] = (Object.keys(STATUS_META) as WorkOrderStatus[]).map((s) => ({
  value: s,
  label: STATUS_META[s].label,
}));

const toStatus = (v: unknown): WorkOrderStatus =>
  v === "PROGRESS" || v === "DONE" || v === "DELAY" ? v : "WAIT";

// ==========================================
// 표시 유틸
// ==========================================

// 수량 표시 포맷 (1,000 / 12.5 등, 소수점 최대 2자리)
const formatQty = (v: number | string | null | undefined) => {
  if (v == null || v === "") return "-";
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
};

// 지시수량(=투입량) 단위: 투입 단위를 우선, 없으면 품목 단위 (표기는 unitText 로 통일: KG → kg)
const qtyUnitOf = (l: WorkOrderLine) => unitText(l.inputUnit || l.unit);

// 자재들의 단위가 전부 같을 때만 그 단위를 반환 (섞여 있으면 빈 문자열)
const getCommonUnit = (items: WorkOrderRoutingStepMaterialResponse[]) => {
  const units = Array.from(new Set(items.map((m) => m.unit).filter(Boolean)));
  return units.length === 1 ? units[0] : "";
};

// 수량 + 단위 문자열
const withUnit = (value: number | null | undefined, unit: string) =>
  value == null ? "-" : `${formatQty(value)}${unit ? ` ${unit}` : ""}`;

// URL 파라미터 정규화 (인코딩/공백 방지)
const normalizeWorkId = (raw?: string) => {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
};

// "존재하지 않는 작업지시" 오류인지 판별
const isNotFoundError = (error: unknown) =>
  axios.isAxiosError(error) &&
  (error.response?.status === 404 || error.response?.data?.code === "RESOURCE_NOT_FOUND");

const getServerMessage = (error: unknown): string | undefined =>
  axios.isAxiosError(error)
    ? error.response?.data?.message
    : (error as { serverBody?: { message?: string } })?.serverBody?.message;

// ==========================================
// 투입/산출 자재 리스트
// ==========================================
function MaterialList({
  title,
  tone,
  items,
}: {
  title: string;
  tone: "in" | "out";
  items: WorkOrderRoutingStepMaterialResponse[];
}) {
  return (
    <div className={`food-routing-material-col is-${tone}`}>
      <div className="food-routing-material-title">
        <span className="food-routing-material-dot" />
        {title}
        <span className="food-routing-material-count">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <p className="food-routing-material-empty">-</p>
      ) : (
        <ul className="food-routing-material-list">
          {items.map((m, idx) => (
            <li key={`${m.ioType}-${m.itemCode}-${idx}`} className="food-routing-material-item">
              <div className="food-routing-material-name">
                <span>{m.itemNm}</span>
                <span className="food-routing-material-code">({m.itemCode})</span>
              </div>
              <div className="food-routing-material-qty">
                <strong>{formatQty(m.qty)}</strong>
                {m.unit && <span className="food-routing-material-unit">{m.unit}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ==========================================
// 공정순서도 (세로 타임라인)
// ==========================================
function RoutingTimeline({ steps }: { steps: WorkOrderRoutingStepResponse[] }) {
  if (steps.length === 0) {
    return (
      <div className="food-routing-content">
        <div className="food-routing-label">공정순서도</div>
        <p className="food-routing-empty">등록된 라우팅 공정이 없습니다.</p>
      </div>
    );
  }

  // 진행 중인 공정이 없으면, 아직 끝나지 않은 첫 공정을 "다음" 공정으로 표시
  const hasInProgress = steps.some((s) => s.inProgress && !s.done);
  const nextSeq = hasInProgress ? null : steps.find((s) => !s.done)?.operSeq ?? null;

  return (
    <div className="food-routing-content">
      <div className="food-routing-label">공정순서도</div>

      <ol className="food-routing-timeline">
        {steps.map((step) => {
          const isFinal = step.finalYn === "Y";
          const isDone = !!step.done;
          const isInProgress = !isDone && !!step.inProgress;
          const isNext = nextSeq === step.operSeq;

          const equipmentText = step.equipments?.map((eq) => eq.eqNm).join(", ") || "";

          const hasPerformance =
            isDone ||
            isInProgress ||
            step.inputQty != null ||
            step.outputQty != null ||
            step.defectQty != null;

          const materials = step.materials ?? [];
          const inMaterials = materials.filter((m) => m.ioType === "IN");
          const outMaterials = materials.filter((m) => m.ioType === "OUT");
          const hasMaterials = inMaterials.length > 0 || outMaterials.length > 0;

          const inUnit = getCommonUnit(inMaterials);
          const outUnit = getCommonUnit(outMaterials);

          const stateClass = isDone ? "is-done" : isInProgress ? "is-inprogress" : isNext ? "is-next" : "";

          return (
            <li
              key={`${step.operCode}-${step.operSeq}`}
              className={`food-routing-step ${stateClass} ${isFinal ? "is-final" : ""}`}
            >
              <span className="food-routing-marker">{isDone ? "✓" : step.operSeq}</span>

              <div className="food-routing-step-body">
                <div className="food-routing-step-head">
                  <div className="food-routing-step-text">
                    <span className="food-routing-step-name">{step.operNm}</span>
                    <span className="food-routing-step-meta">
                      ({step.operCode}
                      {equipmentText && <> &nbsp;·&nbsp; {equipmentText}</>})
                    </span>
                  </div>

                  <div className="food-routing-tags">
                    {isDone && <span className="food-routing-tag food-routing-tag--done">완료</span>}
                    {isInProgress && <span className="food-routing-tag food-routing-tag--progress">진행중</span>}
                    {isNext && <span className="food-routing-tag food-routing-tag--next">다음</span>}
                    {isFinal && <span className="food-routing-tag food-routing-tag--final">최종공정</span>}
                  </div>
                </div>

                {hasPerformance && (
                  <div className="food-routing-stats">
                    <div className="food-routing-stat">
                      <span className="food-routing-stat-label">투입</span>
                      <span className="food-routing-stat-value">{withUnit(step.inputQty, inUnit)}</span>
                    </div>
                    <div className="food-routing-stat">
                      <span className="food-routing-stat-label">산출</span>
                      <span className="food-routing-stat-value">{withUnit(step.outputQty, outUnit)}</span>
                    </div>
                    <div className="food-routing-stat">
                      <span className="food-routing-stat-label">불량</span>
                      <span className="food-routing-stat-value">{withUnit(step.defectQty, outUnit)}</span>
                    </div>
                    <div className="food-routing-stat">
                      <span className="food-routing-stat-label">수율</span>
                      <span className="food-routing-stat-value">
                        {step.yieldRate == null ? "-" : `${step.yieldRate}%`}
                      </span>
                    </div>
                  </div>
                )}

                {hasMaterials && (
                  <div className="food-routing-materials">
                    <MaterialList title="투입 자재" tone="in" items={inMaterials} />
                    <MaterialList title="산출 자재" tone="out" items={outMaterials} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ==========================================
// 메인 상세 페이지
// ==========================================
export function FoodWorkOrderDetailPage() {
  const navigate = useNavigate();
  const { workId: rawWorkId } = useParams<{ workId: string }>();
  const workId = useMemo(() => normalizeWorkId(rawWorkId), [rawWorkId]);

  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [userOptions, setUserOptions] = useState<UserOptionResponse[]>([]);

  const emptyMaster: WorkOrderMaster = {
    workOrderNo: workId,
    title: "",
    workDate: "",
    status: "WAIT",
    managerId: "",
    managerNm: "",
    orderCode: "",
    lines: [],
  };
  const [workOrder, setWorkOrder] = useState<WorkOrderMaster>(emptyMaster);
  const [editForm, setEditForm] = useState<WorkOrderMaster>(emptyMaster);
  const [isEditing, setIsEditing] = useState(false);

  // 수정 모드 라인 편집기 상태 (편집기가 계산해서 올려준다)
  const [editorResult, setEditorResult] = useState<EditorResult | null>(null);
  // 수정 시작할 때마다 편집기를 새로 마운트 (저장된 값으로 초기화)
  const [editSession, setEditSession] = useState(0);

  // 조회 요청 순번 (이전 요청의 응답/에러가 최신 상태를 덮어쓰지 않게)
  const fetchSeqRef = useRef(0);

  const [expandedRoutingLineId, setExpandedRoutingLineId] = useState<string | null>(null);
  const [routingStepsByLineId, setRoutingStepsByLineId] = useState<Record<string, WorkOrderRoutingStepResponse[]>>({});

  useEffect(() => {
    UserApi.getOptions()
      .then((res) => setUserOptions(res.data ?? []))
      .catch((error) => console.error("회원 옵션 조회 실패:", error));
  }, []);

  const fetchWorkOrderDetail = useCallback(async () => {
    if (!workId) return;

    const seq = ++fetchSeqRef.current;
    const isStale = () => seq !== fetchSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const response = await WorkOrderApi.getDetail(workId);
      if (isStale()) return;

      const data = response.data as any;

      // HTTP 200 이지만 본문이 {status:"NG"} 로 오는 경우
      if (data?.status === "NG") {
        throw Object.assign(new Error(data.message || "조회 실패"), { serverBody: data });
      }

      const rawLines: any[] = data.lines ?? [];

      // 헤더에 orderCode 가 없으면 첫 라인의 수주 코드로 대체
      const orderCode: string = data.orderCode || rawLines.find((l) => l.orderCode)?.orderCode || "";

      // 투입량 단위를 수정 모드와 같은 규칙으로 정하기 위해 연결 수주를 같이 조회한다.
      // (실패해도 상세는 보여준다 - 그때는 백엔드 inputUnit → 품목 단위 순으로 대체)
      let salesOrder: SalesOrderDetailResponse | null = null;
      if (orderCode) {
        salesOrder = await SalesOrderApi.getDetail(orderCode)
          .then((res) => res.data ?? null)
          .catch((error) => {
            console.error("연결 수주 조회 실패(투입 단위 계산):", error);
            return null;
          });
        if (isStale()) return;
      }

      const routingMap: Record<string, WorkOrderRoutingStepResponse[]> = {};
      rawLines.forEach((line: any) => {
        routingMap[String(line.workOrderLineId)] = [...(line.routingSteps ?? [])]
          .map((s: any): WorkOrderRoutingStepResponse => ({
            ...s,
            materials: Array.isArray(s.materials) ? s.materials : [],
          }))
          .sort((a: WorkOrderRoutingStepResponse, b: WorkOrderRoutingStepResponse) => a.operSeq - b.operSeq);
      });

      setRoutingStepsByLineId(routingMap);
      setExpandedRoutingLineId(null);

      const lines: WorkOrderLine[] = rawLines.map((l: any, idx: number) => {
        const salesOrderLineId = l.salesOrderLineId || 0;
        const unit = l.unit || "";
        return {
          id: l.workOrderLineId ? String(l.workOrderLineId) : `line-${idx}`,
          salesOrderLineId,
          orderCode: l.orderCode || "",
          lineId: `#${l.workOrderLineId}`,
          bpCode: l.bpCode || "",
          bpNm: l.bpNm || "",
          dueDate: l.dueDate || "",
          itemCode: l.itemCode || "",
          itemNm: l.itemNm || "",
          instructQty: Number(l.instructQty || 0),
          unit,
          inputUnit: resolveInputUnit(salesOrder, { salesOrderLineId, unit, inputUnit: l.inputUnit || "" }),
        };
      });

      const mapped: WorkOrderMaster = {
        workOrderNo: data.workId || workId,
        title: data.title || data.workName || "",
        workDate: data.workDate || "",
        status: toStatus(data.status),
        managerId: data.managerId || "",
        managerNm: data.managerNm || "",
        orderCode,
        lines,
      };

      setWorkOrder(mapped);
      setEditForm(mapped);
      setHasLoaded(true);
    } catch (error) {
      if (isStale()) return;
      console.error("작업지시 상세 조회 실패:", error);
      setLoadError(
        getServerMessage(error) ||
          (isNotFoundError(error)
            ? `존재하지 않는 작업지시입니다: ${workId}`
            : "작업지시 상세 정보를 불러오는 중 오류가 발생했습니다."),
      );
    } finally {
      if (!isStale()) setIsLoading(false);
    }
  }, [workId]);

  useEffect(() => {
    fetchWorkOrderDetail();
    return () => {
      fetchSeqRef.current++;
    };
  }, [fetchWorkOrderDetail]);

  // ---------- 수정 모드 ----------

  /** 공정이 시작/완료된 라인 (수정 시 제외 불가) */
  const isLineLocked = useCallback(
    (lineId: string) => (routingStepsByLineId[lineId] ?? []).some((s) => s.done || s.inProgress),
    [routingStepsByLineId],
  );

  /** 편집기 초기 라인 - 수정 시작 시점의 저장값 */
  const editorInitialLines = useMemo<EditorInitialLine[]>(
    () =>
      workOrder.lines.map((l) => ({
        salesOrderLineId: l.salesOrderLineId,
        instructQty: l.instructQty,
        itemCode: l.itemCode,
        itemNm: l.itemNm,
        unit: l.unit,
        inputUnit: l.inputUnit || null,
        locked: isLineLocked(l.id),
      })),
    [workOrder.lines, isLineLocked],
  );

  const handleStartEdit = () => {
    setEditForm(workOrder);
    setEditorResult(null);
    setEditSession((n) => n + 1);
    setExpandedRoutingLineId(null);
    setFormError("");
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    if (editorResult?.dirty && !window.confirm("변경한 라인 내용이 사라집니다. 수정을 취소할까요?")) return;
    setIsEditing(false);
    setEditForm(workOrder);
    setEditorResult(null);
    setFormError("");
  };

  const validateEditForm = (): string => {
    if (!editForm.workDate) return "작업일자를 입력해 주세요.";
    if (!editForm.managerId) return "담당자를 선택해 주세요.";
    if (!editForm.orderCode) return "연결된 수주를 찾을 수 없어 라인을 저장할 수 없습니다.";
    if (!editorResult) return "작업지시 라인을 불러오는 중입니다.";
    if (editorResult.error) return editorResult.error;
    return "";
  };

  const handleSaveEdit = async () => {
    if (isBusy) return;
    const error = validateEditForm();
    setFormError(error);
    if (error || !editorResult) return;

    setIsBusy(true);
    try {
      const payload = {
        workDate: editForm.workDate,
        status: editForm.status,
        managerId: editForm.managerId,
        lines: editorResult.lines, // 투입량(=지시수량), 소수 3자리까지
      };
      await WorkOrderApi.update(editForm.workOrderNo, payload);
      setIsEditing(false);
      setEditorResult(null);
      window.alert("수정되었습니다.");
      await fetchWorkOrderDetail();
    } catch (err) {
      console.error("작업지시 수정 실패:", err);
      window.alert(getServerMessage(err) || "수정 중 오류가 발생했습니다.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteWorkOrder = async () => {
    if (isBusy) return;
    if (!window.confirm(`${workOrder.workOrderNo} 작업지시를 삭제할까요?`)) return;
    setIsBusy(true);
    try {
      await WorkOrderApi.delete(workOrder.workOrderNo);
      window.alert("삭제되었습니다.");
      navigate(-1);
    } catch (err) {
      console.error("작업지시 삭제 실패:", err);
      window.alert(getServerMessage(err) || "삭제 중 오류가 발생했습니다.");
    } finally {
      setIsBusy(false);
    }
  };

  // 행 터치/클릭 → 공정순서도 아코디언
  const handleRowClick = (line: WorkOrderLine, event: MouseEvent<HTMLTableRowElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, button, select, a, label")) return;
    setExpandedRoutingLineId((prev) => (prev === line.id ? null : line.id));
  };

  // ---------- 파생 값 ----------
  const managerOptions = useMemo<SelectBoxOption[]>(
    () => userOptions.map((u) => ({ value: u.userId, label: u.userNm ?? u.userId, description: u.userId })),
    [userOptions],
  );

  // 전체 공정 진행 (라인별 라우팅 공정 합계)
  const routingProgress = useMemo(() => {
    let total = 0;
    let done = 0;
    workOrder.lines.forEach((l) => {
      (routingStepsByLineId[l.id] ?? []).forEach((s) => {
        total += 1;
        if (s.done) done += 1;
      });
    });
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  }, [workOrder.lines, routingStepsByLineId]);

  // 단위별 지시수량 합계 (예: 918.6 kg) - 단위 표기를 통일해서 KG / kg 가 따로 묶이지 않게
  const qtyByUnitText = useMemo(() => {
    const map = new Map<string, number>();
    workOrder.lines.forEach((l) => {
      const u = qtyUnitOf(l);
      map.set(u, Math.round(((map.get(u) ?? 0) + (l.instructQty || 0)) * 1000) / 1000);
    });
    return Array.from(map.entries())
      .map(([unit, qty]) => `${formatQty(qty)}${unit ? ` ${unit}` : ""}`)
      .join(" · ");
  }, [workOrder.lines]);

  // 읽기 모드 테이블 (수정은 아래 라인 편집기에서)
  const columns = useMemo<ColumnDef<WorkOrderLine>[]>(
    () => [
      {
        accessorKey: "orderCode",
        header: "연결 수주라인",
        cell: ({ row }) => (
          <div className="food-cell-flex-wrap">
            <span className="food-cell-order-code">{row.original.orderCode}</span>
            <span className="food-cell-line-badge">{row.original.lineId}</span>
          </div>
        ),
      },
      {
        accessorKey: "bpNm",
        header: "거래처",
        cell: ({ row }) => (
          <div className="food-cell-item-name">
            <span>{row.original.bpNm || "-"}</span>
            {row.original.bpCode && <span className="food-cell-item-code">({row.original.bpCode})</span>}
          </div>
        ),
      },
      {
        accessorKey: "itemNm",
        header: "품목",
        cell: ({ row }) => {
          const line = row.original;
          const isExpanded = expandedRoutingLineId === line.id;
          return (
            <div className="food-item-cell">
              <span className="food-cell-item-name">
                {line.itemNm}
                {line.itemCode && <span className="food-cell-item-code">({line.itemCode})</span>}
              </span>
              <ChevronDownIcon className={`food-item-chevron ${isExpanded ? "is-open" : ""}`} aria-hidden="true" />
            </div>
          );
        },
      },
      {
        accessorKey: "dueDate",
        header: "납기일자",
        cell: ({ row }) => <div className="food-cell-item-name">{row.original.dueDate || "-"}</div>,
      },
      {
        accessorKey: "instructQty",
        header: "지시수량(투입량)",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="food-cell-qty-readonly">
              <span className="food-cell-qty">{formatQty(item.instructQty ?? 0)}</span>
              <span className="food-qty-unit">{qtyUnitOf(item)}</span>
            </div>
          );
        },
      },
    ],
    [expandedRoutingLineId],
  );

  // ==========================================
  // 렌더: 로딩 / 오류
  // ==========================================
  if (!hasLoaded && isLoading) {
    return (
      <section className="screenStack">
        <div className="formCard">
          <div className="flex justify-center p-10">
            <Spinner />
          </div>
        </div>
      </section>
    );
  }

  if (loadError && !isLoading) {
    return (
      <section className="screenStack">
        <div className="formCard">
          <h1 className="formPageTitle">{workId}</h1>
          <p style={{ margin: "16px 0" }}>{loadError}</p>
          <div className="formActions fwd-errorActions">
            <button type="button" className="ghostButton" onClick={() => navigate(-1)}>
              돌아가기
            </button>
            <button type="button" className="primaryButton" onClick={fetchWorkOrderDetail}>
              다시 시도
            </button>
          </div>
        </div>
      </section>
    );
  }

  // ==========================================
  // 렌더: 본문
  // ==========================================
  const status = workOrder.status;
  const statusMeta = STATUS_META[status];
  const isRunning = status === "PROGRESS" || status === "DELAY";

  const flowSteps: { name: string; desc: string; tone: "done" | "now" | "late" | "off" }[] = [
    {
      name: "대기",
      desc: workOrder.workDate ? `작업일자 ${workOrder.workDate}` : "작업지시 등록",
      tone: status === "WAIT" ? "now" : "done",
    },
    {
      name: status === "DELAY" ? "진행중 · 지연" : "진행중",
      desc: routingProgress.total
        ? `공정 ${routingProgress.done}/${routingProgress.total} 완료`
        : "공정 실적 입력",
      tone: isRunning ? (status === "DELAY" ? "late" : "now") : status === "DONE" ? "done" : "off",
    },
    {
      name: "완료",
      desc: status === "DONE" ? "모든 공정 완료" : "최종공정까지 완료되면 완료",
      tone: status === "DONE" ? "done" : "off",
    },
  ];

  const selectedManager = userOptions.find((u) => u.userId === editForm.managerId);
  const managerText = isEditing
    ? selectedManager
      ? selectedManager.userNm ?? selectedManager.userId
      : ""
    : workOrder.managerNm || workOrder.managerId;

  // 저장을 한 번 시도한 뒤에는 고칠 때마다 오류 문구를 다시 계산한다 (고치면 바로 사라지게)
  const liveError = formError ? validateEditForm() : "";

  const summaryRows: { label: string; value: string }[] = [
    { label: "작업일자", value: isEditing ? editForm.workDate : workOrder.workDate },
    { label: "상태", value: STATUS_META[isEditing ? editForm.status : status].label },
    { label: "담당자", value: managerText },
    {
      label: "라인 수",
      value: isEditing ? (editorResult?.ready ? `${editorResult.activeCount}건` : "") : `${workOrder.lines.length}건`,
    },
    { label: "지시수량", value: isEditing ? (editorResult?.ready ? editorResult.qtyText : "") : qtyByUnitText },
    {
      label: "공정 진행",
      value: routingProgress.total ? `${routingProgress.done}/${routingProgress.total} (${routingProgress.pct}%)` : "",
    },
  ];

  return (
    <section className="screenStack relative">
      {(isLoading || isBusy) && (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center"
          style={{ background: "rgba(255,255,255,.5)" }}
        >
          <Spinner />
        </div>
      )}

      <div className="formPage fwd-page">
        {/* 헤더 */}
        <div className="formPageHead">
          <h1 className="formPageTitle fwd-title">
            <span className="fwd-code">{workOrder.workOrderNo}</span>
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          </h1>
          {workOrder.title && <span className="formPageMeta">{workOrder.title}</span>}
        </div>

        {/* 진행 단계 */}
        <ol className="fshStepper" aria-label="작업 진행 단계" style={{ "--steps": flowSteps.length } as CSSProperties}>
          {flowSteps.map((step, i) => (
            <li
              key={step.name}
              className={`fshStep is-${step.tone}`}
              aria-current={step.tone === "now" || step.tone === "late" ? "step" : undefined}
            >
              <span className="fshStep__dot" aria-hidden="true">
                {step.tone === "done" ? (
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path
                      d="M3 7.5l2.5 2.5L11 4.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <div className="fshStep__body">
                <b>{step.name}</b>
                <span>{step.desc}</span>
              </div>
            </li>
          ))}
        </ol>

        <div className="formLayout">
          <div className="formMain">
            {/* 작업지시 라인 */}
            <section className="formCard">
              <div className="formCardHead">
                <div>
                  <h2 className="formCardTitle">작업지시 라인</h2>
                  <p className="formCardDesc">
                    {isEditing
                      ? "수주에 배분된 라인 기준으로 투입량(= 지시수량)을 고칩니다. 라인은 ‘포함 / 제외’로 추가·삭제하며, 저장을 눌러야 반영됩니다."
                      : "행을 누르면 해당 품목의 공정순서도(투입·산출 실적, 자재)가 펼쳐집니다."}
                  </p>
                </div>
              </div>

              {isEditing ? (
                editForm.orderCode ? (
                  <FoodWorkOrderLineEditor
                    key={editSession}
                    orderCode={editForm.orderCode}
                    initialLines={editorInitialLines}
                    disabled={isBusy}
                    showErrors={!!formError}
                    onChange={setEditorResult}
                  />
                ) : (
                  <p className="fwd-formError">
                    연결된 수주를 찾을 수 없어 라인을 수정할 수 없습니다. (작업일자·상태·담당자만 확인 가능)
                  </p>
                )
              ) : (
                <CusTable
                  data={workOrder.lines}
                  columns={columns}
                  noDataMessage="등록된 작업지시 라인이 없습니다."
                  getRowId={(line) => line.id}
                  onRowClick={handleRowClick}
                  expandedRowId={expandedRoutingLineId}
                  renderExpandedRow={(line) => <RoutingTimeline steps={routingStepsByLineId[line.id] ?? []} />}
                />
              )}
            </section>

            {/* 지시 내용 */}
            <section className="formCard">
              <div className="formCardHead">
                <div>
                  <h2 className="formCardTitle">지시 내용</h2>
                  <p className="formCardDesc">
                    {isEditing
                      ? "작업일자·상태·담당자를 고칩니다."
                      : "수정 버튼을 누르면 작업일자·상태·담당자와 라인을 고칠 수 있습니다."}
                  </p>
                </div>
              </div>

              {isEditing ? (
                <div className="formGrid">
                  <div className="formField col2">
                    <label className="formLabel" htmlFor="fwd-date">
                      작업일자 <span className="required" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="fwd-date"
                      type="date"
                      className="formInput"
                      value={editForm.workDate}
                      disabled={isBusy}
                      aria-invalid={(!!liveError && !editForm.workDate) || undefined}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, workDate: e.target.value }))}
                    />
                  </div>
                  <div className="formField col2">
                    <label className="formLabel" htmlFor="fwd-status">상태</label>
                    <SelectBox
                      id="fwd-status"
                      value={editForm.status}
                      options={STATUS_OPTIONS}
                      disabled={isBusy}
                      onChange={(v) => setEditForm((prev) => ({ ...prev, status: toStatus(v) }))}
                    />
                  </div>
                  <div className="formField col2">
                    <label className="formLabel" htmlFor="fwd-manager">
                      담당자 <span className="required" aria-hidden="true">*</span>
                    </label>
                    <SelectBox
                      id="fwd-manager"
                      value={editForm.managerId}
                      options={managerOptions}
                      placeholder="담당자 선택"
                      searchPlaceholder="담당자 이름 또는 아이디 검색"
                      searchable
                      disabled={isBusy}
                      onChange={(v) => setEditForm((prev) => ({ ...prev, managerId: v }))}
                    />
                  </div>
                </div>
              ) : (
                <dl className="fwd-readGrid">
                  <div>
                    <dt>작업일자</dt>
                    <dd>{workOrder.workDate || "-"}</dd>
                  </div>
                  <div>
                    <dt>상태</dt>
                    <dd>{statusMeta.label}</dd>
                  </div>
                  <div>
                    <dt>담당자</dt>
                    <dd>
                      {workOrder.managerNm
                        ? `${workOrder.managerNm} (${workOrder.managerId})`
                        : workOrder.managerId || "-"}
                    </dd>
                  </div>
                </dl>
              )}
            </section>
          </div>

          {/* 우측 요약 + 액션 */}
          <aside className="formCard formAside" aria-label="작업지시 요약">
            <h2 className="formCardTitle">작업지시 요약</h2>
            <dl className="formSummaryList">
              {summaryRows.map((row) => (
                <div className="formSummaryRow" key={row.label}>
                  <dt>{row.label}</dt>
                  <dd className={row.value ? undefined : "isEmpty"}>{row.value || "-"}</dd>
                </div>
              ))}
            </dl>

            {routingProgress.total > 0 && (
              <div
                className="fwd-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={routingProgress.pct}
                aria-label="공정 진행률"
              >
                <span style={{ width: `${routingProgress.pct}%` }} />
              </div>
            )}

            {status === "DELAY" && !isEditing && (
              <div className="fwd-info is-warn">납기 대비 지연된 작업지시입니다. 공정순서도에서 멈춘 공정을 확인하세요.</div>
            )}

            {isEditing && editorResult?.dirty && !liveError && (
              <div className="fwd-info">라인 투입량이 변경되었습니다. 저장을 눌러야 반영됩니다.</div>
            )}

            {liveError && (
              <p className="fwd-formError" role="alert">
                {liveError}
              </p>
            )}

            <div className="formActions">
              {isEditing ? (
                <>
                  <button type="button" className="primaryButton" onClick={handleSaveEdit} disabled={isBusy}>
                    저장
                  </button>
                  <button type="button" className="ghostButton" onClick={handleCancelEdit} disabled={isBusy}>
                    취소
                  </button>
                  <button type="button" className="btnDanger" onClick={handleDeleteWorkOrder} disabled={isBusy}>
                    작업지시 삭제
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="primaryButton" onClick={handleStartEdit} disabled={isBusy}>
                    수정
                  </button>
                  <button type="button" className="ghostButton" onClick={() => navigate(-1)} disabled={isBusy}>
                    목록으로
                  </button>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
