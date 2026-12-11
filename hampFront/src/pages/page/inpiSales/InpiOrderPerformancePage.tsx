import { useEffect, useMemo, useRef, useState } from 'react';
import { BanknotesIcon, CalendarDaysIcon, CheckCircleIcon, ClockIcon } from '@heroicons/react/24/outline';
import {
  Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { ColumnDef } from '@tanstack/react-table';
import { Panel } from '@/components/card/Panel';
import { CusTable } from '@/components/table/CusTable';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import Spinner from '@/components/common/Spinner';
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from '@/api/sales/BusinessPartner';
import {
  FiberSalesOrderApi,
  type FiberSalesOrderPerformanceOrder,
  type FiberSalesOrderPerformancePartner,
  type FiberSalesOrderPerformanceResponse,
} from '@/api/sales/FiberSalesOrder';
import { formatMan, formatWon } from './fiberDeliveryShared';
import './FiberDelivery.css';
import './InpiDeliveryStatus.css'; // fdb- 레이아웃 공용
import './InpiOrderPerformance.css';
import '@/App.css';

const PERIODS = [3, 6, 12];
const PARTNER_ROWS = 5;
const AXIS_TICK = { fill: 'var(--text-muted, #64748b)', fontSize: 12 };
const formatPct = (rate?: number | null) => (rate == null ? '—' : `${rate.toFixed(1)}%`);

type OrderRow = FiberSalesOrderPerformanceOrder & { partnerName: string };
type OrderFilter = 'ALL' | 'OPEN' | 'DONE';

const isDone = (o: FiberSalesOrderPerformanceOrder) => o.result === 'COMPLETED';

/** 합계 큰 순으로 자르고 나머지는 '그 외' 한 줄로 합산 */
const toTopPartners = (partners: FiberSalesOrderPerformancePartner[]) => {
  const sorted = [...partners].sort((a, b) => (b.orderedAmount ?? 0) - (a.orderedAmount ?? 0));
  if (sorted.length <= PARTNER_ROWS) return sorted;

  const rest = sorted.slice(PARTNER_ROWS - 1);
  const ordered = rest.reduce((sum, p) => sum + (p.orderedAmount ?? 0), 0);
  const completed = rest.reduce((sum, p) => sum + (p.completedAmount ?? 0), 0);
  return [
    ...sorted.slice(0, PARTNER_ROWS - 1),
    {
      ...rest[0],
      bpCode: 'ETC',
      bpNm: `그 외 ${rest.length}곳`,
      orderedAmount: ordered,
      completedAmount: completed,
      completionRate: ordered ? (completed / ordered) * 100 : rest[0].completionRate,
    },
  ];
};

const PARTNER_COLUMNS: ColumnDef<FiberSalesOrderPerformancePartner>[] = [
  { accessorKey: 'bpNm', header: '거래처', enableSorting: false },
  { id: 'ordered', header: '수주', cell: ({ row }) => formatMan(row.original.orderedAmount ?? 0) },
  { id: 'completed', header: '완료', cell: ({ row }) => formatMan(row.original.completedAmount ?? 0) },
  { id: 'rate', header: '완료율', meta: { width: '96px' }, cell: ({ row }) => <b>{formatPct(row.original.completionRate)}</b> },
];

const ORDER_COLUMNS: ColumnDef<OrderRow>[] = [
  { accessorKey: 'orderCode', header: '수주번호', enableSorting: false },
  { accessorKey: 'partnerName', header: '거래처', enableSorting: false },
  {
    id: 'status',
    header: '상태',
    cell: ({ row: { original: o } }) => (isDone(o) ? (o.deliveryType === 'FORCED' ? '강제 마감' : '완료') : '진행 중'),
  },
  { id: 'fee', header: '가공비', cell: ({ row }) => `${formatWon(row.original.processingFee ?? 0)}원` },
  { id: 'dueDate', header: '납기일', cell: ({ row }) => row.original.dueDate ?? '-' },
];

function KpiCard({ Icon, tone, label, value, unit, sub }: {
  Icon: typeof BanknotesIcon;
  tone: 'blue' | 'orange' | 'green' | 'amber';
  label: string;
  value: string;
  unit?: string;
  sub: string;
}) {
  return (
    <div className={`fdKpi fdKpi--${tone}`}>
      <div className="fdKpi__top">
        <span className="fdKpi__icon" aria-hidden><Icon /></span>
        <span className="fdKpi__label">{label}</span>
      </div>
      <strong className="fdKpi__value">
        {value}
        {unit && <small> {unit}</small>}
      </strong>
      <span className="fdKpi__sub">{sub}</span>
    </div>
  );
}

function MonthlyChart({ monthly }: { monthly: FiberSalesOrderPerformanceResponse['monthly'] }) {
  const rows = monthly.map((m) => ({
    ...m,
    label: `${Number(m.month.slice(5))}월`,
    openAmount: Math.max(0, (m.orderedAmount ?? 0) - (m.completedAmount ?? 0)),
  }));

  return (
    <div className="fdChartBox">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={rows} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--fd-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--fd-axis)' }} tick={AXIS_TICK} />
          <YAxis
            width={56}
            tickLine={false}
            axisLine={false}
            tick={AXIS_TICK}
            tickFormatter={(v: number) => (v ? `${+(v / 10000).toFixed(1)}만` : '0')}
          />
          <Tooltip
            cursor={{ fill: 'var(--fd-cursor)' }}
            formatter={(v: any, name: any) => [`${formatWon(Number(v))}원`, name]}
          />
          <Bar dataKey="completedAmount" name="완료" stackId="m" fill="var(--fd-real)" maxBarSize={36} />
          <Bar dataKey="openAmount" name="진행 중" stackId="m" fill="var(--fop-open)" maxBarSize={36}>
            <LabelList
              position="top"
              className="fdDataLabel"
              valueAccessor={(entry: any) =>
                entry.payload.orderedAmount > 0 && entry.payload.completionRate != null
                  ? `${Math.floor(entry.payload.completionRate)}%`
                  : ''
              }
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function OrderList({ orders }: { orders: OrderRow[] }) {
  const [filter, setFilter] = useState<OrderFilter>('ALL');
  const open = orders.filter((o) => !isDone(o));
  const done = orders.filter(isDone);
  const lists: Record<OrderFilter, OrderRow[]> = { ALL: [...open, ...done], OPEN: open, DONE: done };
  const tabs: { key: OrderFilter; label: string }[] = [
    { key: 'ALL', label: '전체' },
    { key: 'OPEN', label: '진행 중' },
    { key: 'DONE', label: '완료' },
  ];

  return (
    <>
      <div className="toggleGroup fopToggle" role="group" aria-label="수주 상태 필터">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`toggleButton${filter === tab.key ? ' isActive' : ''}`}
            aria-pressed={filter === tab.key}
            onClick={() => setFilter(tab.key)}
          >
            {tab.label}
            <span className="toggleCount">{lists[tab.key].length}</span>
          </button>
        ))}
      </div>
      <div className="fdbTableBox">
        <CusTable data={lists[filter]} columns={ORDER_COLUMNS} noDataMessage="조건에 맞는 수주가 없습니다." />
      </div>
    </>
  );
}

