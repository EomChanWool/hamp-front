import { useEffect, useState } from 'react'
import { ChevronRightIcon } from '@heroicons/react/24/outline'
import { Badge } from '@components/common/Badge'
import type {
  ProductionManagerResponse,
  ProductionOrderLineResponse,
  ProductionOrderResponse,
  ProductionRunningWorkResponse,
} from '@/api/seed/ProductionStatus'
import type { StatusTone } from '@/types'
import './FoodProductionStatus.css'

/** 식품 작업지시 상태 (섬유의 WAITING/IN_PROGRESS/COMPLETED 와 코드값이 다름) */
const FOOD_WO_STATUS_LABEL: Record<string, string> = {
  WAIT: '대기',
  PROGRESS: '진행중',
  DONE: '완료',
  DELAY: '지연',
}

const FOOD_WO_STATUS_TONE: Record<string, StatusTone> = {
  WAIT: 'muted',
  PROGRESS: 'info',
  DONE: 'good',
  DELAY: 'danger',
}

/** 수량 표시 (값이 없으면 '-') */
const fmt = (n: number | null | undefined) =>
  n == null ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 1 })

const elapsed = (m: number) =>
  m < 60
    ? `${m}분`
    : m < 1440
      ? `${Math.floor(m / 60)}시간 ${m % 60}분`
      : `${Math.floor(m / 1440)}일 ${Math.floor((m % 1440) / 60)}시간`

/** 납기 태그 (0 = 오늘, 음수 = 지남, null = 납기 없음) */
function dueTag(dueDays: number | null, dueDate: string | null) {
  const md = dueDate ? ` · ${dueDate.slice(5).replace('-', '/')}` : ''
  if (dueDays == null) return { cls: 'muted', text: '납기 없음' }
  if (dueDays < 0) return { cls: 'late', text: `납기 ${-dueDays}일 지남${md}` }
  if (dueDays === 0) return { cls: 'soon', text: `납기 오늘${md}` }
  return { cls: dueDays <= 2 ? 'soon' : 'ok', text: `D-${dueDays}${md}` }
}

// ── 수주 목록 (거래처 중심) ─────────────────────────────────────

export type ViewMode = 'order' | 'manager'
type Order = ProductionOrderResponse
type Running = ProductionRunningWorkResponse

const managerName = (work: Running) => (work.managerId ? work.managerNm || work.managerId : '미지정')

/**
 * 포장(LOT/박스 발급)이 끝난 산출품목 수.
 * 작업지시가 DONE이면 예정 산출량에 못 미쳐도 그 수량이 최종 산출량이므로 완료로 센다.
 * 수율 미확정 품목은 진행률이 항상 null이라 작업지시가 DONE이 되어야 완료로 잡힌다.
 */
function packedOf(order: Order): { text: string; tone: StatusTone } {
  const total = order.lines.length
  if (total === 0) return { text: '-', tone: 'muted' }

  const done = order.workStatus === 'DONE' ? total : order.lines.filter((l) => (l.progressPercent ?? 0) >= 100).length
  return { text: `${done}/${total}`, tone: done === total ? 'good' : done === 0 ? 'muted' : 'info' }
}

function Bar({ pct, label }: { pct: number; label: string }) {
  const width = Math.max(0, Math.min(100, pct))
  return (
    <span
      className="fdp-bar"
      role="progressbar"
      aria-label={label}
      aria-valuenow={width}
      aria-valuetext={`${pct}%`}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i className={pct > 100 ? 'is-over' : ''} style={{ width: `${width}%` }} />
    </span>
  )
}

/**
 * 산출품목 카드 - 품목마다 단위(kg/L)가 달라 합산하지 않고 각자 표시한다.
 * 수율 미확정 품목(씨드/농축)은 예정 산출량·진행률이 항상 null이므로 '산출량 미확정'으로 표시한다.
 */
function LineCard({ line }: { line: ProductionOrderLineResponse }) {
  const confirmed = line.yieldConfirmed
  const pct = line.progressPercent ?? 0
  const pctClass = !confirmed ? 'is-unconfirmed' : pct > 100 ? 'is-over' : ''

  return (
    <div className={`fdp-line${confirmed ? '' : ' is-unconfirmed'}`}>
      <div className="fdp-line__head">
        <b className="fdp-line__nm" title={line.itemNm}>
          {line.itemNm}
        </b>
        <strong className={pctClass}>{confirmed ? `${fmt(pct)}%` : '산출량 미확정'}</strong>
      </div>

      <div className="fdp-line__progress">
        {confirmed ? (
          <Bar pct={pct} label={`${line.itemNm} 진행률`} />
        ) : (
          // 진행률이 없는 품목이라 progressbar가 아닌 장식용 회색 막대만 그린다
          <span className="fdp-bar" aria-hidden="true">
            <i className="is-unconfirmed" style={{ width: '100%' }} />
          </span>
        )}
      </div>

      <div className="fdp-line__stats">
        <span>
          <small>생산량</small>
          <b>
            {fmt(line.producedQty)}
            {line.unit}
          </b>
        </span>
        <span>
          <small>예정 산출량</small>
          <b>{confirmed ? `${fmt(line.expectedOutputQty)}${line.expectedOutputQty == null ? '' : line.unit}` : '미확정'}</b>
        </span>
        <span>
          <small>단위</small>
          <b>{line.unit}</b>
        </span>
      </div>
    </div>
  )
}

