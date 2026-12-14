import type { ComponentProps } from 'react'
import type { Badge } from '@/components/common/Badge'
import type { FiberShipmentLineResponse, FiberShippablePackageResponse } from '@/api/ioInpi/FiberShipment'

// ── 상태 ─────────────────────────────────────────────────────────────────────
// WAITING(출고 대기) → CHECKING(현장 검수 중: 지시서 바코드를 찍고 포대 라벨을 찍는 중)
// → SCANNED(검수 완료: 포대를 다 찍고 지시서를 다시 찍음, PC 확인 대기) → SHIPPED(출고 완료, 재고 차감)
// CANCELLED(취소: 들어 있던 포장이 풀림)

export type BadgeTone = ComponentProps<typeof Badge>['tone']

/** 출고지시서 상태 라벨 (배지/상세용) */
export const FIBER_SHIP_STATUS_LABEL: Record<string, string> = {
  WAITING: '출고 대기',
  CHECKING: '현장 검수 중',
  SCANNED: '검수 완료 · 확인 대기',
  SHIPPED: '출고 완료',
  CANCELLED: '취소',
}

/** 출고지시서 상태 배지 색 */
export const FIBER_SHIP_STATUS_TONE: Record<string, BadgeTone> = {
  WAITING: 'muted',
  CHECKING: 'warn',
  SCANNED: 'info',
  SHIPPED: 'good',
  CANCELLED: 'danger',
}

/** 포장 확인 진행 막대 색 */
export const FIBER_SHIP_STATUS_BAR: Record<string, string> = {
  WAITING: 'var(--muted-fg, #5b6670)',
  CHECKING: 'var(--warn-fg, #9a6410)',
  SCANNED: 'var(--info-fg, #2a5da8)',
  SHIPPED: 'var(--good-fg, #1b7a52)',
  CANCELLED: 'var(--seg-rest, #e3e6ea)',
}

/** 탭/검색용 상태 옵션 (탭에 들어가므로 짧게) */
export const FIBER_SHIP_STATUS_OPTIONS: { label: string; value: string }[] = [
  { label: '출고 대기', value: 'WAITING' },
  { label: '검수 중', value: 'CHECKING' },
  { label: '검수 완료', value: 'SCANNED' },
  { label: '출고 완료', value: 'SHIPPED' },
  { label: '취소', value: 'CANCELLED' },
]

// ── 상태별 가능 동작 (서버도 같은 규칙으로 막지만 버튼 노출용) ─────────────────

/** 수정: 현장 검수 전(대기)만 */
export const canEditShip = (status: string) => status === 'WAITING'
/** 삭제: 대기만 (재고 변동 없음) */
export const canDeleteShip = (status: string) => status === 'WAITING'
/** 지시서 취소: 대기만 (들어 있던 포장이 풀림) */
export const canCancelShip = (status: string) => status === 'WAITING'
/** 출고 확인: 검수 완료만 */
export const canConfirmShip = (status: string) => status === 'SCANNED'
/** 스캔 취소: 검수 중 / 검수 완료 (포대 확인 기록도 지워짐) */
export const canRevertScan = (status: string) => status === 'CHECKING' || status === 'SCANNED'
/** 출고 취소: 출고 완료만 (재고 되돌림) */
export const canRevertShip = (status: string) => status === 'SHIPPED'
/** 지시서 출력: 취소 제외 */
export const canPrintShip = (status: string) => status !== 'CANCELLED'
/** 현장 확인 기록(포대별 확인 시각)을 보여 줄 상태 */
export const showsCheckRecord = (status: string) => status !== 'WAITING' && status !== 'CANCELLED'

// ── 포장 선택 (packageId 집합) ───────────────────────────────────────────────

export type PackagePicks = Set<number>

export const round2 = (n: number) => Math.round(n * 100) / 100

/** 화면용 포장 1개 */
export interface ShipPackageItem {
  packageId: number
  packageCode: string
  seq: number
  qty: number
}

/** 화면용 LOT 묶음 - GET /shippable-packages(포장 단위 목록)를 제품 LOT별로 묶은 것 */
export interface ShippableLotGroup {
  /** 섬유 작업실적 ID (수동 LOT은 null) - LOT 구분에 쓰지 말 것 */
  perfId: number | null
  /** 제품 LOT 번호(FP-) - LOT마다 유일, LOT 구분 키 */
  productLotCode: string
  productItemCode: string
  productItemNm: string
  workDate: string
  /** 고를 수 있는 포장 (순번 순) */
  packages: ShipPackageItem[]
}

