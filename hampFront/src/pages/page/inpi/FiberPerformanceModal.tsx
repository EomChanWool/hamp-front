import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/common/Badge'
import { NumberInput } from '@/components/common/NumberInput'
import Spinner from '@/components/common/Spinner'
import {
  FiberWorkOrderApi,
  type FiberInputReceiptResponse,
  type FiberWorkInputScanResponse,
  type FiberWorkOrderDetailResponse,
} from '@/api/inpi/FiberWorkOrder'
import {
  FiberWorkPerformanceApi,
  type FiberWorkPerformanceResponse,
} from '@/api/inpi/FiberWorkPerformance'
import {
  MAX_PACKAGES,
  countPackages,
  formatHm,
  formatKg,
  formatNum,
  groupScansByReceipt,
  packageCodeOf,
  pendingReceiptsOf,
  round2,
  splitPackageQty,
} from '@/pages/page/inpi/inpiPerfUtils'
import { FIBER_WO_STATUS_LABEL, FIBER_WO_STATUS_TONE, getErrorMessage } from '@/utils/fiberWorkOrder'
import type { StatusTone } from '@/types'
import { formatDateTime } from '@/utils/common'
import { todayString } from '@/utils/fiberSalesOrderAllocation'

type ModalMode = 'view' | 'create' | 'edit'
type FormField = 'productItemCode' | 'inputs' | 'outputQty' | 'residueQty' | 'workDate' | 'packages'
type FormErrors = Partial<Record<FormField, string>>

/** 포장 나누기 한 줄 */
interface PackageRow {
  qty: number | null
  /** 사용자가 직접 고친 줄 (자동 맞춤 대상에서 빠짐) */
  edited: boolean
  /** 생산 중량과의 차이를 자동으로 흡수한 마지막 줄 */
  auto: boolean
}

/** 기존 실적의 포장 → 편집 줄. 포장이 1개뿐이면 "나누지 않음"과 같으므로 빈 목록 */
function rowsFromPerformance(perf: FiberWorkPerformanceResponse | null): PackageRow[] {
  if (!perf || !perf.packages || perf.packages.length <= 1) return []
  return [...perf.packages]
    .sort((a, b) => a.packageSeq - b.packageSeq)
    .map((p) => ({ qty: Number(p.packageQty), edited: false, auto: false }))
}

const LAST_PACKAGE_UNIT_KEY = 'inpi_perf_last_pkg_unit'

