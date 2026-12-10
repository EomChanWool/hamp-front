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
  type FiberDeliveryRevenueMonthly,
  type FiberDeliveryRevenueOrder,
  type FiberDeliveryRevenuePartner,
  type FiberDeliveryRevenueResponse,
} from '@/api/sales/FiberDelivery';
import { formatDaysToDue, formatMan, formatWon, STAGE_LABEL } from './fiberDeliveryShared';
import './FiberDelivery.css';
import '@/App.css';

const PERIOD_TABS: { months: number; label: string }[] = [
  { months: 3, label: '최근 3개월' },
  { months: 6, label: '최근 6개월' },
  { months: 12, label: '최근 12개월' },
];

const AXIS_TICK = { fill: 'var(--text-muted, #64748b)', fontSize: 12 };
const ORDER_LIST_LIMIT = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 'yyyy-MM-dd' → UTC 기준 epoch(ms). 시간대 영향 없이 날짜 차이만 계산하기 위함 */
const toUtcDay = (ymd: string) => {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** 기준일(오늘)부터 납기까지 남은 일수 (지났으면 음수, 납기 없으면 null) */
const calcDaysToDue = (dueDate: string | null | undefined, today: string): number | null =>
  dueDate ? Math.round((toUtcDay(dueDate) - toUtcDay(today)) / DAY_MS) : null;

/** 남은 예정(진행 중) 수주인지 */
const isRemaining = (o: FiberDeliveryRevenueOrder) =>
  o.kind ? o.kind === 'REMAINING' : !!o.stage && o.stage in STAGE_LABEL;

type StageRow = FiberDeliveryRevenueResponse['remainingByStage'][number] & { label: string };
type OpenOrderRow = FiberDeliveryRevenueOrder & { daysToDue: number | null };

const isOverdue = (o: OpenOrderRow) => o.daysToDue !== null && o.daysToDue < 0;

/* ══════════════════════════════════════════
   KPI 카드 (기존 그대로)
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
   수익 구성 : 실현(실선) | 남은 예정(사선) 단일 누적 막대
══════════════════════════════════════════ */
function CompositionBar({ data }: { data: FiberDeliveryRevenueResponse }) {
  const real = data.realizedTotal ?? 0;
  const plan = data.remainingTotal ?? 0;
  const total = real + plan;
  if (!total) return <div className="fdEmpty">집계할 수익이 없습니다.</div>;

  const realPct = (real / total) * 100;
  return (
    <div className="fdComp">
      <div className="fdCompFigures">
        <div>
          <span className="fdCompFigures__label">
            <i className="fdSw fdSw--real" />
            실현
          </span>
          <strong className="fdCompFigures__value">
            {formatWon(real)}
            <small>원</small>
          </strong>
          <span className="fdCompFigures__meta">
            {Math.round(realPct)}% · {data.realizedCount}건
          </span>
        </div>
        <div className="isRight">
          <span className="fdCompFigures__label">
            <i className="fdSw fdSw--plan" />
            남은 예정
          </span>
          <strong className="fdCompFigures__value">
            {formatWon(plan)}
            <small>원</small>
          </strong>
          <span className="fdCompFigures__meta">
            {100 - Math.round(realPct)}% · {data.remainingCount}건
          </span>
        </div>
      </div>
      <div
        className="fdCompBar"
        role="img"
        aria-label={`실현 ${formatWon(real)}원, 남은 예정 ${formatWon(plan)}원`}
      >
        {real > 0 && <span className="fdCompSeg isReal" style={{ width: `${realPct}%` }} />}
        {plan > 0 && <span className="fdCompSeg isPlan" style={{ width: `${100 - realPct}%` }} />}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   월별 툴팁 (월별 실현 수익)
══════════════════════════════════════════ */
function MonthlyTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const m: FiberDeliveryRevenueMonthly = payload[0].payload;
  return (
    <div className="fdTooltip">
      <b>{m.month.replace('-', '년 ')}월 실현</b>
      <div className="fdTooltip__row">
        <span>
          <i className="fdSw fdSw--real" />
          실현 수익
        </span>
        <b>{formatWon(m.amount)}원</b>
      </div>
      <div className="fdTooltip__row">
        <span>납품완료</span>
        <b>{m.count}건</b>
      </div>
      {m.forcedCount > 0 && (
        <div className="fdTooltip__row">
          <span>그중 강제 마감</span>
          <span>{m.forcedCount}건</span>
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════
   남은 예정 수익 : 단계별 얇은 막대 리스트 (단계를 누르면 수주·납기 펼침)
══════════════════════════════════════════ */
function StageList({ stages, orders }: { stages: StageRow[]; orders: OpenOrderRow[] }) {
  const max = Math.max(...stages.map((s) => s.amount), 1);
  if (!stages.length) return <div className="fdEmpty">남은 예정 수익이 없습니다.</div>;

  return (
    <ul className="fdRank">
      {stages.map((st) => {
        const list = orders.filter((o) => o.stage === st.stage);
        const shown = list.slice(0, ORDER_LIST_LIMIT);
        return (
          <li key={st.stage}>
            <details className="fdRank__item">
              <summary className="fdRank__row">
                <span className="fdRank__name">{st.label}</span>
                <span className="fdRank__bar" aria-hidden>
                  <i className="isPlan" style={{ width: `${(st.amount / max) * 100}%` }} />
                </span>
                <span className="fdRank__num">
                  {formatMan(st.amount)}
                  <small>{st.count}건</small>
                </span>
              </summary>
              {shown.length > 0 && (
                <ul className="fdRank__orders">
                  {shown.map((o) => (
                    <li key={o.orderCode}>
                      <span className="fdCode">{o.orderCode}</span>
                      <span>{o.bpNm}</span>
                      <span className={isOverdue(o) ? 'fdOverText' : ''}>{formatDaysToDue(o.daysToDue)}</span>
                    </li>
                  ))}
                  {list.length > shown.length && <li className="isMore">외 {list.length - shown.length}건</li>}
                </ul>
              )}
            </details>
          </li>
        );
      })}
    </ul>
  );
}

/* ══════════════════════════════════════════
   거래처별 수익 : 얇은 누적 막대 리스트 (실현 실선 + 남은 예정 사선)
══════════════════════════════════════════ */
function PartnerList({ partners }: { partners: FiberDeliveryRevenuePartner[] }) {
  const max = Math.max(...partners.map((p) => (p.realized ?? 0) + (p.remaining ?? 0)), 1);
  return (
    <ul className="fdRank fdRank--partner">
      {partners.map((p) => {
        const real = p.realized ?? 0;
        const plan = p.remaining ?? 0;
        return (
          <li key={p.bpCode ?? p.bpNm}>
            <div className="fdRank__row">
              <span className="fdRank__name" title={p.bpNm}>
                {p.bpNm}
              </span>
              <span
                className="fdRank__bar"
                role="img"
                aria-label={`${p.bpNm} 실현 ${formatWon(real)}원, 남은 예정 ${formatWon(plan)}원`}
              >
                <i className="isReal" style={{ width: `${(real / max) * 100}%` }} />
                <i className="isPlan" style={{ width: `${(plan / max) * 100}%` }} />
              </span>
              <span className="fdRank__num">
                {formatMan(real + plan)}
                <small>
                  실현 {formatMan(real)} · 예정 {formatMan(plan)}
                </small>
              </span>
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

  // 차트 · 리스트 데이터
  const monthlyData = useMemo(
    () => (data?.monthly ?? []).map((m) => ({ ...m, label: `${Number(m.month.slice(5))}월` })),
    [data],
  );
  const stageData: StageRow[] = useMemo(
    () => (data?.remainingByStage ?? []).map((s) => ({ ...s, label: STAGE_LABEL[s.stage] ?? s.stage })),
    [data],
  );
  const partnerData = useMemo(() => data?.byPartner ?? [], [data]);

  // 진행 중(남은 예정) 수주 - 서버가 납기 순으로 줌, 남은 일수는 집계 종료일(오늘) 기준으로 계산
  const openOrders: OpenOrderRow[] = useMemo(() => {
    if (!data) return [];
    const today = data.to;
    return (data.orders ?? [])
      .filter(isRemaining)
      .map((o) => ({ ...o, daysToDue: calcDaysToDue(o.dueDate, today) }));
  }, [data]);
  const overdueTotal = useMemo(() => openOrders.filter(isOverdue).length, [openOrders]);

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
            확인 완료된 납품 실현 · 수주 약정 가공비 기준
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
          sub={`확인 완료 ${data.realizedCount}건 (강제 마감 ${data.forcedCount}건 포함)`}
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
          sub={`${data.thisMonthCount}건 확인 완료`}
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
        <span className="fdPanelDesc fdPanelDesc--top">
          실현은 최근 {months}개월 확인 완료분, 남은 예정은 지금 열린 수주 전체
        </span>
        <CompositionBar data={data} />
      </Panel>

      <div className="fdChartGrid">
        <Panel title="월별 실현 수익">
          <div className="fdPanelHead fdPanelHead--top">
            <span className="fdPanelDesc">납품 확인 월 기준 · 막대 위 숫자는 납품완료 건수</span>
            <div className="fdLegend" aria-hidden>
              <span><i className="fdSw fdSw--real" />실현 수익</span>
            </div>
          </div>
          <div className="fdChartBox">
            <ResponsiveContainer width="100%" height={320}>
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
                <Bar dataKey="amount" fill="var(--fd-real)" radius={[4, 4, 0, 0]} maxBarSize={36}>
                  <LabelList
                    dataKey="count"
                    content={(props: any) => {
                      const { x, y, width, value } = props;
                      if (!value) return null;
                      return (
                        <text
                          x={Number(x) + Number(width) / 2}
                          y={Number(y) - 8}
                          textAnchor="middle"
                          className="fdDataLabel"
                        >
                          {Number(value)}건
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
          <span className="fdPanelDesc fdPanelDesc--top">진행 단계별 · 단계를 누르면 그 단계의 수주와 납기가 펼쳐집니다</span>
          <StageList stages={stageData} orders={openOrders} />
          <p className="fdChartNote">
            작업지시 상태로 나눕니다 · 납품 대기 = 작업 완료(출고 · 납품 확인 남음), 생산 중 = 작업 중, 접수 = 작업 시작 전(입고 대기 포함)
          </p>
        </Panel>
      </div>

      <Panel title="거래처별 수익">
        <div className="fdPanelHead fdPanelHead--top">
          <span className="fdPanelDesc">실현 + 남은 예정 합계 큰 순</span>
          <div className="fdLegend" aria-hidden>
            <span><i className="fdSw fdSw--real" />실현</span>
            <span><i className="fdSw fdSw--plan" />남은 예정</span>
          </div>
        </div>
        {partnerData.length === 0 ? (
          <div className="fdEmpty">집계할 거래처가 없습니다.</div>
        ) : (
          <PartnerList partners={partnerData} />
        )}
      </Panel>

      <Panel title="진행 중 수주 납기">
        <span className="fdPanelDesc fdPanelDesc--top">
          납기 가까운 순 · 진행 {openOrders.length}건{overdueTotal > 0 && ` · 납기 지남 ${overdueTotal}건`}
        </span>
        <div className="fdTableWrap">
          <table className="fdSubTable">
            <thead>
              <tr>
                <th scope="col">수주번호</th>
                <th scope="col">거래처</th>
                <th scope="col">납기</th>
                <th scope="col">단계</th>
                <th scope="col" className="isNum">가공비</th>
                <th scope="col" className="isNum">남은 일수</th>
              </tr>
            </thead>
            <tbody>
              {openOrders.length ? (
                openOrders.map((o) => (
                  <tr key={o.orderCode}>
                    <td><span className="fdCode">{o.orderCode}</span></td>
                    <td>{o.bpNm}</td>
                    <td className="fdNum">{o.dueDate ?? '-'}</td>
                    <td>{o.stage ? STAGE_LABEL[o.stage] ?? o.stage : '-'}</td>
                    <td className="isNum">{formatWon(o.processingFee ?? 0)}원</td>
                    <td className={`isNum${isOverdue(o) ? ' fdOverText' : ''}`}>
                      {formatDaysToDue(o.daysToDue)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={6} className="fdEmptyCell">진행 중인 수주가 없습니다.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </section>
  );
}
