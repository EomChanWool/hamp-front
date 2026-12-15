import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
    ArrowPathIcon,
    CheckCircleIcon,
    ClipboardDocumentListIcon,
    InboxArrowDownIcon,
    TruckIcon,
} from "@heroicons/react/24/outline";
import type { ColumnDef } from "@tanstack/react-table";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import { CusTable } from "@components/table/CusTable";
import { CusPagination } from "@components/table/CusPagination";
import Spinner from "@/components/common/Spinner";
import { Badge } from "@/components/common/Badge";
import type { StatusTone } from "@/types";
import { useTableSorting } from "@/hooks/useTableSorting";
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from "@/api/sales/BusinessPartner";
import { ItemApi, type ItemOptionResponse } from "@/api/master/Item";
import {
    SalesOrderApi,
    type SalesOrderStage,
    type SalesOrderOverviewKpiResponse,
    type SalesOrderOverviewStageCountResponse,
    type SalesOrderOverviewLineResponse,
    type SalesOrderStatusGroupResponse,
} from "@/api/sales/SalesOrder";
import "./SeedOrderStatus.css";
import "@/App.css";

// ── 상수 / 헬퍼 ───────────────────────────────────────────────────────────────

const PAGE_SIZE = 10;

type GroupTab = "item" | "bp" | "order";
type StageKey = "" | SalesOrderStage;

const GROUP_TABS: { key: GroupTab; label: string }[] = [
    { key: "item", label: "품목별" },
    { key: "bp", label: "거래처별" },
    { key: "order", label: "수주번호별" },
];

/**
 * 진행단계 표시 메타 (배열 순서 = 화면 노출 순서)
 * - label 은 서버 byStage.label 이 있으면 그걸 우선 사용
 * - CLOSED(수주종료)는 백엔드 추가 예정. 그 전까지는 getEffectiveStage 에서 화면이 판정
 */
const STAGE_META: { key: SalesOrderStage; label: string; tone: StatusTone; dotClass: string }[] = [
    { key: "RECEIVING", label: "원료입고중", tone: "muted", dotClass: "sos-dot--receiving" },
    { key: "PRODUCING", label: "생산중", tone: "info", dotClass: "sos-dot--producing" },
    { key: "SHIPPING", label: "출고중", tone: "warn", dotClass: "sos-dot--shipping" },
    { key: "PENDING_DELIVERY", label: "출고가능(납품대기)", tone: "danger", dotClass: "sos-dot--pending" },
    { key: "COMPLETED", label: "납품완료", tone: "good", dotClass: "sos-dot--completed" },
    { key: "CLOSED", label: "수주종료", tone: "muted", dotClass: "sos-dot--closed" },
];

const getStageMeta = (stage: string | null | undefined) =>
    STAGE_META.find((s) => s.key === stage);

/**
 * 화면에서 쓰는 진행단계
 * - 서버가 CLOSED 를 내려주면 그대로 사용
 * - 서버에 CLOSED 가 생기기 전: COMPLETED 인데 납품코드가 없고 수주 상태가 COMPLETED 면
 *   납품 없이 종료된 수주(목업의 '수주종료')로 보고 CLOSED 로 분류
 */
function getEffectiveStage(o: SalesOrderOverviewLineResponse): string {
    if (o.stage === "COMPLETED" && !o.deliCode && o.orderStatus === "COMPLETED") return "CLOSED";
    return o.stage;
}

/** 행에 표시할 진행단계 배지 */
function getRowStageBadge(o: SalesOrderOverviewLineResponse): { label: string; tone: StatusTone } {
    const stage = getEffectiveStage(o);
    const meta = getStageMeta(stage);
    return {
        // 서버 stage 그대로면 서버 라벨 우선, 화면이 CLOSED 로 바꾼 경우는 메타 라벨
        label: (stage === o.stage ? o.stageLabel : null) || meta?.label || stage || "-",
        tone: meta?.tone ?? "muted",
    };
}

