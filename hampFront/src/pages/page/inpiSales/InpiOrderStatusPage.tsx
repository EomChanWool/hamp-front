import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
    CalendarDaysIcon,
    ClipboardDocumentListIcon,
    ExclamationTriangleIcon,
    InboxArrowDownIcon,
} from "@heroicons/react/24/outline";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import Spinner from "@/components/common/Spinner";
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from "@/api/sales/BusinessPartner";
import {
    FiberSalesOrderApi,
    type FiberSalesOrderOverviewOrder,
    type FiberSalesOrderOverviewResponse,
} from "@/api/sales/FiberSalesOrder";
import "./InpiSales.css";
import "./InpiOrderStatus.css";
import "@/App.css";

/* ══════════════════════════════════════════
   상수 / 라벨
══════════════════════════════════════════ */

/** 수주 상태 (전체 기간) - 누적 막대 순서 = 서버 byStatus 순서 */
const STATUS_META = [
    { key: "RECEIVED", label: "접수", color: "var(--fos-s1)" },
    { key: "IN_PROGRESS", label: "진행중", color: "var(--fos-s2)" },
    { key: "COMPLETED", label: "완료", color: "var(--fos-s3)" },
    { key: "CANCELLED", label: "취소", color: "var(--fos-s-off)" },
] as const;

/** 진행 중 수주 단계 (작업지시 상태 기준) */
const STAGE_META = [
    { key: "RECEIVED", label: "접수" },
    { key: "WORK_WAITING", label: "작업 대기" },
    { key: "PRODUCING", label: "생산 중" },
    { key: "PENDING_DELIVERY", label: "납품 대기" },
] as const;

/** 납기 구분 */
const DUE_META = [
    { key: "OVERDUE", label: "⚠ 납기 지남" },
    { key: "THIS_WEEK", label: "이번 주" },
    { key: "LATER", label: "그 뒤" },
    { key: "NO_DUE", label: "납기 없음" },
] as const;

const STAGE_LABEL: Record<string, string> = Object.fromEntries(STAGE_META.map((m) => [m.key, m.label]));
const DUE_LABEL: Record<string, string> = Object.fromEntries(DUE_META.map((m) => [m.key, m.label]));

/* ══════════════════════════════════════════
   유틸
══════════════════════════════════════════ */

