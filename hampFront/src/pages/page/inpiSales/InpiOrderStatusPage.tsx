import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
    CalendarDaysIcon,
    CheckCircleIcon,
    ClipboardDocumentListIcon,
    ExclamationTriangleIcon,
    InboxArrowDownIcon,
} from "@heroicons/react/24/outline";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ColumnDef } from "@tanstack/react-table";
import { Panel } from "@components/card/Panel";
import { CusTable } from "@/components/table/CusTable";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import Spinner from "@/components/common/Spinner";
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from "@/api/sales/BusinessPartner";
import { FiberSalesOrderApi, type FiberSalesOrderOverviewResponse } from "@/api/sales/FiberSalesOrder";
import "./InpiSales.css";
import "./FiberDelivery.css"; // fd- 토큰 (수주실적현황과 공용)
import "./InpiDeliveryStatus.css"; // fdb- 레이아웃 공용
import "./InpiOrderPerformance.css"; // fop- 실적 현황 3칸 공용
import "./InpiOrderStatus.css";
import "@/App.css";

/* ══════════════════════════════════════════
   상수 / 타입
══════════════════════════════════════════ */

const PARTNER_ROWS = 5;
const AXIS_TICK = { fill: "var(--text-muted, #64748b)", fontSize: 12 };
const formatPct = (rate?: number | null) => (rate == null ? "—" : `${rate.toFixed(1)}%`);

/** 진행 중 수주 단계 (작업지시 상태 기준) - 순서 = 진행 순서 */
const STAGE_META = [
    { key: "RECEIVED", label: "접수", desc: "작업지시 없음" },
    { key: "WORK_WAITING", label: "작업 대기", desc: "작업지시만 걸림" },
    { key: "PRODUCING", label: "생산 중", desc: "작업 진행 중" },
    { key: "PENDING_DELIVERY", label: "납품 대기", desc: "작업 완료 · 출고/납품 남음" },
] as const;

/** 납기 구분 */
const DUE_META = [
    { key: "OVERDUE", label: "납기 지남" },
    { key: "THIS_WEEK", label: "이번 주" },
    { key: "LATER", label: "그 뒤" },
    { key: "NO_DUE", label: "납기 없음" },
] as const;

type DueKey = (typeof DUE_META)[number]["key"];
type DueFilter = DueKey | "ALL";
type OrderRow = FiberSalesOrderOverviewResponse["orders"][number];
type PartnerRow = FiberSalesOrderOverviewResponse["byPartner"][number];

/* ══════════════════════════════════════════
   유틸
══════════════════════════════════════════ */

/** 납기까지 남은 일수 → 표시 문자열 */
function formatDaysToDue(days: number | null | undefined): string {
    if (days === null || days === undefined) return "납기 없음";
    if (days < 0) return `${-days}일 지남`;
    if (days === 0) return "오늘";
    return `D-${days}`;
}

