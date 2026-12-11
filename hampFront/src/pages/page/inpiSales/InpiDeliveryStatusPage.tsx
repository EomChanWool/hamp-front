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
import type { ColumnDef } from '@tanstack/react-table';
import { Panel } from '@/components/card/Panel';
import { CusTable } from '@/components/table/CusTable';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import Spinner from '@/components/common/Spinner';
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from '@/api/sales/BusinessPartner';
import {
  FiberDeliveryApi,
  type FiberDeliveryRevenueOrder,
  type FiberDeliveryRevenuePartner,
  type FiberDeliveryRevenueResponse,
} from '@/api/sales/FiberDelivery';
import { formatDaysToDue, formatMan, formatWon, STAGE_LABEL } from './fiberDeliveryShared';
import './FiberDelivery.css';
import './InpiDeliveryStatus.css';
import '@/App.css';

const PERIOD_TABS = [3, 6, 12];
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

type KpiTone = 'blue' | 'orange' | 'green' | 'amber';

function KpiCard({ Icon, tone, label, value, unit, sub }: {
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

/* 월별 실현 : 막대 그래프 */
const AXIS_TICK = { fill: 'var(--text-muted, #64748b)', fontSize: 12 };

function MonthlyTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const m = payload[0].payload as FiberDeliveryRevenueResponse['monthly'][number];
  return (
    <div className="fdTooltip">
      <b>{m.month.replace('-', '년 ')}월</b>
      <div className="fdTooltip__row"><span>실현 수익</span><b>{formatWon(m.amount)}원</b></div>
      <div className="fdTooltip__row"><span>납품완료</span><b>{m.count}건</b></div>
      {m.forcedCount > 0 && (
        <div className="fdTooltip__row"><span>그중 강제 마감</span><span>{m.forcedCount}건</span></div>
      )}
    </div>
  );
}

function MonthlyChart({ monthly }: { monthly: FiberDeliveryRevenueResponse['monthly'] }) {
  const rows = monthly.map((m) => ({ ...m, label: `${Number(m.month.slice(5))}월` }));
  return (
    <div className="fdChartBox">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={rows} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--fd-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--fd-axis)' }} tick={AXIS_TICK} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={AXIS_TICK} tickFormatter={(v: number) => (v ? `${+(v / 10000).toFixed(1)}만` : '0')} />
          <Tooltip cursor={{ fill: 'var(--fd-cursor)' }} content={<MonthlyTooltip />} />
          <Bar dataKey="amount" fill="var(--fd-real)" radius={[4, 4, 0, 0]} maxBarSize={36}>
            <LabelList
              dataKey="count"
              position="top"
              className="fdDataLabel"
              formatter={(v: any) => (v ? `${v}건` : '')}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* 진행 중 수주 컬럼 (납기순 고정이라 헤더 정렬은 끔) */
const ORDER_COLUMNS: ColumnDef<OpenOrderRow>[] = [
  { accessorKey: 'orderCode', header: '수주번호', enableSorting: false },
  { accessorKey: 'bpNm', header: '거래처', enableSorting: false },
  {
    id: 'stage',
    header: '진행 단계',
    cell: ({ row: { original: o } }) => (o.stage ? STAGE_LABEL[o.stage] ?? o.stage : '-'),
  },
  {
    id: 'processingFee',
    header: '가공비',
    cell: ({ row: { original: o } }) => `${formatWon(o.processingFee ?? 0)}원`,
  },
  { id: 'dueDate', header: '납기일', cell: ({ row: { original: o } }) => o.dueDate ?? '-' },
  {
    id: 'daysToDue',
    header: '남은 일수',
    cell: ({ row: { original: o } }) => (
      <span className={isOverdue(o) ? 'fdOverText' : ''}>{formatDaysToDue(o.daysToDue)}</span>
    ),
  },
];

/* 진행 중 수주 */
function OpenOrders({ stages, orders }: { stages: StageRow[]; orders: OpenOrderRow[] }) {
  const [selected, setSelected] = useState('');
  const active = stages.some((s) => s.stage === selected) ? selected : '';
  const rows = active ? orders.filter((o) => o.stage === active) : orders;
  const tabs = [
    { key: '', label: '전체', count: orders.length },
    ...stages.map((s) => ({ key: String(s.stage), label: s.label, count: s.count })),
  ];

  const overdueTotal = orders.filter(isOverdue).length;

  return (
    <>
      <div className="fdbBar">
        <div className="toggleGroup" role="group" aria-label="진행 단계 필터">
          {tabs.map((tab) => (
            <button
              key={tab.key || 'all'}
              type="button"
              className={`toggleButton${active === tab.key ? ' isActive' : ''}`}
              aria-pressed={active === tab.key}
              onClick={() => setSelected(tab.key)}
            >
              {tab.label}
              <span className="toggleCount">{tab.count}</span>
            </button>
          ))}
        </div>
        {overdueTotal > 0 && <span className="fdOverText fdbOver">납기 지남 {overdueTotal}건</span>}
      </div>
      <div className="fdbTableBox">
        <CusTable data={rows} columns={ORDER_COLUMNS} noDataMessage="진행 중인 수주가 없습니다." />
      </div>
    </>
  );
}

/* 거래처별 수익 */
const PARTNER_COLUMNS: ColumnDef<FiberDeliveryRevenuePartner>[] = [
  { accessorKey: 'bpNm', header: '거래처', enableSorting: false },
  { id: 'realized', header: '실현', cell: ({ row }) => formatMan(row.original.realized ?? 0) },
  { id: 'remaining', header: '예정', cell: ({ row }) => formatMan(row.original.remaining ?? 0) },
  {
    id: 'total',
    header: '합계',
    meta: { width: '96px' },
    cell: ({ row: { original: p } }) => <b>{formatMan((p.realized ?? 0) + (p.remaining ?? 0))}</b>,
  },
];

const PARTNER_ROWS = 5;

/** 합계 큰 순으로 자르고 나머지는 '그 외' 한 줄로 합산 (업체가 늘어도 높이 고정) */
const toTopPartners = (partners: FiberDeliveryRevenuePartner[]) => {
  const total = (p: FiberDeliveryRevenuePartner) => (p.realized ?? 0) + (p.remaining ?? 0);
  const sorted = [...partners].sort((a, b) => total(b) - total(a));
  if (sorted.length <= PARTNER_ROWS) return sorted;

  const rest = sorted.slice(PARTNER_ROWS - 1);
  return [
    ...sorted.slice(0, PARTNER_ROWS - 1),
    {
      ...rest[0],
      bpCode: 'ETC',
      bpNm: `그 외 ${rest.length}곳`,
      realized: rest.reduce((sum, p) => sum + (p.realized ?? 0), 0),
      remaining: rest.reduce((sum, p) => sum + (p.remaining ?? 0), 0),
    },
  ];
};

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

  const stageData: StageRow[] = useMemo(
    () => (data?.remainingByStage ?? []).map((s) => ({ ...s, label: STAGE_LABEL[s.stage] ?? s.stage })),
    [data],
  );

  // 진행 중 수주 - 서버가 납기 순으로 줌, 남은 일수는 집계 종료일 기준
  const openOrders: OpenOrderRow[] = useMemo(() => {
    if (!data) return [];
    return (data.orders ?? [])
      .filter(isRemaining)
      .map((o) => ({ ...o, daysToDue: calcDaysToDue(o.dueDate, data.to) }));
  }, [data]);

  const thisMonthNum = data?.to ? Number(data.to.slice(5, 7)) : new Date().getMonth() + 1;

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

      <div>
        <div className="fdFilterBar">
          <div className="toggleGroup" role="tablist" aria-label="실현 수익 기간 선택">
            {PERIOD_TABS.map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={months === m}
                className={`toggleButton${months === m ? ' isActive' : ''}`}
                onClick={() => setMonths(m)}
                disabled={isLoading}
              >
                최근 {m}개월
              </button>
            ))}
          </div>
          <p className="fdFilterDesc">
            <strong>{data.from} ~ {data.to}</strong> 확인 완료된 납품 실현 · 수주 약정 가공비 기준
          </p>
        </div>
        {isError && <div className="fdErrorBox">최신 데이터를 불러오지 못해 이전 결과를 보여주고 있습니다.</div>}
      </div>

      <div className="fdKpis" role="group" aria-label="납품 수익 요약">
        <KpiCard Icon={BanknotesIcon} tone="blue" label={`실현 수익 · 최근 ${months}개월`}
          value={formatWon(data.realizedTotal)} unit="원"
          sub={`확인 완료 ${data.realizedCount}건 (강제 마감 ${data.forcedCount}건 포함)`} />
        <KpiCard Icon={ClockIcon} tone="orange" label="남은 예정 수익"
          value={formatWon(data.remainingTotal)} unit="원"
          sub={`진행 중 수주 ${data.remainingCount}건 · 기간과 무관`} />
        <KpiCard Icon={CalendarDaysIcon} tone="green" label={`이번 달 실현 (${thisMonthNum}월)`}
          value={formatWon(data.thisMonthRealized)} unit="원"
          sub={`${data.thisMonthCount}건 확인 완료`} />
        <KpiCard Icon={ExclamationTriangleIcon} tone="amber" label="이번 달 납기 도래"
          value={formatWon(data.dueThisMonthTotal)} unit="원"
          sub={`${thisMonthNum}월 말까지 납기인 미납품 ${data.dueThisMonthCount}건 (지난 납기 포함)`} />
      </div>

      <Panel title="수익 현황">
        <div className="fdbGrid">
          <div>
            <h4 className="fdbTitle">월별 실현 수익 <small>막대 위는 납품완료 건수</small></h4>
            <MonthlyChart monthly={data.monthly ?? []} />
          </div>
          <div>
            <h4 className="fdbTitle">거래처별 수익 <small>합계 큰 순</small></h4>
            <div className="fdbTableBox">
              <CusTable
                data={toTopPartners(data.byPartner ?? [])}
                columns={PARTNER_COLUMNS}
                noDataMessage="집계할 거래처가 없습니다."
              />
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="진행 중 수주">
        <OpenOrders stages={stageData} orders={openOrders} />
      </Panel>
    </section>
  );
}