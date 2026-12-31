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
  SalesOrderApi,
  type SalesOrderPerformanceMonthly,
  type SalesOrderPerformanceOrder,
  type SalesOrderPerformancePartner,
  type SalesOrderPerformanceSummaryResponse,
} from '@/api/sales/SalesOrder';
import './SeedSales.css'; // 토글 등 식품 영업 화면 공용
import './SeedOrderPerformance.css'; // 이 페이지 전용 (sop-)
import '@/App.css';
import { Badge } from '@/components/common/Badge';

const PERIODS = [3, 6, 12];
const PARTNER_ROWS = 5;
const AXIS_TICK = { fill: 'var(--text-muted, #64748b)', fontSize: 12 };

/** 원 표시 (정수) */
const formatWon = (n?: number | null) => Math.round(n ?? 0).toLocaleString('ko-KR');

/** 짧은 금액 (만/억) */
const formatMan = (n?: number | null) => {
  const v = n ?? 0;
  if (v === 0) return '0';
  if (Math.abs(v) >= 1e8) return `${(v / 1e8).toFixed(v % 1e8 === 0 ? 0 : 1)}억`;
  return `${Math.round(v / 1e4).toLocaleString('ko-KR')}만`;
};

const formatPct = (rate?: number | null) => (rate == null ? '—' : `${rate.toFixed(1)}%`);

type OrderFilter = 'ALL' | 'OPEN' | 'DONE';

const isDone = (o: SalesOrderPerformanceOrder) => o.result === 'COMPLETED';

/** 수주 금액 큰 순으로 자르고 나머지는 '그 외' 한 줄로 합산 */
const toTopPartners = (partners: SalesOrderPerformancePartner[]): SalesOrderPerformancePartner[] => {
  const sorted = [...partners].sort((a, b) => (b.orderedAmount ?? 0) - (a.orderedAmount ?? 0));
  if (sorted.length <= PARTNER_ROWS) return sorted;

  const rest = sorted.slice(PARTNER_ROWS - 1);
  const sum = (pick: (p: SalesOrderPerformancePartner) => number) =>
    rest.reduce((acc, p) => acc + (pick(p) ?? 0), 0);
  const orderedAmount = sum((p) => p.orderedAmount);
  const completedAmount = sum((p) => p.completedAmount);

  return [
    ...sorted.slice(0, PARTNER_ROWS - 1),
    {
      bpCode: 'ETC',
      bpNm: `그 외 ${rest.length}곳`,
      orderedAmount,
      orderedCount: sum((p) => p.orderedCount),
      completedAmount,
      completedCount: sum((p) => p.completedCount),
      completionRate: orderedAmount ? (completedAmount / orderedAmount) * 100 : null,
    },
  ];
};

const ORDER_COLUMNS: ColumnDef<SalesOrderPerformanceOrder>[] = [
  { accessorKey: 'orderCode', header: '수주번호', enableSorting: false },
  { accessorKey: 'bpNm', header: '거래처', enableSorting: false },
  { id: 'status',
    header: '상태',
    cell: ({ row }) => {
      const done = isDone(row.original);
      return (
        <Badge tone={done ? 'good' : "info"}>
          {done ? '완료' : "진행 중"}
        </Badge>
      )
    }
  },
  { id: 'amount', header: '수주금액', cell: ({ row }) => `${formatWon(row.original.orderAmount)}원` },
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
    <div className={`sopKpi sopKpi--${tone}`}>
      <div className="sopKpi__top">
        <span className="sopKpi__icon" aria-hidden><Icon /></span>
        <span className="sopKpi__label">{label}</span>
      </div>
      <strong className="sopKpi__value">
        {value}
        {unit && <small> {unit}</small>}
      </strong>
      <span className="sopKpi__sub">{sub}</span>
    </div>
  );
}

