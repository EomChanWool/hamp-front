import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import axios from 'axios'
import { NumberInput } from '@/components/common/NumberInput'
import { SelectBox, type SelectBoxOption } from '@/components/common/SelectBox'
import { FiberReceiptApi, type FiberReceiptCreateRequest, type FiberReceiptResponse } from '@/api/ioInpi/FiberReceipt'
import {
  FiberSalesOrderApi,
  type FiberSalesOrderDetailResponse,
  type FiberSalesOrderOptionResponse,
} from '@/api/sales/FiberSalesOrder'
import type { BusinessPartnerOptionResponse } from '@/api/sales/BusinessPartner'
import type { ItemOptionResponse } from '@/api/master/Item'
import { formatDateTime } from '@/utils/common'
import { r2 } from '@/utils/fiberSalesOrderAllocation'

/** DB DECIMAL(12,2) 최댓값 */
const MAX_RECEIPT_QTY = 9999999999.99

/** 입고를 연결할 수 있는 수주 상태 (완료·취소 제외) */
const RECEIVABLE_ORDER_STATUSES = ['RECEIVED', 'IN_PROGRESS']

type FormState = {
  bpCode: string
  orderCode: string
  rawItemCode: string
  receiptQty: number | null
  storId: string
  receivedAt: string
  note: string
}

type FieldErrorKey = 'bpCode' | 'rawItemCode' | 'receiptQty' | 'receivedAt'

const REQUIRED_FIELDS: readonly FieldErrorKey[] = ['bpCode', 'rawItemCode', 'receiptQty', 'receivedAt']

function validateField(key: FieldErrorKey, state: FormState): string | null {
  if (key === 'bpCode') return state.bpCode ? null : '거래처를 선택해주세요.'
  if (key === 'rawItemCode') return state.rawItemCode ? null : '원료 품목을 선택해주세요.'
  if (key === 'receiptQty') {
    if (state.receiptQty === null) return '입고 중량을 입력해주세요.'
    return state.receiptQty > 0 ? null : '입고 중량은 0보다 커야 합니다.'
  }
  return state.receivedAt ? null : '입고일시를 입력해주세요.'
}

type OrderStatus =
  | { state: 'loading' }
  | { state: 'loaded'; detail: FiberSalesOrderDetailResponse }
  | { state: 'failed' }

type Props = {
  bpOptions: BusinessPartnerOptionResponse[]
  itemOptions: ItemOptionResponse[]
  /** 있으면 상세(수정), 없으면 등록 */
  receipt?: FiberReceiptResponse
  onClose: () => void
  onSaved: (saved?: FiberReceiptResponse, options?: { keepOpen?: boolean }) => void
  /** 확인·사유 입력 후 입고 취소. 취소했으면 true */
  onCancel?: (receipt: FiberReceiptResponse) => Promise<boolean>
}