const WORK_ORDER_STATUS_LABEL: Record<string, string> = {
    WAIT: "대기",
    PROGRESS: "진행중",
    DONE: "완료",
    DELAY: "지연",
};

const SHIPMENT_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
    WAIT: { label: "대기", tone: "muted" },
    PROGRESS: { label: "진행중", tone: "info" },
    CONFIRMED: { label: "확정", tone: "warn" },
    DONE: { label: "완료", tone: "good" },
};

/** 납품 상태 표시명 (정의되지 않은 값은 서버 값 그대로 표시) */
const DELIVERY_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
    CONFIRMED: { label: "확정", tone: "good" },
};

const fmt = (n: number | null | undefined) =>
    (n ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 });

const EMPTY_KPI: SalesOrderOverviewKpiResponse = {
    totalCount: 0,
    openCount: 0,
    receivedThisMonthCount: 0,
    pendingDeliveryCount: 0,
    deliveredThisMonthCount: 0,
};

/* ══════════════════════════════════════════
   KPI 카드 (인피 수주현황 StatCard 와 같은 구조)
   의미색은 alert(주의) / done(완료) 에만, 나머지는 중립
══════════════════════════════════════════ */
type KpiTone = "default" | "alert" | "done";
type KpiIcon = typeof ClipboardDocumentListIcon;

function StatCard({
    Icon,
    tone = "default",
    label,
    value,
    unit,
    sub,
}: {
    Icon: KpiIcon;
    tone?: KpiTone;
    label: string;
    value: string;
    unit: string;
    sub: string;
}) {
    return (
        <div className={`sos-kpi sos-kpi--${tone}`}>
            <div className="sos-kpi__top">
                <span className="sos-kpi__icon" aria-hidden>
                    <Icon />
                </span>
                <span className="sos-kpi__label">{label}</span>
            </div>
            <div className="sos-kpi__value">
                {value}
                <small>{unit}</small>
            </div>
            <div className="sos-kpi__sub">{sub}</div>
        </div>
    );
}

/** 테이블 셀용 진행바 (완료/예정) */
function QtyBar({ done, plan, unit }: { done: number | null | undefined; plan: number | null | undefined; unit?: string | null }) {
    const planValue = plan ?? 0;
    const doneValue = done ?? 0;
    const pct = planValue <= 0 ? 0 : Math.min(100, Math.round((doneValue / planValue) * 100));
    return (
        <div className="sos-bar">
            <div
                className="sos-bar__track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
            >
                <div className={`sos-bar__fill${pct >= 100 ? " isFull" : ""}`} style={{ width: `${pct}%` }} />
            </div>
            <span className="sos-bar__text">
                {fmt(doneValue)}/{fmt(planValue)}
                {unit ? <span className="sos-bar__unit">{unit}</span> : null}
            </span>
        </div>
    );
}

// ── 페이지 ────────────────────────────────────────────────────────────────────

