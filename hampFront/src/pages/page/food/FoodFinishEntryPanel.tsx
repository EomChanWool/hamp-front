import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/common/Badge'
import Spinner from '@/components/common/Spinner'
import { SelectBox } from '@/components/common/SelectBox' // 경로는 프로젝트 위치에 맞게 조정
import { DefectApi, type DefectOptionResponse } from '@/api/master/Defect'
import {
  WorkPerformanceApi,
  type FinishReadyLineResponse,
  type WorkOrderPerformanceDefectRequest,
  type WorkOrderPerformanceMaterialQtyRequest,
  type WorkOrderRequiredMaterialResponse,
} from '@/api/WorkPerformance'
import './FoodProductionResults.css'

/**
 * 최종공정 산출 입력 (포장구역 PC)
 * - 태블릿에서 직전 공정까지 끝나 산출만 남은 작업지시 라인을 목록으로 보여주고
 *   목록에서 클릭으로 골라 산출(OUT) 수량 + 불량을 입력한다 (바코드 스캔 없음)
 * - 목록: GET /work-performances/finish-ready (최초) + SSE /finish-ready/stream (변경 반영)
 *   SSE 연결이 끊긴 동안에는 15초마다 목록을 다시 불러온다
 * - 불량 유형: GET /defects/options?operCode= (공정별, 한 번 불러온 공정은 다시 조회하지 않음)
 * - 등록: POST /work-performances/performance/finish
 */

type Props = {
  /** 산출 등록에 성공했을 때 (아래 실적 목록 새로고침 등) */
  onRegistered?: (line: FinishReadyLineResponse) => void
}

const POLL_INTERVAL_MS = 15_000
const CLOCK_TICK_MS = 30_000
/** 이 시간 이상 기다린 라인은 강조 */
const LONG_WAIT_MIN = 30

type ListState = {
  items: FinishReadyLineResponse[]
  loaded: boolean
  failed: boolean
}

// ── 표시용 헬퍼 ───────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, '0')

