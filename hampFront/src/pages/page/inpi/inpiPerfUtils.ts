import type { LabelItem } from '@/components/modal/LabelPrintModal'
import type { FiberWorkPerformanceResponse } from '@/api/inpi/FiberWorkPerformance'
import type { FiberWorkInputScanResponse } from '@/api/inpi/FiberWorkOrder'
import { formatDateTime } from '@/utils/common'

export function formatNum(value: number | null | undefined, maxDigits = 2) {
  if (value == null) return '-'
  return Number(value).toLocaleString('ko-KR', { maximumFractionDigits: maxDigits })
}

export function formatKg(value: number | null | undefined) {
  return value == null ? '-' : `${formatNum(value, 2)} kg`
}

/** 일시 → 시:분 (현장 스캔 시각 표시용) */
export function formatHm(value: string | null | undefined) {
  if (!value) return '-'
  const text = formatDateTime(value)
  return text.length >= 16 ? text.slice(11, 16) : text
}

/* ── 현장 원료 스캔 ── */

/** 스캔 목록에서 입고 LOT(receiptId)별로 묶는다. 같은 LOT을 여러 번 찍었으면 여러 개 */
export function groupScansByReceipt(scans: FiberWorkInputScanResponse[]) {
  const map = new Map<number, FiberWorkInputScanResponse[]>()
  for (const s of scans) {
    const list = map.get(s.receiptId)
    if (list) list.push(s)
    else map.set(s.receiptId, [s])
  }
  return map
}

/** PC 확인 전(미확정) 스캔의 입고 LOT 목록 (중복 제거, 찍은 순서) */
export function pendingReceiptsOf(scans: FiberWorkInputScanResponse[]) {
  const seen = new Set<number>()
  const list: FiberWorkInputScanResponse[] = []
  for (const s of scans) {
    if (s.perfId != null || seen.has(s.receiptId)) continue
    seen.add(s.receiptId)
    list.push(s)
  }
  return list
}

/* ── 포장(베일·캔) ── */

/** 서버 제한과 같은 값 (포장 최대 개수) */
export const MAX_PACKAGES = 500

/** 소수 둘째 자리 반올림 (kg) */
export const round2 = (n: number) => Math.round(n * 100) / 100

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 포장 바코드 번호 미리보기: 제품 LOT-01, -02 ... (서버 발급 규칙과 동일) */
export const packageCodeOf = (lotCode: string, seq: number) => `${lotCode}-${pad2(seq)}`

/**
 * 생산 중량을 기준 무게로 나눈다. 기준 무게 x N개 + 나머지 1개
 * 예) 158.4 / 40 → [40, 40, 40, 38.4]
 * 호출 전에 개수(MAX_PACKAGES)를 확인할 것
 */
export function splitPackageQty(total: number, unit: number): number[] {
  if (!(total > 0) || !(unit > 0)) return []
  const count = Math.floor(total / unit + 1e-9)
  const rest = round2(total - count * unit)
  const list: number[] = Array.from({ length: count }, () => unit)
  if (rest > 0) list.push(rest)
  return list
}

/** 기준 무게로 나눴을 때 나오는 포장 개수 */
export function countPackages(total: number, unit: number): number {
  if (!(total > 0) || !(unit > 0)) return 0
  return Math.ceil(total / unit - 1e-9)
}

/**
 * 실적 줄 → 포장 라벨 목록 (LabelPrintModal 용)
 * 포장 정보가 없는 예전 데이터는 제품 LOT 하나를 라벨 1장으로 만든다
 */
export function buildPackageLabelItems(perf: FiberWorkPerformanceResponse): LabelItem[] {
  const packages =
    perf.packages && perf.packages.length > 0
      ? [...perf.packages].sort((a, b) => a.packageSeq - b.packageSeq)
      : [{ packageId: 0, packageSeq: 1, packageCode: perf.productLotCode, packageQty: perf.outputQty }]
  const total = packages.length
  const productNm = perf.productItemNm || perf.productItemCode
  const partner = [perf.bpNm, perf.orderCode].filter(Boolean).join(' · ')

  return packages.map((pkg) => ({
    id: pkg.packageCode,
    barcode: pkg.packageCode,
    title: productNm,
    badge: `${pad2(pkg.packageSeq)} / ${pad2(total)}`,
    subLeft: partner || undefined,
    subRight: `작업일 ${perf.workDate}`,
    name: `제품 LOT ${perf.productLotCode}`,
    qtyLabel: '중량',
    qty: Number(pkg.packageQty),
    unit: 'kg',
  }))
}