function MonthlyChart({ monthly }: { monthly: SalesOrderPerformanceMonthly[] }) {
  const rows = monthly.map((m) => ({
    ...m,
    label: `${Number(m.month.slice(5))}월`,
    openAmount: Math.max(0, (m.orderedAmount ?? 0) - (m.completedAmount ?? 0)),
  }));

  // 높이가 0인 막대에는 라벨이 안 그려지므로, 막대 맨 위 칸(진행 중이 없으면 완료)에 완료율을 붙인다
  const rateLabel = (m: SalesOrderPerformanceMonthly) =>
    m.orderedAmount > 0 && m.completionRate != null ? `${Math.floor(m.completionRate)}%` : '';
  const labelProps = { position: 'top', className: 'sopDataLabel', fill: 'var(--text-heading)' } as const;

  return (
    <div className="sopChartBox">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={rows} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--sop-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--sop-axis)' }} tick={AXIS_TICK} />
          <YAxis
            width={56}
            tickLine={false}
            axisLine={false}
            tick={AXIS_TICK}
            tickFormatter={(v: number) => (v ? `${(+(v / 10000).toFixed(1)).toLocaleString('ko-KR')}만` : '0')}
          />
          <Tooltip
            cursor={{ fill: 'var(--sop-cursor)' }}
            formatter={(v: any, name: any) => [`${formatWon(Number(v))}원`, name]}
          />
          <Bar dataKey="completedAmount" name="완료" stackId="m" fill="var(--sop-done)" maxBarSize={36}>
            <LabelList {...labelProps} valueAccessor={(e: any) => (e.payload.openAmount > 0 ? '' : rateLabel(e.payload))} />
          </Bar>
          <Bar dataKey="openAmount" name="진행 중" stackId="m" fill="var(--sop-open)" maxBarSize={36}>
            <LabelList {...labelProps} valueAccessor={(e: any) => (e.payload.openAmount > 0 ? rateLabel(e.payload) : '')} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** 거래처별 막대 - 전체 길이는 수주 금액(가장 큰 거래처 기준), 진한 부분은 완료 금액 */
function PartnerRank({ partners }: { partners: SalesOrderPerformancePartner[] }) {
  const rows = toTopPartners(partners);
  if (rows.length === 0) return <p className="sopEmpty">조건에 맞는 수주가 없습니다.</p>;

  const max = Math.max(1, ...rows.map((p) => p.orderedAmount ?? 0));
  const toWidth = (amount: number) => `${(Math.max(0, amount) / max) * 100}%`;

  return (
    <ul className="sopRank">
      {rows.map((p) => {
        const ordered = p.orderedAmount ?? 0;
        const completed = p.completedAmount ?? 0;
        return (
          <li key={p.bpCode} className="sopRank__row">
            <span className="sopRank__name" title={p.bpNm}>{p.bpNm}</span>
            <span
              className="sopRank__bar"
              title={`완료 ${formatWon(completed)}원 / 수주 ${formatWon(ordered)}원`}
              aria-hidden
            >
              <i className="isDone" style={{ width: toWidth(completed) }} />
              <i className="isOpen" style={{ width: toWidth(ordered - completed) }} />
            </span>
            <span className="sopRank__num">
              {formatMan(completed)} / {formatMan(ordered)}
              <small>{formatPct(p.completionRate)}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function OrderList({ orders }: { orders: SalesOrderPerformanceOrder[] }) {
  const [filter, setFilter] = useState<OrderFilter>('ALL');
  const open = orders.filter((o) => !isDone(o));
  const done = orders.filter(isDone);
  const lists: Record<OrderFilter, SalesOrderPerformanceOrder[]> = { ALL: [...open, ...done], OPEN: open, DONE: done };
  const tabs: { key: OrderFilter; label: string }[] = [
    { key: 'ALL', label: '전체' },
    { key: 'OPEN', label: '진행 중'},
    { key: 'DONE', label: '완료' },
  ];

  return (
    <>
      <div className="toggleGroup sopToggle" role="group" aria-label="수주 상태 필터">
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
      <div className="sopTableBox">
        <CusTable data={lists[filter]} columns={ORDER_COLUMNS} noDataMessage="조건에 맞는 수주가 없습니다." />
      </div>
    </>
  );
}

export function SeedOrderPerformancePage() {
  const [months, setMonths] = useState(6);
  const [bpCode, setBpCode] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);
  const [data, setData] = useState<SalesOrderPerformanceSummaryResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const bpRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    BusinessPartnerApi.getOptions(BP_DIVISION.FOOD)
      .then((res) => setBpOptions(res.data ?? []))
      .catch((error) => console.error('거래처 옵션 조회 실패:', error));
  }, []);

  useEffect(() => {
    // 이전 요청이 늦게 도착해 최신 결과를 덮어쓰는 것을 방지
    let cancelled = false;
    const fetchSummary = async () => {
      setIsLoading(true);
      setIsError(false);
      try {
        const res = await SalesOrderApi.getPerformanceSummary({ months, bpCode: bpCode || undefined });
        if (!cancelled && res?.data) setData(res.data);
      } catch (error) {
        if (!cancelled) {
          console.error('식품 수주실적 집계 조회 실패:', error);
          setIsError(true);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchSummary();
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

  /** 납기 빠른 순 (납기 없는 수주는 맨 뒤) */
  const orders = useMemo(
    () => [...(data?.orders ?? [])].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')),
    [data],
  );

  if (!data) {
    return (
      <section className="screenStack sopScope">
        <div className="sopStateBox">
          {isError ? '수주실적현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' : <Spinner />}
        </div>
      </section>
    );
  }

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
  ];

  return (
    <section className={`screenStack sopScope${isLoading ? ' screenStack--loading' : ''}`}>
      <SearchBand
        fields={searchFields}
        onSearch={() => {
          setBpCode(bpRef.current?.value ?? '');
          setReloadKey((k) => k + 1);
        }}
        onReset={() => setBpCode('')}
      />

      <div className="sopFilterBar">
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
        <p className="sopFilterDesc"><strong>{data.from} ~ {data.to}</strong> 수주분</p>
      </div>
      {isError && <div className="sopErrorBox">최신 데이터를 불러오지 못해 이전 결과를 보여주고 있습니다.</div>}

      <div className="sopKpis" role="group" aria-label="수주실적 요약">
        <KpiCard Icon={BanknotesIcon} tone="blue" label="수주 금액" value={formatWon(data.orderedTotal)} unit="원"
          sub={`수주 ${data.orderedCount}건`} />
        <KpiCard Icon={CheckCircleIcon} tone="green" label="완료 금액" value={formatWon(data.completedTotal)} unit="원"
          sub={`납품완료 ${data.completedCount}건`} />
        <KpiCard Icon={ClockIcon} tone="orange" label="진행 중 금액" value={formatWon(data.inProgressTotal)} unit="원"
          sub={`납품 전 ${data.inProgressCount}건`} />
        <KpiCard Icon={CalendarDaysIcon} tone="amber" label="평균 소요일"
          value={data.avgLeadDays == null ? '—' : data.avgLeadDays.toFixed(1)}
          unit={data.avgLeadDays == null ? undefined : '일'} sub="수주일~납품완료일 (완료 건)" />
      </div>

      <Panel title="실적 현황">
        <dl className="sopStats">
          {stats.map((s) => (
            <div key={s.label} className="sopStat">
              <dt>{s.label}</dt>
              <dd className="sopStat__value">{formatPct(s.rate)}</dd>
              <dd className="sopStat__desc">{s.desc}</dd>
              <dd className="sopStat__track" aria-hidden>
                <i style={{ width: `${Math.min(100, Math.max(0, s.rate ?? 0))}%` }} />
              </dd>
            </div>
          ))}
        </dl>
        <div className="sopGrid">
          <div>
            <h4 className="sopTitle">수주월별 실적 <small>진한 색 완료, 연한 색 진행 중, 숫자는 완료율</small></h4>
            <MonthlyChart monthly={data.monthly ?? []} />
          </div>
          <div>
            <h4 className="sopTitle">거래처별 실적 <small>수주 금액 큰 순</small></h4>
            <PartnerRank partners={data.byPartner ?? []} />
          </div>
        </div>
      </Panel>

      <Panel title="수주 내역">
        <OrderList orders={orders} />
      </Panel>
    </section>
  );
}