function OrderRow({
  order,
  running,
  open,
  onToggle,
}: {
  order: Order
  running?: Running
  open: boolean
  onToggle: () => void
}) {
  const pct = order.progressPercent // 작업지시가 없거나 입고 원물이 없으면 null
  const over = (pct ?? 0) > 100
  const due = dueTag(order.dueDays, order.dueDate)
  const packed = packedOf(order)
  // 입고 총량이 있는데 투입이 null이면 아직 전처리 실적이 없는 것이므로 0으로 표시
  const inputQty = order.instructQtySum == null ? order.inputQty : (order.inputQty ?? 0)
  const hasQty = inputQty != null || order.instructQtySum != null

  return (
    <li className={`fdp-item${running ? ' is-running' : ''}`}>
      <button type="button" className="fdp-row" aria-expanded={open} onClick={onToggle}>
        <ChevronRightIcon className="fdp-chev" aria-hidden="true" />

        <span className="fdp-bp">
          <b>{order.bpNm}</b>
          <small>
            {order.orderCode}
            {order.workId ? ` · ${order.workId}` : ''}
          </small>
        </span>


        <span className="fdp-progress">
          <Bar pct={pct ?? 0} label={`${order.orderCode} 원물 투입률`} />
          <b className={over ? 'is-over' : ''}>{pct == null ? '-' : `${fmt(pct)}%`}</b>
        </span>

        <span className="fdp-pack" title="포장(LOT/박스 발급)이 끝난 산출품목 수">
          <small>포장</small>
          <Badge tone={packed.tone}>{packed.text}</Badge>
        </span>

        <span className="fdp-qty">
          {hasQty ? (
            <>
              <b>{fmt(inputQty)}</b> / {fmt(order.instructQtySum)}kg
            </>
          ) : (
            '-'
          )}
        </span>

        <span className={`fdp-tag ${due.cls}`}>{due.text}</span>

        <span className="fdp-status">
          <Badge tone={order.workStatus ? (FOOD_WO_STATUS_TONE[order.workStatus] ?? 'muted') : 'muted'}>
            {order.workStatus ? (FOOD_WO_STATUS_LABEL[order.workStatus] ?? order.workStatus) : '작업지시 없음'}
          </Badge>
          {/* 담당자는 작업 중 목록에만 있으므로 진행중일 때만 상태 옆에 보여준다 */}
          {running && order.workStatus === 'PROGRESS' && (
            <span className="fdp-worker" title={`담당자 ${managerName(running)}`}>
              {managerName(running)}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="fdp-detail">
          {running && (
            <p className="fdp-now">
              <i aria-hidden="true" />
              <b>지금 작업 중 {elapsed(running.elapsedMinutes)}째</b>
              <span>
                {running.startAt ? `${running.startAt.slice(5, 16).replace('T', ' ')} 시작 · ` : ''}실적{' '}
                {running.performanceCount}줄
              </span>
            </p>
          )}

          {order.lines.length > 0 ? (
            <div className="fdp-lines">
              {order.lines.map((line, index) => (
                <LineCard key={`${line.itemCode}-${index}`} line={line} />
              ))}
            </div>
          ) : (
            <p className="fdp-empty">
              {order.workId ? '산출품목이 없습니다.' : '아직 작업지시가 등록되지 않았습니다.'}
            </p>
          )}

          {hasQty && (
            <p className="fdp-detail__foot">
              원물 투입 합계 {fmt(inputQty)}kg / {fmt(order.instructQtySum)}kg
              {over && <em>입고량보다 더 투입됨</em>}
              {order.workStatus === 'DONE' && <span>작업은 끝남 · 수주 마감 처리 대기</span>}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

/** 담당자별 보기의 한 줄 - 지금 작업 중인 작업지시 */
function RunRow({ work, order }: { work: Running; order?: Order }) {
  const pct = work.instructQtySum ? Math.round(((work.inputQty ?? 0) / work.instructQtySum) * 1000) / 10 : null
  const due = order ? dueTag(order.dueDays, order.dueDate) : null

  return (
    <li className="fdp-item is-running">
      <div className="fdp-run">
        <span className="fdp-bp">
          <b>{work.bpNm}</b>
          <small>
            {work.orderCode} · {work.workId}
          </small>
        </span>

        <span className="fdp-progress">
          <Bar pct={pct ?? 0} label={`${work.workId} 원물 투입률`} />
          <b className={(pct ?? 0) > 100 ? 'is-over' : ''}>{pct == null ? '-' : `${fmt(pct)}%`}</b>
        </span>

        <span className="fdp-qty">
          <b>{fmt(work.inputQty ?? 0)}</b> / {fmt(work.instructQtySum)}kg
        </span>

        <span className={`fdp-tag ${due?.cls ?? ''}`}>{due?.text ?? '-'}</span>

        <span className="fdp-time">
          <b>{elapsed(work.elapsedMinutes)}째</b>
          <small>
            {work.startAt ? `${work.startAt.slice(5, 16).replace('T', ' ')} 시작 · ` : ''}실적 {work.performanceCount}줄
          </small>
        </span>
      </div>
    </li>
  )
}

/** 담당자별 묶음. 담당자 집계(managers)를 먼저 깔고 지금 작업 중인 작업지시를 채운다 */
function groupByManager(managers: ProductionManagerResponse[], running: Running[]) {
  const groups = new Map<string, { name: string; stat?: ProductionManagerResponse; works: Running[] }>()

  managers.forEach((manager) =>
    groups.set(manager.managerId ?? 'unassigned', {
      name: manager.managerId ? manager.managerNm || manager.managerId : '담당자 미지정',
      stat: manager,
      works: [],
    }),
  )

  running.forEach((work) => {
    const key = work.managerId ?? 'unassigned'
    if (!groups.has(key)) {
      groups.set(key, { name: work.managerId ? managerName(work) : '담당자 미지정', works: [] })
    }
    groups.get(key)!.works.push(work)
  })

  return [...groups.entries()]
}

export function FoodOrderList({
  orders,
  managers,
  running,
  view,
  isToday,
}: {
  orders: Order[]
  managers: ProductionManagerResponse[]
  running: Running[]
  view: ViewMode
  isToday: boolean
}) {
  // 열린 orderCode 딱 하나만 저장 (null이면 모두 닫힘)
  const [openCode, setOpenCode] = useState<string | null>(null)
  const [initialized, setInitialized] = useState(false)
  const day = isToday ? '오늘' : '기준일'

  // 처음 불러왔을 때만 첫 수주를 펼친다 (자동 새로고침 때는 사용자가 연 상태 유지)
  useEffect(() => {
    if (!initialized && orders.length > 0) {
      setOpenCode(orders[0].orderCode)
      setInitialized(true)
    }
  }, [orders, initialized])

  const runningOf = (order: Order) =>
    running.find((work) => (order.workId && work.workId === order.workId) || work.orderCode === order.orderCode)

  const toggle = (code: string) => setOpenCode((prev) => (prev === code ? null : code))

  const rows = (list: Order[]) => (
    <ul className="fdp-list">
      {list.map((order) => (
        <OrderRow
          key={order.orderCode}
          order={order}
          running={runningOf(order)}
          open={openCode === order.orderCode}
          onToggle={() => toggle(order.orderCode)}
        />
      ))}
    </ul>
  )

  const header = (
    <div className="fdp-cols" aria-hidden="true">
      <span />
      <span>거래처</span>
      <span>원물 투입률</span>
      <span>포장</span>
      <span>투입 / 입고(원물)</span>
      <span>납기</span>
      <span>상태</span>
    </div>
  )

  if (view === 'order') {
    return orders.length === 0 ? (
      <p className="fdp-empty">진행 중인 수주가 없습니다.</p>
    ) : (
      <>
        {header}
        {rows(orders)}
      </>
    )
  }

  const groups = groupByManager(managers, running)

  if (groups.length === 0) {
    return <p className="fdp-empty">{day} 할 일이 있는 담당자가 없습니다.</p>
  }

  return (
    <>
      <div className="fdp-cols is-run" aria-hidden="true">
        <span>거래처</span>
        <span>원물 투입률</span>
        <span>투입 / 입고(원물)</span>
        <span>납기</span>
        <span>작업 시간</span>
      </div>

      {groups.map(([key, group]) => (
        <section className="fdp-group" key={key}>
          <header className="fdp-group__head">
            <h3>{group.name}</h3>

            {group.stat && (
              <p>
                <span>
                  진행중 누적 투입 <b>{fmt(group.stat.inputQty)}kg</b>
                </span>
                <span>
                  {day} 완료 실적 {group.stat.performanceCount}줄
                </span>
                <span>작업 중 {group.stat.inProgressCount}</span>
                <span>남은 작업 {group.stat.remainingCount}</span>
              </p>
            )}
          </header>

          {group.works.length > 0 ? (
            <ul className="fdp-list">
              {group.works.map((work) => (
                <RunRow key={work.workId} work={work} order={orders.find((order) => order.workId === work.workId)} />
              ))}
            </ul>
          ) : (
            <p className="fdp-empty fdp-group__empty">지금 작업 중인 건이 없습니다.</p>
          )}
        </section>
      ))}

      <p className="fdp-empty fdp-groupNote">대기·완료 작업은 수주별 보기에서 확인할 수 있습니다.</p>
    </>
  )
}
