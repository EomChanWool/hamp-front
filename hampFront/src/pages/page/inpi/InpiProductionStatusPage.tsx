import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CalendarDaysIcon,
  ClockIcon,
  CubeIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline'
import { Panel } from '@components/card/Panel'
import { Badge } from '@components/common/Badge'
import Spinner from '@/components/common/Spinner'
import {
  FiberProductionStatusApi,
  type FiberProductionInProgressResponse,
  type FiberProductionManagerResponse,
  type FiberProductionOrderResponse,
  type FiberProductionStatusResponse,
  type FiberProductionSummaryResponse,
} from '@/api/inpi/FiberProductionStatus'
import { FIBER_WO_STATUS_LABEL, FIBER_WO_STATUS_TONE, getErrorMessage } from '@/utils/fiberWorkOrder'
import { todayString } from '@/utils/fiberSalesOrderAllocation'
import '@/pages/page/inpi/Inpi.css'

/**
 * 섬유동 작업현황판 (조회 전용)
 */

// 자동 새로고침 주기 (1분)
const REFRESH_MS = 60_000
// 현재 시각 표시 갱신 주기
const CLOCK_MS = 30_000

const WEEK = ['일', '월', '화', '수', '목', '금', '토']

// ── 표시용 유틸 ───────────────────────────────────────────────

/** 숫자 표시 (천단위 콤마, 소수 1자리까지) */
const fmt = (n: number | null | undefined) =>
  Number(n ?? 0).toLocaleString('ko-KR', { maximumFractionDigits: 1 })

