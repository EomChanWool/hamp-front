import type { LabelItem } from '@/components/modal/LabelPrintModal'
import type { FiberWorkPerformanceResponse } from '@/api/inpi/FiberWorkPerformance'

export function formatNum(value: number | null | undefined, maxDigits = 2) {
  if (value == null) return '-'
  return Number(value).toLocaleString('ko-KR', { maximumFractionDigits: maxDigits })
}

export function formatKg(value: number | null | undefined) {
  return value == null ? '-' : `${formatNum(value, 2)} kg`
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
