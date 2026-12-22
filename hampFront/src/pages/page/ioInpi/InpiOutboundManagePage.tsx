import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { ColumnDef } from '@tanstack/react-table'
import { Panel } from '@components/card/Panel'
import { SearchBand, type SearchField } from '@components/search/SearchBand'
import { CusTable } from '@components/table/CusTable'
import { CusPagination } from '@components/table/CusPagination'
import { Badge } from '@components/common/Badge'
import Spinner from '@/components/common/Spinner'
import { useTableSorting } from '@/hooks/useTableSorting'
import { formatDateTime } from '@/utils/common'
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from '@/api/sales/BusinessPartner'
import { UserApi, type UserOptionResponse } from '@/api/User'
import { FiberShipmentApi, type FiberShipmentResponse } from '@/api/ioInpi/FiberShipment'
import { fmtKg, getErrorMessage } from '@/utils/fiberWorkOrder'
import { todayString } from '@/utils/fiberSalesOrderAllocation'
import { InpiOutboundScanModal } from '@/components/modal/InpiOutboundScanModal'
import {
  FIBER_SHIP_STATUS_BAR,
  FIBER_SHIP_STATUS_LABEL,
  FIBER_SHIP_STATUS_OPTIONS,
  FIBER_SHIP_STATUS_TONE,
  round2,
} from '@/utils/fiberShipment'
import '@components/table/Custable.css'
import '@/pages/page/ioInpi/ioInpi.css'
import '@/pages/page/inpi/Inpi.css'
import '@/pages/page/ioInpi/InpiOutbound.css'
import '@/App.css'

const LIST_PATH = '/io-inpi/outbound-manage'
const PAGE_SIZE = 10
/** 출고 확인 대기 패널은 한 번에 이만큼만 (현장 검수 완료 건은 많지 않음) */
const SCANNED_SIZE = 100
/** 현장 검수 중 띠 (보통 1장) */
const CHECKING_SIZE = 5
/** 검수 중 / 확인 대기 패널 자동 새로고침 간격 */
const LIVE_POLL_MS = 15000

const TABS = [{ label: '전체', value: '' }, ...FIBER_SHIP_STATUS_OPTIONS]

/** 포장 확인 진행 (확인 / 전체) */
function PackageProgress({ checked, total, status }: { checked: number; total: number; status: string }) {
  const pct = total ? Math.min(100, (checked / total) * 100) : 0
  return (
    <span className="fsh-pg">
      <span className="fsh-ckBar is-sm">
        <span style={{ width: `${pct}%`, background: FIBER_SHIP_STATUS_BAR[status] }} />
      </span>
      {checked} / {total}
    </span>
  )
}