/** 경과 분 → "n분 / n시간 n분 / n일 n시간" */
const elapsed = (m: number) =>
  m < 60 ? `${m}분` : m < 1440 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${Math.floor(m / 1440)}일 ${Math.floor((m % 1440) / 60)}시간`

/** 'YYYY-MM-DDTHH:mm:ss' → 'HH:mm' */
const hhmm = (iso: string) => (iso && iso.length >= 16 ? iso.slice(11, 16) : '-')

/** 진행률(%) → 링 채움 길이 (0 ~ 100, 100% 초과는 한 바퀴로 자름) */
const ringValue = (pct: number) => Math.max(0, Math.min(100, pct))

/**
 * 링(도넛) 차트. viewBox 36 기준, 반지름 16, pathLength 100 이라 값(%)이 그대로 채움 길이가 된다.
 * 크기는 CSS 변수 --ring / --ring-w 로 정하고, quiet 면 중립색(포인트색은 수주 전체 링에만).
 */
function ProgressRing({
  pct,
  over = false,
  quiet = false,
  label,
  children,
}: {
  pct: number
  over?: boolean
  quiet?: boolean
  label: string
  children?: ReactNode
}) {
  return (
    <div className={`fps-ring${over ? ' is-over' : ''}${quiet ? ' is-quiet' : ''}`} role="img" aria-label={label}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle className="fps-ring__track" cx="18" cy="18" r="16" />
        <circle
          className="fps-ring__val"
          cx="18"
          cy="18"
          r="16"
          pathLength={100}
          strokeDasharray={`${ringValue(pct)} 100`}
        />
      </svg>
      {children && <span className="fps-ring__label">{children}</span>}
    </div>
  )
}

/** 납기 태그 (dueDays: 0 = 오늘, 음수 = 지남, null = 납기 없음) */
function dueTag(dueDays: number | null, dueDate: string) {
  const md = dueDate ? ` · ${dueDate.slice(5).replace('-', '/')}` : ''
  if (dueDays == null) return { cls: 'muted', text: '납기 없음' }
  if (dueDays < 0) return { cls: 'late', text: `납기 ${-dueDays}일 지남${md}` }
  if (dueDays === 0) return { cls: 'soon', text: `납기 오늘${md}` }
  if (dueDays <= 2) return { cls: 'soon', text: `D-${dueDays}${md}` }
  return { cls: 'ok', text: `D-${dueDays}${md}` }
}

// ── 상단 요약 숫자 ─────────────────────────────────────────────

function StatsSection({ summary, isToday }: { summary: FiberProductionSummaryResponse; isToday: boolean }) {
  const day = isToday ? '오늘' : '기준일'
  const items = [
    { label: `${day} 생산량`, value: fmt(summary.outputQty), unit: 'kg', sub: '작업일 기준 실적 합계', tone: 'is-green', Icon: CubeIcon, cls: '' },
    // 작업 중: 바코드 스캔 후 완료 전 (기준일과 무관, 현재 시점). 1건 이상이면 live 점 표시
    { label: '작업 중', value: summary.inProgressCount, unit: '건', sub: '바코드 스캔 후 완료 전', tone: 'is-amber', Icon: ClockIcon, cls: summary.inProgressCount ? 'live' : '' },
    { label: `${day} 시작 예정`, value: summary.remainingCount, unit: '건', sub: '대기 중인 작업지시', tone: 'is-blue', Icon: CalendarDaysIcon, cls: '' },
    // 시작 지연: 예정 시작일이 지났는데 아직 대기 → 숫자를 빨강으로 (빨강은 지연·납기 지남에만 사용)
    { label: '시작 지연', value: summary.delayedCount, unit: '건', sub: '예정일이 지난 대기 건', tone: 'is-red', Icon: ExclamationTriangleIcon, cls: summary.delayedCount ? 'danger' : '' },
  ]
  return (
    <section className="fps-stats">
      {items.map(({ label, value, unit, sub, tone, Icon, cls }) => (
        <div key={label} className={`fps-stat ${tone} ${cls}`}>
          <div className="fps-stat__head">
            <span className="fps-stat__icon" aria-hidden="true">
              <Icon />
            </span>
            <span className="fps-stat__label">{label}</span>
          </div>
          <strong>
            {value}
            <small>{unit}</small>
          </strong>
          <em>{sub}</em>
        </div>
      ))}
    </section>
  )
}

// ── 수주별 진행률 ──────────────────────────────────────────────

function OrderCard({
  order,
  runningList = [],
}: {
  order: FiberProductionOrderResponse
  runningList?: FiberProductionInProgressResponse[]
}) {
  const pct = order.progressPercent ?? 0
  const over = pct > 100 // 배분보다 더 투입하면 100%를 넘음 → 막대는 가득 채우고 주황색
  const due = dueTag(order.dueDays, order.dueDate)
  console.log('상위 runningList:', order)
  const runningItem = runningList.find(
    (w) =>

      (order.workId && w.workId === order.workId) ||
      w.orderCode === order.orderCode,
  )
  return (
    <article className="fps-order">
      {/* 수주 전체 진행률 = 실적 투입 ÷ 배분 원물. 100% 초과는 한 바퀴를 채우고 주황 */}
      <ProgressRing pct={pct} over={over} label={`${order.orderCode} 진행률 ${pct}%`}>
        {fmt(pct)}
        <small>%</small>
      </ProgressRing>

      <div className="fps-orderBody">
        <div className="fps-orderTop">
          <div className="fps-orderName">
            <b>{order.bpNm}</b>
            <code>
              {order.orderCode}
              {order.workId ? ` · ${order.workId}` : ''}
            </code>
          </div>
          <div className="fps-tags">
            {order.workStatus ? (
              <Badge tone={FIBER_WO_STATUS_TONE[order.workStatus] ?? 'muted'}>
                {FIBER_WO_STATUS_LABEL[order.workStatus] ?? order.workStatus}
              </Badge>
            ) : (
              <Badge tone="muted">작업지시 없음</Badge>
            )}
            <span className={`fps-tag ${due.cls}`}>{due.text}</span>
          </div>
        </div>

        <div className="fps-facts">
          <span>
            배분 원물 <b>{fmt(order.allocatedQty)}kg</b>
          </span>
          <span>
            투입 <b>{fmt(order.completedInputQty)}kg</b>
          </span>
          <span>
            생산 <b>{fmt(order.outputQty)}kg</b>
          </span>
          {over && <span className="fps-warnText">배분보다 더 투입됨</span>}
        </div>

        <div className="fps-manager">
          <span>
            담당자 <b>{runningItem?.managerNm || '담당자 이름/미지정'}</b>
            {order.workStatus === 'COMPLETED' && (
              <span className="fps-completedText badge muted">
                작업은 끝남 · 수주 마감 처리 대기
              </span>
            )}
          </span>
        </div>

        {/* 제품별 진행률: 가로형 바 차트 */}
        <div className="fps-lines">
          {order.lines.map((l) => {
            const lp = l.progressPercent ?? 0
            const isOver = lp > 100
            const widthPct = Math.max(0, Math.min(100, lp))

            return (
              <div className="fps-line fps-line--row" key={l.productItemCode}>
                <span className="fps-line__nm" title={l.productItemNm}>
                  {l.productItemNm}
                </span>

                <div
                  className="fwo-prog__bar fps-line__bar"
                  role="progressbar"
                  aria-label={`${l.productItemNm} ${lp}%`}
                  aria-valuenow={lp}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span
                    className={isOver ? 'is-over' : ''}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>

                <b className="fps-line__pct">{fmt(lp)}%</b>

                <span className="fps-line__val">
                  투입 <b>{fmt(l.completedInputQty)}</b> / {fmt(l.allocatedQty)}kg · 생산 <b>{fmt(l.outputQty)}</b>kg
                </span>
              </div>
            )
          })}
        </div>

        {/* 작업 중(IN_PROGRESS)인 건일 때만 카드 하단에 표시 */}
        {runningItem && (
          <div className="fps-orderRunning">
            <div className="fps-orderRunning__head">
              <span>
                지금 작업 중 · <b>{runningItem.managerNm || '미지정'}</b>
              </span>
              <span>{elapsed(runningItem.elapsedMinutes)}째</span>
            </div>
            <div className="fps-orderRunning__meta">
              {runningItem.startAt.slice(5, 16).replace('T', ' ')} 시작 · 실적{' '}
              {runningItem.performanceCount}줄
            </div>
            
          </div>
        )}
      </div>
    </article>
  )
}

// ── 담당자별 현황 ──────────────────────────────────────────────

function PeopleList({ managers, isToday }: { managers: FiberProductionManagerResponse[]; isToday: boolean }) {
  const day = isToday ? '오늘' : '기준일'
  if (managers.length === 0) return <p className="fps-empty">{day} 할 일이 있는 담당자가 없습니다.</p>

  return (
    <div className="fps-people">
      {managers.map((m) => {
        // 담당자 미지정 작업지시는 managerId = null → '담당자 미지정' 으로 따로 표시
        const assigned = !!m.managerId
        const nm = assigned ? m.managerNm || m.managerId! : '담당자 미지정'
        return (
          <div className="fps-person" key={m.managerId ?? 'unassigned'}>
            <span className={`fps-avatar ${assigned ? '' : 'is-none'}`} aria-hidden="true">
              {assigned ? nm[0] : '?'}
            </span>
            <div className="fps-personMain">
              <div className="fps-personTop">
                <b>{nm}</b>
                <span>
                  {day} 생산 {fmt(m.outputQty)}kg
                </span>
              </div>
              <div className="fps-chips">
                {m.inProgressCount > 0 && <span className="fps-chip run">작업 중 {m.inProgressCount}</span>}
                <span className="fps-chip done">
                  {day} 실적 {m.performanceCount}줄
                </span>
                <span className="fps-chip">남은 작업 {m.remainingCount}</span>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}



// ── 페이지 ────────────────────────────────────────────────────

export function InpiProductionStatusPage() {
  // 기준일 ('' = 오늘, 서버에 date 파라미터를 보내지 않음)
  const [date, setDate] = useState('')
  const [data, setData] = useState<FiberProductionStatusResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  // 자동 새로고침 실패 시 기존 화면은 유지하고 상단에 경고만 표시 (모니터가 빈 화면이 되지 않도록)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  // 요청 순서 보장용 (늦게 도착한 이전 응답이 최신 화면을 덮어쓰지 않게 함)
  const requestSeq = useRef(0)

  const isToday = !date || date === todayString()

  // 조회: silent = true 면 스피너 없이 조용히 갱신 (자동 새로고침용)
  const load = useCallback(
    async (silent = false) => {
      const seq = ++requestSeq.current
      if (!silent) setIsLoading(true)
      try {
        const res = await FiberProductionStatusApi.getStatus(date ? { date } : undefined)
        if (seq !== requestSeq.current) return
        setData(res.data)
        setError(null)
      } catch (e) {
        if (seq !== requestSeq.current) return
        console.error('섬유동 작업현황 조회 실패:', e)
        setError(getErrorMessage(e, '작업현황을 불러오는 중 오류가 발생했습니다.'))
      } finally {
        if (seq === requestSeq.current) setIsLoading(false)
      }
    },
    [date],
  )

  // 기준일이 바뀌면 즉시 재조회 + 1분마다 자동 새로고침
  useEffect(() => {
    load(false)
    const timer = window.setInterval(() => load(true), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  // 탭이 다시 보이면(절전/탭 전환 복귀) 바로 갱신
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  // 헤더 시계
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_MS)
    return () => window.clearInterval(timer)
  }, [])

  // 전체화면 토글 (공장 모니터용)
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.()
  }

  const baseDate = data?.baseDate ?? (date || todayString())
  const weekday = WEEK[new Date(`${baseDate}T00:00:00`).getDay()]
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

  return (
    <section className="screenStack fps-board">
      {/* 헤더: 제목 / 기준일 선택 / 시계 / 마지막 갱신 */}
      <div className="fps-head">
        <div>
          <h1>섬유동 작업현황</h1>
          <p>조회 전용 · 1분마다 자동 새로고침</p>
        </div>
        <div className="fps-headRight">
          <div className="fps-controls">
            <label className="fps-dateLabel" htmlFor="fps-date">
              기준일
            </label>
            <input
              id="fps-date"
              type="date"
              className="fps-dateInput"
              value={date || todayString()}
              onChange={(e) => setDate(e.target.value === todayString() ? '' : e.target.value)}
            />
            <button type="button" className="ghostButton" onClick={() => setDate('')} disabled={!date}>
              오늘
            </button>
            <button type="button" className="ghostButton" onClick={() => load(false)} disabled={isLoading}>
              새로고침
            </button>
            <button type="button" className="ghostButton" onClick={toggleFullscreen}>
              전체화면
            </button>
          </div>
          <div className="fps-clock">
            <strong>{clock}</strong>
            <span className="fps-live">
              <i aria-hidden="true" />
              {baseDate} ({weekday}){data ? ` · 마지막 갱신 ${hhmm(data.generatedAt)}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* 자동 새로고침 실패 안내 (기존 데이터는 그대로 유지) */}
      {error && (
        <div className="fps-error" role="alert">
          {error} {data ? '· 마지막으로 불러온 화면을 표시 중입니다.' : ''}
        </div>
      )}

      {isLoading && !data ? (
        <div className="fps-loading">
          <Spinner />
        </div>
      ) : data ? (
        <>
          <StatsSection summary={data.summary} isToday={isToday} />

          <div className="fps-layout">
            {/* 왼쪽: 수주별 진행률 (납기 빠른 순 - 서버가 정렬해서 내려줌) */}
            <Panel title="수주별 진행률">
              <div className="fps-orders">
                {data.orders.length === 0 ? (
                  <p className="fps-empty">진행 중인 수주가 없습니다.</p>
                ) : (
                  data.orders.map((o) => <OrderCard key={o.orderCode} order={o} runningList={data.inProgress} />)
                )}
              </div>
              <p className="fps-note">
                진행률은 실적으로 투입한 원물을 수주에서 제품에 배분한 원물(kg)로 나눈 값입니다. 작업지시 1건은 수주(거래처)
                1건에 해당하며, 가공 손실이 있어 생산량은 투입량보다 적게 나옵니다.
              </p>
            </Panel>

            {/* 오른쪽: 담당자별 + 지금 작업 중 */}
            <div className="fps-col">
              <Panel title="담당자별 현황">
                <PeopleList managers={data.managers} isToday={isToday} />
              </Panel>
              
            </div>
          </div>
        </>
      ) : null}
    </section>
  )
}