export function InpiOrderPerformancePage() {
  const [months, setMonths] = useState(6);
  const [bpCode, setBpCode] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);
  const [data, setData] = useState<FiberSalesOrderPerformanceResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const bpRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    BusinessPartnerApi.getOptions(BP_DIVISION.FIBER)
      .then((res) => setBpOptions(res.data ?? []))
      .catch((error) => console.error('거래처 옵션 조회 실패:', error));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const fetchPerformance = async () => {
      setIsLoading(true);
      setIsError(false);
      try {
        const res = await FiberSalesOrderApi.getPerformance({ months, bpCode: bpCode || undefined });
        if (!cancelled && res?.data) setData(res.data);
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

  const orders: OrderRow[] = useMemo(() => {
    const names = new Map((data?.byPartner ?? []).map((p) => [p.bpCode, p.bpNm]));
    return (data?.orders ?? [])
      .filter((o) => o.result !== 'CANCELLED')
      .map((o) => ({ ...o, partnerName: names.get(o.bpCode) ?? o.bpCode }))
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  }, [data]);

  if (!data) {
    return (
      <section className="screenStack fdScope">
        <div className="fdStateBox">
          {isError ? '수주실적현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' : <Spinner />}
        </div>
      </section>
    );
  }

  const normalRate = data.completedCount > 0
    ? ((data.completedCount - data.forcedCount) / data.completedCount) * 100
    : null;

  const withDueCount = orders.filter((o) => isDone(o) && o.dueDate).length;
  const stats = [
    {
      label: '완료율',
      rate: data.completionRate,
      desc: `수주 ${formatMan(data.orderedTotal)} 중 ${formatMan(data.completedTotal)} 완료`,
    },
    {
      label: '납기 준수율',
      rate: data.onTimeRate,
      desc: withDueCount ? `납기 지정 ${withDueCount}건 중 ${data.onTimeCount}건 준수` : '대상 없음',
    },
    {
      label: '정상 납품 비율',
      rate: normalRate,
      desc: data.completedCount
        ? `완료 ${data.completedCount}건 중 강제 마감 ${data.forcedCount}건`
        : '대상 없음',
    },
  ];

  return (
    <section className={`screenStack fdScope${isLoading ? ' screenStack--loading' : ''}`}>
      <SearchBand
        fields={searchFields}
        onSearch={() => {
          setBpCode(bpRef.current?.value ?? '');
          setReloadKey((k) => k + 1);
        }}
        onReset={() => setBpCode('')}
      />

      <div className="fdFilterBar">
        <div className="toggleGroup" role="group" aria-label="수주실적 기간 선택">
          {PERIODS.map((m) => (
            <button
              key={m}
              type="button"
              className={`toggleButton${months === m ? ' isActive' : ''}`}
              aria-pressed={months === m}
              onClick={() => setMonths(m)}
              disabled={isLoading}
            >
              최근 {m}개월
            </button>
          ))}
        </div>
        <p className="fdFilterDesc"><strong>{data.from} ~ {data.to}</strong> 수주분</p>
      </div>
      {isError && <div className="fdErrorBox">최신 데이터를 불러오지 못해 이전 결과를 보여주고 있습니다.</div>}

      <div className="fdKpis" role="group" aria-label="수주실적 요약">
        <KpiCard Icon={BanknotesIcon} tone="blue" label="수주 금액" value={formatWon(data.orderedTotal)} unit="원"
          sub={`수주 ${data.orderedCount}건${data.cancelledCount > 0 ? ` · 취소 ${data.cancelledCount}건 제외` : ''}`} />
        <KpiCard Icon={CheckCircleIcon} tone="green" label="완료 금액" value={formatWon(data.completedTotal)} unit="원"
          sub={`납품완료 ${data.completedCount}건 (강제 마감 ${data.forcedCount}건 포함)`} />
        <KpiCard Icon={ClockIcon} tone="orange" label="진행 중 금액" value={formatWon(data.inProgressTotal)} unit="원"
          sub={`납품 전 ${data.inProgressCount}건`} />
        <KpiCard Icon={CalendarDaysIcon} tone="amber" label="평균 소요일"
          value={data.avgLeadDays == null ? '—' : data.avgLeadDays.toFixed(1)}
          unit={data.avgLeadDays == null ? undefined : '일'} sub="수주일~납품완료일 (완료 건)" />
      </div>

      <Panel title="실적 현황">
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
            <h4 className="fdbTitle">수주월별 실적 <small>진한 색 완료, 연한 색 진행 중, 숫자는 완료율</small></h4>
            <MonthlyChart monthly={data.monthly ?? []} />
          </div>
          <div>
            <h4 className="fdbTitle">거래처별 실적 <small>수주 금액 큰 순</small></h4>
            <div className="fdbTableBox">
              <CusTable data={toTopPartners(data.byPartner ?? [])} columns={PARTNER_COLUMNS}
                noDataMessage="조건에 맞는 수주가 없습니다." />
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="수주 내역">
        <OrderList orders={orders} />
      </Panel>
    </section>
  );
}