function formatHm(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function waitMinutes(iso: string | null, now: number): number | null {
  if (!iso) return null
  const diff = now - new Date(iso).getTime()
  if (!Number.isFinite(diff)) return null
  return Math.max(0, Math.floor(diff / 60000))
}

function formatWaitText(mins: number): string {
  if (mins < 1) return '방금'
  if (mins < 60) return `${mins}분 대기`
  if (mins < 1440) return `${Math.floor(mins / 60)}시간 ${mins % 60}분 대기`
  return `${Math.floor(mins / 1440)}일 ${Math.floor((mins % 1440) / 60)}시간 대기`
}

function formatQty(n: number): string {
  return n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function errorMessage(error: unknown, fallback: string): string {
  const e = error as { response?: { data?: { message?: string } }; message?: string }
  return e?.response?.data?.message || fallback
}

// ── 목록 + 입력 패널 ───────────────────────────────────────────────────────────

export function FoodFinishEntryPanel({ onRegistered }: Props) {
  const [list, setList] = useState<ListState>({ items: [], loaded: false, failed: false })
  const [keyword, setKeyword] = useState('')
  const [itemFilter, setItemFilter] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [streamConnected, setStreamConnected] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const fetchSeqRef = useRef(0)
  const mountedRef = useRef(true)
  // 공정별 불량 유형 캐시 (같은 공정 라인을 다시 골라도 재조회하지 않음)
  const defectCacheRef = useRef(new Map<string, Promise<DefectOptionResponse[]>>())

  const loadDefectOptions = useCallback((operCode: string) => {
    const cache = defectCacheRef.current
    const cached = cache.get(operCode)
    if (cached) return cached
    const promise = DefectApi.getOptions(operCode)
      .then((res) => res.data ?? [])
      .catch((error) => {
        // 실패한 건 캐시에서 빼서 다음 선택 때 다시 시도
        cache.delete(operCode)
        throw error
      })
    cache.set(operCode, promise)
    return promise
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const applyList = useCallback((items: FinishReadyLineResponse[]) => {
    // 나중에 보낸 조회가 먼저 끝난 SSE 값을 덮어쓰지 않도록 진행 중인 조회는 무효화
    fetchSeqRef.current += 1
    setList({ items, loaded: true, failed: false })
  }, [])

  const fetchList = useCallback(() => {
    const seq = ++fetchSeqRef.current
    WorkPerformanceApi.getFinishReadyList()
      .then((res) => {
        if (!mountedRef.current || seq !== fetchSeqRef.current) return
        setList({ items: res.data ?? [], loaded: true, failed: false })
      })
      .catch((error) => {
        if (!mountedRef.current || seq !== fetchSeqRef.current) return
        console.error('산출 입력 대기 목록 조회 실패:', error)
        setList((prev) => ({ ...prev, loaded: true, failed: true }))
      })
  }, [])

  // 최초 조회 + SSE 구독
  useEffect(() => {
    fetchList()
    const unsubscribe = WorkPerformanceApi.subscribeFinishReady({
      onData: (items) => {
        if (mountedRef.current) applyList(items)
      },
      onOpen: () => {
        if (mountedRef.current) setStreamConnected(true)
      },
      onError: () => {
        if (mountedRef.current) setStreamConnected(false)
      },
    })
    return unsubscribe
  }, [fetchList, applyList])

  // SSE 가 끊겨 있는 동안만 폴링
  useEffect(() => {
    if (streamConnected) return
    const id = window.setInterval(fetchList, POLL_INTERVAL_MS)
    return () => window.clearInterval(id)
  }, [streamConnected, fetchList])

  // 대기 시간 표시 갱신
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
    return () => window.clearInterval(id)
  }, [])

  const itemOptions = useMemo(() => {
    const map = new Map<string, string>()
    list.items.forEach((l) => map.set(l.itemCode, l.itemNm || l.itemCode))
    return Array.from(map, ([value, label]) => ({ value, label }))
  }, [list.items])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return list.items.filter(
      (l) =>
        (!itemFilter || l.itemCode === itemFilter) &&
        (!kw || l.workId?.toLowerCase().includes(kw) || l.orderCode?.toLowerCase().includes(kw)),
    )
  }, [list.items, keyword, itemFilter])

  const selected = useMemo(
    () => list.items.find((l) => l.workOrderLineId === selectedId) ?? null,
    [list.items, selectedId],
  )

  // 선택한 라인이 목록에서 사라지면(다른 PC에서 등록 등) 선택 해제
  const selectionGone = selectedId != null && list.loaded && !list.failed && selected == null
  useEffect(() => {
    if (selectionGone) setSelectedId(null)
  }, [selectionGone])

  const handleRegistered = (line: FinishReadyLineResponse) => {
    setSelectedId(null)
    fetchList()
    onRegistered?.(line)
  }

  return (
    <section className="foodFinishLayout" aria-label="산출 입력 (포장구역 PC)">
      {/* ① 작업지시 선택 */}
      <div className="foodFinishCard">
        <header className="foodFinishCardHead">
          <div className="foodFinishCardTitle">
            <span className={`foodFinishStep${selected ? ' is-done' : ' is-active'}`} aria-hidden="true">
              {selected ? '✓' : '1'}
            </span>
            <h2>작업지시 선택</h2>
            {list.loaded && <span className="foodFinishCount">{list.items.length}건 대기</span>}
          </div>
          <div className="foodFinishPanelAction">
            {streamConnected ? (
              <Badge tone="good">실시간 반영 중</Badge>
            ) : (
              <Badge tone="muted">15초마다 자동 새로고침</Badge>
            )}
            <button type="button" className="foodFinishGhostBtn" onClick={fetchList}>
              새로고침
            </button>
          </div>
        </header>

        <div className="foodFinishCardBody">
          <p className="foodFinishHint">
            직전 공정까지 끝나 산출만 남은 작업입니다. 등록하면 재고 반영과 LOT 발급이 바로 진행됩니다.
          </p>

          <div className="foodFinishSearch">
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="작업지시번호 또는 수주번호로 찾기"
              aria-label="작업지시번호 또는 수주번호 검색"
            />
            <SelectBox
              className="foodFinishItemSelect"
              value={itemFilter}
              options={itemOptions}
              onChange={setItemFilter}
              placeholder="전체 품목"
              clearLabel="전체 품목"
              ariaLabel="산출 품목"
            />
          </div>

          {!list.loaded ? (
            <div className="foodFinishLoading">
              <Spinner />
            </div>
          ) : list.failed && list.items.length === 0 ? (
            <div className="foodFinishError" role="alert">
              산출 대기 목록을 불러오지 못했습니다. 새로고침으로 다시 시도해 주세요.
            </div>
          ) : (
            <>
              {list.failed && (
                <div className="foodFinishError" role="alert">
                  최신 목록을 불러오지 못해 마지막으로 받은 목록을 보여주고 있습니다.
                </div>
              )}
              <div className="foodFinishTableWrap">
                <table className="foodFinishTable">
                  <thead>
                    <tr>
                      <th>작업지시</th>
                      <th>수주</th>
                      <th>산출 예정 품목</th>
                      <th>공정</th>
                      <th>대기</th>
                      <th>담당자</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="foodFinishEmptyCell">
                          {list.items.length === 0
                            ? '산출 입력을 기다리는 작업이 없습니다.'
                            : '조건에 맞는 작업이 없습니다. 검색어나 품목을 바꿔 보세요.'}
                        </td>
                      </tr>
                    ) : (
                      filtered.map((l) => {
                        const mins = waitMinutes(l.waitingSince, now)
                        const isSelected = l.workOrderLineId === selectedId
                        const isLong = mins != null && mins >= LONG_WAIT_MIN
                        return (
                          <tr
                            key={l.workOrderLineId}
                            className={isSelected ? 'is-selected' : undefined}
                            onClick={() => setSelectedId(l.workOrderLineId)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                setSelectedId(l.workOrderLineId)
                              }
                            }}
                            tabIndex={0}
                            aria-selected={isSelected}
                          >
                            <td>
                              <span className="foodFinishCode">{l.workId}</span>
                            </td>
                            <td>{l.orderCode || '-'}</td>
                            <td>{l.itemNm || l.itemCode}</td>
                            <td>{l.operNm || l.operCode}</td>
                            <td>
                              {l.waitingSince && mins != null ? (
                                <span className={`foodFinishWait${isLong ? ' is-long' : ''}`}>
                                  <b>{formatHm(l.waitingSince)}</b>
                                  <span>{formatWaitText(mins)}</span>
                                </span>
                              ) : (
                                <span className="foodFinishMuted">첫 공정</span>
                              )}
                            </td>
                            <td>{l.managerNm || l.managerId || '-'}</td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ② 산출 입력 */}
      <aside className={`foodFinishCard foodFinishEntry${selected ? '' : ' is-idle'}`} aria-label="산출 입력">
        <header className="foodFinishCardHead">
          <div className="foodFinishCardTitle">
            <span className={`foodFinishStep${selected ? ' is-active' : ''}`} aria-hidden="true">
              2
            </span>
            <h2>산출 입력</h2>
          </div>
        </header>
        {selected ? (
          <FinishEntryForm
            key={selected.workOrderLineId}
            line={selected}
            now={now}
            loadDefectOptions={loadDefectOptions}
            onCancel={() => setSelectedId(null)}
            onRegistered={handleRegistered}
          />
        ) : (
          <div className="foodFinishEntryEmpty">
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
              <rect x="9" y="3" width="6" height="4" rx="1" />
              <path d="M9 14l2 2 4-4" />
            </svg>
            <strong>작업지시를 먼저 선택하세요</strong>
            <ol className="foodFinishGuide">
              <li>왼쪽 목록에서 산출할 작업을 고릅니다.</li>
              <li>산출 수량과 불량을 입력합니다.</li>
              <li>산출 등록을 누르면 재고와 LOT에 반영됩니다.</li>
            </ol>
          </div>
        )}
      </aside>
    </section>
  )
}

// ── 선택된 라인 산출 입력 폼 ────────────────────────────────────────────────────

type DefectRow = { key: number; defCode: string; qty: string }

type FormProps = {
  line: FinishReadyLineResponse
  now: number
  loadDefectOptions: (operCode: string) => Promise<DefectOptionResponse[]>
  onCancel: () => void
  onRegistered: (line: FinishReadyLineResponse) => void
}

function parseQty(value: string): number | null {
  if (value.trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

/** 포장 박스 수: 1 이상의 정수만 허용 */
function parseBoxQty(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null
  const n = Number(value)
  return n >= 1 ? n : null
}

/**
 * 산출 수량으로 박스 수 기본값 계산: 올림(산출 수량 ÷ (규격 × 포장단위수량))
 * - 포장단위수량이나 규격이 없으면(0 포함) 낱개 수를 알 수 없어 계산하지 않고 1 (작업자가 직접 입력)
 * - 산출 수량이 없거나 0이면 1
 */
function calcDefaultBoxQty(qty: number | null, material?: WorkOrderRequiredMaterialResponse): number {
  const packageUnitQty = material?.packageUnitQty
  const standard = material?.standard
  if (!packageUnitQty || packageUnitQty < 1 || !standard || standard < 1 || qty == null || qty <= 0) return 1
  // 소수 나눗셈 오차(예: 2.0000000004)로 박스가 하나 더 잡히지 않도록 자리수를 정리한 뒤 올림
  const boxes = Math.ceil(Number((qty / (standard * packageUnitQty)).toFixed(6)))
  return Math.max(1, boxes)
}

function FinishEntryForm({ line, now, loadDefectOptions, onCancel, onRegistered }: FormProps) {
  const materials = useMemo(() => line.requiredMaterials ?? [], [line.requiredMaterials])
  const [qtyByItem, setQtyByItem] = useState<Record<string, string>>({})
  // 최종공정 산출이라 LOT 발급 시 이 수만큼 박스(라벨)가 생긴다
  // null 이면 작업자가 아직 손대지 않은 상태 → 산출 수량으로 자동 계산한 값을 쓴다
  const [manualBoxQtyInput, setManualBoxQtyInput] = useState<string | null>(null)
  const [defects, setDefects] = useState<DefectRow[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [touched, setTouched] = useState(false)
  const defectKeyRef = useRef(0)
  const mountedRef = useRef(true)
  const [defectState, setDefectState] = useState<{
    options: DefectOptionResponse[]
    status: 'loading' | 'done' | 'failed'
  }>({ options: [], status: 'loading' })
  const [defectReloadKey, setDefectReloadKey] = useState(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // 이 라인 공정의 불량 유형 조회
  useEffect(() => {
    let ignore = false
    setDefectState((prev) => ({ ...prev, status: 'loading' }))
    loadDefectOptions(line.operCode)
      .then((options) => {
        if (!ignore) setDefectState({ options, status: 'done' })
      })
      .catch((error) => {
        if (ignore) return
        console.error('불량 유형 조회 실패:', error)
        setDefectState({ options: [], status: 'failed' })
      })
    return () => {
      ignore = true
    }
  }, [line.operCode, loadDefectOptions, defectReloadKey])

  const defectOptions = defectState.options
  const defectSelectOptions = useMemo(
    () => defectOptions.map((o) => ({ value: o.defCode, label: o.defNm })),
    [defectOptions],
  )

  const mins = waitMinutes(line.waitingSince, now)

  // ── 검증 ──
  const materialErrors = useMemo(() => {
    const errs: Record<string, string> = {}
    materials.forEach((m) => {
      const raw = qtyByItem[m.itemCode] ?? ''
      const n = parseQty(raw)
      if (raw.trim() === '') errs[m.itemCode] = '수량을 입력하세요.'
      else if (n == null || n < 0) errs[m.itemCode] = '0 이상의 숫자를 입력하세요.'
    })
    return errs
  }, [materials, qtyByItem])

  const enteredMaterials: WorkOrderPerformanceMaterialQtyRequest[] = useMemo(
    () =>
      materials
        .map((m) => ({ itemCode: m.itemCode, qty: parseQty(qtyByItem[m.itemCode] ?? '') ?? 0 }))
        .filter((m) => m.qty >= 0),
    [materials, qtyByItem],
  )
  const hasPositive = enteredMaterials.some((m) => m.qty > 0)
  // LOT을 발급받는 산출 예정 품목 기준으로 박스 수 기본값 계산
  const productMaterial = materials.find((m) => m.itemCode === line.itemCode)
  const productQty = parseQty(qtyByItem[line.itemCode] ?? '')
  const defaultBoxQty = calcDefaultBoxQty(productQty, productMaterial)
  const boxQtyInput = manualBoxQtyInput ?? String(defaultBoxQty)
  const boxQty = parseBoxQty(boxQtyInput)
  const boxQtyError = boxQty == null ? '1 이상의 정수를 입력하세요.' : undefined
  const lotIssueText = boxQty == null ? 'LOT 발급' : `LOT 발급(${boxQty}박스)`

  const defectErrors = useMemo(() => {
    const errs: Record<number, string> = {}
    const seen = new Set<string>()
    defects.forEach((d) => {
      const n = parseQty(d.qty)
      if (!d.defCode && d.qty.trim() === '') return // 빈 줄은 무시
      if (!d.defCode) errs[d.key] = '불량 유형을 선택하세요.'
      else if (seen.has(d.defCode)) errs[d.key] = '같은 불량 유형이 이미 있습니다.'
      else if (n == null || n <= 0) errs[d.key] = '0보다 큰 수량을 입력하세요.'
      if (d.defCode) seen.add(d.defCode)
    })
    return errs
  }, [defects])

  // 하단 실시간 요약
  const defectTotal = defects.reduce((sum, d) => sum + Math.max(0, parseQty(d.qty) ?? 0), 0)

  const formError =
    materials.length === 0
      ? '이 공정에 산출 자재가 정의되어 있지 않아 입력할 수 없습니다. 라우팅 자재 설정을 확인하세요.'
      : Object.keys(materialErrors).length > 0
        ? '모든 산출 자재의 수량을 입력하세요.'
        : !hasPositive
          ? '산출 수량이 하나 이상 0보다 커야 합니다.'
          : boxQtyError
            ? '포장 박스 수를 확인하세요.'
            : Object.keys(defectErrors).length > 0
              ? '불량 입력을 확인하세요.'
              : null

  // ── 불량 줄 ──
  const addDefect = () => {
    defectKeyRef.current += 1
    setDefects((prev) => [...prev, { key: defectKeyRef.current, defCode: '', qty: '' }])
  }
  const updateDefect = (key: number, patch: Partial<DefectRow>) =>
    setDefects((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  const removeDefect = (key: number) => setDefects((prev) => prev.filter((d) => d.key !== key))

  // ── 등록 ──
  const handleSubmit = async () => {
    setTouched(true)
    if (formError || submitting) return

    const defectPayload: WorkOrderPerformanceDefectRequest[] = defects
      .filter((d) => d.defCode && (parseQty(d.qty) ?? 0) > 0)
      .map((d) => ({ defCode: d.defCode, qty: parseQty(d.qty) ?? 0 }))

    const summary = enteredMaterials
      .filter((m) => m.qty > 0)
      .map((m) => {
        const mat = materials.find((x) => x.itemCode === m.itemCode)
        return `${mat?.itemNm || m.itemCode} ${formatQty(m.qty)}${mat?.unit ?? ''}`
      })
      .join(', ')
    if (
      !window.confirm(
        `${line.workId} 산출을 등록할까요?\n${summary}\n포장 ${boxQty}박스\n\n등록하면 재고 반영과 LOT 발급이 바로 진행됩니다.`,
      )
    )
      return

    setSubmitting(true)
    try {
      const res = await WorkPerformanceApi.finishPerformance({
        workOrderLineId: line.workOrderLineId,
        operCode: line.operCode,
        materials: enteredMaterials,
        defects: defectPayload.length > 0 ? defectPayload : undefined,
        boxQty: boxQty ?? undefined,
      })
      if (!mountedRef.current) return
      window.alert(res.message || '산출을 등록했습니다.')
      onRegistered(line)
    } catch (error) {
      if (!mountedRef.current) return
      console.error('산출 등록 실패:', error)
      window.alert(errorMessage(error, '산출 등록에 실패했습니다.'))
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }

  return (
    <>
      <div className="foodFinishEntryBody">
        <div className="foodFinishRecap">
          <span className="foodFinishRecap__wo">{line.workId}</span>
          <span className="foodFinishRecap__item">{line.itemNm || line.itemCode}</span>
          <span className="foodFinishRecap__meta">
            {line.operNm} ({line.operCode}) · 수주 {line.orderCode || '-'} · 담당 {line.managerNm || line.managerId || '-'}
            {mins != null ? ` · ${formatWaitText(mins)}` : ''}
          </span>
        </div>

        <div className="foodFinishFieldGroup">
          <span className="foodFinishFieldLabel">산출 자재</span>
          {materials.length === 0 ? (
            <span className="foodFinishMuted">정의된 산출 자재가 없습니다.</span>
          ) : (
            materials.map((m) => {
              const err = touched ? materialErrors[m.itemCode] : undefined
              return (
                <div key={m.itemCode} className="foodFinishMatRow">
                  <span className="foodFinishMatRow__name">
                    {m.itemNm} <span className="foodFinishMuted">({m.itemCode})</span>
                  </span>
                  <div className="foodFinishMatRow__input">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={qtyByItem[m.itemCode] ?? ''}
                      onChange={(e) => setQtyByItem((prev) => ({ ...prev, [m.itemCode]: e.target.value }))}
                      placeholder="0.00"
                      aria-label={`${m.itemNm} 산출 수량`}
                      aria-invalid={err ? true : undefined}
                      disabled={submitting}
                    />
                    <span className="foodFinishUnit">{m.unit}</span>
                  </div>
                  {err && <span className="foodFinishFieldError">{err}</span>}
                </div>
              )
            })
          )}
        </div>

        <div className="foodFinishFieldGroup">
          <span className="foodFinishFieldLabel">포장</span>
          <div className="foodFinishMatRow">
            <span className="foodFinishMatRow__name">포장 박스 수</span>
            <div className="foodFinishMatRow__input">
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                value={boxQtyInput}
                onChange={(e) => setManualBoxQtyInput(e.target.value)}
                aria-label="포장 박스 수"
                aria-invalid={touched && boxQtyError ? true : undefined}
                disabled={submitting}
              />
              <span className="foodFinishUnit">박스</span>
            </div>
            {touched && boxQtyError && <span className="foodFinishFieldError">{boxQtyError}</span>}
          </div>
        </div>

        <div className="foodFinishFieldGroup">
          <span className="foodFinishFieldLabel">불량 (선택)</span>
          {defectState.status === 'loading' ? (
            <span className="foodFinishMuted">불량 유형을 불러오는 중...</span>
          ) : defectState.status === 'failed' ? (
            <div className="foodFinishInlineRetry">
              <span className="foodFinishFieldError">불량 유형을 불러오지 못했습니다.</span>
              <button type="button" className="foodFinishLinkBtn" onClick={() => setDefectReloadKey((k) => k + 1)}>
                다시 시도
              </button>
            </div>
          ) : defectOptions.length === 0 ? (
            <span className="foodFinishMuted">이 공정에 등록된 불량 유형이 없습니다.</span>
          ) : (
            <>
              {defects.map((d) => {
                const err = touched ? defectErrors[d.key] : undefined
                // 다른 줄에서 이미 고른 유형은 목록에서 제외
                const usedElsewhere = new Set(defects.filter((x) => x.key !== d.key && x.defCode).map((x) => x.defCode))
                const rowOptions = defectSelectOptions.filter((o) => !usedElsewhere.has(o.value))
                return (
                  <div key={d.key} className="foodFinishDefectWrap">
                    <div className="foodFinishDefectRow">
                      <SelectBox
                        value={d.defCode}
                        options={rowOptions}
                        onChange={(v) => updateDefect(d.key, { defCode: v })}
                        placeholder="불량 유형 선택"
                        ariaLabel="불량 유형"
                        disabled={submitting}
                        invalid={Boolean(err) && !d.defCode}
                      />
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={d.qty}
                        onChange={(e) => updateDefect(d.key, { qty: e.target.value })}
                        placeholder="0.00"
                        aria-label="불량 수량"
                        aria-invalid={err ? true : undefined}
                        disabled={submitting}
                      />
                      <button
                        type="button"
                        className="foodFinishIconBtn"
                        onClick={() => removeDefect(d.key)}
                        aria-label="불량 줄 삭제"
                        disabled={submitting}
                      >
                        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                          <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                        </svg>
                      </button>
                    </div>
                    {err && <span className="foodFinishFieldError">{err}</span>}
                  </div>
                )
              })}
              <button
                type="button"
                className="foodFinishLinkBtn"
                onClick={addDefect}
                disabled={submitting || defects.length >= defectOptions.length}
              >
                + 불량 유형 추가
              </button>
            </>
          )}
        </div>

        <div className="foodFinishInfo">
          {hasPositive ? (
            <>
              등록하면{' '}
              {enteredMaterials
                .filter((m) => m.qty > 0)
                .map((m, i) => {
                  const mat = materials.find((x) => x.itemCode === m.itemCode)
                  return (
                    <span key={m.itemCode}>
                      {i > 0 && ', '}
                      <b>
                        {mat?.itemNm || m.itemCode} 재고 +{formatQty(m.qty)}
                        {mat?.unit ?? ''}
                      </b>
                    </span>
                  )
                })}
              , {lotIssueText}, 이 라인이 완료 처리됩니다.
            </>
          ) : (
            <>등록하면 산출 자재 재고 반영, {lotIssueText}, 이 라인이 완료 처리됩니다.</>
          )}{' '}
          작업지시의 다른 라인도 모두 끝났으면 작업지시 자체도 자동으로 완료됩니다.
        </div>
      </div>

      {/* 스크롤과 상관없이 항상 보이는 하단 영역 */}
      <footer className="foodFinishEntryFooter">
        <dl className="foodFinishSummary" aria-label="입력 요약">
          <div>
            <dt>산출</dt>
            <dd>{productMaterial ? `${formatQty(productQty ?? 0)} ${productMaterial.unit ?? ''}` : '-'}</dd>
          </div>
          <div>
            <dt>불량</dt>
            <dd className={defectTotal > 0 ? 'is-warn' : undefined}>{formatQty(defectTotal)}</dd>
          </div>
          <div>
            <dt>박스</dt>
            <dd>{boxQty ?? '-'}</dd>
          </div>
        </dl>

        {touched && formError && (
          <div className="foodFinishError" role="alert">
            {formError}
          </div>
        )}

        <div className="foodFinishActions">
          <button type="button" className="foodFinishGhostBtn is-large" onClick={onCancel} disabled={submitting}>
            선택 해제
          </button>
          <button
            type="button"
            className="primaryButton"
            onClick={() => void handleSubmit()}
            disabled={submitting || materials.length === 0}
          >
            {submitting ? '등록 중...' : '산출 등록'}
          </button>
        </div>
      </footer>
    </>
  )
}