/**
 * 포장 목록 → LOT별 묶음 (서버가 준 LOT 순서 유지, LOT 안은 순번 순)
 * 묶는 기준은 제품 LOT 번호(productLotCode).
 * perfId는 수동(MANUAL) LOT에서 null이라 기준으로 쓰면 수동 LOT들이 한 묶음으로 합쳐진다.
 */
export function groupPackagesByLot(list: FiberShippablePackageResponse[]): ShippableLotGroup[] {
  const map = new Map<string, ShippableLotGroup>()
  list.forEach((p) => {
    const lotKey = p.productLotCode
    let g = map.get(lotKey)
    if (!g) {
      g = {
        perfId: p.perfId ?? null,
        productLotCode: p.productLotCode,
        productItemCode: p.productItemCode,
        productItemNm: p.productItemNm,
        workDate: p.workDate,
        packages: [],
      }
      map.set(lotKey, g)
    }
    g.packages.push({ packageId: p.packageId, packageCode: p.packageCode, seq: p.packageSeq, qty: p.packageQty })
  })
  const groups = [...map.values()]
  groups.forEach((g) => g.packages.sort((a, b) => a.seq - b.seq))
  return groups
}

/** LOT 안 포장을 순번 순으로 */
export const sortedPackages = (lot: ShippableLotGroup): ShipPackageItem[] => [...lot.packages].sort((a, b) => a.seq - b.seq)

/** 포장 무게 합계 */
export const sumPackageQty = (packages: { qty: number }[]) => round2(packages.reduce((sum, p) => sum + (p.qty || 0), 0))

/** LOT 일부만 골랐는지 (펼쳐서 보여 줄 대상) */
export const isPartiallyPicked = (lot: ShippableLotGroup, picks: PackagePicks) => {
  const n = lot.packages.filter((p) => picks.has(p.packageId)).length
  return n > 0 && n < lot.packages.length
}

/** 요청 body용 포장 ID - 고른 순서가 아니라 LOT·순번 순 (지시서 인쇄 순서와 같게) */
export const buildPackageIds = (lots: ShippableLotGroup[], picks: PackagePicks): number[] =>
  lots.flatMap((lot) => sortedPackages(lot).filter((p) => picks.has(p.packageId)).map((p) => p.packageId))

/** 고른 포장을 요약용 항목으로 */
export const pickedItems = (lots: ShippableLotGroup[], picks: PackagePicks) =>
  lots.flatMap((lot) =>
    lot.packages
      .filter((p) => picks.has(p.packageId))
      .map((p) => ({ name: lot.productItemNm || lot.productItemCode || '-', qty: p.qty })),
  )

/** 지시서 라인을 요약용 항목으로 */
export const lineItems = (lines: FiberShipmentLineResponse[]) =>
  lines.map((l) => ({ name: l.productItemNm || l.productItemCode || '-', qty: l.shipQty }))

/** 제품별 포장 수 · 무게 합계 (요약 패널용) */
export function sumByProduct(items: { name: string; qty: number }[]) {
  const map = new Map<string, { count: number; qty: number }>()
  items.forEach(({ name, qty }) => {
    const cur = map.get(name) ?? { count: 0, qty: 0 }
    map.set(name, { count: cur.count + 1, qty: round2(cur.qty + (qty > 0 ? qty : 0)) })
  })
  return [...map].map(([name, v]) => ({ name, ...v }))
}

/** 저장 전 포장 검증 - 문제 있으면 안내 문구, 없으면 null */
export function validateShipPackages(lots: ShippableLotGroup[], picks: PackagePicks): string | null {
  if (picks.size === 0) return '출고할 포장을 1개 이상 선택해 주세요.'
  const available = new Set(lots.flatMap((l) => l.packages.map((p) => p.packageId)))
  for (const id of picks) {
    if (!available.has(id)) {
      return `포장 #${id}은(는) 이미 다른 출고지시서에 들어 있어 고를 수 없습니다. 화면을 새로 고쳐 다시 골라 주세요.`
    }
  }
  return null
}

/** 2026-11-26T14:12:35 → 11-26 14:12 */
export const shortTime = (value?: string | null) => (value ? value.replace('T', ' ').slice(5, 16) : '-')
