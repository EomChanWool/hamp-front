import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
    CalendarDaysIcon,
    CheckCircleIcon,
    ClipboardDocumentListIcon,
    ExclamationTriangleIcon,
    InboxArrowDownIcon,
} from "@heroicons/react/24/outline";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import Spinner from "@/components/common/Spinner";
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from "@/api/sales/BusinessPartner";
import { FiberSalesOrderApi, type FiberSalesOrderOverviewResponse } from "@/api/sales/FiberSalesOrder";
import "./InpiSales.css";
import "./InpiOrderStatus.css";
import "@/App.css";

/* ══════════════════════════════════════════
   상수 / 라벨
══════════════════════════════════════════ */

/** 수주 상태 (전체 기간) - 순서 = 서버 byStatus 순서 */
const STATUS_META = [
    { key: "RECEIVED", label: "접수", color: "var(--fos-s1)" },
    { key: "IN_PROGRESS", label: "진행중", color: "var(--fos-s2)" },
    { key: "COMPLETED", label: "완료", color: "var(--fos-s3)" },
    { key: "CANCELLED", label: "취소", color: "var(--fos-s-off)" },
] as const;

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
   ① 진행 단계 : 단계별 건수 한 줄 (접수 → 납품 대기)
══════════════════════════════════════════ */

function StageStrip({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const rows = STAGE_META.map((m) => {
        const list = data.orders.filter((o) => o.stage === m.key);
        return {
            ...m,
            count: list.length,
            overdue: list.filter((o) => o.due === "OVERDUE").length,
        };
    });
    const max = Math.max(...rows.map((r) => r.count), 1);

    return (
        <ol className="fosStages" aria-label="단계별 진행 중 수주">
            {rows.map((r) => (
                <li key={r.key} className="fosStages__item" title={r.desc}>
                    <span className="fosStages__label">{r.label}</span>
                    <span className="fosStages__count">
                        <b>{r.count}</b>
                        <small>건</small>
                    </span>
                    <div className="fosBar" aria-hidden>
                        {r.count - r.overdue > 0 && <i style={{ width: `${((r.count - r.overdue) / max) * 100}%` }} />}
                        {r.overdue > 0 && <i className="is-crit" style={{ width: `${(r.overdue / max) * 100}%` }} />}
                    </div>
                    <span className={`fosStages__late${r.overdue > 0 ? " is-crit" : ""}`}>
                        {r.overdue > 0 ? `납기 지남 ${r.overdue}` : ""}
                    </span>
                </li>
            ))}
        </ol>
    );
}

/* ══════════════════════════════════════════
   ② 진행 중 수주 : 납기 필터 + 목록
══════════════════════════════════════════ */

function OrderBoard({ data }: { data: FiberSalesOrderOverviewResponse }) {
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
            <div className="fosFilter">
                <div className="toggleGroup toggleGroup--sm" role="group" aria-label="납기 구간">
                    {chips.map((c) => (
                        <button
                            key={c.key}
                            type="button"
                            className={`toggleButton${filter === c.key ? " isActive" : ""}${
                                c.key === "OVERDUE" && c.count > 0 ? " is-crit" : ""
                            }`}
                            aria-pressed={filter === c.key}
                            onClick={() => setFilter(c.key)}
                        >
                            {c.label}
                            <span className="toggleCount">{c.count}</span>
                        </button>
                    ))}
                </div>
            </div>

            {visible.length === 0 ? (
                <p className="fosEmpty">해당하는 수주가 없습니다</p>
            ) : (
                <div className="fosOrders" role="table" aria-label="진행 중 수주 목록">
                    <div className="fosOrders__row fosOrders__row--head" role="row">
                        <span role="columnheader">수주번호</span>
                        <span role="columnheader">거래처</span>
                        <span role="columnheader">단계</span>
                        <span role="columnheader" className="num">
                            납기
                        </span>
                    </div>
                    {visible.map((o) => {
                        const stageIdx = STAGE_META.findIndex((m) => m.key === o.stage);
                        const stage = STAGE_META[stageIdx];
                        return (
                            <div key={o.orderCode} className="fosOrders__row" role="row">
                                <span className="fosOrders__code" role="cell">
                                    {o.orderCode}
                                </span>
                                <span className="fosOrders__name" role="cell" title={o.bpNm}>
                                    {o.bpNm}
                                </span>
                                {/* 4칸 중 몇 칸까지 왔는지 + 단계 이름 */}
                                <span
                                    className={`fosStage${o.due === "OVERDUE" ? " fosStage--crit" : ""}`}
                                    role="cell"
                                    title={stage ? `${stage.label} · ${stage.desc}` : o.stage}
                                >
                                    <span className="fosStage__seg" aria-hidden>
                                        {STAGE_META.map((m, i) => (
                                            <i key={m.key} className={i <= stageIdx ? "is-on" : undefined} />
                                        ))}
                                    </span>
                                    <span className="fosStage__text">{stage?.label ?? o.stage}</span>
                                </span>
                                <span className="num" role="cell">
                                    <span
                                        className={`fosBadge ${
                                            o.due === "OVERDUE"
                                                ? "fosBadge--crit"
                                                : o.due === "THIS_WEEK"
                                                  ? "fosBadge--warn"
                                                  : "fosBadge--muted"
                                        }`}
                                    >
                                        {formatDaysToDue(o.daysToDue)}
                                    </span>
                                </span>
                            </div>
                        );
                    })}
                </div>
            )}
        </>
    );
}