/** 'yyyy-MM-dd' 에 n일 더한 날짜를 'MM/DD' 로 */
function addDaysMmDd(ymd: string | undefined, n: number): string {
    if (!ymd) return "";
    const [y, m, d] = ymd.split("-").map(Number);
    if (!y || !m || !d) return "";
    const date = new Date(y, m - 1, d + n);
    return `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
}

/** 'yyyy-MM-dd' → 월 숫자 */
function monthOf(ymd: string | undefined): number | null {
    if (!ymd) return null;
    const m = Number(ymd.split("-")[1]);
    return Number.isFinite(m) && m > 0 ? m : null;
}

/** 진행 중 건수 큰 순으로 자르고 나머지는 '그 외' 한 줄로 합산 */
const toTopPartners = (partners: PartnerRow[]): PartnerRow[] => {
    const sorted = [...partners].sort((a, b) => b.openCount - a.openCount);
    if (sorted.length <= PARTNER_ROWS) return sorted;

    const rest = sorted.slice(PARTNER_ROWS - 1);
    return [
        ...sorted.slice(0, PARTNER_ROWS - 1),
        {
            ...rest[0],
            bpCode: "ETC",
            bpNm: `그 외 ${rest.length}곳`,
            openCount: rest.reduce((sum, p) => sum + p.openCount, 0),
            overdueCount: rest.reduce((sum, p) => sum + p.overdueCount, 0),
        },
    ];
};

/* ══════════════════════════════════════════
   표 컬럼
══════════════════════════════════════════ */

const PARTNER_COLUMNS: ColumnDef<PartnerRow>[] = [
    { accessorKey: "bpNm", header: "거래처", enableSorting: false },
    { id: "open", header: "진행 중", cell: ({ row }) => `${row.original.openCount}건` },
    {
        id: "overdue",
        header: "납기 지남",
        meta: { width: "110px" },
        cell: ({ row }) =>
            row.original.overdueCount > 0 ? (
                <b className="fosOver">{row.original.overdueCount}건</b>
            ) : (
                <span className="fdDash">-</span>
            ),
    },
];

const ORDER_COLUMNS: ColumnDef<OrderRow>[] = [
    {
        accessorKey: "orderCode",
        header: "수주번호",
        enableSorting: false,
        cell: ({ row }) => <span className="fdCode">{row.original.orderCode}</span>,
    },
    { accessorKey: "bpNm", header: "거래처", enableSorting: false },
    {
        id: "stage",
        header: "단계",
        enableSorting: false,
        cell: ({ row }) => STAGE_META.find((m) => m.key === row.original.stage)?.label ?? row.original.stage,
    },
    {
        id: "due",
        header: "납기",
        meta: { width: "120px" },
        accessorFn: (o) => o.daysToDue ?? Number.MAX_SAFE_INTEGER,
        cell: ({ row: { original: o } }) => (
            <span className={`fosDue fosDue--${o.due === "OVERDUE" ? "over" : o.due === "THIS_WEEK" ? "soon" : "plain"}`}>
                {formatDaysToDue(o.daysToDue)}
            </span>
        ),
    },
];

/* ══════════════════════════════════════════
   KPI 카드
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
        <div className={`fosKpi fosKpi--${tone}`}>
            <div className="fosKpi__top">
                <span className="fosKpi__icon" aria-hidden>
                    <Icon />
                </span>
                <span className="fosKpi__label">{label}</span>
            </div>
            <div className="fosKpi__value">
                {value}
                <small>{unit}</small>
            </div>
            <div className="fosKpi__sub">{sub}</div>
        </div>
    );
}

/* ══════════════════════════════════════════
   단계별 진행 중 수주 차트 (진행 중 + 납기 지남 누적)
══════════════════════════════════════════ */

function StageChart({ orders }: { orders: OrderRow[] }) {
    const rows = STAGE_META.map((m) => {
        const list = orders.filter((o) => o.stage === m.key);
        const over = list.filter((o) => o.due === "OVERDUE").length;
        return { label: m.label, total: list.length, ok: list.length - over, over };
    });

    return (
        <div className="fdChartBox">
            <ResponsiveContainer width="100%" height={220}>
                <BarChart data={rows} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--fd-grid)" />
                    <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--fd-axis)" }} tick={AXIS_TICK} />
                    <YAxis width={40} tickLine={false} axisLine={false} tick={AXIS_TICK} allowDecimals={false} />
                    <Tooltip cursor={{ fill: "var(--fd-cursor)" }} formatter={(v: any, name: any) => [`${v}건`, name]} />
                    <Bar dataKey="ok" name="진행 중" stackId="s" fill="var(--fd-real)" maxBarSize={36} />
                    <Bar dataKey="over" name="납기 지남" stackId="s" fill="var(--fd-over)" maxBarSize={36}>
                        <LabelList
                            position="top"
                            className="fdDataLabel"
                            valueAccessor={(entry: any) => (entry.payload.total > 0 ? `${entry.payload.total}` : "")}
                        />
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}

/* ══════════════════════════════════════════
   진행 중 수주 내역 : 납기 필터 + 표
══════════════════════════════════════════ */

function OrderList({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const [filter, setFilter] = useState<DueFilter>("ALL");

    // 납기 임박 순 (납기 없음은 맨 뒤)
    const sorted = useMemo(() => {
        const key = (v: number | null | undefined) => v ?? Number.MAX_SAFE_INTEGER;
        return [...data.orders].sort((a, b) => key(a.daysToDue) - key(b.daysToDue));
    }, [data.orders]);

    const visible = filter === "ALL" ? sorted : sorted.filter((o) => o.due === filter);

    const chips: { key: DueFilter; label: string; count: number }[] = [
        { key: "ALL", label: "전체", count: data.orders.length },
        ...DUE_META.map((m) => ({
            key: m.key as DueFilter,
            label: m.label,
            count: data.byDue.find((d) => d.due === m.key)?.count ?? 0,
        })),
    ];

    return (
        <>
            <div className="toggleGroup fopToggle" role="group" aria-label="납기 구간">
                {chips.map((c) => (
                    <button
                        key={c.key}
                        type="button"
                        className={`toggleButton${filter === c.key ? " isActive" : ""}`}
                        aria-pressed={filter === c.key}
                        onClick={() => setFilter(c.key)}
                    >
                        {c.label}
                        <span className="toggleCount">{c.count}</span>
                    </button>
                ))}
            </div>
            <div className="fdbTableBox">
                <CusTable data={visible} columns={ORDER_COLUMNS} noDataMessage="해당하는 수주가 없습니다." />
            </div>
        </>
    );
}

/* ══════════════════════════════════════════
   페이지
══════════════════════════════════════════ */

export function InpiOrderStatusPage() {
    const [searchParams, setSearchParams] = useSearchParams();

    const [businessPartnerOptions, setBusinessPartnerOptions] = useState<BusinessPartnerOptionResponse[]>([]);
    const [overview, setOverview] = useState<FiberSalesOrderOverviewResponse | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [isError, setIsError] = useState(false);
    const [isReady, setIsReady] = useState(false);

    // 새로고침 감지 및 검색조건 초기화 (수주현황 기존 페이지와 동일)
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

    // URL 에서 검색조건 추출 (overview API 는 bpCode 하나만 받음)
    const queryBpCode = searchParams.get("bpCode") || "";
    const bpCodeRef = useRef<HTMLSelectElement>(null);

    // 거래처 옵션
    useEffect(() => {
        BusinessPartnerApi.getOptions(BP_DIVISION.FIBER)
            .then((res) => setBusinessPartnerOptions(res.data ?? []))
            .catch((error) => console.error("거래처 옵션 조회 실패:", error));
    }, []);

    const searchFields: SearchField[] = useMemo(
        () => [
            {
                type: "select",
                label: "거래처",
                ref: bpCodeRef as any,
                options: [
                    { label: "전체", value: "" },
                    ...businessPartnerOptions.map((opt) => ({
                        label: `${opt.bpNm} (${opt.bpCode ?? "-"})`,
                        value: opt.bpCode,
                    })),
                ],
            },
        ],
        [businessPartnerOptions],
    );

    // URL 값 → 입력 폼 동기화
    useEffect(() => {
        if (bpCodeRef.current) bpCodeRef.current.value = queryBpCode;
    }, [queryBpCode, businessPartnerOptions]);

    // 도표 집계 조회 - 호출 1번으로 화면 전체를 그림
    useEffect(() => {
        if (!isReady) return;
        let cancelled = false;

        const fetchOverview = async () => {
            setIsLoading(true);
            setIsError(false);
            try {
                const res = await FiberSalesOrderApi.getStatusOverview(queryBpCode ? { bpCode: queryBpCode } : undefined);
                if (cancelled) return;
                setOverview(res?.data ?? null);
            } catch (error) {
                if (cancelled) return;
                console.error("수주현황 도표 집계 조회 실패:", error);
                setIsError(true);
                setOverview(null);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };

        fetchOverview();
        return () => {
            cancelled = true;
        };
    }, [isReady, queryBpCode]);

    const handleSearch = () => {
        const nextParams = new URLSearchParams(searchParams);
        const bpCode = bpCodeRef.current?.value.trim() || "";
        if (bpCode) nextParams.set("bpCode", bpCode);
        else nextParams.delete("bpCode");
        setSearchParams(nextParams);
    };

    const handleReset = () => {
        if (bpCodeRef.current) bpCodeRef.current.value = "";
        setSearchParams({}, { replace: true });
    };

    const asOf = overview?.asOf;
    const month = monthOf(asOf);
    const overdue = overview?.overdueCount ?? 0;

    // 실적 현황 3칸
    const stats = (() => {
        if (!overview) return [];
        const open = overview.openCount;
        const started = overview.orders.filter((o) => o.stage !== "RECEIVED").length;
        const statusCount = (key: string) => overview.byStatus.find((s) => s.status === key)?.count ?? 0;
        const completed = statusCount("COMPLETED");
        const cancelled = statusCount("CANCELLED");
        const validTotal = overview.byStatus.reduce((sum, s) => sum + s.count, 0) - cancelled;

        return [
            {
                label: "납기 이내 비율",
                rate: open > 0 ? ((open - overview.overdueCount) / open) * 100 : null,
                desc: open > 0 ? `진행 중 ${open}건 중 납기 지남 ${overview.overdueCount}건` : "대상 없음",
            },
            {
                label: "작업 착수율",
                rate: overview.orders.length > 0 ? (started / overview.orders.length) * 100 : null,
                desc: overview.orders.length > 0 ? `진행 중 ${overview.orders.length}건 중 작업지시 ${started}건` : "대상 없음",
            },
            {
                label: "완료율 (전체 기간)",
                rate: validTotal > 0 ? (completed / validTotal) * 100 : null,
                desc: validTotal > 0 ? `취소 제외 ${validTotal}건 중 완료 ${completed}건` : "대상 없음",
            },
        ];
    })();

    return (
        <section className={`screenStack fosPage fdScope${isLoading && overview ? " screenStack--loading" : ""}`}>
            <div className="fosPage__header">
                <SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />

                {asOf && (
                    <p className="fosAsOf">
                        <span className="fosAsOf__dot" aria-hidden />
                        기준 {asOf} 현재
                        <span className="fosAsOf__sep" aria-hidden />
                        금액은 수주실적현황에서 확인
                    </p>
                )}
            </div>

            {!overview ? (
                <Panel title="수주현황">
                    <div className="groupStateBox">
                        {isLoading ? (
                            <Spinner />
                        ) : isError ? (
                            <span className="groupStateError">수주현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</span>
                        ) : (
                            <span>조회된 데이터가 없습니다.</span>
                        )}
                    </div>
                </Panel>
            ) : (
                <>
                    <div className="fosKpis" role="group" aria-label="수주현황 요약">
                        <StatCard
                            Icon={ClipboardDocumentListIcon}
                            label="진행 중 수주"
                            value={overview.openCount.toLocaleString()}
                            unit="건"
                            sub="취소 · 납품완료 제외"
                        />
                        <StatCard
                            Icon={ExclamationTriangleIcon}
                            tone={overdue > 0 ? "alert" : "default"}
                            label="납기 지남"
                            value={overdue.toLocaleString()}
                            unit="건"
                            sub={overdue > 0 ? "납기 초과 · 납품 전" : "납기 지난 수주 없음"}
                        />
                        <StatCard
                            Icon={CalendarDaysIcon}
                            label="7일 안에 납기"
                            value={overview.dueThisWeekCount.toLocaleString()}
                            unit="건"
                            sub={`오늘 ~ ${addDaysMmDd(asOf, 6)}`}
                        />
                        <StatCard
                            Icon={InboxArrowDownIcon}
                            label={month ? `${month}월 접수` : "이번 달 접수"}
                            value={overview.receivedThisMonthCount.toLocaleString()}
                            unit="건"
                            sub="이번 달 신규 수주"
                        />
                        <StatCard
                            Icon={CheckCircleIcon}
                            tone="done"
                            label={month ? `${month}월 납품완료` : "이번 달 납품완료"}
                            value={overview.deliveredThisMonthCount.toLocaleString()}
                            unit="건"
                            sub="납품까지 끝난 수주"
                        />
                    </div>

                    <Panel title="수주 현황">
                        <dl className="fopStats">
                            {stats.map((s) => (
                                <div key={s.label} className="fopStat">
                                    <dt>{s.label}</dt>
                                    <dd className="fopStat__value">{formatPct(s.rate)}</dd>
                                    <dd className="fopStat__desc">{s.desc}</dd>
                                    <dd className="fopStat__track" aria-hidden>
                                        <i style={{ width: `${Math.min(100, Math.max(0, s.rate ?? 0))}%` }} />
                                    </dd>
                                </div>
                            ))}
                        </dl>
                        <div className="fdbGrid">
                            <div>
                                <h4 className="fdbTitle">
                                    단계별 진행 중 수주 <small>진한 색 진행 중, 빨간색 납기 지남, 숫자는 합계</small>
                                </h4>
                                <StageChart orders={overview.orders} />
                            </div>
                            <div>
                                <h4 className="fdbTitle">
                                    거래처별 진행 중 수주 <small>진행 중 건수 큰 순</small>
                                </h4>
                                <div className="fdbTableBox">
                                    <CusTable
                                        data={toTopPartners(overview.byPartner)}
                                        columns={PARTNER_COLUMNS}
                                        noDataMessage="진행 중 수주가 없습니다."
                                    />
                                </div>
                            </div>
                        </div>
                    </Panel>

                    <Panel title="진행 중 수주 내역">
                        <OrderList data={overview} />
                    </Panel>
                </>
            )}
        </section>
    );
}