import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BanknotesIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ClockIcon,
} from '@heroicons/react/24/outline';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from 'recharts';
import { Panel } from '@/components/card/Panel';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import Spinner from '@/components/common/Spinner';
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from '@/api/sales/BusinessPartner';
import {
  FiberSalesOrderApi,
  type FiberSalesOrderPerformanceMonthly,
  type FiberSalesOrderPerformanceOrder,
  type FiberSalesOrderPerformancePartner,
  type FiberSalesOrderPerformanceResponse,
} from '@/api/sales/FiberSalesOrder';
import { formatMan, formatWon } from './fiberDeliveryShared';
import './FiberDelivery.css'; // fdScope 토큰, 툴팁, 차트 라벨 공용
import './InpiOrderPerformance.css'; // 이 페이지 전용 (fop-)
import '@/App.css';

const PERIOD_TABS: { months: number; label: string }[] = [
  { months: 3, label: '최근 3개월' },
  { months: 6, label: '최근 6개월' },
  { months: 12, label: '최근 12개월' },
];

const AXIS_TICK = { fill: 'var(--text-muted, #64748b)', fontSize: 12 };

const formatPct = (rate?: number | null) => (rate == null ? '—' : `${rate.toFixed(1)}%`);

const formatYm = (date?: string | null) => (date ? date.slice(0, 7).replace('-', '.') : '');

/** 완료 / 진행 중 범례 (페이지 전체에서 같은 모양) */
function Legend() {
  return (
    <div className="fdLegend" aria-hidden>
      <span>
        <i style={{ background: 'var(--fd-real)' }} />
        완료 (납품)
      </span>
      <span>
        <i style={{ background: 'var(--fd-plan)' }} />
        진행 중
      </span>
    </div>
  );
}

/* ══════════════════════════════════════════
   ① 규모: KPI 카드 (기존 fdKpi 그대로)
══════════════════════════════════════════ */
type KpiTone = 'blue' | 'orange' | 'green' | 'amber';

function KpiCard({
  Icon,
  tone,
  label,
  value,
  unit,
  sub,
}: {
  Icon: typeof BanknotesIcon;
  tone: KpiTone;
  label: string;
  value: string;
  unit?: string;
  sub: string;
}) {
  return (
    <div className={`fdKpi fdKpi--${tone}`}>
      <div className="fdKpi__top">
        <span className="fdKpi__icon" aria-hidden>
          <Icon />
        </span>
        <span className="fdKpi__label">{label}</span>
      </div>
      <strong className="fdKpi__value">
        {value}
        {unit ? <small> {unit}</small> : null}
      </strong>
      <span className="fdKpi__sub">{sub}</span>
    </div>
  );
}

/* ══════════════════════════════════════════
   ② 달성도: 수주 대비 완료
══════════════════════════════════════════ */
function CompletionBar({ data }: { data: FiberSalesOrderPerformanceResponse }) {
  const done = data.completedTotal ?? 0;
  const open = data.inProgressTotal ?? 0;
  const total = data.orderedTotal ?? 0;

  if (!total) return <div className="fdEmpty">이 기간에 받은 수주가 없습니다.</div>;

  return (
    <div className="fopRate">
      <div className="fopRate__head">
        <span className="fopRate__big">{formatPct(data.completionRate)}</span>
        <span className="fopRate__sub">
          수주 <b>{formatMan(total)}</b> 중 <b>{formatMan(done)}</b>이 납품완료되어 수익이 됐습니다
        </span>
      </div>

      <div
        className="fopRate__bar"
        role="img"
        aria-label={`수주 ${formatWon(total)}원 중 완료 ${formatWon(done)}원, 진행 중 ${formatWon(open)}원`}
      >
        {done > 0 && <span className="isReal" style={{ width: `${(done / total) * 100}%` }} />}
        {open > 0 && <span className="isPlan" style={{ width: `${(open / total) * 100}%` }} />}
      </div>

      <dl className="fopRate__legend">
        <div>
          <dt>
            <i style={{ background: 'var(--fd-real)' }} />
            완료
          </dt>
          <dd>
            {formatWon(done)}원<small>{data.completedCount}건</small>
          </dd>
        </div>
        <div>
          <dt>
            <i style={{ background: 'var(--fd-plan)' }} />
            진행 중
          </dt>
          <dd>
            {formatWon(open)}원<small>{data.inProgressCount}건</small>
          </dd>
        </div>
      </dl>
    </div>
  );
}

