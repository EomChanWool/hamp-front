import { useState, useMemo, useEffect, useCallback, useRef, type MouseEvent } from "react";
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
import { SalesOrderApi, type SalesOrderStatusLineResponse } from "@/api/sales/SalesOrder";
import { SalesOrderModal } from "@/components/modal/SalesOrderModal";
import "@/pages/layout/Layout.css";
import "@/pages/page/food/Food.css";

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
  unit: string;
}

interface WorkOrderMaster {
  workOrderNo: string;
  title: string;
  workDate: string;
  status: WorkOrderStatus;
  managerId: string;
  managerNm: string;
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
    lines: [],
  };
  const [workOrder, setWorkOrder] = useState<WorkOrderMaster>(emptyMaster);
  const [editForm, setEditForm] = useState<WorkOrderMaster>(emptyMaster);
  const [isEditing, setIsEditing] = useState(false);
  const [isSalesOrderModalOpen, setIsSalesOrderModalOpen] = useState(false);

  // 지시수량 임시 저장소 (lineId 키) — 입력 중 리렌더로 포커스가 튀지 않게 ref 로 관리
  const editQuantitiesRef = useRef<Record<string, number | "">>({});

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

      const routingMap: Record<string, WorkOrderRoutingStepResponse[]> = {};
      (data.lines ?? []).forEach((line: any) => {
        routingMap[String(line.workOrderLineId)] = [...(line.routingSteps ?? [])]
          .map((s: any): WorkOrderRoutingStepResponse => ({
            ...s,
            materials: Array.isArray(s.materials) ? s.materials : [],
          }))
          .sort((a: WorkOrderRoutingStepResponse, b: WorkOrderRoutingStepResponse) => a.operSeq - b.operSeq);
      });

      setRoutingStepsByLineId(routingMap);
      setExpandedRoutingLineId(null);

      const mapped: WorkOrderMaster = {
        workOrderNo: data.workId || workId,
        title: data.title || data.workName || "",
        workDate: data.workDate || "",
        status: toStatus(data.status),
        managerId: data.managerId || "",
        managerNm: data.managerNm || "",
        lines: (data.lines || []).map((l: any, idx: number) => ({
          id: l.workOrderLineId ? String(l.workOrderLineId) : `line-${idx}`,
          salesOrderLineId: l.salesOrderLineId || 0,
          orderCode: l.orderCode || "",
          lineId: `#${l.workOrderLineId}`,
          bpCode: l.bpCode || "",
          bpNm: l.bpNm || "",
          dueDate: l.dueDate || "",
          itemCode: l.itemCode || "",
          itemNm: l.itemNm || "",
          instructQty: Number(l.instructQty || 0),
          unit: l.unit || "",
        })),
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
  const handleStartEdit = () => {
    setEditForm(workOrder);
    const qtyMap: Record<string, number | ""> = {};
    workOrder.lines.forEach((l) => {
      qtyMap[l.id] = l.instructQty;
    });
    editQuantitiesRef.current = qtyMap;
    setExpandedRoutingLineId(null);
    setFormError("");
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditForm(workOrder);
    setFormError("");
    editQuantitiesRef.current = {};
  };

  const validateEditForm = (): string => {
    if (!editForm.workDate) return "작업일자를 입력해 주세요.";
    if (!editForm.managerId) return "담당자를 선택해 주세요.";
    if (editForm.lines.length === 0) return "수주라인을 최소 1개 이상 추가해야 합니다.";
    for (const line of editForm.lines) {
      const qty = Number(editQuantitiesRef.current[line.id] ?? line.instructQty);
      if (!Number.isFinite(qty) || qty <= 0) return `${line.itemNm}: 지시수량은 0보다 큰 숫자를 입력해 주세요.`;
      if (!Number.isInteger(qty)) return `${line.itemNm}: 지시수량은 정수로 입력해 주세요.`;
    }
    return "";
  };

  const handleSaveEdit = async () => {
    if (isBusy) return;
    const error = validateEditForm();
    setFormError(error);
    if (error) return;

    setIsBusy(true);
    try {
      const payload = {
        workDate: editForm.workDate,
        status: editForm.status,
        managerId: editForm.managerId,
        lines: editForm.lines.map((l) => ({
          salesOrderLineId: l.salesOrderLineId,
          instructQty: Number(editQuantitiesRef.current[l.id] ?? l.instructQty) || 0,
        })),
      };
      await WorkOrderApi.update(editForm.workOrderNo, payload);
      setIsEditing(false);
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

  const handleDeleteLine = useCallback((lineId: string) => {
    delete editQuantitiesRef.current[lineId];
    setEditForm((prev) => ({ ...prev, lines: prev.lines.filter((l) => l.id !== lineId) }));
  }, []);

  const handleSelectSalesOrderLine = (selectedLine: SalesOrderStatusLineResponse) => {
    const newId = `line-${Date.now()}`;
    const defaultQty = Number(selectedLine.orderQty || 0);
    editQuantitiesRef.current[newId] = defaultQty;

    const newLine: WorkOrderLine = {
      id: newId,
      salesOrderLineId: selectedLine.salesOrderLineId,
      orderCode: selectedLine.orderCode,
      lineId: `#NEW-${editForm.lines.length + 1}`,
      itemCode: selectedLine.itemCode,
      itemNm: selectedLine.itemNm,
      instructQty: defaultQty,
      unit: (selectedLine as any).unit || "",
    };

    setEditForm((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));

    // 수주라인 목록 응답에는 거래처·납기일자가 없어 수주 상세로 채운다.
    SalesOrderApi.getDetail(selectedLine.orderCode)
      .then((res) => {
        const order = res.data;
        if (!order) return;
        setEditForm((prev) => ({
          ...prev,
          lines: prev.lines.map((l) =>
            l.id === newId
              ? { ...l, bpCode: order.bpCode ?? "", bpNm: order.bpNm ?? "", dueDate: order.dueDate ?? "" }
              : l,
          ),
        }));
      })
      .catch((error) => {
        console.error("수주 정보 조회 실패:", error);
        window.alert("수주 정보를 불러오지 못했습니다.");
      });
  };

  // 행 터치/클릭 → 공정순서도 아코디언
  const handleRowClick = (line: WorkOrderLine, event: MouseEvent<HTMLTableRowElement>) => {
    if (isEditing) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, button, select, a, label")) return;
    setExpandedRoutingLineId((prev) => (prev === line.id ? null : line.id));
  };

  const activeLines = isEditing ? editForm.lines : workOrder.lines;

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

  // 단위별 지시수량 합계 (예: 1,200 kg · 30 EA)
  const qtyByUnitText = useMemo(() => {
    const map = new Map<string, number>();
    workOrder.lines.forEach((l) => map.set(l.unit, (map.get(l.unit) ?? 0) + (l.instructQty || 0)));
    return Array.from(map.entries())
      .map(([unit, qty]) => `${formatQty(qty)}${unit ? ` ${unit}` : ""}`)
      .join(" · ");
  }, [workOrder.lines]);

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
              {!isEditing && (
                <ChevronDownIcon className={`food-item-chevron ${isExpanded ? "is-open" : ""}`} aria-hidden="true" />
              )}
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
        header: "지시수량",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="food-qty-unit-wrapper">
              {isEditing ? (
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  className="formInput fwd-qtyInput"
                  aria-label={`${item.itemNm} 지시수량`}
                  defaultValue={editQuantitiesRef.current[item.id] ?? item.instructQty}
                  onChange={(e) => {
                    editQuantitiesRef.current[item.id] = e.target.value === "" ? "" : Number(e.target.value);
                  }}
                />
              ) : (
                <div className="food-cell-qty">{Number(item.instructQty ?? 0).toLocaleString()}</div>
              )}
              <span className="food-qty-unit">{item.unit || ""}</span>
            </div>
          );
        },
      },
      ...(isEditing
        ? [
            {
              id: "manage",
              header: "관리",
              cell: ({ row }: { row: { original: WorkOrderLine } }) => (
                <div className="food-cell-center">
                  <button
                    type="button"
                    className="fwd-lineRemove"
                    onClick={() => handleDeleteLine(row.original.id)}
                  >
                    삭제
                  </button>
                </div>
              ),
              meta: { width: "110px" },
            } as ColumnDef<WorkOrderLine>,
          ]
        : []),
    ],
    [isEditing, expandedRoutingLineId, handleDeleteLine],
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

  const summaryRows: { label: string; value: string }[] = [
    { label: "작업일자", value: isEditing ? editForm.workDate : workOrder.workDate },
    { label: "상태", value: STATUS_META[isEditing ? editForm.status : status].label },
    { label: "담당자", value: managerText },
    { label: "라인 수", value: `${activeLines.length}건` },
    { label: "지시수량", value: qtyByUnitText },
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
        <div className="fwd-flow">
          {flowSteps.map((step) => (
            <div key={step.name} className={`fwd-flowStep is-${step.tone}`}>
              <b>{step.name}</b>
              <span>{step.desc}</span>
            </div>
          ))}
        </div>

        <div className="formLayout">
          <div className="formMain">
            {/* 작업지시 라인 */}
            <section className="formCard">
              <div className="formCardHead">
                <div>
                  <h2 className="formCardTitle">작업지시 라인</h2>
                  <p className="formCardDesc">
                    {isEditing
                      ? "수주라인을 추가·삭제하고 지시수량을 고칠 수 있습니다. 저장을 눌러야 반영됩니다."
                      : "행을 누르면 해당 품목의 공정순서도(투입·산출 실적, 자재)가 펼쳐집니다."}
                  </p>
                </div>
                {isEditing && (
                  <button
                    type="button"
                    className="primaryButton fwd-addBtn"
                    onClick={() => setIsSalesOrderModalOpen(true)}
                    disabled={isBusy}
                  >
                    + 수주라인 추가
                  </button>
                )}
              </div>

              <CusTable
                data={activeLines}
                columns={columns}
                noDataMessage="등록된 작업지시 라인이 없습니다."
                getRowId={(line) => line.id}
                onRowClick={!isEditing ? handleRowClick : undefined}
                expandedRowId={!isEditing ? expandedRoutingLineId : null}
                renderExpandedRow={(line) => <RoutingTimeline steps={routingStepsByLineId[line.id] ?? []} />}
              />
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
                      aria-invalid={(!!formError && !editForm.workDate) || undefined}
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

            {formError && (
              <p className="fwd-formError" role="alert">
                {formError}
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

      <SalesOrderModal
        isOpen={isSalesOrderModalOpen}
        onClose={() => setIsSalesOrderModalOpen(false)}
        onSelect={handleSelectSalesOrderLine}
      />
    </section>
  );
}