/* ══════════════════════════════════════════
   ③ 거래처별 진행 중 수주 : 한 줄 막대 (정상 + 납기 지남)
══════════════════════════════════════════ */

function PartnerList({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const partners = useMemo(() => [...data.byPartner].sort((a, b) => b.openCount - a.openCount), [data.byPartner]);
    const max = Math.max(...partners.map((p) => p.openCount), 1);

    if (partners.length === 0) return <p className="fosEmpty">진행 중 수주가 없습니다</p>;

    return (
        <ul className="fosPartners">
            {partners.map((p) => {
                const ok = Math.max(p.openCount - p.overdueCount, 0);
                return (
                    <li key={p.bpCode}>
                        <span className="fosPartners__name" title={p.bpNm}>
                            {p.bpNm}
                        </span>
                        <div
                            className="fosBar"
                            role="img"
                            aria-label={`${p.bpNm} 진행 중 ${p.openCount}건 중 납기 지남 ${p.overdueCount}건`}
                        >
                            {ok > 0 && <i style={{ width: `${(ok / max) * 100}%` }} />}
                            {p.overdueCount > 0 && (
                                <i className="is-crit" style={{ width: `${(p.overdueCount / max) * 100}%` }} />
                            )}
                        </div>
                        <span className="fosPartners__num">
                            <b>{p.openCount}</b>
                            {p.overdueCount > 0 && <em>지남 {p.overdueCount}</em>}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}

/* ══════════════════════════════════════════
   ④ 수주 상태 (전체 기간) : 도넛 차트 + 리스트
══════════════════════════════════════════ */

function StatusTooltip({
    active,
    payload,
    total,
}: {
    active?: boolean;
    payload?: { payload: { label: string; count: number } }[];
    total: number;
}) {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div className="fosTip">
            <b>{d.label}</b>
            <span>
                {d.count}건 · {Math.round((d.count / total) * 100)}%
            </span>
        </div>
    );
}

function StatusSummary({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const counts = STATUS_META.map((m) => ({
        ...m,
        count: data.byStatus.find((s) => s.status === m.key)?.count ?? 0,
    }));
    const total = counts.reduce((sum, c) => sum + c.count, 0);

    if (total === 0) return <p className="fosEmpty">조건에 맞는 수주가 없습니다</p>;

    const chartData = counts.filter((c) => c.count > 0);

    return (
        <div className="fosStatus">
            <div
                className="fosDonut"
                role="img"
                aria-label={`수주 상태별 건수 - ${counts.map((c) => `${c.label} ${c.count}건`).join(", ")}`}
            >
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie
                            data={chartData}
                            dataKey="count"
                            nameKey="label"
                            innerRadius="74%"
                            outerRadius="100%"
                            startAngle={90}
                            endAngle={-270}
                            paddingAngle={chartData.length > 1 ? 3 : 0}
                            cornerRadius={8}
                            stroke="none"
                            isAnimationActive={false}
                        >
                            {chartData.map((c) => (
                                <Cell key={c.key} fill={c.color} />
                            ))}
                        </Pie>
                        <Tooltip content={<StatusTooltip total={total} />} wrapperStyle={{ zIndex: 10 }} />
                    </PieChart>
                </ResponsiveContainer>
                <div className="fosDonut__center">
                    <b>{total}</b>
                    <span>전체</span>
                </div>
            </div>

            <ul className="fosStatus__list">
                {counts.map((c) => (
                    <li key={c.key}>
                        <span className="fosStatus__name">
                            <i style={{ background: c.color }} />
                            {c.label}
                        </span>
                        <span className="fosStatus__num">
                            <b>{c.count}</b>
                        </span>
                    </li>
                ))}
            </ul>
        </div>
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

    return (
        <section className={`screenStack fosPage${isLoading && overview ? " screenStack--loading" : ""}`}>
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

                    {/* ① 진행 단계: 접수 → 납품 대기, 어디에 몇 건 쌓였는지 한 줄로 */}
                    <Panel title="진행 단계">
                        <StageStrip data={overview} />
                    </Panel>

                    <div className="fosMain">
                        {/* 좌: ② 진행 중 수주 (높이는 우측 fosSide 에 맞춤, 넘치면 내부 스크롤) */}
                        <div className="fosOrdersCol">
                            <Panel
                                title={
                                    <div className="fosTitleRow">
                                        <span>진행 중 수주</span>
                                        <span className="fosTitleNote">납기 임박 순</span>
                                    </div>
                                }
                            >
                                <OrderBoard data={overview} />
                            </Panel>
                        </div>

                        {/* 우: ③ 거래처별 → ④ 수주 상태 */}
                        <div className="fosSide">
                            <Panel title="거래처별 진행 중 수주">
                                <PartnerList data={overview} />
                            </Panel>

                            <Panel
                                title={
                                    <div className="fosTitleRow">
                                        <span>수주 상태</span>
                                        <span className="fosTitleNote">전체 기간</span>
                                    </div>
                                }
                            >
                                <StatusSummary data={overview} />
                            </Panel>
                        </div>
                    </div>
                </>
            )}
        </section>
    );
}