function readLastPackageUnit(): number | null {
  try {
    const raw = localStorage.getItem(LAST_PACKAGE_UNIT_KEY)
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

function writeLastPackageUnit(unit: number) {
  try {
    localStorage.setItem(LAST_PACKAGE_UNIT_KEY, String(unit))
  } catch {
    // 스토리지 접근 불가 환경에서는 무시
  }
}

function buildPendingPrefill(
  scans: FiberWorkInputScanResponse[],
  receipts: FiberInputReceiptResponse[],
  budgetLimit: number | null,
): Record<number, number> {
  const prefill: Record<number, number> = {}
  let budget = budgetLimit != null ? Math.max(0, budgetLimit) : Number.POSITIVE_INFINITY
  for (const s of pendingReceiptsOf(scans)) {
    if (budget <= 0) break
    const receipt = receipts.find((r) => r.receiptId === s.receiptId)
    const lotRemain = round2(Number(receipt?.remainingQty ?? s.remainingQty ?? 0))
    const qty = round2(Math.min(lotRemain, budget))
    if (qty > 0) {
      prefill[s.receiptId] = qty
      budget = round2(budget - qty)
    }
  }
  return prefill
}

function unitFromPerformance(perf: FiberWorkPerformanceResponse | null): number | null {
  if (!perf || !perf.packages || perf.packages.length <= 1) return null
  const first = [...perf.packages].sort((a, b) => a.packageSeq - b.packageSeq)[0]
  return Number(first.packageQty)
}

/** 앞 포장들을 뺀 나머지 = 마지막 포장이 가져야 할 무게 */
function restForLast(rows: PackageRow[], outputQty: number): number {
  const last = rows.length - 1
  return round2(outputQty - rows.slice(0, last).reduce((s, r) => s + (r.qty ?? 0), 0))
}

/**
 * 자동 맞춤: 마지막 포장(직접 고치지 않은 경우)이 생산 중량과의 차이를 흡수
 * 나머지가 0 이하면 맞추지 않고 합계 불일치 표시에 맡긴다 (음수 포장이 "자동 맞춤"으로 보이지 않게)
 */
function rebalanceRows(rows: PackageRow[], outputQty: number | null): PackageRow[] {
  if (outputQty == null || rows.length < 2) return rows
  const last = rows.length - 1
  if (rows[last].edited) return rows
  const rest = restForLast(rows, outputQty)
  if (rest <= 0) {
    if (!rows[last].auto) return rows
    const next = rows.slice()
    next[last] = { ...rows[last], auto: false }
    return next
  }
  if (rows[last].qty === rest && rows[last].auto) return rows
  const next = rows.slice()
  next[last] = { qty: rest, edited: false, auto: true }
  return next
}

const rowsKey = (rows: PackageRow[]) => JSON.stringify(rows.map((r) => r.qty))

interface MassBreakdownBarProps {
  inputQty: number
  outputQty: number
  residueQty: number | null
}

function MassBreakdownBar({ inputQty, outputQty, residueQty }: MassBreakdownBarProps) {
  const pctOf = (val: number) => (inputQty > 0 ? Math.max(0, Math.min(100, (val / inputQty) * 100)) : 0)
  const outPct = pctOf(outputQty)
  const resPct = residueQty != null ? pctOf(residueQty) : 0
  const unmeasuredRest = Math.max(0, Math.round((inputQty - outputQty) * 100) / 100)
  const lossQty =
    residueQty != null ? Math.round((inputQty - outputQty - residueQty) * 100) / 100 : null
  const lossVal = residueQty != null ? Math.max(0, lossQty ?? 0) : unmeasuredRest
  const lossPct = pctOf(lossVal)

  return (
    <>
      <div className="inpiPerfMassBar" aria-label="투입 중량 구성">
        <span
          className="inpiPerfMassBar__out"
          style={{ width: `${outPct}%` }}
          title={`생산 ${formatKg(outputQty)} (${formatNum(outPct, 1)}%)`}
        >
          {outPct >= 14 ? `생산 ${formatNum(outputQty, 1)}` : ''}
        </span>
        {residueQty != null ? (
          <>
            <span
              className="inpiPerfMassBar__res"
              style={{ width: `${resPct}%` }}
              title={`잔재 ${formatKg(residueQty)} (${formatNum(resPct, 1)}%)`}
            >
              {resPct >= 10 ? '잔재' : ''}
            </span>
            <span
              className="inpiPerfMassBar__loss"
              style={{ width: `${lossPct}%` }}
              title={`손실 ${formatKg(lossQty)} (${formatNum(lossPct, 1)}%)`}
            >
              {lossPct >= 10 ? '손실' : ''}
            </span>
          </>
        ) : (
          <span
            className="inpiPerfMassBar__loss"
            style={{ width: `${lossPct}%` }}
            title={`잔재·손실 ${formatKg(unmeasuredRest)} (${formatNum(lossPct, 1)}%)`}
          >
            {lossPct >= 20 ? `잔재·손실 ${formatNum(unmeasuredRest, 1)}` : lossPct >= 12 ? '잔재·손실' : ''}
          </span>
        )}
      </div>
      <div className="inpiPerfMassLegend">
        <span className="inpiPerfMassLegendItem">
          <i className="inpiPerfMassSwatch is-out" />
          생산 <b>{formatKg(outputQty)}</b> ({formatNum(outPct, 1)}%)
        </span>
        {residueQty != null ? (
          <>
            <span className="inpiPerfMassLegendItem">
              <i className="inpiPerfMassSwatch is-res" />
              잔재 <b>{formatKg(residueQty)}</b> ({formatNum(resPct, 1)}%)
            </span>
            <span className="inpiPerfMassLegendItem">
              <i className="inpiPerfMassSwatch is-loss" />
              손실 <b>{formatKg(lossQty)}</b> ({formatNum(lossPct, 1)}%)
            </span>
          </>
        ) : (
          <span className="inpiPerfMassLegendItem">
            <i className="inpiPerfMassSwatch is-loss" />
            잔재·손실 <b>{formatKg(unmeasuredRest)}</b> ({formatNum(lossPct, 1)}%)
          </span>
        )}
      </div>
    </>
  )
}

interface FiberPerformanceModalProps {
  initialMode: ModalMode
  /** create 모드에서는 필수, view/edit 모드에서는 없으면 필요 시 조회 */
  initialWorkOrderDetail?: FiberWorkOrderDetailResponse | null
  performance?: FiberWorkPerformanceResponse | null
  onClose: () => void
  /**
   * 저장/삭제 후 호출. 등록·수정이면 서버가 돌려준 실적(포장 바코드 포함)을 넘긴다.
   * 삭제면 null
   */
  onSaved: (
    saved: FiberWorkPerformanceResponse | null,
    action: 'create' | 'edit' | 'delete',
    options?: { openLabels?: boolean },
  ) => void
  /** 상세 보기에서 [라벨 출력]을 누르면 호출 (없으면 버튼 숨김) */
  onPrintLabels?: (performance: FiberWorkPerformanceResponse) => void
  /** 현장 스캔을 지우는 등 작업지시 카드에 보이는 스캔 정보가 바뀌었을 때 호출 */
  onScansChanged?: () => void
}

export function FiberPerformanceModal({
  initialMode,
  initialWorkOrderDetail = null,
  performance = null,
  onClose,
  onSaved,
  onPrintLabels,
  onScansChanged,
}: FiberPerformanceModalProps) {
  const [mode, setMode] = useState<ModalMode>(initialMode)
  const [editFetchResult, setEditFetchResult] = useState<{
    key: string
    receipts: FiberInputReceiptResponse[]
    detail: FiberWorkOrderDetailResponse | null
    /** 이 작업지시의 현장 스캔 전체 (미확정 + 실적에 확정된 것) */
    scans: FiberWorkInputScanResponse[]
    scanError: string | null
    error: string | null
  } | null>(null)
  /** 상세 보기: 이 줄로 확정된 현장 스캔 */
  const [viewScans, setViewScans] = useState<{ perfId: number; scans: FiberWorkInputScanResponse[] } | null>(null)
  const [deletingScanId, setDeletingScanId] = useState<number | null>(null)

  const today = todayString()
  const editPerf = initialMode === 'edit' ? performance : null
  const initialProductCode =
    editPerf
      ? editPerf.productItemCode
      : initialMode === 'create' &&
          initialWorkOrderDetail?.products.length === 1 &&
          Number(initialWorkOrderDetail.products[0].remainingQty ?? 0) > 0
        ? initialWorkOrderDetail.products[0].productItemCode
        : ''
  const [productItemCode, setProductItemCode] = useState(initialProductCode)
  const [lotInputs, setLotInputs] = useState<Record<number, number | null>>(() => {
    if (editPerf) {
      return Object.fromEntries(editPerf.inputs.map((inp) => [inp.receiptId, inp.inputQty]))
    }
    return {}
  })
  const [outputQty, setOutputQty] = useState<number | null>(editPerf ? editPerf.outputQty : null)
  const [residueQty, setResidueQty] = useState<number | null>(editPerf ? editPerf.residueQty : null)
  const [workDate, setWorkDate] = useState(editPerf ? editPerf.workDate : today)
  const [note, setNote] = useState(editPerf ? (editPerf.note ?? '') : '')

  // 포장 나누기
  const [pkRows, setPkRows] = useState<PackageRow[]>(() => rowsFromPerformance(editPerf))
  const [pkUnit, setPkUnit] = useState<number | null>(() =>
    editPerf ? unitFromPerformance(editPerf) : readLastPackageUnit(),
  )
  const lotInputsTouchedRef = useRef(false)

  const [errors, setErrors] = useState<FormErrors>({})
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  const [initialSnapshot, setInitialSnapshot] = useState(() => ({
    productItemCode: initialProductCode,
    lotInputs: editPerf
      ? Object.fromEntries(editPerf.inputs.map((inp) => [inp.receiptId, inp.inputQty]))
      : ({} as Record<number, number | null>),
    outputQty: editPerf ? editPerf.outputQty : null,
    residueQty: editPerf ? editPerf.residueQty : null,
    workDate: editPerf ? editPerf.workDate : today,
    note: editPerf ? (editPerf.note ?? '') : '',
    packages: rowsKey(rowsFromPerformance(editPerf)),
  }))

  const outputRef = useRef<HTMLInputElement>(null)
  const residueRef = useRef<HTMLInputElement>(null)
  const workDateRef = useRef<HTMLInputElement>(null)
  const pkUnitRef = useRef<HTMLInputElement>(null)
  const firstProductBtnRef = useRef<HTMLButtonElement>(null)
  const firstLotInputRef = useRef<HTMLInputElement>(null)
  const autoFocusedKeyRef = useRef<string | null>(null)
  const mountedRef = useRef(true)

  const baseWorkId = initialWorkOrderDetail?.workOrder.workId ?? performance?.workId ?? ''
  // [다시 불러오기] / [기록 마감] 후 현장 스캔·기록 상태를 새로 받기 위한 키
  const [reloadSeq, setReloadSeq] = useState(0)
  const editFetchKey = mode !== 'view' && baseWorkId ? `${mode}:${baseWorkId}:${reloadSeq}` : null
  const isLoadingEditData = editFetchKey !== null && editFetchResult?.key !== editFetchKey
  const inputReceipts = useMemo(
    () => (editFetchKey !== null && editFetchResult?.key === editFetchKey ? editFetchResult.receipts : []),
    [editFetchKey, editFetchResult],
  )
  const loadError = editFetchKey !== null && editFetchResult?.key === editFetchKey ? editFetchResult.error : null
  const workOrderDetail =
    editFetchResult?.key === editFetchKey && editFetchResult.detail
      ? editFetchResult.detail
      : initialWorkOrderDetail

  const workId = workOrderDetail?.workOrder.workId ?? performance?.workId ?? ''
  const workStatus = workOrderDetail?.workOrder.status ?? performance?.workStatus ?? ''
  const bpNm = workOrderDetail?.workOrder.bpNm ?? performance?.bpNm ?? '-'
  const startAt = workOrderDetail?.workOrder.startAt ?? null
  const startDate = startAt ? startAt.slice(0, 10) : ''

  useEffect(() => {
    mountedRef.current = true
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      mountedRef.current = false
      if (prevFocused?.isConnected) prevFocused.focus()
    }
  }, [])

  // 추가/수정 모드 진입 시 투입 가능 원물 LOT 목록 + 현장 스캔 (및 제품 정보가 없는 경우 작업지시 상세) 로드
  useEffect(() => {
    if (!editFetchKey || !baseWorkId) return
    let ignore = false

    const receiptsPromise = FiberWorkOrderApi.getInputReceipts(baseWorkId)
    // 현장 원료 기록 상태(inputScanStartedAt)가 카드를 불러온 뒤 바뀌었을 수 있어 항상 새로 받는다
    const detailPromise = FiberWorkOrderApi.getDetail(baseWorkId)
    // 이 작업지시에서 찍은 스캔 전체(미확정 + 이미 실적에 확정된 것)
    // 한 번 찍고 마감한 LOT은 남은 양이 있는 동안 다른 실적 줄에도 넣을 수 있어야 해서 전체를 받는다
    const scansPromise = FiberWorkOrderApi.getInputScans(baseWorkId, false)
      .then((res) => ({ scans: res.data ?? [], error: null as string | null }))
      .catch((error) => {
        console.error('현장 투입 스캔 조회 실패:', error)
        return {
          scans: [] as FiberWorkInputScanResponse[],
          error: getErrorMessage(error, '현장에서 찍은 원료 목록을 불러오지 못했습니다.'),
        }
      })

    Promise.all([receiptsPromise, detailPromise, scansPromise])
      .then(([receiptsRes, detailRes, scanResult]) => {
        if (ignore) return
        const fetchedDetail = detailRes?.data ?? null
        const receipts = receiptsRes.data ?? []
        const scans = scanResult.scans
        setEditFetchResult({
          key: editFetchKey,
          receipts,
          detail: fetchedDetail,
          scans,
          scanError: scanResult.error,
          error: null,
        })
        // 제품이 1개뿐이면 자동 선택 - 단, 배분 남은 양이 없으면 선택하지 않는다
        const singleProduct = fetchedDetail?.products.length === 1 ? fetchedDetail.products[0] : null
        const singleRemain = singleProduct ? round2(Number(singleProduct.remainingQty ?? 0)) : null
        if (mode === 'create' && singleProduct && singleRemain != null && singleRemain > 0) {
          const singleCode = singleProduct.productItemCode
          setProductItemCode((prev) => prev || singleCode)
          setInitialSnapshot((prev) => (prev.productItemCode ? prev : { ...prev, productItemCode: singleCode }))
        }
        // 새 줄: 현장에서 찍은(미확정) LOT의 남은 양을 kg 기본값으로 미리 채운다 - 실제 쓴 양으로 고치면 된다
        // 제품이 1개뿐이면 그 제품의 배분 남은 양을 넘지 않게 찍은 순서대로 채운다
        if (mode === 'create') {
          const prefill = buildPendingPrefill(scans, receipts, singleRemain)
          if (Object.keys(prefill).length > 0) {
            setLotInputs((prev) => {
              const next = { ...prev }
              for (const [id, qty] of Object.entries(prefill)) {
                if (next[Number(id)] == null) next[Number(id)] = qty
              }
              return next
            })
            // 미리 채운 값은 "작성 중"으로 보지 않는다 (그냥 닫아도 확인창 없음)
            setInitialSnapshot((prev) => ({ ...prev, lotInputs: { ...prefill, ...prev.lotInputs } }))
          }
        }
      })
      .catch((error) => {
        if (ignore) return
        console.error('실적 입력 데이터 조회 실패:', error)
        setEditFetchResult({
          key: editFetchKey,
          receipts: [],
          detail: null,
          scans: [],
          scanError: null,
          error: getErrorMessage(error, '원물 LOT 정보를 불러오지 못했습니다.'),
        })
      })

    return () => {
      ignore = true
    }
  }, [editFetchKey, baseWorkId, mode])

  // 상세 보기: 이 줄로 확정된 현장 스캔 (LOT 옆 "현장 스캔" 표시용, 실패해도 무시)
  const viewPerfId = mode === 'view' && performance ? performance.perfId : null
  const viewWorkId = performance?.workId ?? ''
  useEffect(() => {
    if (viewPerfId == null || !viewWorkId) return
    let ignore = false
    FiberWorkOrderApi.getInputScans(viewWorkId, false)
      .then((res) => {
        if (ignore) return
        setViewScans({ perfId: viewPerfId, scans: (res.data ?? []).filter((s) => s.perfId === viewPerfId) })
      })
      .catch((error) => {
        if (!ignore) console.error('현장 투입 스캔 조회 실패:', error)
      })
    return () => {
      ignore = true
    }
  }, [viewPerfId, viewWorkId])
  const confirmedViewScans = useMemo(
    () => (viewScans && viewScans.perfId === viewPerfId ? viewScans.scans : []),
    [viewScans, viewPerfId],
  )
  const viewScanMap = useMemo(() => groupScansByReceipt(confirmedViewScans), [confirmedViewScans])

  const productCount = workOrderDetail?.products.length ?? 0

  // 추가/수정 폼 로드 완료 시 첫 입력 요소로 자동 포커스
  useEffect(() => {
    if (!editFetchKey || isLoadingEditData || loadError) return
    if (autoFocusedKeyRef.current === editFetchKey) return
    autoFocusedKeyRef.current = editFetchKey
    if (mode === 'create' && !productItemCode && productCount > 1) {
      firstProductBtnRef.current?.focus()
    } else if (firstLotInputRef.current && !firstLotInputRef.current.disabled) {
      firstLotInputRef.current.focus()
    } else {
      outputRef.current?.focus()
    }
  }, [editFetchKey, isLoadingEditData, loadError, mode, productItemCode, productCount])

  // 수정 중인 실적 줄이 기존에 투입했던 LOT별 중량 (수정 시 투입 가능 상한 계산용)
  const ownInputMap = useMemo(() => {
    const map = new Map<number, number>()
    if (mode === 'edit' && performance) {
      for (const inp of performance.inputs) {
        map.set(inp.receiptId, (map.get(inp.receiptId) ?? 0) + Number(inp.inputQty ?? 0))
      }
    }
    return map
  }, [mode, performance])

  /**
   * 제품별 투입 가능 원물(kg) = 수주 배분 남은 양 (+ 수정 중인 줄이 같은 제품이면 그 줄의 기존 투입량)
   * 수정 저장 시 서버가 기존 반영분을 먼저 되돌리므로 자기 줄 투입량은 다시 쓸 수 있다
   */
  const productAllowanceMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const prod of workOrderDetail?.products ?? []) {
      const own =
        mode === 'edit' && performance && performance.productItemCode === prod.productItemCode
          ? Number(performance.inputQty ?? 0)
          : 0
      map.set(prod.productItemCode, round2(Number(prod.remainingQty ?? 0) + own))
    }
    return map
  }, [workOrderDetail, mode, performance])

  /** 선택한 제품의 투입 가능 원물 (제품 정보를 못 받았으면 null → 서버 검증에 맡김) */
  const selectedProductAllowance = productItemCode ? (productAllowanceMap.get(productItemCode) ?? null) : null
  const firstEnabledProductCode = useMemo(() => {
    for (const [code, allow] of productAllowanceMap) if (allow > 0) return code
    return null
  }, [productAllowanceMap])
  const allProductsExhausted =
    productAllowanceMap.size > 0 && [...productAllowanceMap.values()].every((v) => v <= 0)

  const receiptAllowanceMap = useMemo(() => {
    const map = new Map<number, number>()
    for (const r of inputReceipts) {
      const own = ownInputMap.get(r.receiptId) ?? 0
      map.set(r.receiptId, Math.round((Number(r.remainingQty ?? 0) + own) * 100) / 100)
    }
    return map
  }, [inputReceipts, ownInputMap])

  /* ── 현장 원료 스캔 ── */
  const formScans = useMemo(
    () => (editFetchKey !== null && editFetchResult?.key === editFetchKey ? editFetchResult.scans : []),
    [editFetchKey, editFetchResult],
  )
  const scanError = editFetchKey !== null && editFetchResult?.key === editFetchKey ? editFetchResult.scanError : null
  const pendingScans = useMemo(() => formScans.filter((s) => s.perfId == null), [formScans])
  const scanMap = useMemo(() => groupScansByReceipt(formScans), [formScans])
  const inputScanStartedAt = workOrderDetail?.workOrder.inputScanStartedAt ?? null

  // 찍은 LOT을 표 위쪽으로 (나머지는 서버 순서 그대로)
  const sortedReceipts = useMemo(() => {
    const scanned = inputReceipts.filter((r) => scanMap.has(r.receiptId))
    const others = inputReceipts.filter((r) => !scanMap.has(r.receiptId))
    return [...scanned, ...others]
  }, [inputReceipts, scanMap])

  // 찍었는데 이번 줄에 안 넣은 LOT - 막지는 않고 알려만 준다(다른 제품 줄에 넣을 수도 있어서)
  const leftPendingLots = useMemo(
    () =>
      pendingReceiptsOf(formScans)
        .filter((s) => {
          const val = lotInputs[s.receiptId]
          return val == null || val <= 0
        })
        .map((s) => s.receiptLotCode),
    [formScans, lotInputs],
  )

  /** 지금 현장에서 원료를 찍는 중 (작업지시서를 다시 찍어 마감하기 전) → 저장 불가 */
  const isRecording = inputScanStartedAt != null

  /**
   * 투입할 수 있는 LOT = 이 작업지시에서 현장에서 찍은 적 있는 LOT (+ 수정 중인 줄에 원래 들어 있던 LOT)
   * 이미 다른 실적 줄에 확정된 스캔이어도 남은 양이 있으면 계속 쓸 수 있다
   * 찍지 않은 LOT은 표에 보이기만 하고 입력은 막는다
   */
  const allowedReceiptIds = useMemo(() => {
    const set = new Set<number>(scanMap.keys())
    for (const id of ownInputMap.keys()) set.add(id)
    return set
  }, [scanMap, ownInputMap])

  const firstEnabledLotId = useMemo(() => {
    const found = sortedReceipts.find((r) => {
      const allow = receiptAllowanceMap.get(r.receiptId) ?? Number(r.remainingQty ?? 0)
      return allow > 0 && allowedReceiptIds.has(r.receiptId)
    })
    return found?.receiptId ?? null
  }, [sortedReceipts, receiptAllowanceMap, allowedReceiptIds])

  const [isClosingScan, setIsClosingScan] = useState(false)

  const totalInputQty = useMemo(
    () =>
      Math.round(
        Object.values(lotInputs).reduce<number>(
          (sum, val) => sum + (val != null && val > 0 ? val : 0),
          0,
        ) * 100,
      ) / 100,
    [lotInputs],
  )

  /** 선택 제품 기준 이번 줄에 더 넣을 수 있는 원물 (음수면 배분 초과) */
  const remainingBudget =
    selectedProductAllowance == null ? null : round2(selectedProductAllowance - totalInputQty)
  const isOverAllocated = remainingBudget != null && remainingBudget < -0.005

  const pkTotal = useMemo(() => round2(pkRows.reduce((s, r) => s + (r.qty ?? 0), 0)), [pkRows])
  const pkMatches = outputQty != null && Math.abs(pkTotal - outputQty) < 0.005

  const isDirty = useMemo(() => {
    if (mode === 'view') return false
    const init = initialSnapshot
    if (
      productItemCode !== init.productItemCode ||
      outputQty !== init.outputQty ||
      residueQty !== init.residueQty ||
      workDate !== init.workDate ||
      note !== init.note ||
      rowsKey(pkRows) !== init.packages
    ) {
      return true
    }
    const keys = new Set([...Object.keys(lotInputs), ...Object.keys(init.lotInputs)])
    for (const k of keys) {
      const id = Number(k)
      if ((lotInputs[id] ?? null) !== (init.lotInputs[id] ?? null)) return true
    }
    return false
  }, [mode, initialSnapshot, productItemCode, lotInputs, outputQty, residueQty, workDate, note, pkRows])

  const isBusy = isSaving || isDeleting

  const handleClose = () => {
    if (isBusy) return
    onClose()
  }

  const handleDismiss = () => {
    if (isBusy) return
    if (isDirty && !window.confirm('작성 중인 내용을 취소할까요?')) return
    onClose()
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleDismiss()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const enterEditMode = () => {
    if (!performance) return
    const nextLotInputs = Object.fromEntries(performance.inputs.map((inp) => [inp.receiptId, inp.inputQty]))
    const nextRows = rowsFromPerformance(performance)
    setProductItemCode(performance.productItemCode)
    setLotInputs(nextLotInputs)
    setOutputQty(performance.outputQty)
    setResidueQty(performance.residueQty)
    setWorkDate(performance.workDate)
    setNote(performance.note ?? '')
    setPkRows(nextRows)
    setPkUnit(unitFromPerformance(performance))
    setErrors({})
    setInitialSnapshot({
      productItemCode: performance.productItemCode,
      lotInputs: nextLotInputs,
      outputQty: performance.outputQty,
      residueQty: performance.residueQty,
      workDate: performance.workDate,
      note: performance.note ?? '',
      packages: rowsKey(nextRows),
    })
    setMode('edit')
  }

  const clearFieldError = (field: FormField) => {
    setErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const setFieldError = (field: FormField, message: string) => {
    setErrors((prev) => ({ ...prev, [field]: message }))
  }

  /* ── 포장 나누기 핸들러 ── */
  const handleOutputChange = (next: number | null) => {
    setOutputQty(next)
    setPkRows((prev) => rebalanceRows(prev, next))
    clearFieldError('outputQty')
    clearFieldError('packages')
  }

  const handleSplit = () => {
    if (outputQty == null || outputQty <= 0) {
      setFieldError('packages', '생산 중량을 먼저 입력해 주세요.')
      outputRef.current?.focus()
      return
    }
    if (pkUnit == null || pkUnit <= 0) {
      setFieldError('packages', '포장 기준 무게를 입력해 주세요.')
      pkUnitRef.current?.focus()
      return
    }
    if (countPackages(outputQty, pkUnit) > MAX_PACKAGES) {
      setFieldError('packages', `포장은 최대 ${MAX_PACKAGES}개까지 나눌 수 있습니다. 기준 무게를 늘려 주세요.`)
      pkUnitRef.current?.focus()
      return
    }
    const list = splitPackageQty(outputQty, pkUnit)
    const hasRest = list.length > 1 && list[list.length - 1] !== pkUnit
    setPkRows(list.map((qty, i) => ({ qty, edited: false, auto: hasRest && i === list.length - 1 })))
    writeLastPackageUnit(pkUnit)
    clearFieldError('packages')
  }

  const handleUnsplit = () => {
    setPkRows([])
    clearFieldError('packages')
  }

  /** 합계가 안 맞을 때: 마지막 포장을 나머지로 맞추고 다시 자동 맞춤 대상으로 되돌린다 */
  const handleFillLast = () => {
    if (outputQty == null || pkRows.length < 2) return
    const rest = restForLast(pkRows, outputQty)
    if (rest <= 0) {
      setFieldError('packages', '앞 포장들의 무게 합계가 생산 중량 이상이라 마지막 포장에 맞출 수 없습니다. 앞 포장 무게를 줄여 주세요.')
      return
    }
    setPkRows((prev) => {
      const next = prev.slice()
      next[next.length - 1] = { qty: rest, edited: false, auto: true }
      return next
    })
    clearFieldError('packages')
  }

  const handlePackageQtyChange = (index: number, next: number | null) => {
    setPkRows((prev) =>
      rebalanceRows(
        prev.map((row, i) => (i === index ? { qty: next, edited: true, auto: false } : row)),
        outputQty,
      ),
    )
    clearFieldError('packages')
  }

  const validateAll = (): FormErrors => {
    const next: FormErrors = {}
    if (!productItemCode) {
      next.productItemCode = allProductsExhausted
        ? '모든 제품의 배분량을 투입했습니다. 더 넣어야 하면 수주에서 배분량을 늘려 주세요.'
        : '만든 제품을 선택해 주세요.'
    } else if (selectedProductAllowance != null && selectedProductAllowance <= 0) {
      next.productItemCode = '이 제품은 수주 배분량을 모두 투입해 더 넣을 수 없습니다. 다른 제품을 선택해 주세요.'
    }

    const activeInputs = Object.entries(lotInputs)
      .map(([id, qty]) => ({ receiptId: Number(id), inputQty: qty }))
      .filter((item): item is { receiptId: number; inputQty: number } => item.inputQty != null && item.inputQty !== 0)

    const notScanned = activeInputs.filter((item) => !allowedReceiptIds.has(item.receiptId))
    if (isRecording) {
      next.inputs = '현장에서 원료를 기록 중입니다. 작업지시서를 다시 찍어 기록을 마감한 뒤 저장해 주세요.'
    } else if (activeInputs.length === 0) {
      next.inputs =
        allowedReceiptIds.size === 0
          ? '현장에서 찍은 원료가 없습니다. 현장에서 원료 라벨을 찍고 작업지시서로 마감한 뒤 다시 불러와 주세요.'
          : '투입한 원물 LOT을 1개 이상 입력해 주세요.'
    } else if (notScanned.length > 0) {
      const codes = notScanned
        .map((item) => inputReceipts.find((r) => r.receiptId === item.receiptId)?.receiptLotCode ?? `#${item.receiptId}`)
        .join(', ')
      next.inputs = `현장에서 찍지 않은 LOT(${codes})은 투입할 수 없습니다.`
    } else {
      for (const item of activeInputs) {
        if (item.inputQty <= 0) {
          next.inputs = '투입 중량은 0보다 커야 합니다.'
          break
        }
        const allow = receiptAllowanceMap.get(item.receiptId)
        if (allow != null && item.inputQty > allow) {
          const lot = inputReceipts.find((r) => r.receiptId === item.receiptId)?.receiptLotCode ?? `#${item.receiptId}`
          next.inputs = `입고 LOT ${lot}의 투입 가능 중량(${formatNum(allow)} kg)을 초과했습니다.`
          break
        }
      }
    }

    // 제품 배분 초과 투입 금지
    if (
      !next.inputs &&
      !next.productItemCode &&
      activeInputs.length > 0 &&
      selectedProductAllowance != null &&
      isOverAllocated
    ) {
      next.inputs =
        `투입 합계(${formatNum(totalInputQty)} kg)가 이 제품의 배분 남은 양(${formatNum(selectedProductAllowance)} kg)을 ` +
        `${formatNum(round2(totalInputQty - selectedProductAllowance))} kg 초과합니다. 투입 중량을 줄여 주세요.`
    }

    if (outputQty == null) {
      next.outputQty = '실제 생산 중량을 입력해 주세요.'
    } else if (outputQty <= 0) {
      next.outputQty = '실제 생산 중량은 0보다 커야 합니다.'
    }

    if (residueQty != null && residueQty < 0) {
      next.residueQty = '잔재 중량은 0 이상이어야 합니다.'
    }

    const effectiveDate = workDate || today
    if (effectiveDate > today) {
      next.workDate = `작업일(${effectiveDate})은 미래일 수 없습니다.`
    } else if (startDate && effectiveDate < startDate) {
      next.workDate = `작업일(${effectiveDate})은 작업 시작일(${startDate})보다 빠를 수 없습니다.`
    }

    if (pkRows.length > 0) {
      if (pkRows.length > MAX_PACKAGES) {
        next.packages = `포장은 최대 ${MAX_PACKAGES}개까지 저장할 수 있습니다.`
      } else if (pkRows.some((r) => r.qty == null || r.qty <= 0)) {
        next.packages = '포장 무게는 모두 0보다 커야 합니다.'
      } else if (outputQty != null && outputQty > 0 && !pkMatches) {
        next.packages = `포장 무게 합계(${formatNum(pkTotal)} kg)가 생산 중량(${formatNum(outputQty)} kg)과 다릅니다.`
      }
    }

    return next
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (mode === 'view' || isBusy) return

    const nextErrors = validateAll()
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      if (nextErrors.productItemCode) firstProductBtnRef.current?.focus()
      else if (nextErrors.inputs) firstLotInputRef.current?.focus()
      else if (nextErrors.outputQty) outputRef.current?.focus()
      else if (nextErrors.residueQty) residueRef.current?.focus()
      else if (nextErrors.workDate) workDateRef.current?.focus()
      else if (nextErrors.packages) pkUnitRef.current?.focus()
      return
    }
    if (outputQty == null) return

    const inputsPayload = Object.entries(lotInputs)
      .map(([id, qty]) => ({ receiptId: Number(id), inputQty: qty ?? 0 }))
      .filter((item) => item.inputQty > 0)

    // 나누지 않았으면 null → 서버가 생산 중량 전체를 포장 1개로 만든다
    const packagesPayload =
      pkRows.length > 0 ? pkRows.map((r) => ({ packageQty: round2(r.qty ?? 0) })) : null

    const effectiveDate = workDate || today
    const trimmedNote = note.trim()

    setIsSaving(true)
    try {
      if (mode === 'create') {
        const res = await FiberWorkPerformanceApi.create({
          workId,
          productItemCode,
          workDate: effectiveDate,
          inputs: inputsPayload,
          outputQty,
          residueQty,
          packages: packagesPayload,
          note: trimmedNote || null,
        })
        if (!mountedRef.current) return
        const saved = res.data ?? null
        window.alert(
          saved?.productLotCode
            ? `실적 줄이 등록되었습니다. (제품 LOT: ${saved.productLotCode} · 포장 ${saved.packages?.length ?? 1}개)\n이어서 라벨 출력 창을 엽니다.`
            : res.message || '실적 줄이 등록되었습니다.',
        )
        onSaved(saved, 'create')
      } else if (performance) {
        const res = await FiberWorkPerformanceApi.update(performance.perfId, {
          productItemCode,
          workDate: effectiveDate,
          inputs: inputsPayload,
          outputQty,
          residueQty,
          packages: packagesPayload,
          note: trimmedNote || null,
        })
        if (!mountedRef.current) return
        const saved = res.data ?? null
        const prevPkQtys =
          (performance.packages?.length ?? 0) > 1
            ? [...performance.packages]
                .sort((a, b) => a.packageSeq - b.packageSeq)
                .map((p) => round2(Number(p.packageQty ?? 0)))
            : [round2(Number(performance.outputQty ?? 0))]
        const nextPkQtys = packagesPayload ? packagesPayload.map((p) => p.packageQty) : [round2(outputQty)]
        const packagesChanged =
          prevPkQtys.length !== nextPkQtys.length || prevPkQtys.some((q, i) => q !== nextPkQtys[i])
        const labelChanged =
          productItemCode !== performance.productItemCode ||
          effectiveDate !== performance.workDate ||
          round2(outputQty) !== round2(Number(performance.outputQty ?? 0)) ||
          packagesChanged

        if (labelChanged && saved) {
          const reprint = window.confirm(
            `${res.message || '실적 줄을 수정했습니다.'}\n라벨 내용이 바뀌었습니다. 라벨을 다시 출력할까요?`,
          )
          onSaved(saved, 'edit', { openLabels: reprint })
        } else {
          window.alert(res.message || '실적 줄을 수정했습니다.')
          onSaved(saved, 'edit')
        }
      }
    } catch (error) {
      if (!mountedRef.current) return
      console.error(mode === 'create' ? '섬유 실적 등록 실패:' : '섬유 실적 수정 실패:', error)
      window.alert(
        getErrorMessage(error, mode === 'create' ? '실적 줄 등록에 실패했습니다.' : '실적 줄 수정에 실패했습니다.'),
      )
    } finally {
      if (mountedRef.current) setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!performance || isBusy) return
    const confirmed = window.confirm(
      `${performance.productLotCode} 실적 줄을 삭제할까요?\n` +
        `원물 ${formatKg(performance.inputQty)}은 재고로 돌아가고 제품 ${formatKg(performance.outputQty)}은 재고에서 차감됩니다.\n` +
        `포장 ${performance.packages?.length ?? 0}개의 바코드도 함께 지워집니다.` +
        (confirmedViewScans.length > 0
          ? `\n이 줄로 확정된 현장 스캔 ${confirmedViewScans.length}개는 미확정으로 돌아가 다시 실적에 넣을 수 있습니다.`
          : ''),
    )
    if (!confirmed) return

    setIsDeleting(true)
    try {
      const res = await FiberWorkPerformanceApi.delete(performance.perfId)
      if (!mountedRef.current) return
      window.alert(res.message || '실적 줄을 삭제했습니다.')
      onSaved(null, 'delete')
    } catch (error) {
      if (!mountedRef.current) return
      console.error('섬유 실적 삭제 실패:', error)
      window.alert(getErrorMessage(error, '실적 줄 삭제에 실패했습니다.'))
    } finally {
      if (mountedRef.current) setIsDeleting(false)
    }
  }

  /** 현장에서 마감 스캔을 빠뜨린 경우 PC에서 원료 기록 마감 → 다시 불러오기 */
  const handleCloseInputScan = async () => {
    if (!workId || isClosingScan || isBusy) return
    const confirmed = window.confirm(
      `${workId}의 현장 원료 기록을 PC에서 마감할까요?\n` +
        '현장에서 작업지시서를 다시 찍지 않고 끝낸 경우에만 씁니다. 원료를 아직 찍는 중이면 현장에서 마감해 주세요.',
    )
    if (!confirmed) return
    setIsClosingScan(true)
    try {
      await FiberWorkOrderApi.closeInputScan(workId)
      if (!mountedRef.current) return
      onScansChanged?.()
      setReloadSeq((n) => n + 1)
    } catch (error) {
      if (!mountedRef.current) return
      console.error('원료 투입 스캔 기록 마감 실패:', error)
      window.alert(getErrorMessage(error, '원료 기록 마감에 실패했습니다.'))
    } finally {
      if (mountedRef.current) setIsClosingScan(false)
    }
  }

  /** 잘못 찍은 현장 스캔 삭제 (미확정 스캔만) */
  const handleDeleteScan = async (scan: FiberWorkInputScanResponse) => {
    if (isBusy || deletingScanId != null || !workId) return
    const willClear =
      lotInputs[scan.receiptId] != null &&
      !ownInputMap.has(scan.receiptId) &&
      !formScans.some((s) => s.scanId !== scan.scanId && s.receiptId === scan.receiptId)
    const message =
      `${scan.receiptLotCode} 스캔(${formatHm(scan.scannedAt)} 찍음)을 삭제할까요?\n잘못 찍은 원료일 때만 삭제합니다.` +
      (willClear ? `\n이 LOT에 적힌 투입 중량(${formatKg(lotInputs[scan.receiptId])})도 함께 비웁니다.` : '')
    if (!window.confirm(message)) {
      return
    }

    setDeletingScanId(scan.scanId)
    try {
      await FiberWorkOrderApi.deleteInputScan(workId, scan.scanId)
      if (!mountedRef.current) return

      // 삭제 후 서버 기준으로 스캔 목록을 다시 받아 화면과 맞춘다 (실패하면 지운 것만 빼고 그대로)
      let nextScans = formScans.filter((s) => s.scanId !== scan.scanId)
      try {
        const res = await FiberWorkOrderApi.getInputScans(workId, false)
        nextScans = res.data ?? []
      } catch (refreshError) {
        console.error('현장 투입 스캔 재조회 실패:', refreshError)
      }
      if (!mountedRef.current) return
      setEditFetchResult((prev) => (prev ? { ...prev, scans: nextScans } : prev))

      // 그 LOT을 더 이상 찍은 기록이 없으면 투입 칸도 비운다 (손으로 고친 값이어도)
      // → 잘못 찍은 원료가 그대로 저장되지 않게. 실제로 썼으면 다시 적으면 된다
      const rid = scan.receiptId
      const lotStillScanned = nextScans.some((s) => s.receiptId === rid)
      // 수정 중인 줄에 원래 들어 있던 LOT은 건드리지 않는다
      if (!lotStillScanned && !ownInputMap.has(rid)) {
        setLotInputs((prev) => {
          if (!(rid in prev)) return prev
          const next = { ...prev }
          delete next[rid]
          return next
        })
        setInitialSnapshot((prev) => {
          if (!(rid in prev.lotInputs)) return prev
          const nextInputs = { ...prev.lotInputs }
          delete nextInputs[rid]
          return { ...prev, lotInputs: nextInputs }
        })
        clearFieldError('inputs')
      }
      onScansChanged?.()
    } catch (error) {
      if (!mountedRef.current) return
      console.error('현장 투입 스캔 삭제 실패:', error)
      window.alert(getErrorMessage(error, '현장 스캔 삭제에 실패했습니다.'))
    } finally {
      if (mountedRef.current) setDeletingScanId(null)
    }
  }

  const statusLabel = FIBER_WO_STATUS_LABEL[workStatus] ?? (workStatus || '-')
  const statusTone: StatusTone = FIBER_WO_STATUS_TONE[workStatus] ?? 'muted'
  const isLocked = workStatus !== 'IN_PROGRESS'
  const products = workOrderDetail?.products ?? []
  const orderCode = workOrderDetail?.workOrder.orderCode ?? performance?.orderCode ?? ''

  // 상세 보기 중량 구성 계산
  const viewInputQty = performance ? Number(performance.inputQty ?? 0) : 0
  const viewOutputQty = performance ? Number(performance.outputQty ?? 0) : 0
  const viewResidueQty = performance?.residueQty != null ? Number(performance.residueQty) : null
  const viewPackages = useMemo(
    () => [...(performance?.packages ?? [])].sort((a, b) => a.packageSeq - b.packageSeq),
    [performance],
  )
  const viewPackageTotal = round2(viewPackages.reduce((s, p) => s + Number(p.packageQty ?? 0), 0))

  // 포장 바코드 미리보기: 수정은 기존 제품 LOT 기준, 신규는 저장 후 발급
  const previewLot = mode === 'edit' && performance ? performance.productLotCode : null

  const modalTitle =
    mode === 'view' && performance
      ? `실적 줄 · ${performance.productLotCode}`
      : mode === 'edit' && performance
        ? `실적 줄 수정 · ${performance.productLotCode}`
        : '실적 줄 추가'

  const pkSumState = pkRows.length === 0 ? 'is-none' : pkMatches ? 'is-ok' : 'is-bad'

  return (
    <>
      <div className="modalOverlay" onClick={handleDismiss} />
      <form
        className="detailModal inpiPerfModal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inpi-perf-modal-title"
        noValidate
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault()
          }
        }}
      >
        <div className="detailModalHeader">
          <div>
            <h3 id="inpi-perf-modal-title">{modalTitle}</h3>
          </div>
          <button
            type="button"
            className="detailModalClose"
            aria-label="닫기"
            disabled={isBusy}
            onClick={handleClose}
          >
            &times;
          </button>
        </div>

        <div className="inpiPerfModalBody">
          <dl className="inpiPerfReadGrid">
            <div>
              <dt>거래처</dt>
              <dd>{bpNm}</dd>
            </div>
            <div>
              <dt>작업지시{orderCode ? ' · 수주' : ''}</dt>
              <dd className="inpiPerfCode">
                {workId}
                {orderCode && <span className="inpiPerfSub">{orderCode}</span>}
              </dd>
            </div>
            <div>
              <dt>상태{startAt ? ' · 시작' : ''}</dt>
              <dd className="inpiPerfStatusInline">
                <Badge tone={statusTone}>{statusLabel}</Badge>
                {startAt && <span className="inpiPerfMuted">{formatDateTime(startAt).slice(5)}</span>}
              </dd>
            </div>
          </dl>

          {mode === 'view' && performance ? (
            <>
              <dl className="inpiPerfReadGrid">
                <div>
                  <dt>제품</dt>
                  <dd>{performance.productItemNm || performance.productItemCode}</dd>
                </div>
                <div>
                  <dt>작업일</dt>
                  <dd>{performance.workDate}</dd>
                </div>
                <div>
                  <dt>작업자</dt>
                  <dd>{performance.registeredByNm || performance.registeredBy || '-'}</dd>
                </div>
                <div className="inpiPerfReadGrid__wide">
                  <dt>원물 투입 (LOT별)</dt>
                  <dd>
                    {performance.inputs.length > 0 ? (
                      performance.inputs.map((inp) => {
                        const scanned = viewScanMap.get(inp.receiptId)?.[0]
                        return (
                          <span key={inp.receiptId} className="inpiPerfLotChipGroup">
                            <span className="inpiPerfLotChip">
                              {inp.receiptLotCode} · {formatNum(inp.inputQty)} kg
                            </span>
                            {scanned && (
                              <span className="inpiPerfScanTag is-ok">현장 스캔 {formatHm(scanned.scannedAt)}</span>
                            )}
                          </span>
                        )
                      })
                    ) : (
                      '-'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>투입 합계</dt>
                  <dd>{formatKg(performance.inputQty)}</dd>
                </div>
                <div>
                  <dt>생산</dt>
                  <dd>{formatKg(performance.outputQty)}</dd>
                </div>
                <div>
                  <dt>잔재</dt>
                  <dd>{performance.residueQty == null ? '미계량' : formatKg(performance.residueQty)}</dd>
                </div>
                <div className="inpiPerfReadGrid__wide">
                  <dt>작업내용</dt>
                  <dd>{performance.note || '-'}</dd>
                </div>
              </dl>

              <div className="inpiPerfMassSection">
                <p className="inpiPerfSectionLabel">중량 구성</p>
                <MassBreakdownBar
                  inputQty={viewInputQty}
                  outputQty={viewOutputQty}
                  residueQty={viewResidueQty}
                />
              </div>

              <div className="inpiPerfMassSection">
                <div className="inpiPerfSectionHead">
                  <p className="inpiPerfSectionLabel">포장 · 라벨</p>
                  {onPrintLabels && (
                    <button
                      type="button"
                      className="miniButton"
                      disabled={isBusy}
                      onClick={() => onPrintLabels(performance)}
                    >
                      라벨 출력
                    </button>
                  )}
                </div>
                {viewPackages.length > 0 ? (
                  <>
                    <div className="inpiPerfChipWrap">
                      {viewPackages.map((pkg) => (
                        <span key={pkg.packageId} className="inpiPerfLotChip">
                          {pkg.packageCode} · {formatNum(pkg.packageQty)} kg
                        </span>
                      ))}
                    </div>
                    <p className="inpiPerfLegend">
                      포장 {viewPackages.length}개 · 합계 {formatKg(viewPackageTotal)}
                    </p>
                  </>
                ) : (
                  <p className="inpiPerfLegend">포장 정보 없음</p>
                )}
              </div>

              {isLocked && (
                <div className="inpiPerfWarnNote">
                  {statusLabel} 상태의 작업지시는 수정·삭제할 수 없습니다.
                </div>
              )}
            </>
          ) : isLoadingEditData ? (
            <div className="inpiPerfModalLoading">
              <Spinner />
            </div>
          ) : loadError ? (
            <div className="inpiPerfErrorBox" role="alert">
              {loadError}
            </div>
          ) : (
            <div className="inpiPerfFormBody">
              <div className="inpiPerfField">
                <span className="inpiPerfLabel inpiPerfRequired">만든 제품</span>
                <div className="inpiPerfProdPick" role="group" aria-label="제품 선택">
                  {products.map((prod) => {
                    const remainAlloc = productAllowanceMap.get(prod.productItemCode) ?? 0
                    const isExhausted = remainAlloc <= 0
                    return (
                      <button
                        key={prod.productItemCode}
                        ref={prod.productItemCode === firstEnabledProductCode ? firstProductBtnRef : undefined}
                        type="button"
                        className="inpiPerfProdOpt"
                        aria-pressed={productItemCode === prod.productItemCode}
                        disabled={isBusy || isExhausted}
                        title={isExhausted ? '수주 배분량을 모두 투입해 선택할 수 없습니다' : undefined}
                        onClick={() => {
                          setProductItemCode(prod.productItemCode)
                          if (mode === 'create' && !lotInputsTouchedRef.current && pendingScans.length > 0) {
                            const prefill = buildPendingPrefill(pendingScans, inputReceipts, remainAlloc)
                            setLotInputs(prefill)
                            setInitialSnapshot((prev) => ({ ...prev, lotInputs: prefill }))
                          }
                          clearFieldError('productItemCode')
                          clearFieldError('inputs')
                        }}
                      >
                        <b>{prod.productItemNm || prod.productItemCode}</b>
                        <small className={isExhausted ? 'is-empty' : undefined}>
                          배분 {formatNum(prod.allocatedQty, 1)} ·{' '}
                          {isExhausted ? '배분 소진' : `남은 ${formatNum(remainAlloc, 1)} kg`}
                        </small>
                      </button>
                    )
                  })}
                </div>
                {allProductsExhausted && (
                  <div className="inpiPerfWarnNote" role="status">
                    모든 제품의 수주 배분량을 투입해 실적 줄을 더 추가할 수 없습니다. 더 넣어야 하면 수주에서 배분량을
                    늘려 주세요. 잘못 찍은 현장 스캔은 아래에서 삭제할 수 있습니다.
                  </div>
                )}
                {errors.productItemCode && (
                  <span className="inpiPerfFieldError" role="alert">
                    {errors.productItemCode}
                  </span>
                )}
              </div>

              <div className="inpiPerfField">
                <span className="inpiPerfLabel inpiPerfRequired">원물 투입</span>

                {isRecording ? (
                  <div className="inpiPerfRecLine" role="status">
                    <i className="inpiPerfRecLine__dot" aria-hidden="true" />
                    <span className="inpiPerfRecLine__text">
                      원료 스캔 기록 중 ({formatHm(inputScanStartedAt)}~) · 마감 후 저장 가능
                    </span>
                    <button
                      type="button"
                      className="miniButton"
                      disabled={isBusy || isClosingScan}
                      onClick={() => setReloadSeq((n) => n + 1)}
                    >
                      다시 불러오기
                    </button>
                    <button
                      type="button"
                      className="miniButton"
                      disabled={isBusy || isClosingScan}
                      onClick={() => void handleCloseInputScan()}
                    >
                      {isClosingScan ? '마감 중...' : 'PC에서 기록 마감'}
                    </button>
                  </div>
                ) : formScans.length === 0 && mode === 'create' ? (
                  <div className="inpiPerfRecLine is-idle" role="status">
                    <span className="inpiPerfRecLine__text">
                      현장 스캔된 원료가 없습니다. 스캔 마감 후 [다시 불러오기]를 누르세요.
                    </span>
                    <button
                      type="button"
                      className="miniButton"
                      disabled={isBusy}
                      onClick={() => setReloadSeq((n) => n + 1)}
                    >
                      다시 불러오기
                    </button>
                  </div>
                ) : null}

                {pendingScans.length > 0 && (
                  <div className="inpiPerfScanBox" role="status">
                    <span>
                      <b>미확정 현장 스캔 {pendingScans.length}건</b> · 저장 시 확정
                    </span>
                    <div className="inpiPerfScanList">
                      {pendingScans.map((s) => (
                        <span key={s.scanId} className="inpiPerfScanChip">
                          <span className="inpiPerfCode">{s.receiptLotCode}</span>
                          <small>{formatHm(s.scannedAt)} 찍음</small>
                          <button
                            type="button"
                            aria-label={`${s.receiptLotCode} 스캔 삭제`}
                            disabled={isBusy || deletingScanId != null}
                            onClick={() => void handleDeleteScan(s)}
                          >
                            {deletingScanId === s.scanId ? '삭제 중...' : '잘못 찍음 · 삭제'}
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {scanError && (
                  <div className="inpiPerfErrorBox" role="alert">
                    {scanError} 찍은 원료를 확인할 수 없어 저장할 수 없습니다. [다시 불러오기]를 눌러 주세요.
                    <button
                      type="button"
                      className="miniButton"
                      style={{ marginLeft: 8 }}
                      disabled={isBusy}
                      onClick={() => setReloadSeq((n) => n + 1)}
                    >
                      다시 불러오기
                    </button>
                  </div>
                )}

                <div className="tableWrap">
                  <table className="inpiPerfLotTable">
                    <thead>
                      <tr>
                        <th>입고 LOT</th>
                        <th className="inpiPerfNum">입고량</th>
                        <th className="inpiPerfNum">남은 양</th>
                        <th className="inpiPerfNum">이번 투입</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inputReceipts.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="inpiPerfEmptyCell">
                            이 수주로 들어온 입고가 없습니다. 입고 후 실적을 남길 수 있습니다.
                          </td>
                        </tr>
                      ) : (
                        sortedReceipts.map((r) => {
                          const allow = receiptAllowanceMap.get(r.receiptId) ?? Number(r.remainingQty ?? 0)
                          const val = lotInputs[r.receiptId] ?? null
                          const isAllowed = allowedReceiptIds.has(r.receiptId)
                          // 이 줄에 넣을 수 있는 최대 = min(LOT 남은 양, 제품 배분 남은 양 - 다른 LOT 투입)
                          const ownVal = val != null && val > 0 ? val : 0
                          const budgetForRow = remainingBudget == null ? null : round2(remainingBudget + ownVal)
                          const rowMax =
                            budgetForRow == null ? allow : Math.max(0, round2(Math.min(allow, budgetForRow)))
                          const limitedByAlloc = budgetForRow != null && budgetForRow < allow
                          // 찍지 않은 LOT / 배분 소진은 입력 불가 (값이 남아 있으면 지울 수 있게 열어 둔다)
                          const isDisabled =
                            (val == null || val === 0) && (!isAllowed || allow <= 0 || rowMax <= 0)
                          const rowScans = scanMap.get(r.receiptId) ?? []
                          const rowClass = [
                            val != null && val > 0 ? 'is-active' : '',
                            rowScans.length > 0 ? 'is-scanned' : '',
                            !isAllowed ? 'is-unscanned' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')
                          return (
                            <tr key={r.receiptId} className={rowClass || undefined}>
                              <td>
                                <span className="inpiPerfCode">{r.receiptLotCode}</span>
                                {rowScans.some((s) => s.perfId == null) ? (
                                  <span className="inpiPerfScanTag">
                                    현장 스캔{' '}
                                    {formatHm(rowScans.filter((s) => s.perfId == null).slice(-1)[0].scannedAt)}
                                  </span>
                                ) : rowScans.length > 0 ? (
                                  <span className="inpiPerfScanTag is-ok">
                                    스캔됨 {formatHm(rowScans[rowScans.length - 1].scannedAt)}
                                  </span>
                                ) : null}
                              </td>
                              <td className="inpiPerfNum">{formatKg(r.receiptQty)}</td>
                              <td className="inpiPerfNum">{formatKg(allow)}</td>
                              <td className="inpiPerfNum">
                                <div className="inpiPerfLotInputRow">
                                  <div className="inpiPerfLotNumWrap">
                                    <NumberInput
                                      ref={r.receiptId === firstEnabledLotId ? firstLotInputRef : undefined}
                                      wrapClassName="inpiPerfSuffixWrap"
                                      className="tableInput"
                                      aria-label={`${r.receiptLotCode} 투입 중량`}
                                      aria-invalid={errors.inputs ? true : undefined}
                                      decimalScale={2}
                                      max={rowMax > 0 ? rowMax : undefined}
                                      maxMessage={
                                        limitedByAlloc
                                          ? `제품 배분 남은 양 기준 ${formatNum(rowMax)} kg까지 넣을 수 있습니다.`
                                          : `남은 양(${formatNum(allow)} kg)을 초과할 수 없습니다.`
                                      }
                                      placeholder={
                                        !isAllowed ? '스캔 안 함' : allow <= 0 ? '소진' : rowMax <= 0 ? '배분 소진' : '0'
                                      }
                                      disabled={isDisabled || isBusy}
                                      value={val}
                                      onValueChange={(next) => {
                                        lotInputsTouchedRef.current = true
                                        setLotInputs((prev) => ({ ...prev, [r.receiptId]: next }))
                                        clearFieldError('inputs')
                                      }}
                                      suffix={<span>kg</span>}
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    className="inpiPerfFillBtn"
                                    aria-label={`${r.receiptLotCode} ${limitedByAlloc ? '배분 남은 양만큼' : '전량'} 투입`}
                                    title={limitedByAlloc ? '제품 배분 남은 양만큼 채웁니다' : undefined}
                                    disabled={isDisabled || isBusy || !isAllowed || rowMax <= 0 || val === rowMax}
                                    onClick={() => {
                                      lotInputsTouchedRef.current = true
                                      setLotInputs((prev) => ({ ...prev, [r.receiptId]: rowMax }))
                                      clearFieldError('inputs')
                                    }}
                                  >
                                    {limitedByAlloc ? '최대' : '전량'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                    <tfoot>
                      <tr className={isOverAllocated ? 'is-over' : undefined}>
                        <td colSpan={3}>
                          투입 합계
                          {selectedProductAllowance != null && (
                            <span className="inpiPerfSubLabel">
                              {' '}
                              · 제품 배분 남은 양 {formatKg(Math.max(0, selectedProductAllowance))}
                            </span>
                          )}
                        </td>
                        <td className="inpiPerfNum">{formatKg(totalInputQty)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {isOverAllocated && !errors.inputs && selectedProductAllowance != null && (
                  <div className="inpiPerfErrorBox" role="alert">
                    투입 합계가 이 제품의 배분 남은 양보다{' '}
                    {formatKg(round2(totalInputQty - selectedProductAllowance))} 많습니다. 배분보다 많이 넣을 수 없으니
                    투입 중량을 줄여 주세요.
                  </div>
                )}
                {errors.inputs && (
                  <span className="inpiPerfFieldError" role="alert">
                    {errors.inputs}
                  </span>
                )}
                {leftPendingLots.length > 0 && (
                  <div className="inpiPerfWarnNote" role="status">
                    미투입 스캔: <b>{leftPendingLots.join(', ')}</b> (미확정 유지)
                  </div>
                )}
              </div>

              <div className="inpiPerfFormGrid">
                <div className="inpiPerfField">
                  <label className="inpiPerfLabel inpiPerfRequired" htmlFor="inpi-perf-output">
                    생산 중량
                  </label>
                  <NumberInput
                    id="inpi-perf-output"
                    ref={outputRef}
                    wrapClassName="inpiPerfSuffixWrap"
                    className="tableInput"
                    aria-invalid={errors.outputQty ? true : undefined}
                    aria-describedby={errors.outputQty ? 'inpi-perf-err-output' : undefined}
                    decimalScale={2}
                    placeholder="0"
                    disabled={isBusy}
                    value={outputQty}
                    onValueChange={handleOutputChange}
                    suffix={<span>kg</span>}
                  />
                  {errors.outputQty && (
                    <span id="inpi-perf-err-output" className="inpiPerfFieldError" role="alert">
                      {errors.outputQty}
                    </span>
                  )}
                </div>

                <div className="inpiPerfField">
                  <label className="inpiPerfLabel" htmlFor="inpi-perf-residue">
                    잔재 중량
                  </label>
                  <NumberInput
                    id="inpi-perf-residue"
                    ref={residueRef}
                    wrapClassName="inpiPerfSuffixWrap"
                    className="tableInput"
                    aria-invalid={errors.residueQty ? true : undefined}
                    aria-describedby={errors.residueQty ? 'inpi-perf-err-residue' : undefined}
                    decimalScale={2}
                    placeholder="미계량"
                    disabled={isBusy}
                    value={residueQty}
                    onValueChange={(next) => {
                      setResidueQty(next)
                      clearFieldError('residueQty')
                    }}
                    suffix={<span>kg</span>}
                  />
                  {errors.residueQty && (
                    <span id="inpi-perf-err-residue" className="inpiPerfFieldError" role="alert">
                      {errors.residueQty}
                    </span>
                  )}
                </div>

                <div className="inpiPerfField">
                  <label className="inpiPerfLabel" htmlFor="inpi-perf-date">
                    작업일
                  </label>
                  <input
                    id="inpi-perf-date"
                    ref={workDateRef}
                    type="date"
                    className="tableInput"
                    min={startDate || undefined}
                    max={today}
                    aria-invalid={errors.workDate ? true : undefined}
                    aria-describedby={errors.workDate ? 'inpi-perf-err-date' : undefined}
                    disabled={isBusy}
                    value={workDate}
                    onChange={(e) => {
                      setWorkDate(e.target.value)
                      clearFieldError('workDate')
                    }}
                  />
                  {errors.workDate ? (
                    <span id="inpi-perf-err-date" className="inpiPerfFieldError" role="alert">
                      {errors.workDate}
                    </span>
                  ) : !startDate ? (
                    <span className="inpiPerfHint">비워 두면 오늘 날짜</span>
                  ) : null}
                </div>

                {totalInputQty > 0 && outputQty != null && outputQty > 0 && (() => {
                  const liveRes = residueQty != null && residueQty >= 0 ? residueQty : null
                  const liveAccounted = Math.round((outputQty + (liveRes ?? 0)) * 100) / 100
                  const isExceeding = liveAccounted > totalInputQty

                  return (
                    <div className="inpiPerfLivePreview inpiPerfField--full" aria-label="중량 구성 미리보기">
                      <div className="inpiPerfLivePreviewHead">
                        <span className="inpiPerfSectionLabel">중량 구성</span>
                        <Badge tone={isExceeding ? 'warn' : 'good'}>
                          수율 {formatNum((outputQty / totalInputQty) * 100, 1)}%
                        </Badge>
                      </div>
                      {isExceeding ? (
                        <div className="inpiPerfWarnNote" role="status">
                          생산({formatKg(outputQty)})
                          {liveRes != null ? ` + 잔재(${formatKg(liveRes)})` : ''} 합계({formatKg(liveAccounted)})가
                          투입 합계({formatKg(totalInputQty)})보다 큽니다. 입력한 중량을 확인해 주세요.
                        </div>
                      ) : (
                        <MassBreakdownBar
                          inputQty={totalInputQty}
                          outputQty={outputQty}
                          residueQty={liveRes}
                        />
                      )}
                    </div>
                  )
                })()}

                <div className="inpiPerfField inpiPerfField--full">
                  <label className="inpiPerfLabel" htmlFor="inpi-perf-note">
                    작업내용 · 특이사항
                  </label>
                  <textarea
                    id="inpi-perf-note"
                    className="tableInput"
                    rows={2}
                    maxLength={255}
                    placeholder="작업내용 입력"
                    disabled={isBusy}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </div>

              {/* 포장 나누기 */}
              <div className="inpiPerfField">
                <span className="inpiPerfLabel">포장 나누기</span>
                <div className="inpiPerfPkgHead">
                  <span className="inpiPerfPkgHead__label">포장 기준 무게</span>
                  <NumberInput
                    ref={pkUnitRef}
                    wrapClassName="inpiPerfSuffixWrap inpiPerfPkgUnit"
                    className="tableInput"
                    aria-label="포장 기준 무게"
                    decimalScale={2}
                    placeholder="40"
                    disabled={isBusy}
                    value={pkUnit}
                    onValueChange={(next) => {
                      setPkUnit(next)
                      clearFieldError('packages')
                    }}
                    suffix={<span>kg</span>}
                  />
                  <button type="button" className="inpiPerfPlainBtn" disabled={isBusy} onClick={handleSplit}>
                    포장 나누기
                  </button>
                  <span className="inpiPerfPkgHead__spacer" />
                  <button
                    type="button"
                    className="miniButton"
                    disabled={isBusy || pkRows.length === 0}
                    onClick={handleUnsplit}
                  >
                    나누지 않음
                  </button>
                </div>

                {pkRows.length > 0 && (
                  <div className="inpiPerfPkgScroll">
                    <table className="inpiPerfLotTable inpiPerfPkgTable">
                      <thead>
                        <tr>
                          <th>순번</th>
                          <th>
                            포장 바코드 <span className="inpiPerfSubLabel">{previewLot ? '(저장 시 다시 발급)' : '(저장하면 발급)'}</span>
                          </th>
                          <th className="inpiPerfNum">무게</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pkRows.map((row, i) => (
                          <tr key={i} className={row.edited ? 'is-edited' : row.auto ? 'is-auto' : undefined}>
                            <td className="inpiPerfMuted">{String(i + 1).padStart(2, '0')}</td>
                            <td>
                              {previewLot ? (
                                <span className="inpiPerfCode">{packageCodeOf(previewLot, i + 1)}</span>
                              ) : (
                                <span className="inpiPerfMuted">제품 LOT-{String(i + 1).padStart(2, '0')}</span>
                              )}
                              {row.edited ? (
                                <span className="inpiPerfPkgTag">직접 수정</span>
                              ) : row.auto ? (
                                <span className="inpiPerfPkgTag">자동 맞춤</span>
                              ) : null}
                            </td>
                            <td className="inpiPerfNum">
                              <NumberInput
                                wrapClassName="inpiPerfSuffixWrap"
                                className="tableInput"
                                aria-label={`${i + 1}번 포장 무게`}
                                aria-invalid={errors.packages && (row.qty == null || row.qty <= 0) ? true : undefined}
                                decimalScale={2}
                                placeholder="0"
                                disabled={isBusy}
                                value={row.qty}
                                onValueChange={(next) => handlePackageQtyChange(i, next)}
                                suffix={<span>kg</span>}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className={`inpiPerfPkgSum ${pkSumState}`} role="status">
                  {pkRows.length === 0 ? (
                    <span>미분할 시 포장 1개로 저장됩니다.</span>
                  ) : pkMatches ? (
                    <>
                      <span>
                        포장 {pkRows.length}개 · 합계 {formatKg(pkTotal)} = 생산 중량 {formatKg(outputQty)}
                      </span>
                      <span>합계 일치</span>
                    </>
                  ) : (
                    <>
                      <span>
                        포장 {pkRows.length}개 · 합계 {formatKg(pkTotal)} ≠ 생산 중량 {formatKg(outputQty)}
                      </span>
                      <span>차이 {outputQty == null ? '-' : formatKg(round2(outputQty - pkTotal))}</span>
                      {outputQty != null && pkRows.length >= 2 && (
                        <button type="button" className="miniButton" disabled={isBusy} onClick={handleFillLast}>
                          차이를 마지막 포장에 반영
                        </button>
                      )}
                    </>
                  )}
                </div>
                {errors.packages && (
                  <span className="inpiPerfFieldError" role="alert">
                    {errors.packages}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="detailModalFooter">
          {mode === 'view' ? (
            <>
              {!isLocked && (
                <button
                  type="button"
                  className="miniButton danger detailModalDangerAction"
                  disabled={isBusy}
                  onClick={() => void handleDelete()}
                >
                  {isDeleting ? '삭제 중...' : '이 줄 삭제'}
                </button>
              )}
              <div className="detailModalFooterRight">
                <button type="button" className="inpiPerfPlainBtn" disabled={isBusy} onClick={handleClose}>
                  닫기
                </button>
                {!isLocked && (
                  <button type="button" className="primaryButton" disabled={isBusy} onClick={enterEditMode}>
                    수정
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="detailModalFooterRight">
              <button type="button" className="inpiPerfPlainBtn" disabled={isBusy} onClick={handleClose}>
                닫기
              </button>
              <button
                type="submit"
                className="primaryButton"
                disabled={isBusy || isLoadingEditData || !!loadError || isRecording || !!scanError}
              >
                {isSaving
                  ? '저장 중...'
                  : isRecording
                    ? '기록 마감 후 저장'
                    : mode === 'edit'
                      ? '수정 저장'
                      : '실적 줄 저장'}
              </button>
            </div>
          )}
        </div>
      </form>
    </>
  )
}
