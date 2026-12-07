import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
    CalendarDaysIcon,
    CheckCircleIcon,
    ClipboardDocumentListIcon,
    ExclamationTriangleIcon,
    InboxArrowDownIcon,
} from "@heroicons/react/24/outline";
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

/** 진행 중 수주 단계 (작업지시 상태 기준) */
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

const STAGE_LABEL: Record<string, string> = Object.fromEntries(STAGE_META.map((m) => [m.key, m.label]));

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
   진행 단계 (4칸 세그먼트)
══════════════════════════════════════════ */

// function StageStepper({ data }: { data: FiberSalesOrderOverviewResponse }) {
//     return (
//         <ol className="fosSteps" aria-label="진행 단계별 수주 건수">
//             {STAGE_META.map((m) => {
//                 const count = data.byStage.find((s) => s.stage === m.key)?.count ?? 0;
//                 return (
//                     <li key={m.key} className={`fosStep${count > 0 ? " is-active" : ""}`} title={m.desc}>
//                         <span className="fosStep__label">{m.label}</span>
//                         <span className="fosStep__count">
//                             {count}
//                             <small>건</small>
//                         </span>
//                     </li>
//                 );
//             })}
//         </ol>
//     );
// }

/* ══════════════════════════════════════════
   납기 필터 + 수주 목록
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
                    {visible.map((o) => (
                        <div key={o.orderCode} className="fosOrders__row" role="row">
                            <span className="fosOrders__code" role="cell">
                                {o.orderCode}
                            </span>
                            <span className="fosOrders__name" role="cell" title={o.bpNm}>
                                {o.bpNm}
                            </span>
                            <span className="fosOrders__stage" role="cell">
                                {STAGE_LABEL[o.stage] ?? o.stage}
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
                    ))}
                </div>
            )}
        </>
    );
}

/* ══════════════════════════════════════════
   수주 상태 (얇은 누적 막대 + 리스트)
══════════════════════════════════════════ */

function StatusSummary({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const counts = STATUS_META.map((m) => ({
        ...m,
        count: data.byStatus.find((s) => s.status === m.key)?.count ?? 0,
    }));
    const total = counts.reduce((sum, c) => sum + c.count, 0);

    if (total === 0) return <p className="fosEmpty">조건에 맞는 수주가 없습니다</p>;

    return (
        <>
            <div
                className="fosStatus__bar"
                role="img"
                aria-label={`수주 상태별 건수 - ${counts.map((c) => `${c.label} ${c.count}건`).join(", ")}`}
            >
                {counts
                    .filter((c) => c.count > 0)
                    .map((c) => (
                        <div key={c.key} className="fosStatus__seg" style={{ flexGrow: c.count, background: c.color }} />
                    ))}
            </div>

            <ul className="fosStatus__list">
                {counts.map((c) => (
                    <li key={c.key}>
                        <span className="fosStatus__name">
                            <i style={{ background: c.color }} />
                            {c.label}
                        </span>
                        <span className="fosStatus__num">
                            <b>{c.count}</b>건<em>{Math.round((c.count / total) * 100)}%</em>
                        </span>
                    </li>
                ))}
            </ul>
        </>
    );
}

/* ══════════════════════════════════════════
   거래처별 진행 중 수주
══════════════════════════════════════════ */

function PartnerList({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const partners = data.byPartner;
    const max = Math.max(...partners.map((p) => p.openCount), 1);

    if (partners.length === 0) return <p className="fosEmpty">진행 중 수주가 없습니다</p>;

    return (
        <ul className="fosPartners">
            {partners.map((p) => {
                const ok = Math.max(p.openCount - p.overdueCount, 0);
                return (
                    <li key={p.bpCode}>
                        <div className="fosPartners__top">
                            <span className="fosPartners__name" title={p.bpNm}>
                                {p.bpNm}
                            </span>
                            <span className="fosPartners__num">
                                {p.overdueCount > 0 && <span className="fosBadge fosBadge--crit">납기 지남 {p.overdueCount}</span>}
                                <b>{p.openCount}</b>건
                            </span>
                        </div>
                        <div className="fosBar" aria-hidden>
                            <i style={{ width: `${(ok / max) * 100}%` }} />
                            <i className="is-crit" style={{ width: `${(p.overdueCount / max) * 100}%` }} />
                        </div>
                    </li>
                );
            })}
        </ul>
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
            <SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />

            {asOf && (
                <p className="fosAsOf">
                    <span className="fosAsOf__dot" aria-hidden />
                    기준 {asOf} 현재
                    <span className="fosAsOf__sep" aria-hidden />
                    금액은 수주실적현황에서 확인
                </p>
            )}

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
                            sub="취소 아니고 아직 납품 전"
                        />
                        <StatCard
                            Icon={ExclamationTriangleIcon}
                            tone={overdue > 0 ? "alert" : "default"}
                            label="납기 지남"
                            value={overdue.toLocaleString()}
                            unit="건"
                            sub={overdue > 0 ? "납기가 지났는데 납품 전인 수주" : "납기 지난 수주 없음"}
                        />
                        <StatCard
                            Icon={CalendarDaysIcon}
                            label="7일 안에 납기"
                            value={overview.dueThisWeekCount.toLocaleString()}
                            unit="건"
                            sub={`오늘~${addDaysMmDd(asOf, 6)} 납기`}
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

                    <div className="fosMain">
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

                        <div className="fosSide">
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
                            <Panel title="거래처별 진행 중 수주">
                                <PartnerList data={overview} />
                            </Panel>
                        </div>
                    </div>
                </>
            )}
        </section>
    );
}