/** datetime-local 입력값 형식의 현재 시각 (yyyy-MM-ddTHH:mm) */
function nowLocal() {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

const toLocalInput = (value: string | null | undefined) => (value ? value.slice(0, 16) : '')

function formatWeight(value: number) {
  return value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
}

function getErrorMessage(error: unknown, fallback: string) {
  const message = axios.isAxiosError(error) ? error.response?.data?.message : null
  return typeof message === 'string' && message ? message : fallback
}

function initialForm(receipt: FiberReceiptResponse | undefined): FormState {
  if (!receipt) {
    return { bpCode: '', orderCode: '', rawItemCode: '', receiptQty: null, storId: '', receivedAt: nowLocal(), note: '' }
  }
  return {
    bpCode: receipt.bpCode,
    orderCode: receipt.orderCode ?? '',
    rawItemCode: receipt.rawItemCode,
    receiptQty: receipt.receiptQty,
    storId: receipt.storId ?? '',
    receivedAt: toLocalInput(receipt.receivedAt),
    note: receipt.note ?? '',
  }
}

/** 인피 입고 등록·상세(수정) 모달. 취소된 입고는 조회 전용으로 연다 */
export function FiberReceiptFormModal({ bpOptions, itemOptions, receipt, onClose, onSaved, onCancel }: Props) {
  const isEdit = receipt !== undefined
  /** 취소된 입고: 모든 입력 잠금, 저장·입고 취소 버튼 없음 */
  const isCancelled = receipt?.status === 'CANCELLED'
  const titleId = useId()
  const fieldId = useId()
  const bpRef = useRef<HTMLButtonElement>(null)
  const itemRef = useRef<HTMLButtonElement>(null)
  const qtyRef = useRef<HTMLInputElement>(null)
  const receivedAtRef = useRef<HTMLInputElement>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  const [initialState, setInitialState] = useState<FormState>(() => initialForm(receipt))
  const [form, setForm] = useState<FormState>(initialState)
  const [errors, setErrors] = useState<Partial<Record<FieldErrorKey, string>>>({})
  const [orderOptions, setOrderOptions] = useState<FiberSalesOrderOptionResponse[]>([])
  const [orderStatus, setOrderStatus] = useState<OrderStatus | null>(() =>
    receipt?.orderCode && !isCancelled ? { state: 'loading' } : null,
  )
  const [keepOpen, setKeepOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const optionsRequestRef = useRef(0)
  const detailRequestRef = useRef(0)
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // 조회 전용이면 잠긴 입력 대신 닫기 버튼에 포커스
    if (isCancelled) closeRef.current?.focus()
    else bpRef.current?.focus()
    return () => {
      if (prevFocused?.isConnected) prevFocused.focus()
    }
    // 마운트 시 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const isLatest = useCallback(
    (ref: { current: number }, requestId: number) => mountedRef.current && requestId === ref.current,
    [],
  )

  const isDirty =
    form.bpCode !== initialState.bpCode ||
    form.orderCode !== initialState.orderCode ||
    form.rawItemCode !== initialState.rawItemCode ||
    form.receiptQty !== initialState.receiptQty ||
    form.storId !== initialState.storId ||
    form.receivedAt !== initialState.receivedAt ||
    form.note !== initialState.note

  const handleClose = useCallback(() => {
    if (isSaving) return
    onClose()
  }, [isSaving, onClose])

  const handleDismiss = useCallback(() => {
    if (isSaving) return
    if (isDirty && !window.confirm('작성 중인 내용이 사라집니다. 닫으시겠습니까?')) return
    onClose()
  }, [isSaving, isDirty, onClose])

  useEffect(() => {
    if (isSaving) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleDismiss()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isSaving, handleDismiss])

  const update = (patch: Partial<FormState>) => {
    setForm((prev) => ({ ...prev, ...patch }))
    setErrors((prev) => {
      let next: Partial<Record<FieldErrorKey, string>> | null = null
      const patched = { ...form, ...patch }
      for (const key of REQUIRED_FIELDS) {
        if (!(key in patch) || !prev[key]) continue
        const message = validateField(key, patched)
        if (message === prev[key]) continue
        next ??= { ...prev }
        if (message) next[key] = message
        else delete next[key]
      }
      return next ?? prev
    })
  }

  const loadOrderOptions = useCallback(
    (bpCode: string) => {
      const requestId = ++optionsRequestRef.current
      FiberSalesOrderApi.getOptions({ bpCode })
        .then((res) => {
          if (!isLatest(optionsRequestRef, requestId)) return
          setOrderOptions((res.data ?? []).filter((order) => RECEIVABLE_ORDER_STATUSES.includes(order.status)))
        })
        .catch((error) => {
          if (!isLatest(optionsRequestRef, requestId)) return
          console.error('섬유 수주 옵션 조회 실패:', error)
          window.alert(getErrorMessage(error, '수주 목록을 불러오지 못했습니다.'))
        })
    },
    [isLatest],
  )

  const loadOrderDetail = useCallback(
    (orderCode: string) => {
      const requestId = ++detailRequestRef.current
      FiberSalesOrderApi.getDetail(orderCode)
        .then((res) => {
          if (!isLatest(detailRequestRef, requestId)) return
          setOrderStatus({ state: 'loaded', detail: res.data })
        })
        .catch((error) => {
          if (!isLatest(detailRequestRef, requestId)) return
          console.error('섬유 수주 상세 조회 실패:', error)
          setOrderStatus({ state: 'failed' })
          window.alert(getErrorMessage(error, '수주 입고 현황을 불러오지 못했습니다.'))
        })
    },
    [isLatest],
  )

  useEffect(() => {
    // 취소된 입고는 수정하지 않으므로 수주 선택지·초과 입고 확인용 현황을 불러오지 않는다
    if (!receipt || isCancelled) return
    loadOrderOptions(receipt.bpCode)
    if (receipt.orderCode) loadOrderDetail(receipt.orderCode)
  }, [receipt, isCancelled, loadOrderOptions, loadOrderDetail])

  const keepSelectableRawItem = (current: string) =>
    current && (itemOptions.some((item) => item.itemCode === current) || current === receipt?.rawItemCode)
      ? current
      : ''

  const handleBpChange = (bpCode: string) => {
    update({ bpCode, orderCode: '', rawItemCode: keepSelectableRawItem(form.rawItemCode) })
    setOrderOptions([])
    setOrderStatus(null)
    detailRequestRef.current += 1
    if (!bpCode) {
      optionsRequestRef.current += 1
      return
    }
    loadOrderOptions(bpCode)
  }

  const handleOrderChange = (orderCode: string) => {
    const order = orderOptions.find((option) => option.orderCode === orderCode)
    const rawItemCode = orderCode
      ? (order?.rawItemCode ?? (orderCode === receipt?.orderCode ? receipt.rawItemCode : ''))
      : keepSelectableRawItem(form.rawItemCode)
    update({ orderCode, rawItemCode })
    if (!orderCode) {
      detailRequestRef.current += 1
      setOrderStatus(null)
      return
    }
    setOrderStatus({ state: 'loading' })
    loadOrderDetail(orderCode)
  }

  const selectedOrder = orderOptions.find((option) => option.orderCode === form.orderCode)
  const isOrderLoading = orderStatus?.state === 'loading'

  // 선택지에 없는 현재 값(완료된 수주 등)도 표시
  const bpSelectOptions: SelectBoxOption[] = bpOptions.map((bp) => ({ value: bp.bpCode, label: `${bp.bpNm} (${bp.bpCode})` }))
  if (receipt && !bpSelectOptions.some((option) => option.value === receipt.bpCode)) {
    bpSelectOptions.push({ value: receipt.bpCode, label: `${receipt.bpNm ?? receipt.bpCode} (${receipt.bpCode})` })
  }

  const orderSelectOptions: SelectBoxOption[] = orderOptions.map((order) => ({ value: order.orderCode, label: order.orderCode }))
  if (
    receipt?.orderCode &&
    form.bpCode === receipt.bpCode &&
    !orderSelectOptions.some((option) => option.value === receipt.orderCode)
  ) {
    orderSelectOptions.push({ value: receipt.orderCode, label: receipt.orderCode })
  }

  const rawItemSelectOptions: SelectBoxOption[] = itemOptions.map((item) => ({
    value: item.itemCode,
    label: `${item.itemNm} (${item.itemCode})`,
  }))
  const rawItemFallback = selectedOrder
    ? { code: selectedOrder.rawItemCode, name: selectedOrder.rawItemNm }
    : receipt && form.rawItemCode === receipt.rawItemCode
      ? { code: receipt.rawItemCode, name: receipt.rawItemNm }
      : null
  if (rawItemFallback && !rawItemSelectOptions.some((option) => option.value === rawItemFallback.code)) {
    rawItemSelectOptions.push({
      value: rawItemFallback.code,
      label: `${rawItemFallback.name ?? rawItemFallback.code} (${rawItemFallback.code})`,
    })
  }

  // 단위: 수주 투입원료 → 원료 품목 → 입고 → kg 순
  const loadedDetail = orderStatus?.state === 'loaded' ? orderStatus.detail : null
  const unit =
    loadedDetail?.rawUnit ||
    itemOptions.find((item) => item.itemCode === form.rawItemCode)?.unit ||
    receipt?.unit ||
    'kg'

  /** 인쇄된 라벨에 찍히는 값을 바꿨으면 저장 전에 확인. false 면 저장 중단 */
  const confirmPrintedChange = () => {
    if (!receipt?.labelPrinted) return true
    const changed =
      form.bpCode !== receipt.bpCode ||
      form.orderCode !== (receipt.orderCode ?? '') ||
      form.rawItemCode !== receipt.rawItemCode ||
      form.receiptQty !== receipt.receiptQty ||
      form.receivedAt !== toLocalInput(receipt.receivedAt)
    if (!changed) return true
    return window.confirm(
      '이미 라벨이 인쇄된 입고입니다.\n' +
        '거래처·수주·원료·중량·입고일시를 바꾸면 붙어 있는 라벨과 내용이 달라집니다. 저장 후 라벨을 다시 인쇄해 주세요.\n' +
        '그대로 저장하시겠습니까?',
    )
  }

  /** 저장 후 누적 입고 중량이 투입원료 총량을 넘으면 확인. false 면 저장 중단 */
  const confirmOverReceipt = (receiptQty: number) => {
    if (orderStatus?.state !== 'loaded') return true
    const { receivedQty, requestInputQty } = orderStatus.detail
    if (requestInputQty == null) return true

    // 같은 수주면 누적 입고에 이 입고의 기존 중량이 이미 포함됨
    const previousQty = receipt?.orderCode && receipt.orderCode === form.orderCode ? receipt.receiptQty : 0
    const overQty = r2((receivedQty ?? 0) - previousQty + receiptQty - requestInputQty)
    if (overQty <= 0) return true

    const overText = `저장하면 누적 입고 중량이 투입원료 총량보다 ${formatWeight(overQty)} ${unit} 많아집니다.`
    if (form.note.trim()) {
      return window.confirm(`${overText}\n그대로 저장하시겠습니까?`)
    }
    const proceed = window.confirm(
      `${overText}\n비고에 초과 사유를 입력하지 않았습니다. 비고 없이 저장하시겠습니까?\n\n[취소]를 누르면 비고 입력칸으로 이동합니다.`,
    )
    if (!proceed) noteRef.current?.focus()
    return proceed
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (isCancelled || isSaving || isOrderLoading) return

    const nextErrors: Partial<Record<FieldErrorKey, string>> = {}
    for (const key of REQUIRED_FIELDS) {
      const message = validateField(key, form)
      if (message) nextErrors[key] = message
    }

    if (Object.keys(nextErrors).length > 0 || form.receiptQty === null) {
      setErrors(nextErrors)
      if (nextErrors.bpCode) bpRef.current?.focus()
      else if (nextErrors.rawItemCode) itemRef.current?.focus()
      else if (nextErrors.receiptQty) qtyRef.current?.focus()
      else if (nextErrors.receivedAt) receivedAtRef.current?.focus()
      return
    }
    setErrors({})
    if (!confirmPrintedChange()) return
    if (!confirmOverReceipt(form.receiptQty)) return

    // 수정은 전체 덮어쓰기라 빼고 보낸 선택 항목은 서버에서도 비워짐
    const payload: FiberReceiptCreateRequest = {
      bpCode: form.bpCode,
      rawItemCode: form.rawItemCode,
      receiptQty: form.receiptQty,
      receivedAt: form.receivedAt,
    }
    if (form.orderCode) payload.orderCode = form.orderCode
    if (form.storId.trim()) payload.storId = form.storId.trim()
    if (form.note.trim()) payload.note = form.note.trim()

    setIsSaving(true)
    try {
      const res = receipt
        ? await FiberReceiptApi.update(receipt.receiptId, payload)
        : await FiberReceiptApi.create(payload)
      window.alert(res.message || (receipt ? '수정되었습니다.' : '등록되었습니다.'))
      setIsSaving(false)
      // 계속 등록: 같은 거래처·수주·품목으로 다음 포대/더미를 바로 계량 입력할 수 있게 중량·비고만 비운다
      if (!receipt && keepOpen) {
        const nextForm: FormState = {
          ...form,
          receiptQty: null,
          receivedAt: nowLocal(),
          note: '',
        }
        setInitialState(nextForm)
        setForm(nextForm)
        setErrors({})
        if (form.orderCode) {
          setOrderStatus({ state: 'loading' })
          loadOrderDetail(form.orderCode)
        }
        onSaved(res.data, { keepOpen: true })
        qtyRef.current?.focus()
        return
      }
      onSaved(res.data)
    } catch (error) {
      console.error(receipt ? '인피 입고 수정 실패:' : '인피 입고 등록 실패:', error)
      window.alert(getErrorMessage(error, receipt ? '수정에 실패했습니다.' : '등록에 실패했습니다.'))
      setIsSaving(false)
    }
  }

  const handleCancelReceipt = async () => {
    if (!receipt || !onCancel || isCancelled || isSaving) return
    // 작성 중인 수정 내용은 취소 시 저장되지 않으므로 먼저 확인
    if (isDirty && !window.confirm('수정 중인 내용은 저장되지 않습니다. 입고 취소를 계속할까요?')) return
    setIsSaving(true)
    const cancelled = await onCancel(receipt)
    if (!cancelled && mountedRef.current) setIsSaving(false)
  }

  const id = (name: string) => `${fieldId}-${name}`
  const locked = isCancelled || isSaving

  return (
    <>
      <div className="modalOverlay" onClick={handleDismiss} />
      <form className="detailModal inpiFormModal" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={handleSubmit} noValidate>
        <div className="detailModalHeader">
          <div>
            <h3 id={titleId}>{receipt ? `인피 입고 상세 · ${receipt.receiptLotCode}` : '인피 입고 등록'}</h3>
          </div>
          <button
            type="button"
            ref={closeRef}
            className="detailModalClose"
            aria-label="닫기"
            disabled={isSaving}
            onClick={handleClose}
          >
            ×
          </button>
        </div>

        <div className="detailModalBody">
          {isCancelled ? (
            <div className="inpiFormFull inpiCancelledNotice">취소된 입고입니다. 내용은 조회만 할 수 있습니다.</div>
          ) : (
            receipt?.labelPrinted && (
              <div className="inpiFormFull inpiPrintedNotice">
                이미 라벨이 인쇄된 입고입니다. 내용 수정 시 라벨을 다시 인쇄해 주세요.
              </div>
            )
          )}

          {receipt && (
            <section className="inpiFormFull inpiReceiptMeta" aria-label="입고 정보">
              <div className="inpiReceiptMeta__head">
                <div className="inpiReceiptMeta__lot">
                  <span className="inpiReceiptMeta__caption">입고 LOT</span>
                  <strong className={`inpiReceiptMeta__lotCode${isCancelled ? ' is-cancelled' : ''}`}>
                    {receipt.receiptLotCode}
                  </strong>
                </div>
                <div className="inpiReceiptMeta__pills">
                  {isCancelled && (
                    <span className="inpiReceiptMeta__pill is-cancelled">
                      <span className="inpiReceiptMeta__dot" aria-hidden="true" />
                      입고 취소
                    </span>
                  )}
                  <span className={`inpiReceiptMeta__pill${receipt.labelPrinted ? ' is-printed' : ''}`}>
                    <span className="inpiReceiptMeta__dot" aria-hidden="true" />
                    라벨 {receipt.labelPrinted ? '인쇄완료' : '미인쇄'}
                  </span>
                </div>
              </div>
              <dl className="inpiReceiptMeta__list">
                <div>
                  <dt>처리자</dt>
                  <dd>{receipt.receivedBy || '-'}</dd>
                </div>
                <div>
                  <dt>등록</dt>
                  <dd>{receipt.createdAt ? formatDateTime(receipt.createdAt) : '-'}</dd>
                </div>
                <div>
                  <dt>최종 수정</dt>
                  <dd>{receipt.updatedAt ? formatDateTime(receipt.updatedAt) : '-'}</dd>
                </div>
              </dl>
              {isCancelled && (
                <dl className="inpiReceiptMeta__list inpiReceiptMeta__list--cancel">
                  <div>
                    <dt>취소자</dt>
                    <dd>{receipt.cancelledBy || '-'}</dd>
                  </div>
                  <div>
                    <dt>취소 일시</dt>
                    <dd>{receipt.cancelledAt ? formatDateTime(receipt.cancelledAt) : '-'}</dd>
                  </div>
                  <div>
                    <dt>취소 사유</dt>
                    <dd>{receipt.cancelReason || '-'}</dd>
                  </div>
                </dl>
              )}
            </section>
          )}

          <div className="detailField">
            <label htmlFor={id('bp')} className="inpiRequired">
              거래처
            </label>
            <SelectBox
              id={id('bp')}
              ref={bpRef}
              value={form.bpCode}
              options={bpSelectOptions}
              placeholder="거래처 선택"
              searchable
              searchPlaceholder="거래처 검색"
              disabled={isCancelled}
              invalid={Boolean(errors.bpCode)}
              onChange={handleBpChange}
            />
            {errors.bpCode && (
              <span id={id('bp-error')} className="inpiFieldError" role="alert">
                {errors.bpCode}
              </span>
            )}
          </div>

          <div className="detailField">
            <label htmlFor={id('order')}>섬유 임가공 수주</label>
            <SelectBox
              id={id('order')}
              value={form.orderCode}
              options={orderSelectOptions}
              placeholder={form.bpCode ? '수주 없음' : '거래처를 먼저 선택하세요'}
              clearLabel="수주 없음"
              disabled={isCancelled || !form.bpCode}
              onChange={handleOrderChange}
            />
          </div>

          <div className="detailField">
            <label htmlFor={id('item')} className="inpiRequired">
              원료 품목
            </label>
            <SelectBox
              id={id('item')}
              ref={itemRef}
              value={form.rawItemCode}
              options={rawItemSelectOptions}
              placeholder="품목 선택"
              searchable
              searchPlaceholder="품목 검색"
              disabled={isCancelled || !!form.orderCode}
              invalid={Boolean(errors.rawItemCode)}
              onChange={(rawItemCode) => update({ rawItemCode })}
            />
            {errors.rawItemCode ? (
              <span id={id('item-error')} className="inpiFieldError" role="alert">
                {errors.rawItemCode}
              </span>
            ) : (
              !isCancelled &&
              form.orderCode && (
                <span id={id('item-hint')} className="inpiFieldHint">
                  선택한 수주의 원료 품목으로 고정됩니다.
                </span>
              )
            )}
          </div>

          <div className="detailField">
            <label htmlFor={id('qty')} className="inpiRequired">
              입고 중량
            </label>
            <NumberInput
              id={id('qty')}
              ref={qtyRef}
              className="tableInput"
              placeholder="0.00"
              value={form.receiptQty}
              onValueChange={(receiptQty) => update({ receiptQty })}
              decimalScale={2}
              max={MAX_RECEIPT_QTY}
              disabled={isCancelled}
              wrapClassName="inpiUnitInput"
              suffix={<span aria-hidden="true">{unit}</span>}
              aria-invalid={Boolean(errors.receiptQty) || undefined}
              aria-describedby={errors.receiptQty ? id('qty-error') : undefined}
            />
            {errors.receiptQty && (
              <span id={id('qty-error')} className="inpiFieldError" role="alert">
                {errors.receiptQty}
              </span>
            )}
          </div>

          {orderStatus && (
            <div className="inpiFormFull inpiOrderStatus" role="status">
              {orderStatus.state === 'loading' && '수주 입고 현황을 불러오는 중입니다…'}
              {orderStatus.state === 'loaded' &&
                `투입원료 총량 ${formatWeight(orderStatus.detail.requestInputQty ?? 0)} ${unit} · 누적 입고 ${formatWeight(
                  orderStatus.detail.receivedQty ?? 0,
                )} ${unit} (${orderStatus.detail.receiptCount ?? 0}건)`}
              {orderStatus.state === 'failed' && (
                <span className="inpiWarnText">입고 현황을 불러오지 못해 초과 입고 확인 없이 {isEdit ? '저장' : '등록'}됩니다.</span>
              )}
            </div>
          )}

          <div className="detailField">
            <label htmlFor={id('stor')}>보관 창고</label>
            <input
              id={id('stor')}
              className="tableInput"
              maxLength={30}
              placeholder={isCancelled ? '' : '보관 창고 입력'}
              value={form.storId}
              disabled={isCancelled}
              onChange={(e) => update({ storId: e.target.value })}
            />
          </div>

          <div className="detailField">
            <label htmlFor={id('receivedAt')} className="inpiRequired">
              입고일시
            </label>
            <input
              id={id('receivedAt')}
              ref={receivedAtRef}
              className="tableInput"
              type="datetime-local"
              value={form.receivedAt}
              disabled={isCancelled}
              aria-invalid={Boolean(errors.receivedAt) || undefined}
              aria-describedby={errors.receivedAt ? id('receivedAt-error') : undefined}
              onChange={(e) => update({ receivedAt: e.target.value })}
            />
            {errors.receivedAt && (
              <span id={id('receivedAt-error')} className="inpiFieldError" role="alert">
                {errors.receivedAt}
              </span>
            )}
          </div>

          <div className="detailField inpiFormFull">
            <label htmlFor={id('note')}>비고</label>
            <textarea
              id={id('note')}
              ref={noteRef}
              className="tableInput"
              maxLength={255}
              placeholder={isCancelled ? '' : '비고를 입력하세요'}
              value={form.note}
              disabled={isCancelled}
              onChange={(e) => update({ note: e.target.value })}
            />
          </div>
        </div>

        <div className="detailModalFooter">
          {!isEdit && (
            <label className="inpiKeepOpenCheck" title="저장 후 거래처·수주·품목을 유지한 채 다음 입고를 바로 입력합니다.">
              <input
                type="checkbox"
                checked={keepOpen}
                disabled={isSaving}
                onChange={(e) => setKeepOpen(e.target.checked)}
              />
              <span>계속 등록</span>
            </label>
          )}
          {receipt && onCancel && !isCancelled && (
            <button
              type="button"
              className="miniButton danger detailModalDangerAction"
              disabled={isSaving}
              onClick={handleCancelReceipt}
            >
              입고 취소
            </button>
          )}
          <div className="detailModalFooterRight">
            <button type="button" className="inpiPlainButton" disabled={isSaving} onClick={handleClose}>
              닫기
            </button>
            {!isCancelled && (
              <button type="submit" className="primaryButton" disabled={locked || isOrderLoading}>
                {isEdit ? '수정 저장' : '등록'}
              </button>
            )}
          </div>
        </div>
      </form>
    </>
  )
}