export function InpiOutboundManagePage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [ships, setShips] = useState<FiberShipmentResponse[]>([])
  const [totalElements, setTotalElements] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [isReady, setIsReady] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [liveTick, setLiveTick] = useState(0)
  const [isScanModalOpen, setIsScanModalOpen] = useState(false)
  
  const [tabCounts, setTabCounts] = useState<Record<string, number> | null>(null)
  const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([])
  const [userOptions, setUserOptions] = useState<UserOptionResponse[]>([])

  // 현장 검수 중 (지시서 바코드를 찍고 포대를 찍는 중)
  const [checking, setChecking] = useState<FiberShipmentResponse[]>([])

  // 출고 확인 대기 (현장 검수를 마친 지시서)
  const [scanned, setScanned] = useState<FiberShipmentResponse[]>([])
  const [isScannedLoading, setIsScannedLoading] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [isBusy, setIsBusy] = useState(false)

  const { sorting, sortParams, handleSortingChange } = useTableSorting()
  const today = todayString()

  // 브라우저 새로고침(F5) 때만 검색 조건을 비운다 (기존 목록 화면과 동일)
  useEffect(() => {
    const handleBeforeUnload = () => sessionStorage.setItem('is_browser_reload', 'true')
    window.addEventListener('beforeunload', handleBeforeUnload)

    if (sessionStorage.getItem('is_browser_reload') === 'true') {
      sessionStorage.removeItem('is_browser_reload')
      if (searchParams.toString()) setSearchParams({}, { replace: true })
    }
    setIsReady(true)

    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  // URL 검색조건
  const currentPage = Number(searchParams.get('page') || '0')
  const queryShipId = searchParams.get('shipId') || ''
  const queryOrderCode = searchParams.get('orderCode') || ''
  const queryBpCode = searchParams.get('bpCode') || ''
  const queryManagerId = searchParams.get('managerId') || ''
  const queryStatus = searchParams.get('status') || ''
  const queryFrom = searchParams.get('shipDateFrom') || ''
  const queryTo = searchParams.get('shipDateTo') || ''

  const shipIdRef = useRef<HTMLInputElement>(null)
  const orderCodeRef = useRef<HTMLInputElement>(null)
  const bpCodeRef = useRef<HTMLSelectElement>(null)
  const managerIdRef = useRef<HTMLSelectElement>(null)
  const shipDateFromRef = useRef<HTMLInputElement>(null)
  const shipDateToRef = useRef<HTMLInputElement>(null)

  // 검색 옵션 (거래처 / 담당자)
  useEffect(() => {
    let ignore = false
    Promise.allSettled([BusinessPartnerApi.getOptions(BP_DIVISION.FIBER), UserApi.getOptions()]).then(([bpRes, userRes]) => {
      if (ignore) return
      if (bpRes.status === 'fulfilled') setBpOptions(bpRes.value.data ?? [])
      if (userRes.status === 'fulfilled') setUserOptions(userRes.value.data ?? [])
      if (bpRes.status === 'rejected' || userRes.status === 'rejected') {
        console.error('섬유 출고지시서 검색 옵션 조회 실패:', bpRes, userRes)
      }
    })
    return () => {
      ignore = true
    }
  }, [])

  const searchFields: SearchField[] = useMemo(
    () => [
      { type: 'input', label: '출고지시서 번호', ref: shipIdRef, name: 'shipId', placeholder: 'FSH-', value: queryShipId },
      { type: 'input', label: '수주번호', ref: orderCodeRef, name: 'orderCode', placeholder: 'FSO-', value: queryOrderCode },
      {
        type: 'select',
        label: '거래처',
        ref: bpCodeRef,
        value: queryBpCode,
        options: [
          { label: '전체', value: '' },
          ...bpOptions.map((bp) => ({ label: `${bp.bpNm} (${bp.bpCode ?? '-'})`, value: bp.bpCode })),
        ],
      },
      {
        type: 'select',
        label: '담당자',
        ref: managerIdRef,
        value: queryManagerId,
        options: [
          { label: '전체', value: '' },
          ...userOptions.map((user) => ({ label: `${user.userNm} (${user.userId})`, value: user.userId })),
        ],
      },
      {
        type: 'date',
        label: '출고 예정일',
        startRef: shipDateFromRef,
        endRef: shipDateToRef,
        startValue: queryFrom,
        endValue: queryTo,
      },
    ],
    [bpOptions, userOptions, queryShipId, queryOrderCode, queryBpCode, queryManagerId, queryFrom, queryTo],
  )

  // 상태를 제외한 공통 검색 조건
  const baseParams = useCallback(() => {
    const params: Record<string, any> = {}
    if (queryShipId) params.shipId = queryShipId
    if (queryOrderCode) params.orderCode = queryOrderCode
    if (queryBpCode) params.bpCode = queryBpCode
    if (queryManagerId) params.managerId = queryManagerId
    if (queryFrom) params.shipDateFrom = queryFrom
    if (queryTo) params.shipDateTo = queryTo
    return params
  }, [queryShipId, queryOrderCode, queryBpCode, queryManagerId, queryFrom, queryTo])

  // 목록
  useEffect(() => {
    if (!isReady) return
    let ignore = false
    setIsLoading(true)

    const params: Record<string, any> = { ...baseParams(), page: currentPage, size: PAGE_SIZE }
    if (queryStatus) params.status = queryStatus
    if (sortParams.length > 0) params.sort = sortParams

    FiberShipmentApi.getList(params)
      .then((res) => {
        if (ignore) return
        setShips(res.data?.content ?? [])
        setTotalElements(res.data?.totalElements ?? 0)
        setTotalPages(res.data?.totalPages ?? 0)
      })
      .catch((error) => {
        if (ignore) return
        console.error('섬유 출고지시서 목록 조회 실패:', error)
        window.alert(getErrorMessage(error, '섬유 출고지시서 목록을 불러오는 중 오류가 발생했습니다.'))
      })
      .finally(() => {
        if (!ignore) setIsLoading(false)
      })

    return () => {
      ignore = true
    }
  }, [isReady, baseParams, currentPage, queryStatus, sortParams, refreshKey])

  // 탭 건수 (상태 필터를 뺀 검색 조건 기준, 상태별로 size=1 조회해서 totalElements 사용)
  useEffect(() => {
    if (!isReady) return
    let ignore = false
    Promise.all(
      FIBER_SHIP_STATUS_OPTIONS.map((opt) =>
        FiberShipmentApi.getList({ ...baseParams(), status: opt.value, page: 0, size: 1 }).then(
          (res) => res.data?.totalElements ?? 0,
        ),
      ),
    )
      .then((nums) => {
        if (ignore) return
        const counts: Record<string, number> = { '': nums.reduce((a, b) => a + b, 0) }
        FIBER_SHIP_STATUS_OPTIONS.forEach((opt, i) => {
          counts[opt.value] = nums[i]
        })
        setTabCounts(counts)
      })
      .catch((error) => {
        if (ignore) return
        console.error('섬유 출고지시서 탭 건수 조회 실패:', error)
        setTabCounts(null)
      })
    return () => {
      ignore = true
    }
  }, [isReady, baseParams, refreshKey])

  // 현장 검수 중 / 출고 확인 대기 - 현장 진행을 따라가도록 주기적으로 다시 읽는다 (화면이 보일 때만)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setLiveTick((t) => t + 1)
    }, LIVE_POLL_MS)
    return () => window.clearInterval(timer)
  }, [])

  // 현장 검수 중 (검색 조건과 무관)
  useEffect(() => {
    let ignore = false
    FiberShipmentApi.getList({ status: 'CHECKING', page: 0, size: CHECKING_SIZE, sort: 'updatedAt,desc' })
      .then((res) => {
        if (!ignore) setChecking(res.data?.content ?? [])
      })
      .catch((error) => {
        if (ignore) return
        console.error('현장 검수 중 목록 조회 실패:', error)
        setChecking([])
      })
    return () => {
      ignore = true
    }
  }, [refreshKey, liveTick])

  // 출고 확인 대기 (검색 조건과 무관하게 검수 완료 전체, 검수 마감 순)
  useEffect(() => {
    let ignore = false
    setIsScannedLoading(true)
    FiberShipmentApi.getList({ status: 'SCANNED', page: 0, size: SCANNED_SIZE, sort: 'scannedAt,asc' })
      .then((res) => {
        if (ignore) return
        const list = res.data?.content ?? []
        setScanned(list)
        // 사라진 건은 선택에서 뺀다
        setSelected((prev) => new Set([...prev].filter((id) => list.some((s) => s.shipId === id))))
      })
      .catch((error) => {
        if (ignore) return
        console.error('출고 확인 대기 목록 조회 실패:', error)
        setScanned([])
      })
      .finally(() => {
        if (!ignore) setIsScannedLoading(false)
      })
    return () => {
      ignore = true
    }
  }, [refreshKey, liveTick])

  const refresh = () => setRefreshKey((key) => key + 1)

  const handleSearch = () => {
    const next = new URLSearchParams(searchParams)
    next.set('page', '0')
    const entries: [string, string][] = [
      ['shipId', shipIdRef.current?.value.trim() || ''],
      ['orderCode', orderCodeRef.current?.value.trim() || ''],
      ['bpCode', bpCodeRef.current?.value || ''],
      ['managerId', managerIdRef.current?.value || ''],
      ['shipDateFrom', shipDateFromRef.current?.value || ''],
      ['shipDateTo', shipDateToRef.current?.value || ''],
    ]
    entries.forEach(([key, value]) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
    setSearchParams(next)
  }

  const handleReset = () => setSearchParams({ page: '0' }, { replace: true })

  const handleTabChange = (status: string) => {
    if (status === queryStatus) return
    const next = new URLSearchParams(searchParams)
    next.set('page', '0')
    if (status) next.set('status', status)
    else next.delete('status')
    setSearchParams(next)
  }

  const handlePageChange = (page: number) => {
    const next = new URLSearchParams(searchParams)
    next.set('page', String(page))
    setSearchParams(next)
  }

  const goDetail = (shipId: string) => {
    const qs = searchParams.toString()
    navigate(`${LIST_PATH}/${encodeURIComponent(shipId)}${qs ? `?${qs}` : ''}`)
  }

  const goCreate = () => {
    const qs = searchParams.toString()
    navigate(`${LIST_PATH}/create${qs ? `?${qs}` : ''}`)
  }

  // ── 출고 확인 대기 선택 ──
  const allSelected = scanned.length > 0 && selected.size === scanned.length
  const selectedQty = round2(
    scanned.filter((s) => selected.has(s.shipId)).reduce((sum, s) => sum + (s.totalShipQty ?? 0), 0),
  )

  const toggleOne = (shipId: string, checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(shipId)
      else next.delete(shipId)
      return next
    })

  const toggleAll = (checked: boolean) => setSelected(checked ? new Set(scanned.map((s) => s.shipId)) : new Set())

  const handleConfirm = async () => {
    const ids = scanned.filter((s) => selected.has(s.shipId)).map((s) => s.shipId)
    if (ids.length === 0 || isBusy) return
    const ok = window.confirm(
      `${ids.join(', ')}\n(${ids.length}건 · ${fmtKg(selectedQty)} kg)를 출고 처리할까요?\n\n` +
        '제품 재고가 빠지고(구분 출고), 출고일시는 각 지시서의 검수 마감 시각, 출고자는 지금 로그인한 사람으로 기록됩니다.',
    )
    if (!ok) return
    setIsBusy(true)
    try {
      const res = await FiberShipmentApi.confirm(ids)
      window.alert(`${res.data?.length ?? ids.length}건 출고 처리했습니다.`)
      setSelected(new Set())
      refresh()
    } catch (error) {
      console.error('섬유 출고 확인 실패:', error)
      window.alert(getErrorMessage(error, '출고 확인 처리에 실패했습니다.'))
    } finally {
      setIsBusy(false)
    }
  }

  // 스캔 취소 - 검수 중/검수 완료 → 출고 대기. 포대 확인 기록도 지워진다(현장에서 처음부터 다시)
  const handleRevertScan = async (ship: FiberShipmentResponse) => {
    if (isBusy) return
    const what =
      ship.status === 'CHECKING' ? `현장 검수 중(포대 ${ship.checkedCount ?? 0}/${ship.lineCount ?? 0})` : '검수 완료'
    const ok = window.confirm(
      `${ship.shipId}를 ${what}에서 출고 대기로 되돌릴까요?\n찍은 포대 기록이 지워져 현장에서 처음부터 다시 찍어야 합니다. 재고는 아직 안 빠졌으므로 변동이 없습니다.`,
    )
    if (!ok) return
    setIsBusy(true)
    try {
      await FiberShipmentApi.revertScan(ship.shipId)
      window.alert('출고 대기로 되돌렸습니다.')
      refresh()
    } catch (error) {
      console.error('섬유 출고지시서 스캔 취소 실패:', error)
      window.alert(getErrorMessage(error, '스캔 취소에 실패했습니다.'))
    } finally {
      setIsBusy(false)
    }
  }

  const columns: ColumnDef<FiberShipmentResponse>[] = useMemo(
    () => [
      {
        accessorKey: 'shipId',
        header: '출고지시서 번호',
        cell: ({ getValue }) => <span className="fwo-code">{getValue<string>() || '-'}</span>,
      },
      {
        accessorKey: 'bpNm',
        header: '거래처 · 수주',
        enableSorting: false,
        cell: ({ row }) => (
          <>
            {row.original.bpNm || '-'}
            <span className="fwo-sub">{row.original.orderCode}</span>
          </>
        ),
      },
      {
        accessorKey: 'lineCount',
        header: '포장 (확인 / 전체)',
        enableSorting: false,
        cell: ({ row }) => (
          <PackageProgress
            checked={row.original.checkedCount ?? 0}
            total={row.original.lineCount ?? 0}
            status={row.original.status}
          />
        ),
      },
      {
        accessorKey: 'totalShipQty',
        header: '출고 중량',
        enableSorting: false,
        cell: ({ getValue }) => <span className="fsh-num">{fmtKg(getValue<number>())} kg</span>,
      },
      {
        accessorKey: 'shipDate',
        header: '출고 예정일',
        cell: ({ row }) => {
          const { shipDate, status } = row.original
          const late = status === 'WAITING' && !!shipDate && shipDate < today
          return (
            <>
              {shipDate || '-'}
              {late && <span className="fwo-sub fsh-late">예정일 지남</span>}
            </>
          )
        },
      },
      {
        accessorKey: 'shipDest',
        header: '인도 장소',
        enableSorting: false,
        cell: ({ getValue }) => <span className="fsh-dest">{getValue<string>() || '-'}</span>,
      },
      {
        accessorKey: 'managerNm',
        header: '담당자',
        enableSorting: false,
        cell: ({ row }) =>
          row.original.managerNm
            ? `${row.original.managerNm} (${row.original.managerId})`
            : row.original.managerId || '미지정',
      },
      {
        accessorKey: 'status',
        header: '상태',
        cell: ({ getValue }) => {
          const status = getValue<string>()
          return (
            <Badge tone={FIBER_SHIP_STATUS_TONE[status] ?? 'muted'}>{FIBER_SHIP_STATUS_LABEL[status] ?? status}</Badge>
          )
        },
      },
      {
        id: 'shipped',
        header: '출고일시 · 확인자',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="fwo-time">
            {row.original.shippedAt
              ? `${formatDateTime(row.original.shippedAt)} · ${row.original.shippedByNm || row.original.shippedBy || '-'}`
              : '-'}
          </span>
        ),
      },
    ],
    [today],
  )

  return (
    <section className="screenStack">
      {/* 현장 검수 중 (있을 때만) */}
      {checking.length > 0 && (
        <section className="fsh-checkPanel" aria-label="현장 검수 중인 출고지시서">
          {checking.map((s) => {
            const total = s.lineCount ?? 0
            const done = s.checkedCount ?? 0
            return (
              <div className="fsh-checkRow" key={s.shipId}>
                <Badge tone={FIBER_SHIP_STATUS_TONE.CHECKING}>현장 검수 중</Badge>
                <span className="fwo-code fsh-checkId">{s.shipId}</span>
                <span>
                  {s.bpNm || '-'} · {fmtKg(s.totalShipQty)} kg
                </span>
                <span className="fsh-ckBar">
                  <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
                </span>
                <b className="fsh-num">
                  포대 {done} / {total}
                </b>
                <button type="button" className="fsh-linkBtn" onClick={() => goDetail(s.shipId)}>
                  상세
                </button>
                <button
                  type="button"
                  className="fsh-linkBtn is-danger"
                  disabled={isBusy}
                  onClick={() => handleRevertScan(s)}
                >
                  스캔 취소
                </button>
              </div>
            )
          })}
        </section>
      )}

      {/* 출고 확인 대기 */}
      <Panel title={`출고 확인 대기 (${scanned.length}건)`}>
        <div className="fwo-tableWrap">
          <table className="fwo-table fsh-scanTable">
            <thead>
              <tr>
                <th style={{ width: 44 }}>
                  <input
                    type="checkbox"
                    className="fsh-check is-blue"
                    aria-label="전체 선택"
                    checked={allSelected}
                    disabled={scanned.length === 0 || isBusy}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                </th>
                <th>출고지시서 번호</th>
                <th>거래처 · 수주</th>
                <th className="is-num">포장</th>
                <th className="is-num">출고 중량</th>
                <th>검수 마감</th>
                <th>출고 예정일</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {isScannedLoading && scanned.length === 0 ? (
                <tr>
                  <td colSpan={8} className="fwo-empty">불러오는 중...</td>
                </tr>
              ) : scanned.length === 0 ? (
                <tr>
                  <td colSpan={8} className="fwo-empty">
                    확인할 건이 없습니다. 현장 검수(지시서 → 포대 → 지시서)를 마치면 여기에 올라옵니다.
                  </td>
                </tr>
              ) : (
                scanned.map((s) => {
                  const on = selected.has(s.shipId)
                  return (
                    <tr key={s.shipId} className={on ? 'fsh-on' : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          className="fsh-check is-blue"
                          aria-label={`${s.shipId} 선택`}
                          checked={on}
                          disabled={isBusy}
                          onChange={(e) => toggleOne(s.shipId, e.target.checked)}
                        />
                      </td>
                      <td><span className="fwo-code">{s.shipId}</span></td>
                      <td>
                        {s.bpNm || '-'}
                        <span className="fwo-sub">{s.orderCode}</span>
                      </td>
                      <td className="is-num">{s.lineCount ?? 0}개</td>
                      <td className="is-num">{fmtKg(s.totalShipQty)} kg</td>
                      <td className="fwo-time">{s.scannedAt ? formatDateTime(s.scannedAt) : '-'}</td>
                      <td>{s.shipDate || '-'}</td>
                      <td>
                        <button type="button" className="fsh-linkBtn" onClick={() => goDetail(s.shipId)}>
                          상세
                        </button>
                        <button
                          type="button"
                          className="fsh-linkBtn is-danger"
                          disabled={isBusy}
                          onClick={() => handleRevertScan(s)}
                        >
                          스캔 취소
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="fsh-confirmBar">
          <span>{selected.size > 0 ? `${selected.size}건 선택 · ${fmtKg(selectedQty)} kg` : '출고된 건을 체크하세요.'}</span>
          <button type="button" className="primaryButton" disabled={selected.size === 0 || isBusy} onClick={handleConfirm}>
            {isBusy
              ? '처리 중...'
              : selected.size > 0
                ? `선택 출고 확인 (${selected.size}건 · ${fmtKg(selectedQty)} kg)`
                : '선택 출고 확인'}
          </button>
        </div>
      </Panel>

      <Panel
        title="섬유 출고지시서 목록"
        action={
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button type="button" className="ghostButton" onClick={() => setIsScanModalOpen(true)}>
              출고 바코드 스캔
            </button>
          </div>
        }
        toolbar={
          <SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} onRegister={goCreate} />
        }
      >
        <InpiOutboundScanModal onClose={() => setIsScanModalOpen(false)} open={isScanModalOpen} onScanned={() => setRefreshKey((k) => k + 1)} />
        <div className="inpiListBar">
          <div className="toggleGroup" role="group" aria-label="출고상태 빠른 필터">
            {TABS.map((tab) => (
              <button
                key={tab.value || 'all'}
                type="button"
                className={`toggleButton${queryStatus === tab.value ? ' isActive' : ''}`}
                aria-pressed={queryStatus === tab.value}
                onClick={() => handleTabChange(tab.value)}
              >
                {tab.label}
                <b className="toggleCount"> {tabCounts ? (tabCounts[tab.value] ?? 0).toLocaleString() : '-'}</b>
              </button>
            ))}
          </div>
        </div>

        <div className="relative min-h-[300px]">
          {isLoading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <>
              <CusTable
                data={ships}
                columns={columns}
                sorting={sorting}
                onSortingChange={handleSortingChange}
                onRowClick={(row) => goDetail(row.shipId)}
                noDataMessage="조회된 데이터가 없습니다."
              />
              <CusPagination
                page={currentPage}
                totalPages={totalPages}
                totalCount={totalElements}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </div>
      </Panel>

    
    </section>
  )
}

// ============================================================================
// [PC 스캔 2/2] 시작 - PC 대체 스캔 입력 (필요 없어지면 여기부터 '끝'까지 주석 처리)
// ============================================================================
// PC 대체 스캔 기록 표시 개수
const SCAN_LOG_MAX = 8
type ScanLog = { key: number; ok: boolean; code: string; message: string; detail: string; at: string }

// 스캔 결과 구분 라벨
const SCAN_ACTION_LABEL: Record<string, string> = {
  CHECK_STARTED: '검수 시작',
  PACKAGE_CHECKED: '포대 확인',
  CHECK_FINISHED: '검수 완료',
}

function PcScanPanel({ onScanned }: { onScanned: () => void }) {
  const [scanCode, setScanCode] = useState('')
  const [isScanning, setIsScanning] = useState(false)
  const [scanLog, setScanLog] = useState<ScanLog[]>([])
  const scanInputRef = useRef<HTMLInputElement>(null)

  // 바코드 스캔 (현장은 공용 바코드 프로그램이 같은 API를 호출한다. 여기는 PC 대체 입력용)
  // 지시서 바코드(FSH-…)와 포대 라벨(FP-…-01) 모두 같은 API로 보내고, 서버가 구분해서 처리한다
  // 스캐너는 연속으로 찍으므로 alert 대신 아래 기록에 쌓고 입력칸에 포커스를 유지한다
  const handleScan = async () => {
    const code = scanCode.trim()
    if (!code || isScanning) return
    setIsScanning(true)
    const push = (ok: boolean, message: string, detail = '') =>
      setScanLog((prev) =>
        [
          { key: Date.now() + Math.random(), ok, code, message, detail, at: new Date().toTimeString().slice(0, 8) },
          ...prev,
        ].slice(0, SCAN_LOG_MAX),
      )
    try {
      const res = await FiberShipmentApi.scan(code)
      const d = res.data
      const detail = d
        ? [
            SCAN_ACTION_LABEL[d.action] ?? d.action,
            d.shipId,
            d.packageCode && d.packageQty != null ? `${d.packageCode} ${fmtKg(d.packageQty)} kg` : '',
            `포대 ${d.checkedCount ?? 0} / ${d.lineCount ?? 0}`,
            d.action === 'CHECK_FINISHED' && d.scannedAt ? `마감 ${formatDateTime(d.scannedAt)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : ''
      push(true, d?.message || res.message || '처리되었습니다.', detail)
      setScanCode('')
      onScanned()
    } catch (error) {
      console.error('섬유 출고 바코드 스캔 실패:', error)
      push(false, getErrorMessage(error, '스캔 처리에 실패했습니다.'))
      setScanCode('')
    } finally {
      setIsScanning(false)
      window.setTimeout(() => scanInputRef.current?.focus(), 0)
    }
  }

  return (
    <Panel title="출고 바코드 스캔 (현장 대체 입력)">
      <p className="fwo-hint">
        섬유동 현장에서는 공용 바코드 프로그램이 같은 API(<code>POST /api/fiber-shipments/scan</code>)를 호출합니다.
      </p>
      <form
        className="fwo-scan"
        onSubmit={(e) => {
          e.preventDefault()
          handleScan()
        }}
      >
        <input
          ref={scanInputRef}
          value={scanCode}
          onChange={(e) => setScanCode(e.target.value)}
          placeholder="FSH-20261127-01 또는 FP-20261124-02-01"
          aria-label="지시서 또는 포대 바코드 값"
          autoComplete="off"
          disabled={isScanning}
        />
        <button type="submit" className="ghostButton" disabled={isScanning || !scanCode.trim()}>
          {isScanning ? '처리 중...' : '스캔'}
        </button>
      </form>
      {scanLog.length > 0 && (
        <ul className="fsh-scanFeed" aria-live="polite">
          {scanLog.map((item) => (
            <li key={item.key} className={item.ok ? 'is-ok' : 'is-err'}>
              <i aria-hidden="true" />
              <div>
                <span className="fwo-code">{item.code}</span> · {item.message}
                <small>
                  {item.at}
                  {item.detail && ` · ${item.detail}`}
                </small>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
// ============================================================================
// [PC 스캔 2/2] 끝
// ============================================================================