/** 납기까지 남은 일수 → 표시 문자열 */
function formatDaysToDue(days: number | null | undefined, warn = false): string {
    if (days === null || days === undefined) return "납기 없음";
    if (days < 0) return `${warn ? "⚠ " : ""}${-days}일 지남`;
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

/** 가로 막대 path (roundEnd 이면 오른쪽 끝만 둥글게) */
function barPath(x: number, y: number, w: number, h: number, roundEnd: boolean, radius = 4): string {
    if (w <= 0) return "";
    if (!roundEnd) return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
    const r = Math.min(radius, w, h / 2);
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

/** 긴 라벨 자르기 (SVG 축 라벨용) */
function truncate(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/* ══════════════════════════════════════════
   툴팁 프레임
══════════════════════════════════════════ */

type ShowTip = (e: ReactMouseEvent<SVGElement>, content: ReactNode) => void;
type TipState = { x: number; y: number; content: ReactNode } | null;

function ChartFrame({ children }: { children: (show: ShowTip, hide: () => void) => ReactNode }) {
    const boxRef = useRef<HTMLDivElement>(null);
    const tipRef = useRef<HTMLDivElement>(null);
    const [tip, setTip] = useState<TipState>(null);

    const show = useCallback<ShowTip>((e, content) => {
        const box = boxRef.current;
        if (!box) return;
        const rect = box.getBoundingClientRect();
        const tipWidth = tipRef.current?.offsetWidth ?? 200;
        let x = e.clientX - rect.left + 14;
        if (x + tipWidth > rect.width) x = e.clientX - rect.left - tipWidth - 14;
        setTip({ x: Math.max(0, x), y: e.clientY - rect.top + 14, content });
    }, []);

    const hide = useCallback(() => setTip(null), []);

    return (
        <div ref={boxRef} className="fosChartBox" onMouseLeave={hide}>
            {children(show, hide)}
            {tip && (
                <div ref={tipRef} className="fosTip" role="status" style={{ left: tip.x, top: tip.y }}>
                    {tip.content}
                </div>
            )}
        </div>
    );
}

function TipRow({ left, right, color, strong }: { left: ReactNode; right: ReactNode; color?: string; strong?: boolean }) {
    return (
        <div className="fosTipRow">
            <span>
                {color && <i style={{ background: color }} />}
                {left}
            </span>
            {strong ? <b>{right}</b> : <span>{right}</span>}
        </div>
    );
}

function OrderTipList({ orders, showStage }: { orders: FiberSalesOrderOverviewOrder[]; showStage?: boolean }) {
    if (orders.length === 0) return <div>없음</div>;
    return (
        <>
            {orders.map((o) => (
                <TipRow
                    key={o.orderCode}
                    left={showStage ? `${o.orderCode} · ${STAGE_LABEL[o.stage] ?? o.stage}` : `${o.orderCode} · ${o.bpNm}`}
                    right={formatDaysToDue(o.daysToDue, showStage)}
                />
            ))}
        </>
    );
}

/* ══════════════════════════════════════════
   KPI 카드
══════════════════════════════════════════ */

type KpiTone = "blue" | "amber" | "green";
type KpiIcon = typeof ClipboardDocumentListIcon;

function StatCard({
    Icon,
    tone,
    label,
    value,
    unit,
    sub,
    alert = false,
}: {
    Icon: KpiIcon;
    tone: KpiTone;
    label: string;
    value: string;
    unit: string;
    sub: string;
    alert?: boolean;
}) {
    return (
        <div className={`opKpi opKpi--${tone}${alert ? " fosKpiAlert" : ""}`}>
            <div className="opKpi__main">
                <div className="opKpi__top">
                    <span className="opKpi__icon" aria-hidden>
                        <Icon />
                    </span>
                    <span className="opKpi__label">{label}</span>
                </div>
                <strong className="opKpi__value">
                    {value}
                    <small> {unit}</small>
                </strong>
                <span className="opKpi__sub">{sub}</span>
            </div>
        </div>
    );
}

/* ══════════════════════════════════════════
   차트 1 - 수주 상태 (단일 누적 막대)
══════════════════════════════════════════ */

function StatusStackChart({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const W = 1290, T = 6, BH = 30, GAP = 2, H = T + BH + 40;

    const counts = STATUS_META.map((m) => ({
        ...m,
        count: data.byStatus.find((s) => s.status === m.key)?.count ?? 0,
    }));
    const total = counts.reduce((sum, c) => sum + c.count, 0);

    let x0 = 0;
    const segs = counts
        .filter((c) => c.count > 0)
        .map((c) => {
            const w = (c.count / total) * W;
            const seg = { ...c, x: x0, w };
            x0 += w;
            return seg;
        });

    const ariaLabel = `수주 상태별 건수 - ${counts.map((c) => `${c.label} ${c.count}건`).join(", ")}`;

    const tipFor = (key: string) => (
        <>
            <b>수주 상태</b>
            {counts.map((c) => (
                <TipRow key={c.key} left={c.label} right={`${c.count}건`} color={c.color} strong={c.key === key} />
            ))}
        </>
    );

    return (
        <ChartFrame>
            {(show, hide) => (
                <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
                    {total === 0 ? (
                        <text className="fosTick" x={W / 2} y={T + BH / 2 + 4} textAnchor="middle">
                            조건에 맞는 수주가 없습니다
                        </text>
                    ) : (
                        <>
                            {segs.map((sg, i) => {
                                const last = i === segs.length - 1;
                                const g = last ? 0 : GAP;
                                return (
                                    <g key={sg.key} className="fosMarkGroup">
                                        <path className="fosMark" d={barPath(sg.x, T, Math.max(0, sg.w - g), BH, last)} fill={sg.color} />
                                        <rect
                                            className="fosHit"
                                            x={sg.x}
                                            y={0}
                                            width={sg.w}
                                            height={H}
                                            onMouseMove={(e) => show(e, tipFor(sg.key))}
                                            onMouseLeave={hide}
                                        />
                                    </g>
                                );
                            })}
                            {segs.map((sg) => {
                                if (!(sg.w > 70 || segs.length === 1)) return null;
                                const anchorEnd = sg.x + sg.w > W - 60;
                                return (
                                    <text
                                        key={`lbl-${sg.key}`}
                                        className="fosDLabel"
                                        x={anchorEnd ? sg.x + sg.w : sg.x}
                                        y={T + BH + 24}
                                        textAnchor={anchorEnd ? "end" : "start"}
                                    >
                                        {sg.label} {sg.count}건{" "}
                                        <tspan className="fosTick">{Math.round((sg.count / total) * 100)}%</tspan>
                                    </text>
                                );
                            })}
                        </>
                    )}
                </svg>
            )}
        </ChartFrame>
    );
}

/* ══════════════════════════════════════════
   차트 2·3 - 가로 막대 (단계별 / 납기별 공용)
══════════════════════════════════════════ */

type HBarRow = { key: string; label: string; count: number; color: string; tip: ReactNode };

function HBarChart({ rows, ariaLabel }: { rows: HBarRow[]; ariaLabel: string }) {
    const W = 560, ROW_H = 44, L = 96, R = 56, T = 4, BH = 20;
    const H = T + ROW_H * rows.length + 4;
    const max = Math.max(...rows.map((r) => r.count), 1);
    const pw = W - L - R;

    return (
        <ChartFrame>
            {(show, hide) => (
                <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
                    <line className="fosBaseline" x1={L} x2={L} y1={T} y2={H - 4} />
                    {rows.map((r, i) => {
                        const y = T + ROW_H * i + (ROW_H - BH) / 2;
                        const w = (r.count / max) * pw;
                        return (
                            <g key={r.key} className="fosMarkGroup">
                                <text className="fosCLabel" x={L - 10} y={y + BH / 2 + 4} textAnchor="end">
                                    {r.label}
                                </text>
                                <path className="fosMark" d={barPath(L, y, w, BH, true)} fill={r.color} />
                                <text className="fosDLabel" x={L + w + 8} y={y + BH / 2 + 4}>
                                    {r.count}건
                                </text>
                                <rect
                                    className="fosHit"
                                    x={0}
                                    y={T + ROW_H * i}
                                    width={W}
                                    height={ROW_H}
                                    onMouseMove={(e) => show(e, r.tip)}
                                    onMouseLeave={hide}
                                />
                            </g>
                        );
                    })}
                </svg>
            )}
        </ChartFrame>
    );
}

/* ══════════════════════════════════════════
   차트 4 - 거래처별 진행 중 수주 (정상 | 납기 지남 누적)
══════════════════════════════════════════ */

function PartnerChart({ data }: { data: FiberSalesOrderOverviewResponse }) {
    const W = 1290, ROW_H = 44, L = 120, R = 240, T = 4, BH = 20, GAP = 2;
    const partners = data.byPartner;
    const H = T + ROW_H * Math.max(1, partners.length) + 4;
    const max = Math.max(...partners.map((p) => p.openCount), 1);
    const pw = W - L - R;

    return (
        <ChartFrame>
            {(show, hide) => (
                <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="거래처별 진행 중 수주 건수">
                    <line className="fosBaseline" x1={L} x2={L} y1={T} y2={H - 4} />
                    {partners.length === 0 && (
                        <text className="fosTick" x={W / 2} y={H / 2 + 4} textAnchor="middle">
                            진행 중 수주가 없습니다
                        </text>
                    )}
                    {partners.map((p, i) => {
                        const y = T + ROW_H * i + (ROW_H - BH) / 2;
                        const ok = Math.max(p.openCount - p.overdueCount, 0);
                        const w1 = (ok / max) * pw;
                        const w2 = (p.overdueCount / max) * pw;
                        const g = w1 > 0 && w2 > 0 ? GAP : 0;
                        const os = data.orders.filter((o) => o.bpCode === p.bpCode);
                        const tip = (
                            <>
                                <b>
                                    {p.bpNm} {p.openCount}건
                                </b>
                                <OrderTipList orders={os} showStage />
                            </>
                        );
                        return (
                            <g key={p.bpCode} className="fosMarkGroup">
                                <text className="fosCLabel" x={L - 10} y={y + BH / 2 + 4} textAnchor="end">
                                    <title>{p.bpNm}</title>
                                    {truncate(p.bpNm, 9)}
                                </text>
                                {w1 > 0 && (
                                    <path className="fosMark" d={barPath(L, y, Math.max(0, w1 - g / 2), BH, w2 <= 0)} fill="var(--fos-s1)" />
                                )}
                                {w2 > 0 && (
                                    <path
                                        className="fosMark"
                                        d={barPath(L + w1 + g / 2, y, Math.max(0, w2 - g / 2), BH, true)}
                                        fill="var(--fos-crit)"
                                    />
                                )}
                                <text className="fosDLabel" x={L + w1 + w2 + 8} y={y + BH / 2 + 4}>
                                    {p.openCount}건
                                    {p.overdueCount > 0 && (
                                        <tspan className="fosTick" dx={6}>
                                            ⚠ 납기 지남 {p.overdueCount}건
                                        </tspan>
                                    )}
                                </text>
                                <rect
                                    className="fosHit"
                                    x={0}
                                    y={T + ROW_H * i}
                                    width={W}
                                    height={ROW_H}
                                    onMouseMove={(e) => show(e, tip)}
                                    onMouseLeave={hide}
                                />
                            </g>
                        );
                    })}
                </svg>
            )}
        </ChartFrame>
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

    // 단계별 / 납기별 막대 데이터
    const stageRows: HBarRow[] = useMemo(() => {
        if (!overview) return [];
        return STAGE_META.map((m) => {
            const count = overview.byStage.find((s) => s.stage === m.key)?.count ?? 0;
            const os = overview.orders.filter((o) => o.stage === m.key);
            return {
                key: m.key,
                label: m.label,
                count,
                color: "var(--fos-s1)",
                tip: (
                    <>
                        <b>
                            {m.label} {count}건
                        </b>
                        <OrderTipList orders={os} />
                    </>
                ),
            };
        });
    }, [overview]);

    const dueRows: HBarRow[] = useMemo(() => {
        if (!overview) return [];
        return DUE_META.map((m) => {
            const count = overview.byDue.find((d) => d.due === m.key)?.count ?? 0;
            const os = overview.orders.filter((o) => o.due === m.key);
            return {
                key: m.key,
                label: m.label,
                count,
                color: m.key === "OVERDUE" ? "var(--fos-crit)" : "var(--fos-s1)",
                tip: (
                    <>
                        <b>
                            {DUE_LABEL[m.key]} {count}건
                        </b>
                        <OrderTipList orders={os} />
                    </>
                ),
            };
        });
    }, [overview]);

    const asOf = overview?.asOf;
    const month = monthOf(asOf);
    const overdue = overview?.overdueCount ?? 0;

    return (
        <section className={`screenStack fosPage${isLoading && overview ? " screenStack--loading" : ""}`}>
            <SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />

            {asOf && <p className="fosAsOf">기준: {asOf} 현재 · 금액은 수주실적현황에서 확인</p>}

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
                    <div className="opKpis" role="group" aria-label="수주현황 요약">
                        <StatCard
                            Icon={ClipboardDocumentListIcon}
                            tone="blue"
                            label="진행 중 수주"
                            value={overview.openCount.toLocaleString()}
                            unit="건"
                            sub="취소 아니고 아직 납품 전"
                        />
                        <StatCard
                            Icon={ExclamationTriangleIcon}
                            tone="amber"
                            alert={overdue > 0}
                            label={overdue > 0 ? "⚠ 납기 지남" : "납기 지남"}
                            value={overdue.toLocaleString()}
                            unit="건"
                            sub={overdue > 0 ? "납기가 지났는데 납품 전인 수주" : "납기 지난 수주 없음"}
                        />
                        <StatCard
                            Icon={CalendarDaysIcon}
                            tone="amber"
                            label="7일 안에 납기"
                            value={overview.dueThisWeekCount.toLocaleString()}
                            unit="건"
                            sub={`오늘~${addDaysMmDd(asOf, 6)} 납기`}
                        />
                        <StatCard
                            Icon={InboxArrowDownIcon}
                            tone="green"
                            label={month ? `이번 달 (${month}월)` : "이번 달"}
                            value={overview.receivedThisMonthCount.toLocaleString()}
                            unit="건 접수"
                            sub={`납품완료 ${overview.deliveredThisMonthCount.toLocaleString()}건`}
                        />
                    </div>

                    <Panel title="수주 상태">
                        <div className="fosPanelHead">
                            <span className="fosPanelDesc">수주관리 상태 기준 · 전체 기간</span>
                            <div className="fosLegend" aria-hidden>
                                {STATUS_META.map((m) => (
                                    <span key={m.key}>
                                        <i style={{ background: m.color }} />
                                        {m.label}
                                    </span>
                                ))}
                            </div>
                        </div>
                        <StatusStackChart data={overview} />
                    </Panel>

                    <div className="fosChartGrid">
                        <Panel title="진행 중 수주 · 단계별">
                            <HBarChart rows={stageRows} ariaLabel="진행 단계별 수주 건수" />
                            <p className="fosChartNote">
                                접수 = 작업지시 없음, 작업 대기 = 작업지시만 걸림, 생산 중 = 작업 중, 납품 대기 = 작업 완료(출고·납품 남음).
                                막대에 마우스를 올리면 그 단계의 수주가 나옵니다.
                            </p>
                        </Panel>
                        <Panel title="진행 중 수주 · 납기별">
                            <HBarChart rows={dueRows} ariaLabel="납기별 진행 중 수주 건수" />
                            <p className="fosChartNote">
                                이번 주 = 오늘부터 6일 뒤까지. 막대에 마우스를 올리면 수주와 남은 일수가 나옵니다.
                            </p>
                        </Panel>
                    </div>

                    <Panel title="거래처별 진행 중 수주">
                        <div className="fosPanelHead">
                            <span className="fosPanelDesc">진행 중 수주가 많은 순</span>
                            <div className="fosLegend" aria-hidden>
                                <span>
                                    <i style={{ background: "var(--fos-s1)" }} />
                                    진행 중
                                </span>
                                <span>
                                    <i style={{ background: "var(--fos-crit)" }} />⚠ 납기 지남
                                </span>
                            </div>
                        </div>
                        <PartnerChart data={overview} />
                    </Panel>
                </>
            )}
        </section>
    );
}
