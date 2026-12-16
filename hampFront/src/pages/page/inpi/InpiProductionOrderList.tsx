import { useEffect, useState } from 'react'
import { ChevronRightIcon } from '@heroicons/react/24/outline'
import { Badge } from '@components/common/Badge'
import type {
  FiberProductionInProgressResponse,
  FiberProductionManagerResponse,
  FiberProductionOrderResponse,
} from '@/api/inpi/FiberProductionStatus'
import { FIBER_WO_STATUS_LABEL, FIBER_WO_STATUS_TONE } from '@/utils/fiberWorkOrder'
import './InpiProductionOrderList.css'

const fmt = (n: number | null | undefined) =>
  Number(n ?? 0).toLocaleString('ko-KR', { maximumFractionDigits: 1 })

const elapsed = (m: number) =>
  m < 60
    ? `${m}분`
    : m < 1440
      ? `${Math.floor(m / 60)}시간 ${m % 60}분`
      : `${Math.floor(m / 1440)}일 ${Math.floor((m % 1440) / 60)}시간`

/** 납기 태그 (0 = 오늘, 음수 = 지남, null = 납기 없음) */
function dueTag(dueDays: number | null, dueDate: string) {
  const md = dueDate ? ` · ${dueDate.slice(5).replace('-', '/')}` : ''
  if (dueDays == null) return { cls: 'muted', text: '납기 없음' }
  if (dueDays < 0) return { cls: 'late', text: `납기 ${-dueDays}일 지남${md}` }
  if (dueDays === 0) return { cls: 'soon', text: `납기 오늘${md}` }
  return { cls: dueDays <= 2 ? 'soon' : 'ok', text: `D-${dueDays}${md}` }
}

// ── 수주 목록 (거래처 중심) ─────────────────────────────────────

export type ViewMode = 'order' | 'manager'
type Order = FiberProductionOrderResponse
type Running = FiberProductionInProgressResponse

const managerName = (work: Running) => (work.managerId ? work.managerNm || work.managerId : '미지정')

