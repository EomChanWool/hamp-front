import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BanknotesIcon,
  CalendarDaysIcon,
  ClockIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Panel } from '@/components/card/Panel';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import Spinner from '@/components/common/Spinner';
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from '@/api/sales/BusinessPartner';
import {
  FiberDeliveryApi,
  type FiberDeliveryRevenueOrder,
  type FiberDeliveryRevenueResponse,
} from '@/api/sales/FiberDelivery';
import { formatMan, formatWon, STAGE_LABEL } from './fiberDeliveryShared';
import './FiberDelivery.css';
import '@/App.css';

const PERIOD_TABS: { months: number; label: string }[] = [
  { months: 3, label: '최근 3개월' },
  { months: 6, label: '최근 6개월' },
  { months: 12, label: '최근 12개월' },
];

const AXIS_TICK = { fill: 'var(--text-muted, #64748b)', fontSize: 12 };

/* ══════════════════════════════════════════
   KPI 카드 (SeedOrderPerformancePage 의 StatCard 와 같은 뼈대)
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
  unit: string;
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
        <small> {unit}</small>
      </strong>
      <span className="fdKpi__sub">{sub}</span>
    </div>
  );
}

/* ══════════════════════════════════════════
   수익 구성 (실현 | 남은 예정 단일 누적 막대)
══════════════════════════════════════════ */
function CompositionBar({ data }: { data: FiberDeliveryRevenueResponse }) {
  const real = data.realizedTotal ?? 0;
  const plan = data.remainingTotal ?? 0;
  const total = real + plan;
  if (!total) return <div className="fdEmpty">집계할 수익이 없습니다.</div>;

  const realPct = (real / total) * 100;
  return (
    <div className="fdComp">
      <div
        className="fdCompBar"
        role="img"
        aria-label={`실현 ${formatWon(real)}원, 남은 예정 ${formatWon(plan)}원`}
      >
        {real > 0 && <span className="fdCompSeg isReal" style={{ width: `${realPct}%` }} />}
        {plan > 0 && <span className="fdCompSeg isPlan" style={{ width: `${100 - realPct}%` }} />}
      </div>
      <div className="fdCompLegend">
        <span>
          실현 <b>{formatWon(real)}원</b>
          <small>
            {Math.round(realPct)}% · {data.realizedCount}건
          </small>
        </span>
        <span className="isRight">
          남은 예정 <b>{formatWon(plan)}원</b>
          <small>
            {100 - Math.round(realPct)}% · {data.remainingCount}건
          </small>
        </span>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   툴팁
══════════════════════════════════════════ */
function MonthlyTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const m = payload[0].payload;
  return (
    <div className="fdTooltip">
      <b>{m.month.replace('-', '년 ')}월</b>
      <div className="fdTooltip__row">
        <span>
          <i style={{ background: 'var(--fd-real)' }} />
          실현 수익
        </span>
        <b>{formatWon(m.amount)}원</b>
      </div>
      <div className="fdTooltip__row">
        <span>납품완료</span>
        <span>
          {m.count}건{m.forcedCount ? ` (강제 ${m.forcedCount})` : ''}
        </span>
      </div>
    </div>
  );
}

function StageTooltip({ active, payload, orders }: any) {
  if (!active || !payload?.length) return null;
  const st = payload[0].payload;
  const list: FiberDeliveryRevenueOrder[] = (orders ?? []).filter(
    (o: FiberDeliveryRevenueOrder) => o.kind === 'REMAINING' && o.stage === st.stage,
  );
  return (
    <div className="fdTooltip">
      <b>{st.label}</b>
      <div className="fdTooltip__row">
        <span>
          <i style={{ background: 'var(--fd-plan)' }} />
          예정 수익
        </span>
        <b>{formatWon(st.amount)}원</b>
      </div>
      {list.map((o) => (
        <div key={o.orderCode} className="fdTooltip__row">
          <span>
            {o.orderCode} · {o.bpNm}
          </span>
          <span>{formatMan(o.processingFee)}</span>
        </div>
      ))}
    </div>
  );
}

function PartnerTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="fdTooltip">
      <b>{p.bpNm}</b>
      <div className="fdTooltip__row">
        <span>
          <i style={{ background: 'var(--fd-real)' }} />
          실현
        </span>
        <b>{formatWon(p.realized)}원</b>
      </div>
      <div className="fdTooltip__row">
        <span>
          <i style={{ background: 'var(--fd-plan)' }} />
          남은 예정
        </span>
        <b>{formatWon(p.remaining)}원</b>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   페이지
══════════════════════════════════════════ */
export function InpiDeliveryStatusPage() {
  const [months, setMonths] = useState(6);
  const [bpCode, setBpCode] = useState('');
  const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);
  const [data, setData] = useState<FiberDeliveryRevenueResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isError, setIsError] = useState(false);
  const bpRef = useRef<HTMLSelectElement>(null);

  // 거래처 옵션
  useEffect(() => {
    BusinessPartnerApi.getOptions(BP_DIVISION.FIBER)
      .then((res) => setBpOptions(res.data ?? []))
      .catch((error) => console.error('거래처 옵션 조회 실패:', error));
  }, []);

  // 수익 집계 - 호출 1번으로 화면 전체를 그림
  useEffect(() => {
    let cancelled = false;
    const fetchRevenue = async () => {
      setIsLoading(true);
      setIsError(false);
      try {
        const res = await FiberDeliveryApi.getRevenue({ months, bpCode: bpCode || undefined });
        if (!cancelled && res?.data) setData(res.data);
      } catch (error) {
        if (!cancelled) {
          console.error('납품현황 수익 집계 조회 실패:', error);
          setIsError(true);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchRevenue();
    return () => {
      cancelled = true;
    };
  }, [months, bpCode]);

  // 거래처 필터: SearchBand 공용 셀렉트 (고르면 바로 반영, 조회 버튼도 동작)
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
        onChange: (v: string) => setBpCode(v),
      },
    ],
    [bpOptions, bpCode],
  );

  // 차트 데이터
  const monthlyData = useMemo(
    () => (data?.monthly ?? []).map((m) => ({ ...m, label: `${Number(m.month.slice(5))}월` })),
    [data],
  );
  const peakIndex = useMemo(
    () => monthlyData.reduce((bi, m, i, a) => (m.amount > a[bi].amount ? i : bi), 0),
    [monthlyData],
  );
  const stageData = useMemo(
    () => (data?.remainingByStage ?? []).map((s) => ({ ...s, label: STAGE_LABEL[s.stage] ?? s.stage })),
    [data],
  );
  const partnerData = useMemo(
    () => (data?.byPartner ?? []).map((p) => ({ ...p, total: (p.realized ?? 0) + (p.remaining ?? 0) })),
    [data],
  );

  const thisMonthNum = data?.to ? Number(data.to.slice(5, 7)) : new Date().getMonth() + 1;

  // 최초 로딩 / 에러
  if (!data) {
    return (
      <section className="screenStack fdScope">
        <div className="fdStateBox">
          {isError ? '납품현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' : <Spinner />}
        </div>
      </section>
    );
  }

  return (
    <section className={`screenStack fdScope${isLoading ? ' screenStack--loading' : ''}`}>
      <SearchBand
        fields={searchFields}
        onSearch={() => setBpCode(bpRef.current?.value ?? '')}
        onReset={() => setBpCode('')}
      />

      <Panel title="납품현황">
        <div className="fdFilterBar">
          <div className="toggleGroup" role="tablist" aria-label="실현 수익 기간 선택">
            {PERIOD_TABS.map((tab) => (
              <button
                key={tab.months}
                type="button"
                role="tab"
                aria-selected={months === tab.months}
                className={`toggleButton${months === tab.months ? ' isActive' : ''}`}
                onClick={() => setMonths(tab.months)}
                disabled={isLoading}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <p className="fdFilterDesc">
            <strong>
              {data.from} ~ {data.to}
            </strong>{' '}
            납품분 실현 · 수주 약정 가공비 기준
          </p>
        </div>
        {isError && <div className="fdErrorBox">최신 데이터를 불러오지 못해 이전 결과를 보여주고 있습니다.</div>}
      </Panel>

      <div className="fdKpis" role="group" aria-label="납품 수익 요약">
        <KpiCard
          Icon={BanknotesIcon}
          tone="blue"
          label={`실현 수익 · 최근 ${months}개월`}
          value={formatWon(data.realizedTotal)}
          unit="원"
          sub={`납품완료 ${data.realizedCount}건 (강제 마감 ${data.forcedCount}건 포함)`}
        />
        <KpiCard
          Icon={ClockIcon}
          tone="orange"
          label="남은 예정 수익"
          value={formatWon(data.remainingTotal)}
          unit="원"
          sub={`진행 중 수주 ${data.remainingCount}건 · 기간과 무관`}
        />
        <KpiCard
          Icon={CalendarDaysIcon}
          tone="green"
          label={`이번 달 실현 (${thisMonthNum}월)`}
          value={formatWon(data.thisMonthRealized)}
          unit="원"
          sub={`${data.thisMonthCount}건 납품완료`}
        />
        <KpiCard
          Icon={ExclamationTriangleIcon}
          tone="amber"
          label="이번 달 납기 도래"
          value={formatWon(data.dueThisMonthTotal)}
          unit="원"
          sub={`${thisMonthNum}월 말까지 납기인 미납품 ${data.dueThisMonthCount}건 (지난 납기 포함)`}
        />
      </div>

      <Panel title="수익 구성">
        <div className="fdPanelHead">
          <span className="fdPanelDesc">실현은 최근 {months}개월 납품분, 남은 예정은 지금 열린 수주 전체</span>
          <div className="fdLegend" aria-hidden>
            <span><i style={{ background: 'var(--fd-real)' }} />실현 수익</span>
            <span><i style={{ background: 'var(--fd-plan)' }} />남은 예정 수익</span>
          </div>
        </div>
        <CompositionBar data={data} />
      </Panel>

      <div className="fdChartGrid">
        <Panel title="월별 실현 수익">
          <span className="fdPanelDesc fdPanelDesc--top">납품완료일 기준 · 막대에 마우스를 올리면 건수가 나옵니다</span>
          <div className="fdChartBox">
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={monthlyData} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--fd-grid)" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: 'var(--fd-axis)' }}
                  tick={AXIS_TICK}
                />
                <YAxis
                  width={56}
                  tickLine={false}
                  axisLine={false}
                  tick={AXIS_TICK}
                  tickFormatter={(v: number) => formatMan(v)}
                />
                <Tooltip cursor={{ fill: 'var(--fd-cursor)' }} content={<MonthlyTooltip />} />
                <Bar dataKey="amount" fill="var(--fd-real)" radius={[4, 4, 0, 0]} maxBarSize={44}>
                  <LabelList
                    dataKey="amount"
                    content={(props: any) => {
                      const { x, y, width, value, index } = props;
                      const show =
                        (index === monthlyData.length - 1 || index === peakIndex) && value > 0;
                      if (!show) return null;
                      return (
                        <text
                          x={Number(x) + Number(width) / 2}
                          y={Number(y) - 7}
                          textAnchor="middle"
                          className="fdDataLabel"
                        >
                          {formatMan(value)}
                        </text>
                      );
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="남은 예정 수익">
          <span className="fdPanelDesc fdPanelDesc--top">진행 단계별 · 막대에 마우스를 올리면 그 단계의 수주가 나옵니다</span>
          <div className="fdChartBox">
            <ResponsiveContainer width="100%" height={stageData.length * 46 + 12}>
              <BarChart data={stageData} layout="vertical" margin={{ top: 4, right: 100, left: 0, bottom: 4 }}>
                <XAxis type="number" hide domain={[0, (max: number) => Math.max(max, 1)]} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={72}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--fd-axis)' }}
                  tick={{ ...AXIS_TICK, fill: 'var(--text-body, #1e293b)', fontSize: 13 }}
                />
                <Tooltip
                  cursor={{ fill: 'var(--fd-cursor)' }}
                  content={(props: any) => <StageTooltip {...props} orders={data.orders} />}
                />
                <Bar dataKey="amount" fill="var(--fd-plan)" radius={[0, 4, 4, 0]} barSize={20}>
                  <LabelList
                    content={(props: any) => {
                      const { x, y, width, height, index } = props;
                      const st = stageData[index];
                      if (!st) return null;
                      return (
                        <text
                          x={Number(x) + Number(width) + 8}
                          y={Number(y) + Number(height) / 2 + 4}
                          className="fdDataLabel"
                        >
                          {formatMan(st.amount)} · {st.count}건
                        </text>
                      );
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="fdChartNote">
            작업지시 상태로 나눕니다 · 납품 대기 = 작업 완료(출고·납품 남음), 생산 중 = 작업 중, 접수 = 작업 시작 전(입고 대기 포함)
          </p>
        </Panel>
      </div>

      <Panel title="거래처별 수익">
        <div className="fdPanelHead">
          <span className="fdPanelDesc">실현 + 남은 예정 · 합계 큰 순</span>
          <div className="fdLegend" aria-hidden>
            <span><i style={{ background: 'var(--fd-real)' }} />실현 수익</span>
            <span><i style={{ background: 'var(--fd-plan)' }} />남은 예정 수익</span>
          </div>
        </div>
        {partnerData.length === 0 ? (
          <div className="fdEmpty">조건에 맞는 수주가 없습니다.</div>
        ) : (
          <div className="fdChartBox">
            <ResponsiveContainer width="100%" height={partnerData.length * 44 + 12}>
              <BarChart data={partnerData} layout="vertical" margin={{ top: 4, right: 240, left: 0, bottom: 4 }}>
                <XAxis type="number" hide domain={[0, (max: number) => Math.max(max, 1)]} />
                <YAxis
                  type="category"
                  dataKey="bpNm"
                  width={120}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--fd-axis)' }}
                  tick={{ ...AXIS_TICK, fill: 'var(--text-body, #1e293b)', fontSize: 13 }}
                />
                <Tooltip cursor={{ fill: 'var(--fd-cursor)' }} content={<PartnerTooltip />} />
                <Bar dataKey="realized" stackId="bp" fill="var(--fd-real)" barSize={20} />
                <Bar dataKey="remaining" stackId="bp" fill="var(--fd-plan)" radius={[0, 4, 4, 0]} barSize={20}>
                  <LabelList
                    content={(props: any) => {
                      const { x, y, width, height, index } = props;
                      const p = partnerData[index];
                      if (!p) return null;
                      return (
                        <text
                          x={Number(x) + Number(width) + 8}
                          y={Number(y) + Number(height) / 2 + 4}
                          className="fdDataLabel"
                        >
                          {formatMan(p.total)}
                          <tspan className="fdTick" dx={6}>
                            실현 {formatMan(p.realized)} · 예정 {formatMan(p.remaining)}
                          </tspan>
                        </text>
                      );
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>
    </section>
  );
}