export function SeedOrderStatusPage() {
    const [searchParams, setSearchParams] = useSearchParams();

    // 오버뷰 데이터
    const [kpi, setKpi] = useState<SalesOrderOverviewKpiResponse>(EMPTY_KPI);
    const [byStage, setByStage] = useState<SalesOrderOverviewStageCountResponse[]>([]);
    const [orders, setOrders] = useState<SalesOrderOverviewLineResponse[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    // 옵션
    const [businessPartnerOptions, setBusinessPartnerOptions] = useState<BusinessPartnerOptionResponse[]>([]);
    const [itemOptions, setItemOptions] = useState<ItemOptionResponse[]>([]);

    // 그룹별 생산 진행률
    const [groupData, setGroupData] = useState<SalesOrderStatusGroupResponse[]>([]);
    const [isGroupLoading, setIsGroupLoading] = useState(false);
    const [isGroupError, setIsGroupError] = useState(false);
    const [groupTab, setGroupTab] = useState<GroupTab>("item");

    // 행 클릭 상세 모달
    const [selectedOrder, setSelectedOrder] = useState<SalesOrderOverviewLineResponse | null>(null);

    const [isReady, setIsReady] = useState(false);

    const { sorting, handleSortingChange } = useTableSorting();

    // 새로고침 감지 및 초기화 처리
    useEffect(() => {
        const handleBeforeUnload = () => {
            sessionStorage.setItem("is_browser_reload", "true");
        };
        window.addEventListener("beforeunload", handleBeforeUnload);

        const isReload = sessionStorage.getItem("is_browser_reload") === "true";
        if (isReload) {
            sessionStorage.removeItem("is_browser_reload");
            if (searchParams.toString()) {
                setSearchParams({}, { replace: true });
            }
        }
        setIsReady(true);

        return () => {
            window.removeEventListener("beforeunload", handleBeforeUnload);
        };
    }, []);

    // URL에서 현재 검색조건 추출
    const currentPage = Number(searchParams.get("page") || "0");
    const queryOrderCode = searchParams.get("orderCode") || "";
    const queryBpCode = searchParams.get("bpCode") || "";
    const queryItemCode = searchParams.get("itemCode") || "";
    const queryStage = (searchParams.get("stage") || "") as StageKey;

    // 검색 입력용 Ref
    const orderCodeRef = useRef<HTMLInputElement>(null);
    const bpCodeRef = useRef<HTMLSelectElement>(null);
    const itemCodeRef = useRef<HTMLSelectElement>(null);

    // 거래처 / 품목 옵션 API 호출
    const fetchOptions = useCallback(async () => {
        try {
            const [bpRes, itemRes] = await Promise.all([
                BusinessPartnerApi.getOptions(BP_DIVISION.FOOD),
                ItemApi.getOptions({ productType: 0, category: [2] }),
            ]);
            setBusinessPartnerOptions(bpRes.data ?? []);
            setItemOptions(itemRes.data ?? []);
        } catch (error) {
            console.error("옵션 목록 조회 실패:", error);
        }
    }, []);

    useEffect(() => {
        fetchOptions();
    }, [fetchOptions]);

    // 검색 필드 정의
    const searchFields: SearchField[] = useMemo(() => [
        {
            type: "input",
            label: "수주코드",
            ref: orderCodeRef,
            name: "orderCode",
            value: queryOrderCode,
        },
        {
            type: "select",
            label: "거래처명",
            ref: bpCodeRef as any,
            value: queryBpCode,
            options: [
                { label: "전체", value: "" },
                ...businessPartnerOptions.map((opt) => ({
                    label: `${opt.bpNm} (${opt.bpCode ?? "-"})`,
                    value: opt.bpCode,
                })),
            ],
        },
        {
            type: "select",
            label: "품목",
            ref: itemCodeRef as any,
            value: queryItemCode,
            options: [
                { label: "전체", value: "" },
                ...itemOptions.map((opt) => ({
                    label: `${opt.itemNm} (${opt.itemCode ?? "-"})`,
                    value: opt.itemCode,
                })),
            ],
        },
    ], [businessPartnerOptions, itemOptions]);

    // URL 값 → SearchBand 입력 폼 동기화
    useEffect(() => {
        if (orderCodeRef.current) orderCodeRef.current.value = queryOrderCode;
        if (bpCodeRef.current) bpCodeRef.current.value = queryBpCode;
        if (itemCodeRef.current) itemCodeRef.current.value = queryItemCode;
    }, [queryOrderCode, queryBpCode, queryItemCode, businessPartnerOptions, itemOptions]);

    // 수주현황 오버뷰 조회 (KPI + 단계별 집계 + 수주 목록)
    // stage 는 서버에 넘기지 않고 화면에서 거른다 → 단계별 건수가 선택 단계와 무관하게 항상 전체 기준으로 유지됨
    const fetchOverview = useCallback(async () => {
        if (!isReady) return;
        setIsLoading(true);

        try {
            const params: { orderCode?: string; bpCode?: string; itemCode?: string } = {};
            if (queryOrderCode) params.orderCode = queryOrderCode;
            if (queryBpCode) params.bpCode = queryBpCode;
            if (queryItemCode) params.itemCode = queryItemCode;

            const res = await SalesOrderApi.getOverview(params);
            const data = res?.data;
            setKpi(data?.kpi ?? EMPTY_KPI);
            setByStage(data?.byStage ?? []);
            setOrders(data?.orders ?? []);
        } catch (error) {
            console.error("수주현황 오버뷰 조회 실패:", error);
            window.alert("수주현황 데이터를 불러오는 중 오류가 발생했습니다.");
        } finally {
            setIsLoading(false);
        }
    }, [isReady, queryOrderCode, queryBpCode, queryItemCode]);

    // 그룹별 생산 진행률 조회
    const fetchStatusSummary = useCallback(async (currentGroupTab: GroupTab) => {
        if (!isReady) return;
        setIsGroupLoading(true);
        setIsGroupError(false);

        try {
            const params: { groupBy: string; orderCode?: string; bpCode?: string; itemCode?: string } = {
                groupBy: currentGroupTab,
            };
            if (queryOrderCode) params.orderCode = queryOrderCode;
            if (queryBpCode) params.bpCode = queryBpCode;
            if (queryItemCode) params.itemCode = queryItemCode;

            const res = await SalesOrderApi.getStatusSummary(params);
            setGroupData(res?.data ?? []);
        } catch (error) {
            console.error("그룹별 생산 진행률 조회 실패:", error);
            setIsGroupError(true);
            setGroupData([]);
        } finally {
            setIsGroupLoading(false);
        }
    }, [isReady, queryOrderCode, queryBpCode, queryItemCode]);

    useEffect(() => {
        fetchOverview();
    }, [fetchOverview]);

    useEffect(() => {
        fetchStatusSummary(groupTab);
    }, [groupTab, fetchStatusSummary]);

    // 모달 ESC 닫기
    useEffect(() => {
        if (!selectedOrder) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setSelectedOrder(null);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [selectedOrder]);

    // 검색 실행 (선택된 진행단계는 유지)
    const handleSearch = () => {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set("page", "0");

        const orderCode = orderCodeRef.current?.value.trim() || "";
        const bpCode = bpCodeRef.current?.value.trim() || "";
        const itemCode = itemCodeRef.current?.value.trim() || "";

        if (orderCode) nextParams.set("orderCode", orderCode);
        else nextParams.delete("orderCode");

        if (bpCode) nextParams.set("bpCode", bpCode);
        else nextParams.delete("bpCode");

        if (itemCode) nextParams.set("itemCode", itemCode);
        else nextParams.delete("itemCode");

        setSearchParams(nextParams);
    };

    // 검색 초기화 (선택된 진행단계는 유지)
    const handleReset = () => {
        if (orderCodeRef.current) orderCodeRef.current.value = "";
        if (bpCodeRef.current) bpCodeRef.current.value = "";
        if (itemCodeRef.current) itemCodeRef.current.value = "";

        const next: Record<string, string> = { page: "0" };
        if (queryStage) next.stage = queryStage;
        setSearchParams(next, { replace: true });
    };

    // 진행단계 탭 선택 ("" = 전체)
    const handleStageChange = (stage: StageKey) => {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set("page", "0");
        if (stage) nextParams.set("stage", stage);
        else nextParams.delete("stage");
        setSearchParams(nextParams);
    };

    // 상단 단계 박스: 같은 단계를 다시 누르면 전체로 해제
    const handleStageBoxClick = (stage: SalesOrderStage) => {
        handleStageChange(queryStage === stage ? "" : stage);
    };

    // 페이지 변경
    const handlePageChange = (newPage: number) => {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set("page", String(newPage));
        setSearchParams(nextParams);
    };

    // ── KPI ── (오버뷰 API 에 기준일이 없으므로 '이번 달'은 브라우저 현재 월로 표시)
    const thisMonth = new Date().getMonth() + 1;
    const pendingDelivery = kpi.pendingDeliveryCount;

    // ── 진행단계별 건수 (상단 박스 + 목록 탭 공용) ──
    // 수주종료(CLOSED)를 화면에서 판정하므로, 탭 필터 결과와 건수가 항상 맞도록 orders 로 직접 센다.
    // byStage 는 라벨에만 사용 (서버 목록과 집계는 같은 조건이라 건수 자체는 동일)
    const stageCards = useMemo(() => {
        const counts: Record<string, number> = {};
        orders.forEach((o) => {
            const stage = getEffectiveStage(o);
            counts[stage] = (counts[stage] ?? 0) + 1;
        });
        return STAGE_META.map((meta) => {
            const found = byStage.find((s) => s.stage === meta.key);
            return { ...meta, label: found?.label || meta.label, count: counts[meta.key] ?? 0 };
        });
    }, [orders, byStage]);

    // ── 목록: 단계 필터 → 정렬 → 페이징 (오버뷰 API 는 페이징이 없으므로 화면에서 처리) ──
    const filteredOrders = useMemo(
        () => (queryStage ? orders.filter((o) => getEffectiveStage(o) === queryStage) : orders),
        [orders, queryStage],
    );

    const sortedOrders = useMemo(() => {
        const sortState = (sorting as { id: string; desc: boolean }[] | undefined) ?? [];
        if (sortState.length === 0) return filteredOrders;
        const { id, desc } = sortState[0];
        return [...filteredOrders].sort((a, b) => {
            const av = (a as Record<string, any>)[id];
            const bv = (b as Record<string, any>)[id];
            if (av == null && bv == null) return 0;
            if (av == null) return 1;
            if (bv == null) return -1;
            const result =
                typeof av === "number" && typeof bv === "number"
                    ? av - bv
                    : String(av).localeCompare(String(bv), "ko");
            return desc ? -result : result;
        });
    }, [filteredOrders, sorting]);

    const totalElements = sortedOrders.length;
    const totalPages = Math.ceil(totalElements / PAGE_SIZE);
    const pagedOrders = useMemo(
        () => sortedOrders.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE),
        [sortedOrders, currentPage],
    );

    // ── 테이블 컬럼 ──
    const columns: ColumnDef<SalesOrderOverviewLineResponse>[] = useMemo(
        () => [
            {
                accessorKey: "orderCode",
                header: "수주코드",
                cell: ({ getValue }) => <span className="sos-code">{getValue<string>()}</span>,
            },
            {
                accessorKey: "bpNm",
                header: "거래처",
                cell: ({ getValue }) => getValue<string>() || "-",
            },
            {
                accessorKey: "receivedQty",
                header: "원료입고",
                enableSorting: false,
                cell: ({ row }) => (
                    <QtyBar done={row.original.receivedQty} plan={row.original.orderQty} unit={row.original.unit} />
                ),
            },
            {
                accessorKey: "productionProducedQtySum",
                header: "생산진행",
                enableSorting: false,
                cell: ({ row }) => {
                    const o = row.original;
                    if (!o.workOrderStatus && (o.productionLines?.length ?? 0) === 0) {
                        return <span className="sos-muted">작업지시 없음</span>;
                    }
                    return <QtyBar done={o.productionProducedQtySum} plan={o.productionPlanQtySum} />;
                },
            },
            {
                accessorKey: "shipmentOrderCount",
                header: "출고/납품",
                enableSorting: false,
                cell: ({ row }) => {
                    const o = row.original;
                    if (o.deliCode) {
                        return (
                            <div className="sos-inline">
                                <Badge tone="good">납품완료</Badge>
                                <span className="sos-code sos-muted">{o.deliCode}</span>
                            </div>
                        );
                    }
                    if (!o.shipmentOrderCount) {
                        return <span className="sos-muted">출고지시서 없음</span>;
                    }
                    const allDone = o.shipmentDoneCount >= o.shipmentOrderCount && (o.availableQty ?? 0) <= 0;
                    return (
                        <div className="sos-inline">
                            <Badge tone={allDone ? "danger" : "warn"}>{allDone ? "전량완료" : "진행중"}</Badge>
                            <span className="sos-muted">
                                {o.shipmentDoneCount}/{o.shipmentOrderCount}건
                            </span>
                        </div>
                    );
                },
            },
            {
                accessorKey: "stage",
                header: "진행단계",
                enableSorting: false,
                cell: ({ row }) => {
                    const badge = getRowStageBadge(row.original);
                    return <Badge tone={badge.tone}>{badge.label}</Badge>;
                },
            },
            {
                accessorKey: "dueDate",
                header: "납기일",
                cell: ({ getValue }) => <span className="sos-muted">{getValue<string>() || "-"}</span>,
            },
        ],
        [],
    );

    // ── 상세 모달 ──
    const renderModal = () => {
        if (!selectedOrder) return null;
        const o = selectedOrder;
        const stageBadge = getRowStageBadge(o);
        const deliMeta = o.deliStatus ? DELIVERY_STATUS_META[o.deliStatus] : undefined;

        return (
            <div
                className="sos-modal__overlay"
                onClick={(e) => {
                    if (e.target === e.currentTarget) setSelectedOrder(null);
                }}
            >
                <div className="sos-modal" role="dialog" aria-modal="true" aria-labelledby="sos-modal-title">
                    <div className="sos-modal__head">
                        <div>
                            <h2 id="sos-modal-title" className="sos-modal__title">{o.orderCode}</h2>
                            <div className="sos-modal__sub">
                                <span>{o.bpNm || "-"}</span>
                                <span>·</span>
                                <span>계약 {fmt(o.orderQty)}{o.unit ?? ""}</span>
                                <span>·</span>
                                <span>납기 {o.dueDate || "-"}</span>
                                <Badge tone={stageBadge.tone}>{stageBadge.label}</Badge>
                            </div>
                        </div>
                        <button type="button" className="sos-modal__close" onClick={() => setSelectedOrder(null)} aria-label="닫기">
                            &times;
                        </button>
                    </div>

                    <div className="sos-modal__body">
                        {/* 원료입고 */}
                        <section className="sos-modal__section">
                            <h4>원료입고</h4>
                            <div className="sos-modal__receipt">
                                <QtyBar done={o.receivedQty} plan={o.orderQty} unit={o.unit} />
                                <span className="sos-modal__receiptCount">입고 {fmt(o.receiptCount)}건</span>
                            </div>
                        </section>

                        {/* 생산 */}
                        <section className="sos-modal__section">
                            <h4>
                                생산 (작업지시 {o.workOrderStatus ? WORK_ORDER_STATUS_LABEL[o.workOrderStatus] ?? o.workOrderStatus : "없음"})
                            </h4>
                            {(o.productionLines?.length ?? 0) === 0 ? (
                                <div className="sos-modal__empty">작업지시가 아직 등록되지 않았습니다.</div>
                            ) : (
                                <table className="sos-modal__table sos-modal__table--prod">
                                    <thead>
                                        <tr>
                                            <th>산출품목</th>
                                            <th className="sos-num">예정</th>
                                            <th className="sos-num">실제</th>
                                            <th className="sos-num">진행률</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {o.productionLines.map((l) => {
                                            const pct = l.planQty ? Math.round((l.producedQty / l.planQty) * 100) : null;
                                            return (
                                                <tr key={l.itemCode}>
                                                    <td>{l.itemNm || l.itemCode}</td>
                                                    <td className="sos-num">{l.planQty != null ? fmt(l.planQty) : <span className="sos-muted">수율 미확정</span>}</td>
                                                    <td className="sos-num">{fmt(l.producedQty)}</td>
                                                    <td className="sos-num">{pct === null ? <span className="sos-muted">-</span> : `${pct}%`}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </section>

                        {/* 출고 · 납품 */}
                        <section className="sos-modal__section">
                            <h4>출고 · 납품</h4>
                            {(o.shipmentOrders?.length ?? 0) === 0 && !o.deliCode ? (
                                <div className="sos-modal__empty">등록된 출고지시서가 없습니다.</div>
                            ) : (
                                <table className="sos-modal__table sos-modal__table--ship">
                                    <thead>
                                        <tr><th>구분</th><th>문서번호</th><th>출고예정일</th><th>상태</th></tr>
                                    </thead>
                                    <tbody>
                                        {(o.shipmentOrders ?? []).map((s) => {
                                            const meta = SHIPMENT_STATUS_META[s.status];
                                            return (
                                                <tr key={s.shipId}>
                                                    <td>출고</td>
                                                    <td className="sos-code">{s.shipId}</td>
                                                    <td>{s.shipDate || "-"}</td>
                                                    <td>
                                                        <Badge tone={meta?.tone ?? "muted"}>{meta?.label ?? s.status}</Badge>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {o.deliCode && (
                                            <tr>
                                                <td>납품</td>
                                                <td className="sos-code">{o.deliCode}</td>
                                                <td><span className="sos-muted">-</span></td>
                                                <td>
                                                    {o.deliStatus ? (
                                                        <Badge tone={deliMeta?.tone ?? "good"}>{deliMeta?.label ?? o.deliStatus}</Badge>
                                                    ) : (
                                                        "-"
                                                    )}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            )}
                        </section>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <section className="screenStack">
            {/* KPI */}
            <div className="sos-kpis" role="group" aria-label="수주현황 요약">
                <StatCard
                    Icon={ClipboardDocumentListIcon}
                    label="전체 수주"
                    value={fmt(kpi.totalCount)}
                    unit="건"
                    sub="등록된 수주 전체"
                />
                <StatCard
                    Icon={ArrowPathIcon}
                    label="진행 중 수주"
                    value={fmt(kpi.openCount)}
                    unit="건"
                    sub="진행 상태 · 납품 전"
                />
                <StatCard
                    Icon={InboxArrowDownIcon}
                    label={`${thisMonth}월 접수`}
                    value={fmt(kpi.receivedThisMonthCount)}
                    unit="건"
                    sub="이번 달 신규 수주"
                />
                <StatCard
                    Icon={TruckIcon}
                    tone={pendingDelivery > 0 ? "alert" : "default"}
                    label="출고가능(납품 대기)"
                    value={fmt(pendingDelivery)}
                    unit="건"
                    sub={pendingDelivery > 0 ? "출고 완료 · 납품 등록 필요" : "납품 대기 수주 없음"}
                />
                <StatCard
                    Icon={CheckCircleIcon}
                    tone="done"
                    label={`${thisMonth}월 납품완료`}
                    value={fmt(kpi.deliveredThisMonthCount)}
                    unit="건"
                    sub="납품까지 끝난 수주"
                />
            </div>

            {/* 진행 단계별 현황 */}
            <div>
                <div className="sos-sectionLabel">진행 단계별 현황</div>
                <div className="sos-stageRow">
                    {stageCards.map((s) => (
                        <button
                            key={s.key}
                            type="button"
                            className={`sos-stageBox${queryStage === s.key ? " isActive" : ""}`}
                            onClick={() => handleStageBoxClick(s.key)}
                            aria-pressed={queryStage === s.key}
                        >
                            <span className="sos-stageBox__num">{fmt(s.count)}</span>
                            <span className="sos-stageBox__lbl">
                                <span className={`sos-dot ${s.dotClass}`} />
                                {s.label}
                            </span>
                        </button>
                    ))}
                </div>
            </div>

            {/* 그룹별 생산 진행률 (목업 형식: 이름 | 진행바 | 생산/예정 (%) 한 줄, 100% 완료 그룹도 표시) */}
            <Panel title="그룹별 생산 진행률">
                <div className="sos-panelHead">
                    <span className="sos-panelDesc">기준별로 라인을 합산한 생산 진행률입니다. (생산량 / 예정 산출량)</span>
                    <div className="toggleGroup" role="tablist" aria-label="그룹 집계 기준">
                        {GROUP_TABS.map((t) => (
                            <button
                                key={t.key}
                                type="button"
                                role="tab"
                                aria-selected={groupTab === t.key}
                                onClick={() => setGroupTab(t.key)}
                                className={`toggleButton${groupTab === t.key ? " isActive" : ""}`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                </div>

                {isGroupLoading ? (
                    <div className="sos-groupState">
                        <Spinner />
                    </div>
                ) : isGroupError ? (
                    <div className="sos-groupState isError">
                        그룹 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
                    </div>
                ) : groupData.length === 0 ? (
                    <div className="sos-groupState">생산 진행 중인 수주가 없습니다.</div>
                ) : (
                    <div className="sos-groupBody">
                        {groupData.map((item) => {
                            const pct = item.progressRate ?? 0;
                            const safePct = Math.min(Math.max(pct, 0), 100);
                            return (
                                <div key={item.groupKey} className="sos-groupRow">
                                    <div className="sos-groupRow__name" title={`${item.groupLabel} · ${item.lineCount}건 합산`}>
                                        {item.groupLabel}
                                    </div>
                                    <div
                                        className="sos-groupRow__track"
                                        role="progressbar"
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={safePct}
                                        aria-label={`${item.groupLabel} 생산 진행률`}
                                    >
                                        <div
                                            className={`sos-groupRow__fill${pct >= 100 ? " isFull" : ""}`}
                                            style={{ width: `${safePct}%` }}
                                        />
                                    </div>
                                    <div className="sos-groupRow__text">
                                        {fmt(item.totalProducedQty)} / {fmt(item.totalPlanQty)} ({Number(pct.toFixed(2))}%)
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </Panel>

            {/* 수주현황 목록 */}
            {/* 검색 + 진행단계 탭을 툴바 한 줄에 배치 (건수는 하단 페이지네이션에 표시되므로 '총 N건' 생략) */}
            <Panel
                title="수주현황 목록"
                toolbar={
                    <div className="sos-toolbar">
                        <div className="sos-toolbar__search">
                            <SearchBand
                                fields={searchFields}
                                onSearch={handleSearch}
                                onReset={handleReset}
                            />
                        </div>
                        <div className="toggleGroup sos-stageTabs" role="group" aria-label="진행단계 필터">
                            <button
                                type="button"
                                className={`toggleButton${queryStage === "" ? " isActive" : ""}`}
                                aria-pressed={queryStage === ""}
                                onClick={() => handleStageChange("")}
                            >
                                전체
                                <b className="sos-tabCount">{orders.length}</b>
                            </button>
                            {stageCards.map((s) => (
                                <button
                                    key={s.key}
                                    type="button"
                                    className={`toggleButton${queryStage === s.key ? " isActive" : ""}`}
                                    aria-pressed={queryStage === s.key}
                                    onClick={() => handleStageChange(s.key)}
                                >
                                    {s.label}
                                    <b className="sos-tabCount">{s.count}</b>
                                </button>
                            ))}
                        </div>
                    </div>
                }
            >
                <div className="relative min-h-[300px]">
                    {isLoading ? (
                        <div className="absolute inset-0 flex items-center justify-center">
                            <Spinner />
                        </div>
                    ) : (
                        <>
                            <CusTable
                                data={pagedOrders}
                                columns={columns}
                                sorting={sorting}
                                onSortingChange={handleSortingChange}
                                onRowClick={(row) => setSelectedOrder(row)}
                                noDataMessage="조건에 맞는 수주가 없습니다."
                            />
                            <CusPagination
                                page={currentPage}
                                totalPages={totalPages}
                                totalCount={totalElements}
                                onPageChange={handlePageChange}
                            />
                        </>
                    )}
                </div>
            </Panel>

            {renderModal()}
        </section>
    );
}