/* ══════════════════════════════════════════
   ② 달성도: 완료 품질 미터
══════════════════════════════════════════ */
function QualityMeters({ data }: { data: FiberSalesOrderPerformanceResponse }) {
  const completedOrders = (data.orders ?? []).filter((o) => o.result === 'COMPLETED');
  const withDueCount = completedOrders.filter((o) => Boolean(o.dueDate)).length;
  const normalRate =
    data.completedCount > 0
      ? Math.round(((data.completedCount - data.forcedCount) / data.completedCount) * 1000) / 10
      : null;

  const onTimeDesc =
    withDueCount > 0
      ? `납기 있는 완료 ${withDueCount}건 중 ${data.onTimeCount}건이 납기 안에 납품`
      : data.onTimeRate != null
        ? `납기 준수 ${data.onTimeCount}건`
        : '대상 없음';

  const normalDesc =
    data.completedCount > 0
      ? `완료 ${data.completedCount}건 중 강제 마감 ${data.forcedCount}건`
      : '대상 없음';

  const items = [
    { label: '납기 준수율', valueText: formatPct(data.onTimeRate), pct: data.onTimeRate ?? 0, desc: onTimeDesc },
    { label: '정상 납품 비율', valueText: formatPct(normalRate), pct: normalRate ?? 0, desc: normalDesc },
  ];

  return (
    <div className="fopMeters">
      {items.map((item) => (
        <div key={item.label} className="fopMeter">
          <div className="fopMeter__head">
            <span>{item.label}</span>
            <b>{item.valueText}</b>
          </div>
          <div className="fopMeter__track" role="img" aria-label={`${item.label} ${item.valueText}`}>
            <div className="fopMeter__fill" style={{ width: `${Math.min(100, Math.max(0, item.pct))}%` }} />
          </div>
          <p className="fopMeter__desc">{item.desc}</p>
        </div>
      ))}
    </div>
  );
}

/* ══════════════════════════════════════════
   ③ 추이: 월별 툴팁
══════════════════════════════════════════ */
type MonthlyChartRow = FiberSalesOrderPerformanceMonthly & {
  label: string;
  inProgressAmount: number;
};

type PartnerRow = FiberSalesOrderPerformancePartner & {
  inProgressAmount: number;
};

function MonthlyTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: MonthlyChartRow }> }) {
  if (!active || !payload?.length) return null;
  const m = payload[0].payload;
  return (
    <div className="fdTooltip">
      <b>{m.month.replace('-', '년 ')}월 수주</b>
      <div className="fdTooltip__row">
        <span>수주 ({m.orderedCount}건)</span>
        <b>{formatWon(m.orderedAmount)}원</b>
      </div>
      <div className="fdTooltip__row">
        <span>
          <i style={{ background: 'var(--fd-real)' }} />
          완료 ({m.completedCount}건{m.forcedCount ? `, 강제 ${m.forcedCount}` : ''})
        </span>
        <b>{formatWon(m.completedAmount)}원</b>
      </div>
      <div className="fdTooltip__row">
        <span>
          <i style={{ background: 'var(--fd-plan)' }} />
          진행 중
        </span>
        <b>{formatWon(m.inProgressAmount)}원</b>
      </div>
      <div className="fdTooltip__row">
        <span>완료율</span>
        <b>{formatPct(m.completionRate)}</b>
      </div>
      {m.cancelledCount > 0 && (
        <div className="fdTooltip__row">
          <span>취소</span>
          <span>{m.cancelledCount}건 (제외)</span>
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════
   ④ 상세: 거래처별 실적 (행을 펼치면 수주 내역)
══════════════════════════════════════════ */
function PartnerList({
  rows,
  orders,
}: {
  rows: PartnerRow[];
  orders: FiberSalesOrderPerformanceOrder[];
}) {
  const [openCode, setOpenCode] = useState<string | null>(null);
  const maxOrdered = Math.max(1, ...rows.map((r) => r.orderedAmount ?? 0));

  return (
    <div className="fopPartnerTable">
      <div className="fopPartner__row fopPartner__row--head" aria-hidden>
        <span>거래처</span>
        <span>수주 대비 완료</span>
        <span className="isNum">완료율</span>
        <span className="isNum fopHideMd">수주 금액</span>
        <span className="isNum fopHideMd">완료 금액</span>
        <span className="isNum fopHideMd">진행 중</span>
        <span />
      </div>

      <ul className="fopPartners">
        {rows.map((p) => {
          const ordered = p.orderedAmount ?? 0;
          const done = p.completedAmount ?? 0;
          const scale = (ordered / maxOrdered) * 100;
          const isOpen = openCode === p.bpCode;
          const list = isOpen ? orders.filter((o) => o.bpCode === p.bpCode && o.result !== 'CANCELLED') : [];
          const panelId = `fop-partner-${p.bpCode}`;

          return (
            <li key={p.bpCode} className={`fopPartner${isOpen ? ' isOpen' : ''}`}>
              <button
                type="button"
                className="fopPartner__row"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenCode(isOpen ? null : p.bpCode)}
              >
                <span className="fopPartner__name">
                  <b>{p.bpNm}</b>
                  <small>{p.bpCode}</small>
                </span>

                <span className="fopPartner__track" aria-hidden>
                  <span className="fopPartner__bar" style={{ width: `${scale}%` }}>
                    {done > 0 && <span className="isReal" style={{ flexGrow: done }} />}
                    {p.inProgressAmount > 0 && <span className="isPlan" style={{ flexGrow: p.inProgressAmount }} />}
                  </span>
                </span>

                <span className="isNum fopPartner__rate">{formatPct(p.completionRate)}</span>
                <span className="isNum fopHideMd">{formatMan(ordered)}</span>
                <span className="isNum fopHideMd">{done > 0 ? formatMan(done) : '—'}</span>
                <span className="isNum fopHideMd">{p.inProgressAmount > 0 ? formatMan(p.inProgressAmount) : '—'}</span>

                <ChevronDownIcon className="fopPartner__chevron" aria-hidden />
              </button>

              {isOpen && (
                <div id={panelId} className="fopPartner__detail">
                  {list.length === 0 ? (
                    <span className="fdDash">표시할 수주가 없습니다.</span>
                  ) : (
                    list.map((o) => {
                      const isDone = o.result === 'COMPLETED';
                      const statusLabel = isDone ? (o.deliveryType === 'FORCED' ? '강제 마감' : '완료') : '진행 중';
                      return (
                        <div key={o.orderCode} className="fopOrderLine">
                          <i style={{ background: isDone ? 'var(--fd-real)' : 'var(--fd-plan)' }} aria-hidden />
                          <span className="fdCode">{o.orderCode}</span>
                          <span className="fopOrderLine__status">{statusLabel}</span>
                          <span className="fopOrderLine__fee">{formatMan(o.processingFee)}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ══════════════════════════════════════════
   페이지
══════════════════════════════════════════ */
export function InpiOrderPerformancePage() {
  const [months, setMonths] = useState(6);
  const [loadedMonths, setLoadedMonths] = useState(6);
  const [bpCode, setBpCode] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);
  const [data, setData] = useState<FiberSalesOrderPerformanceResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const bpRef = useRef<HTMLSelectElement>(null);

  // 거래처 옵션
  useEffect(() => {
    let cancelled = false;
    BusinessPartnerApi.getOptions(BP_DIVISION.FIBER)
      .then((res) => {
        if (!cancelled) setBpOptions(res.data ?? []);
      })
      .catch((error) => console.error('거래처 옵션 조회 실패:', error));
    return () => {
      cancelled = true;
    };
  }, []);

  // 수주실적 집계 - 호출 1번으로 화면 전체를 그림
  useEffect(() => {
    let cancelled = false;
    const fetchPerformance = async () => {
      try {
        const res = await FiberSalesOrderApi.getPerformance({
          months,
          bpCode: bpCode || undefined,
        });
        if (!cancelled && res?.data) {
          setData(res.data);
          setLoadedMonths(months);
          setIsError(false);
        }
      } catch (error) {
        if (!cancelled) {
          console.error('인피 수주실적 집계 조회 실패:', error);
          setIsError(true);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchPerformance();
    return () => {
      cancelled = true;
    };
  }, [months, bpCode, reloadKey]);

  const handleChangeMonths = (nextMonths: number) => {
    if (nextMonths === months) {
      if (!isError) return;
      setIsLoading(true);
      setIsError(false);
      setReloadKey((k) => k + 1);
      return;
    }
    setIsLoading(true);
    setIsError(false);
    setMonths(nextMonths);
  };

  const handleChangeBpCode = (nextBpCode: string, forceReload = false) => {
    if (nextBpCode === bpCode && !forceReload) return;
    setIsLoading(true);
    setIsError(false);
    if (nextBpCode === bpCode) {
      setReloadKey((k) => k + 1);
    } else {
      setBpCode(nextBpCode);
    }
  };

  const searchFields: SearchField[] = useMemo(
    () => [
      {
        type: 'select',
        label: '거래처',
        ref: bpRef,
        name: 'bpCode',
        value: bpCode,
        options: [
          { label: '전체', value: '' },
          ...bpOptions.map((opt) => ({ label: `${opt.bpNm} (${opt.bpCode})`, value: opt.bpCode })),
        ],
        onChange: (v: string) => handleChangeBpCode(v),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bpOptions, bpCode],
  );

  const monthlyData: MonthlyChartRow[] = useMemo(
    () =>
      (data?.monthly ?? []).map((m) => ({
        ...m,
        label: `${Number(m.month.slice(5))}월`,
        inProgressAmount: Math.max(0, (m.orderedAmount ?? 0) - (m.completedAmount ?? 0)),
      })),
    [data],
  );

  const monthlyByKey = useMemo(() => new Map(monthlyData.map((m) => [m.month, m])), [monthlyData]);

  const partnerData: PartnerRow[] = useMemo(
    () =>
      (data?.byPartner ?? []).map((p) => ({
        ...p,
        inProgressAmount: Math.max(0, (p.orderedAmount ?? 0) - (p.completedAmount ?? 0)),
      })),
    [data],
  );

  const periodRangeLabel = useMemo(() => {
    if (!data) return '';
    const firstMonth = data.monthly?.[0]?.month?.replace('-', '.') ?? formatYm(data.from);
    const lastMonth = data.monthly?.[data.monthly.length - 1]?.month?.replace('-', '.') ?? formatYm(data.to);
    return firstMonth && lastMonth ? `${firstMonth} ~ ${lastMonth} 수주분` : '';
  }, [data]);

  // 최초 로딩 / 에러
  if (!data) {
    return (
      <section className="screenStack fdScope">
        <div className="fdStateBox">
          {isError ? '수주실적현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' : <Spinner />}
        </div>
      </section>
    );
  }

  return (
    <section className={`screenStack fdScope fopPage${isLoading ? ' screenStack--loading' : ''}`}>
      <SearchBand
        fields={searchFields}
        onSearch={() => handleChangeBpCode(bpRef.current?.value ?? '', true)}
        onReset={() => handleChangeBpCode('')}
      />

      {/* 기간: 페이지 전체에 적용되므로 Panel 안이 아니라 헤더 바에 둔다 */}
      <header className="fopHead">
        <div className="fopHead__title">
          <h2>수주실적현황</h2>
          {periodRangeLabel && <span>{periodRangeLabel}</span>}
        </div>
        <div className="toggleGroup" role="tablist" aria-label="수주실적 기간 선택">
          {PERIOD_TABS.map((tab) => (
            <button
              key={tab.months}
              type="button"
              role="tab"
              aria-selected={months === tab.months}
              className={`toggleButton${months === tab.months ? ' isActive' : ''}`}
              onClick={() => handleChangeMonths(tab.months)}
              disabled={isLoading}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {isError && <div className="fdErrorBox">최신 데이터를 불러오지 못해 이전 결과를 보여주고 있습니다.</div>}

      {/* ① 규모: 얼마나 받았고, 얼마가 끝났나 */}
      <div className="fdKpis" role="group" aria-label="수주실적 요약">
        <KpiCard
          Icon={BanknotesIcon}
          tone="blue"
          label={`수주 금액 · 최근 ${loadedMonths}개월`}
          value={formatWon(data.orderedTotal)}
          unit="원"
          sub={`수주 ${data.orderedCount}건${
            data.cancelledCount > 0 ? ` · 취소 ${data.cancelledCount}건(${formatMan(data.cancelledTotal)}) 제외` : ''
          }`}
        />
        <KpiCard
          Icon={CheckCircleIcon}
          tone="green"
          label="완료 금액"
          value={formatWon(data.completedTotal)}
          unit="원"
          sub={`납품완료 ${data.completedCount}건 (강제 마감 ${data.forcedCount}건 포함)`}
        />
        <KpiCard
          Icon={ClockIcon}
          tone="orange"
          label="진행 중 금액"
          value={formatWon(data.inProgressTotal)}
          unit="원"
          sub={`아직 납품 전 ${data.inProgressCount}건`}
        />
        <KpiCard
          Icon={CalendarDaysIcon}
          tone="amber"
          label="평균 소요일"
          value={data.avgLeadDays == null ? '—' : data.avgLeadDays.toFixed(1)}
          unit={data.avgLeadDays == null ? undefined : '일'}
          sub="수주일부터 납품완료일까지 (완료 건)"
        />
      </div>

      {/* ② 달성도: 얼마나 잘 끝났나 (완료율 + 품질을 한 줄에) */}
      <div className="fopRow">
        <Panel title="수주 대비 완료">
          <CompletionBar data={data} />
        </Panel>
        <Panel title="완료 품질">
          <span className="fdPanelDesc fdPanelDesc--top">완료된 수주 기준</span>
          <QualityMeters data={data} />
        </Panel>
      </div>

      {/* ③ 추이: 언제 받은 수주가 어떻게 됐나 */}
      <Panel title="수주월별 실적">
        <div className="fdPanelHead">
          <span className="fdPanelDesc">막대 높이 = 수주 금액 · 막대 위 숫자 = 그달 수주의 완료율</span>
          <Legend />
        </div>
        <div className="fdChartBox">
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={monthlyData} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--fd-grid)" />
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--fd-axis)' }} tick={AXIS_TICK} />
              <YAxis
                width={56}
                tickLine={false}
                axisLine={false}
                tick={AXIS_TICK}
                tickFormatter={(v: number) => formatMan(v)}
              />
              <Tooltip cursor={{ fill: 'var(--fd-cursor)' }} content={<MonthlyTooltip />} />
              <Bar
                dataKey="completedAmount"
                stackId="m"
                fill="var(--fd-real)"
                maxBarSize={48}
                // 진행 중이 없으면 완료 막대가 맨 위라 끝을 둥글게
                shape={(props: BarShapeProps) => (
                  <Rectangle
                    x={props.x}
                    y={props.y}
                    width={props.width}
                    height={props.height}
                    fill="var(--fd-real)"
                    radius={(props.payload as MonthlyChartRow).inProgressAmount > 0 ? 0 : [4, 4, 0, 0]}
                  />
                )}
              >
                <LabelList
                  dataKey="month"
                  content={(props) => {
                    const m = monthlyByKey.get(String(props.value ?? ''));
                    if (!m || m.inProgressAmount > 0 || m.completedAmount <= 0 || m.completionRate == null) {
                      return null;
                    }
                    const x = Number(props.x ?? 0);
                    const y = Number(props.y ?? 0);
                    const width = Number(props.width ?? 0);
                    return (
                      <text x={x + width / 2} y={y - 7} textAnchor="middle" className="fdDataLabel">
                        {Math.round(m.completionRate)}%
                      </text>
                    );
                  }}
                />
              </Bar>
              <Bar
                dataKey="inProgressAmount"
                stackId="m"
                fill="var(--fd-plan)"
                radius={[4, 4, 0, 0]}
                maxBarSize={48}
              >
                <LabelList
                  dataKey="month"
                  content={(props) => {
                    const m = monthlyByKey.get(String(props.value ?? ''));
                    if (!m || m.inProgressAmount <= 0 || m.orderedAmount <= 0 || m.completionRate == null) {
                      return null;
                    }
                    const x = Number(props.x ?? 0);
                    const y = Number(props.y ?? 0);
                    const width = Number(props.width ?? 0);
                    return (
                      <text x={x + width / 2} y={y - 7} textAnchor="middle" className="fdDataLabel">
                        {Math.min(99, Math.round(m.completionRate))}%
                      </text>
                    );
                  }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="fdChartNote">
          최근 달일수록 아직 진행 중인 수주가 많아 완료율이 낮게 나오는 게 정상입니다.
        </p>
      </Panel>

      {/* ④ 상세: 누구 수주가 어떻게 됐나 */}
      <Panel title="거래처별 실적">
        <div className="fdPanelHead">
          <span className="fdPanelDesc">수주 금액 큰 순 · 행을 누르면 수주 내역이 펼쳐집니다</span>
          <Legend />
        </div>
        {partnerData.length === 0 ? (
          <div className="fdEmpty">조건에 맞는 수주가 없습니다.</div>
        ) : (
          <PartnerList rows={partnerData} orders={data.orders ?? []} />
        )}
      </Panel>
    </section>
  );
}