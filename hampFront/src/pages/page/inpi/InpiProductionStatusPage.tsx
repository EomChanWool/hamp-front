import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDaysIcon, ClockIcon, CubeIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline'
import { Panel } from '@components/card/Panel'
import Spinner from '@/components/common/Spinner'
import {
  FiberProductionStatusApi,
  type FiberProductionStatusResponse,
  type FiberProductionSummaryResponse,
} from '@/api/inpi/FiberProductionStatus'
import { getErrorMessage } from '@/utils/fiberWorkOrder'
import { todayString } from '@/utils/fiberSalesOrderAllocation'
import { OrderList, type ViewMode } from './InpiProductionOrderList'
import '@/pages/page/inpi/Inpi.css'

/** 섬유동 작업현황판 (조회 전용) */

const REFRESH_MS = 60_000 // 자동 새로고침 주기
const CLOCK_MS = 30_000 // 현재 시각 갱신 주기
const WEEK = ['일', '월', '화', '수', '목', '금', '토']
const VIEWS: [ViewMode, string][] = [['order', '수주별'], ['manager', '담당자별']]

const fmt = (n: number | null | undefined) => Number(n ?? 0).toLocaleString('ko-KR', { maximumFractionDigits: 1 })
const hhmm = (iso: string) => (iso && iso.length >= 16 ? iso.slice(11, 16) : '-')

function StatsSection({ summary, isToday }: { summary: FiberProductionSummaryResponse; isToday: boolean }) {
  const day = isToday ? '오늘' : '기준일'
  const items = [
    { label: `${day} 생산량`, value: fmt(summary.outputQty), unit: 'kg', sub: '작업일 기준 실적 합계', tone: 'is-green', Icon: CubeIcon, cls: '' },
    { label: '작업 중', value: summary.inProgressCount, unit: '건', sub: '바코드 스캔 후 완료 전', tone: 'is-amber', Icon: ClockIcon, cls: summary.inProgressCount ? 'live' : '' },
    { label: `${day} 시작 예정`, value: summary.remainingCount, unit: '건', sub: '대기 중인 작업지시', tone: 'is-blue', Icon: CalendarDaysIcon, cls: '' },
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

export function InpiProductionStatusPage() {
  const [date, setDate] = useState('') // '' = 오늘
  const [view, setView] = useState<ViewMode>('order')
  const [data, setData] = useState<FiberProductionStatusResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  const requestSeq = useRef(0) // 늦게 도착한 이전 응답 무시

  const isToday = !date || date === todayString()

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

  useEffect(() => {
    load(false)
    const timer = window.setInterval(() => load(true), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_MS)
    return () => window.clearInterval(timer)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.()
  }

  const baseDate = data?.baseDate ?? (date || todayString())
  const weekday = WEEK[new Date(`${baseDate}T00:00:00`).getDay()]
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

  return (
    <section className="screenStack fps-board">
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
          <Panel title="작업 현황">
            <div className="toggleGroup fpl-viewToggle" role="group" aria-label="목록 보기 기준">
              {VIEWS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`toggleButton${view === key ? ' isActive' : ''}`}
                  aria-pressed={view === key}
                  onClick={() => setView(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <OrderList orders={data.orders} managers={data.managers} running={data.inProgress} view={view} isToday={isToday} />
            <p className="fpl-note">
              진행률은 실적으로 투입한 원물을 수주에서 제품에 배분한 원물(kg)로 나눈 값입니다. 가공 손실이 있어 생산량은
              투입량보다 적게 나옵니다.
            </p>
          </Panel>
        </>
      ) : null}
    </section>
  )
}