function Bar({ pct, label }: { pct: number; label: string }) {
  return (
    <span
      className="fpl-bar"
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i className={pct > 100 ? 'is-over' : ''} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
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
  const pct = order.progressPercent ?? 0
  const due = dueTag(order.dueDays, order.dueDate)

  return (
    <li className={`fpl-item${running ? ' is-running' : ''}`}>
      <button type="button" className="fpl-row" aria-expanded={open} onClick={onToggle}>
        <ChevronRightIcon className="fpl-chev" aria-hidden="true" />

        <span className="fpl-bp">
          <b>{order.bpNm}</b>
          <small>
            {order.orderCode}
            {order.workId ? ` · ${order.workId}` : ''}
          </small>
        </span>


        <span className="fpl-progress">
          <Bar pct={pct} label={`${order.orderCode} 진행률`} />
          <b className={pct > 100 ? 'is-over' : ''}>{fmt(pct)}%</b>
        </span>

        <span className="fpl-qty">
          <b>{fmt(order.completedInputQty)}</b> / {fmt(order.allocatedQty)}kg
        </span>

        <span className={`fpl-tag ${due.cls}`}>{due.text}</span>

        <span className="fpl-status">
          <Badge tone={order.workStatus ? (FIBER_WO_STATUS_TONE[order.workStatus] ?? 'muted') : 'muted'}>
            {order.workStatus ? (FIBER_WO_STATUS_LABEL[order.workStatus] ?? order.workStatus) : '작업지시 없음'}
          </Badge>
          {/* 담당자는 작업 중 목록에만 있으므로 진행중일 때만 상태 옆에 보여준다 */}
          {running && order.workStatus === 'IN_PROGRESS' && (
            <span className="fpl-worker" title={`담당자 ${managerName(running)}`}>
              {managerName(running)}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="fpl-detail">
          {running && (
            <p className="fpl-now">
              <i aria-hidden="true" />
              <b>지금 작업 중 {elapsed(running.elapsedMinutes)}째</b>
              <span>
                {running.startAt.slice(5, 16).replace('T', ' ')} 시작 · 실적 {running.performanceCount}줄
              </span>
            </p>
          )}

          <div className="fpl-lines">
            {order.lines.map((line) => (
              <div className="fpl-line" key={line.productItemCode}>
                <div className="fpl-line__head">
                  <b className="fpl-line__nm" title={line.productItemNm}>
                    {line.productItemNm}
                  </b>
                  <strong className={line.progressPercent > 100 ? 'is-over' : ''}>
                    {fmt(line.progressPercent)}%
                  </strong>
                </div>

                <div className="fpl-line__progress">
                  <Bar pct={line.progressPercent ?? 0} label={line.productItemNm} />
                </div>

                <div className="fpl-line__stats">
                  <span>
                    <small>투입량</small>
                    <b>{fmt(line.completedInputQty)}kg</b>
                  </span>
                  <span>
                    <small>배분량</small>
                    <b>{fmt(line.allocatedQty)}kg</b>
                  </span>
                  <span>
                    <small>생산량</small>
                    <b>{fmt(line.outputQty)}kg</b>
                  </span>
                </div>
              </div>
            ))}
          </div>

          <p className="fpl-detail__foot">
            생산 합계 {fmt(order.outputQty)}kg
            {pct > 100 && <em>배분보다 더 투입됨</em>}
            {order.workStatus === 'COMPLETED' && <span>작업은 끝남 · 수주 마감 처리 대기</span>}
          </p>
        </div>
      )}
    </li>
  )
}

/** 담당자별 보기의 한 줄 - 지금 작업 중인 작업지시 */
function RunRow({ work, order }: { work: Running; order?: Order }) {
  const pct = work.requestInputQty ? Math.round(((work.inputQty ?? 0) / work.requestInputQty) * 1000) / 10 : null
  const due = order ? dueTag(order.dueDays, order.dueDate) : null

  return (
    <li className="fpl-item is-running">
      <div className="fpl-run">
        <span className="fpl-bp">
          <b>{work.bpNm}</b>
          <small>
            {work.orderCode} · {work.workId}
          </small>
        </span>

        <span className="fpl-progress">
          <Bar pct={pct ?? 0} label={`${work.workId} 진행률`} />
          <b className={(pct ?? 0) > 100 ? 'is-over' : ''}>{pct == null ? '-' : `${fmt(pct)}%`}</b>
        </span>

        <span className="fpl-qty">
          <b>{fmt(work.inputQty ?? 0)}</b> / {fmt(work.requestInputQty)}kg
        </span>

        <span className={`fpl-tag ${due?.cls ?? ''}`}>{due?.text ?? '-'}</span>

        <span className="fpl-time">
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
function groupByManager(managers: FiberProductionManagerResponse[], running: Running[]) {
  const groups = new Map<string, { name: string; stat?: FiberProductionManagerResponse; works: Running[] }>()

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

export function OrderList({
  orders,
  managers,
  running,
  view,
  isToday,
}: {
  orders: Order[]
  managers: FiberProductionManagerResponse[]
  running: Running[]
  view: ViewMode
  isToday: boolean
}) {
  // 열린 orderCode 딱 하나만 저장 (null이면 모두 닫힘)
  const [openCode, setOpenCode] = useState<string | null>(null)
  const [initialized, setInitialized] = useState(false)
  const day = isToday ? '오늘' : '기준일'

  useEffect(() => {
    if (!initialized && orders.length > 0) {
      setOpenCode(orders[0].orderCode)
      setInitialized(true)
    }
  }, [orders, initialized])

  const runningOf = (order: Order) =>
    running.find((work) => (order.workId && work.workId === order.workId) || work.orderCode === order.orderCode)

  const toggle = (code: string) =>
    setOpenCode((prev) => (prev === code ? null : code))

  const rows = (list: Order[]) => (
    <ul className="fpl-list">
      {list.map((order) => {
        const work = runningOf(order)

        return (
          <OrderRow
            key={order.orderCode}
            order={order}
            running={work}
            open={openCode === order.orderCode}
            onToggle={() => toggle(order.orderCode)}
          />
        )
      })}
    </ul>
  )

  const header = (
    <div className="fpl-cols" aria-hidden="true">
      <span />
      <span>거래처</span>
      <span>진행률</span>
      <span>투입 / 배분</span>
      <span>납기</span>
      <span>상태</span>
    </div>
  )

  if (view === 'order') {
    return orders.length === 0 ? (
      <p className="fpl-empty">진행 중인 수주가 없습니다.</p>
    ) : (
      <>
        {header}
        {rows(orders)}
      </>
    )
  }

  const groups = groupByManager(managers, running)

  if (groups.length === 0) {
    return <p className="fpl-empty">{day} 할 일이 있는 담당자가 없습니다.</p>
  }

  return (
    <>
      <div className="fpl-cols is-run" aria-hidden="true">
        <span>거래처</span>
        <span>진행률</span>
        <span>투입 / 배분</span>
        <span>납기</span>
        <span>작업 시간</span>
      </div>

      {groups.map(([key, group]) => (
        <section className="fpl-group" key={key}>
          <header className="fpl-group__head">
            <h3>{group.name}</h3>

            {group.stat && (
              <p>
                {day} 생산 <b>{fmt(group.stat.outputQty)}kg</b>
                <span>실적 {group.stat.performanceCount}줄</span>
                <span>작업 중 {group.stat.inProgressCount}</span>
                <span>남은 작업 {group.stat.remainingCount}</span>
              </p>
            )}
          </header>

          {group.works.length > 0 ? (
            <ul className="fpl-list">
              {group.works.map((work) => (
                <RunRow key={work.workId} work={work} order={orders.find((order) => order.workId === work.workId)} />
              ))}
            </ul>
          ) : (
            <p className="fpl-empty fpl-group__empty">지금 작업 중인 건이 없습니다.</p>
          )}
        </section>
      ))}

      <p className="fpl-empty fpl-groupNote">대기·완료 작업은 수주별 보기에서 확인할 수 있습니다.</p>
    </>
  )
}
