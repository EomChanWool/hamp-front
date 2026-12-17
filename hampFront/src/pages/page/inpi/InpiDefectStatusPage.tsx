import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArchiveBoxIcon,
  ArrowPathIcon,
  ClipboardDocumentListIcon,
  ExclamationTriangleIcon,
  ScaleIcon,
} from "@heroicons/react/24/outline";
import Spinner from "@/components/common/Spinner";
import {
  FiberDefectStatusApi,
  type FiberDefectStatusMonth,
  type FiberDefectStatusPeriod,
  type FiberDefectStatusResponse,
  type FiberDefectStatusToday,
  type FiberDefectStatusTrend,
} from "@/api/inpi/FiberDefectStatus";
import { getErrorMessage } from "@/utils/fiberWorkOrder";
import "@/pages/page/ioInpi/ioInpi.css";
import "@/pages/page/inpi/Inpi.css";
import "@/pages/page/inpi/InpiDefect.css"; // KPI 카드 · 코드 글씨 · 오류 안내 (불량관리와 같은 모양)
import "@/pages/page/inpi/InpiDefectStatus.css";
import { SelectBox } from "@/components/common/SelectBox";

// ── 상수 ─────────────────────────────────────────────────────────────────────

/** 추이 연도 셀렉트에 보여줄 연도 수 (올해부터 거꾸로) */
const TREND_YEAR_COUNT = 5;
/** 기준일을 키보드로 입력하는 도중의 값(0002-12-16 등)을 거르는 하한 */
const MIN_BASE_DATE = "2000-01-01";

type PeriodKey = "week" | "month" | "year";
type Metric = "count" | "qty";

const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: "week", label: "이번 주" },
  { value: "month", label: "이번 달" },
  { value: "year", label: "올해" },
];

const METRICS: { value: Metric; label: string; unit: string }[] = [
  { value: "count", label: "건수", unit: "건" },
  { value: "qty", label: "중량(kg)", unit: "kg" },
];

// ── 유틸 ─────────────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");
const round2 = (n: number) => Math.round(n * 100) / 100;

const fmtNum = (v: number | null | undefined) =>
  Number(v ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const fmtKg = (v: number | null | undefined) => `${fmtNum(v)} kg`;

const toDateStr = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const fmtTime = (v: string | null | undefined) => {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** 받침에 따라 이/가를 고른다. 한글로 끝나지 않으면 "이(가)" */
const subjectParticle = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (!(code >= 0 && code <= 11171)) return "이(가)";
  return code % 28 > 0 ? "이" : "가";
};

// ── 조회 훅 ──────────────────────────────────────────────────────────────────

/** 현황판 조회. 조건이 바뀌어 다시 부르는 동안에는 직전 응답을 그대로 보여준다 */
function useDefectStatus(date: string | null, year: number | null, refreshKey: number) {
  const [data, setData] = useState<FiberDefectStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError(null);
    FiberDefectStatusApi.getStatus({ date: date ?? undefined, year: year ?? undefined })
      .then((res) => {
        if (ignore) return;
        if (!res.data) throw new Error("불량현황 응답이 비어 있습니다.");
        setData(res.data);
      })
      .catch((err) => {
        if (ignore) return;
        console.error("인피 불량현황 조회 실패:", err);
        setData(null); // 바뀐 조건과 맞지 않는 이전 수치를 남기지 않는다
        setError(getErrorMessage(err, "불량현황을 불러오지 못했습니다."));
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [date, year, refreshKey]);

  return { data, loading, error };
}

// ── 작은 표시 컴포넌트 ────────────────────────────────────────────────────────

function ToggleTabs<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="toggleGroup fdst-tabs" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`toggleButton${value === o.value ? " isActive" : ""}`}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function StatCard({
  Icon,
  alert = false,
  label,
  value,
  unit,
  sub,
}: {
  Icon: typeof ClipboardDocumentListIcon;
  alert?: boolean;
  label: string;
  value: string;
  unit?: string;
  sub: ReactNode;
}) {
  return (
    <div className={`fdef-kpi${alert ? " is-alert" : ""}`}>
      <div className="fdef-kpi__top">
        <span className="fdef-kpi__icon" aria-hidden="true">
          <Icon />
        </span>
        <span className="fdef-kpi__label">{label}</span>
      </div>
      <div className="fdef-kpi__value">
        <span title={value}>{value}</span>
        {unit && <small>{unit}</small>}
      </div>
      <div className="fdef-kpi__sub">{sub}</div>
    </div>
  );
}

/** 전날 대비 증감. 불량이므로 늘면 빨강, 줄면 초록 */
function DayDelta({ cur, prev, unit, prevLabel }: { cur: number; prev: number; unit: string; prevLabel: string }) {
  const diff = round2(cur - prev);
  if (diff === 0) return <>{prevLabel}와 같음</>;
  return (
    <span className={`fdst-delta ${diff > 0 ? "is-up" : "is-down"}`}>
      {prevLabel}보다 {diff > 0 ? "▲" : "▼"} {fmtNum(Math.abs(diff))}
      {unit}
    </span>
  );
}

// ── 유형별 불량 ───────────────────────────────────────────────────────────────

function TypePanel({ data }: { data: FiberDefectStatusResponse }) {
  const titleId = useId();
  const [periodKey, setPeriodKey] = useState<PeriodKey>("month");

  const period: FiberDefectStatusPeriod = data[periodKey];
  const label = PERIODS.find((p) => p.value === periodKey)?.label;
  const types = period.types ?? [];
  const top = types[0]; // 서버가 중량 많은 순으로 준다
  const max = Number(top?.qty ?? 0);

  return (
    <section className="fdst-panel" aria-labelledby={titleId}>
      <header className="fdst-panel__head">
        <h2 id={titleId}>
          유형별 불량{" "}
          <small>
            {period.from} ~ {period.to}
          </small>
        </h2>
        <ToggleTabs label="기간" options={PERIODS} value={periodKey} onChange={setPeriodKey} />
      </header>

      <p className="fdst-finding">
        {top ? (
          <>
            {label}{" "}
            <b>
              {fmtNum(period.totalCount)}건 · {fmtKg(period.totalQty)}
            </b>
            , 그중 <b>{top.defNm}</b>
            {subjectParticle(top.defNm)} {fmtNum(top.ratio)}%로 가장 많습니다.
          </>
        ) : (
          `${label} 등록된 불량이 없습니다.`
        )}
      </p>

      {top && (
        <ul className="fdst-types">
          {types.map((t) => (
            <li
              key={t.defCode}
              title={`${t.defCode} ${t.defNm} · ${fmtNum(t.count)}건 · ${fmtKg(t.qty)} · ${fmtNum(t.ratio)}%`}
            >
              <div className="fdst-types__name">
                <b>{t.defNm}</b>
                <span>{[t.defCode, t.defType].filter(Boolean).join(" · ")}</span>
              </div>
              <div className="fdst-types__track" aria-hidden="true">
                <i style={{ width: `${max > 0 ? (Number(t.qty) / max) * 100 : 0}%` }} />
              </div>
              <div className="fdst-types__value">
                <b>{fmtKg(t.qty)}</b>
                <span>
                  {fmtNum(t.count)}건 · {fmtNum(t.ratio)}%
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="fdst-foot">막대 길이와 비율은 불량 중량(kg) 기준 · 기간에 없는 불량코드는 나오지 않습니다</p>
    </section>
  );
}

// ── 오늘 등록된 불량 ──────────────────────────────────────────────────────────

function TodayPanel({ today, baseDate, dayLabel }: { today: FiberDefectStatusToday; baseDate: string; dayLabel: string }) {
  const titleId = useId();
  const items = today.items ?? [];

  return (
    <section className="fdst-panel" aria-labelledby={titleId}>
      <header className="fdst-panel__head">
        <h2 id={titleId}>
          {dayLabel} 등록된 불량{" "}
          <small>
            {fmtNum(today.count)}건 · {baseDate}
          </small>
        </h2>
      </header>

      <div className="fdst-tableWrap is-scroll" tabIndex={0} role="region" aria-labelledby={titleId}>
        <table className="fdst-table">
          <thead>
            <tr>
              <th scope="col">시각</th>
              <th scope="col">불량번호 · LOT</th>
              <th scope="col">제품</th>
              <th scope="col">불량</th>
              <th scope="col" className="is-num">
                kg
              </th>
              <th scope="col">비고</th>
              <th scope="col">등록자</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={7} className="fdst-empty">
                  {dayLabel} 등록된 불량이 없습니다.
                </td>
              </tr>
            ) : (
              items.map((r) => (
                <tr key={r.defectId}>
                  <td className="is-time">{fmtTime(r.createdAt)}</td>
                  <td>
                    <span className="fdef-code">{r.defectNo}</span>
                    <span className="fdst-sub">{r.lotCode}</span>
                  </td>
                  <td>{r.productItemNm || r.productItemCode}</td>
                  <td>
                    {r.defNm}
                    <span className="fdst-sub">{r.defCode}</span>
                  </td>
                  <td className="is-num">{fmtNum(r.defectQty)}</td>
                  <td className="is-note">{r.note || "-"}</td>
                  <td>{r.registeredByNm || "-"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ── 월별 추이 ─────────────────────────────────────────────────────────────────

const CHART = { height: 300, left: 52, right: 8, top: 22, bottom: 30, gap: 2 };

/** 눈금 4칸이 1 · 2 · 2.5 · 5 · 10 단위로 떨어지는 간격 (건수에 소수 눈금이 나오지 않게 정수만) */
function getAxisStep(maxValue: number) {
  const raw = Math.max(4, maxValue) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((v) => v >= raw && Number.isInteger(v)) ?? 10 * mag;
}

/** 월별 묶음 막대: 선택 연도(왼쪽) · 전년(오른쪽), 같은 축 하나 */
function TrendChart({
  months,
  year,
  metric,
  unit,
  lastMonth,
}: {
  months: FiberDefectStatusMonth[];
  year: number;
  metric: Metric;
  unit: string;
  /** 집계된 마지막 달. 이후의 달은 비워 둔다 */
  lastMonth: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const bars = months.map((m) => ({
    month: m.month,
    pending: m.month > lastMonth,
    cur: m.month > lastMonth ? 0 : Number(metric === "count" ? m.count : m.qty),
    prev: Number(metric === "count" ? m.prevYearCount : m.prevYearQty),
  }));

  const step = getAxisStep(Math.max(0, ...bars.flatMap((b) => [b.cur, b.prev])));
  const { height, left, right, top, bottom, gap } = CHART;
  const baseY = height - bottom;
  const toY = (v: number) => top + (baseY - top) * (1 - v / (step * 4));
  const band = Math.max(0, width - left - right) / 12;
  const barWidth = Math.max(4, Math.min(22, (band - 14) / 2));
  const centerX = (i: number) => left + band * i + band / 2;

  const barPath = (x: number, v: number) => {
    const y = toY(v);
    const r = Math.min(4, baseY - y, barWidth / 2);
    return `M${x},${baseY} V${y + r} Q${x},${y} ${x + r},${y} H${x + barWidth - r} Q${x + barWidth},${y} ${x + barWidth},${y + r} V${baseY} Z`;
  };

  const peak = bars.reduce((best, b, i) => (b.cur > (bars[best]?.cur ?? 0) ? i : best), -1);
  const tip = active !== null ? bars[active] : undefined;
  const curText = (b: (typeof bars)[number]) => (b.pending ? "집계 전" : `${fmtNum(b.cur)}${unit}`);

  return (
    <div className="fdst-chart" ref={boxRef}>
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label={`${year}년과 ${year - 1}년 월별 불량 막대 그래프`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i} aria-hidden="true">
              <line className="fdst-chart__grid" x1={left} x2={width - right} y1={toY(step * i)} y2={toY(step * i)} />
              <text x={left - 8} y={toY(step * i) + 4} textAnchor="end">
                {fmtNum(step * i)}
              </text>
            </g>
          ))}

          {bars.map((b, i) => (
            <g key={b.month} aria-hidden="true">
              {b.cur > 0 && <path className="fdst-chart__cur" d={barPath(centerX(i) - barWidth - gap / 2, b.cur)} />}
              {b.prev > 0 && <path className="fdst-chart__prev" d={barPath(centerX(i) + gap / 2, b.prev)} />}
              <text x={centerX(i)} y={height - 10} textAnchor="middle">
                {b.month}
                {band >= 30 && "월"}
              </text>
            </g>
          ))}

          {peak >= 0 && (
            <text
              className="fdst-chart__peak"
              x={centerX(peak) - barWidth / 2 - gap / 2}
              y={toY(bars[peak].cur) - 6}
              textAnchor="middle"
              aria-hidden="true"
            >
              {fmtNum(bars[peak].cur)}
            </text>
          )}

          <line className="fdst-chart__base" x1={left} x2={width - right} y1={baseY} y2={baseY} />

          {/* 달마다 막대보다 넓은 투명 영역으로 마우스 · 키보드 포커스를 받는다 */}
          {bars.map((b, i) => (
            <rect
              key={b.month}
              className={`fdst-chart__hit${active === i ? " is-active" : ""}`}
              x={left + band * i}
              y={top}
              width={band}
              height={baseY - top}
              tabIndex={0}
              role="img"
              aria-label={`${b.month}월, ${year}년 ${curText(b)}, ${year - 1}년 ${fmtNum(b.prev)}${unit}`}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            />
          ))}
        </svg>
      )}

      {tip && active !== null && (
        <div
          className="fdst-tip"
          aria-hidden="true"
          style={{
            // 양 끝 달에서 카드 밖으로 나가지 않게 한다
            left: Math.min(Math.max(centerX(active), 80), Math.max(80, width - 80)),
            top: toY(Math.max(tip.cur, tip.prev)),
          }}
        >
          <b>{tip.month}월</b>
          <span className="is-cur">
            {year}년 {curText(tip)}
          </span>
          <span className="is-prev">
            {year - 1}년 {fmtNum(tip.prev)}
            {unit}
          </span>
        </div>
      )}
    </div>
  );
}

function TrendPanel({
  trend,
  baseDate,
  selectedYear,
  yearOptions,
  onYearChange,
}: {
  trend: FiberDefectStatusTrend;
  baseDate: string;
  /** 셀렉트에서 고른 연도 (조회가 끝나기 전에는 trend.year 와 다를 수 있다) */
  selectedYear: number;
  yearOptions: number[];
  onYearChange: (year: number) => void;
}) {
  const titleId = useId();
  const [metric, setMetric] = useState<Metric>("count");
  const unit = METRICS.find((m) => m.value === metric)?.unit ?? "";

  const { year } = trend;
  const months = trend.months ?? [];
  const baseYear = Number(baseDate.slice(0, 4));
  const lastMonth = year < baseYear ? 12 : year > baseYear ? 0 : Number(baseDate.slice(5, 7));

  // 비교는 같은 달 범위끼리 (전년 전체 합계와 비교하면 올해가 항상 적어 보인다)
  const counted = months.filter((m) => m.month <= lastMonth);
  const sum = (key: "count" | "qty" | "prevYearCount" | "prevYearQty") =>
    round2(counted.reduce((acc, m) => acc + Number(m[key]), 0));
  const cur = sum(metric);
  const prev = sum(metric === "count" ? "prevYearCount" : "prevYearQty");
  const pct = prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null;
  const range = lastMonth === 1 ? "1월" : `1~${lastMonth}월`;

  return (
    <section className="fdst-panel" aria-labelledby={titleId}>
      <header className="fdst-panel__head">
        <h2 id={titleId}>월별 불량 추이</h2>
        <div className="fdst-controls">
          <ToggleTabs label="지표" options={METRICS} value={metric} onChange={setMetric} />
          <label className="fdst-control">
            연도
            <SelectBox
                ariaLabel="duseh"
                value={String(selectedYear)}

                options={yearOptions.map((y) => ({
                value: String(y),
                label: `${y}년`,
                }))}
                onChange={(value) => onYearChange(Number(value))}
              />
          </label>
        </div>
      </header>

      <p className="fdst-finding">
        {lastMonth === 0 ? (
          `${year}년은 아직 집계할 달이 없습니다.`
        ) : (
          <>
            {year}년 {range}{" "}
            <b>
              {fmtNum(cur)}
              {unit}
            </b>
            {pct === null ? (
              ", 비교할 전년 기록이 없습니다."
            ) : (
              <>
                , 전년 {range} {fmtNum(prev)}
                {unit} 대비{" "}
                {pct === 0 ? (
                  "변화가 없습니다."
                ) : (
                  <>
                    <b className={`fdst-delta ${pct > 0 ? "is-up" : "is-down"}`}>
                      {pct > 0 ? "▲" : "▼"} {fmtNum(Math.abs(pct))}% {pct > 0 ? "늘었습니다" : "줄었습니다"}
                    </b>
                    .
                  </>
                )}
              </>
            )}
          </>
        )}
      </p>

      <ul className="fdst-legend">
        <li className="is-cur">{year}년</li>
        <li className="is-prev">{year - 1}년</li>
      </ul>

      <TrendChart months={months} year={year} metric={metric} unit={unit} lastMonth={lastMonth} />

      <details className="fdst-details">
        <summary>표로 보기</summary>
        <div className="fdst-tableWrap">
          <table className="fdst-table">
            <thead>
              <tr>
                <th scope="col">월</th>
                <th scope="col" className="is-num">{year}년 건수</th>
                <th scope="col" className="is-num">{year}년 kg</th>
                <th scope="col" className="is-num">{year - 1}년 건수</th>
                <th scope="col" className="is-num">{year - 1}년 kg</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month}>
                  <td>{m.month}월</td>
                  <td className="is-num">{m.month <= lastMonth ? fmtNum(m.count) : "–"}</td>
                  <td className="is-num">{m.month <= lastMonth ? fmtNum(m.qty) : "–"}</td>
                  <td className="is-num">{fmtNum(m.prevYearCount)}</td>
                  <td className="is-num">{fmtNum(m.prevYearQty)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">합계</th>
                {/* 위에 보이는 달만 더한다. 전년은 1~12월 전체 */}
                <td className="is-num">{fmtNum(sum("count"))}</td>
                <td className="is-num">{fmtNum(sum("qty"))}</td>
                <td className="is-num">{fmtNum(trend.prevYearTotalCount)}</td>
                <td className="is-num">{fmtNum(trend.prevYearTotalQty)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </details>
    </section>
  );
}

// ── 페이지 ────────────────────────────────────────────────────────────────────

export function InpiDefectStatusPage() {
  /** 조회 조건. null 이면 서버 기본값 (오늘 / 기준일의 연도) */
  const [date, setDate] = useState<string | null>(null);
  const [year, setYear] = useState<number | null>(null);
  /** 기준일 입력 중인 값. null 이면 조회된 기준일을 보여준다 */
  const [dateDraft, setDateDraft] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const { data, loading, error } = useDefectStatus(date, year, refreshKey);

  const todayStr = toDateStr(new Date());
  const thisYear = Number(todayStr.slice(0, 4));

  const handleDateChange = (value: string) => {
    setDateDraft(value);
    if (value < MIN_BASE_DATE || value > todayStr) return; // 입력 중이거나 미래 날짜
    setDate(value === todayStr ? null : value);
    setYear(null); // 추이 연도도 기준일의 연도로 맞춘다
  };

  const handleDateBlur = () => {
    if (dateDraft === "") {
      setDate(null); // 지우면 오늘로
      setYear(null);
    }
    setDateDraft(null);
  };

  const trendYear = data?.trend.year;
  const yearOptions = useMemo(() => {
    const years = new Set(Array.from({ length: TREND_YEAR_COUNT }, (_, i) => thisYear - i));
    if (trendYear) years.add(trendYear);
    return [...years].sort((a, b) => b - a);
  }, [thisYear, trendYear]);

  // 지난 날짜를 기준일로 고르면 '오늘 / 어제' 대신 '기준일 / 전날'로 부른다
  const isToday = !data || data.baseDate === todayStr;
  const dayLabel = isToday ? "오늘" : "기준일";
  const prevLabel = isToday ? "어제" : "전날";
  const monthTop = data?.month.types?.[0];

  return (
    <section className="screenStack fdef-page fdst-page">
      {/* ── 조회 조건 ── */}
      <div className="fdst-bar">
        <p>
          불량관리에서 등록한 기록을 <b>등록일 기준</b>으로 모아 봅니다.
        </p>
        <div className="fdst-controls">
          <label className="fdst-control">
            기준일
            <input
              type="date"
              min={MIN_BASE_DATE}
              max={todayStr}
              value={dateDraft ?? date ?? data?.baseDate ?? todayStr}
              onChange={(e) => handleDateChange(e.target.value)}
              onBlur={handleDateBlur}
            />
          </label>
          <button
            type="button"
            className="fdst-refresh"
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={loading}
            title="새로고침"
          >
            <ArrowPathIcon aria-hidden="true" />
            <span role="status">
              {loading ? "불러오는 중…" : data ? `마지막 갱신 ${fmtTime(data.generatedAt)}` : "다시 불러오기"}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="fdef-alert is-error" role="alert">
          {error}
        </div>
      )}

      {!data && loading && (
        <div className="fdst-loading">
          <Spinner />
        </div>
      )}

      {data && (
        <div className={`fdst-board${loading ? " is-loading" : ""}`} aria-busy={loading}>
          {/* ── KPI ── */}
          <div className="fdef-kpis" role="group" aria-label="불량 요약">
            <StatCard
              Icon={ClipboardDocumentListIcon}
              label={`${dayLabel} 불량`}
              value={fmtNum(data.today.count)}
              unit="건"
              sub={<DayDelta cur={data.today.count} prev={data.today.yesterdayCount} unit="건" prevLabel={prevLabel} />}
            />
            <StatCard
              Icon={ScaleIcon}
              label={`${dayLabel} 불량 중량`}
              value={fmtNum(data.today.qty)}
              unit="kg"
              sub={<DayDelta cur={data.today.qty} prev={data.today.yesterdayQty} unit="kg" prevLabel={prevLabel} />}
            />
            <StatCard
              Icon={ArchiveBoxIcon}
              label={`${dayLabel} 불량 LOT`}
              value={fmtNum(data.today.lotCount)}
              unit="개"
              sub="불량이 등록된 제품 LOT"
            />
            <StatCard
              Icon={ExclamationTriangleIcon}
              alert={!!monthTop}
              label="이번 달 가장 많은 불량"
              value={monthTop?.defNm ?? "없음"}
              sub={
                monthTop
                  ? `${monthTop.defCode} · ${fmtKg(monthTop.qty)} · ${fmtNum(monthTop.ratio)}%`
                  : "이번 달 등록 없음"
              }
            />
          </div>

          <div className="fdst-grid">
            <TypePanel data={data} />
            <TodayPanel today={data.today} baseDate={data.baseDate} dayLabel={dayLabel} />
          </div>

          <TrendPanel
            trend={data.trend}
            baseDate={data.baseDate}
            selectedYear={year ?? data.trend.year}
            yearOptions={yearOptions}
            onYearChange={setYear}
          />
        </div>
      )}
    </section>
  );
}
