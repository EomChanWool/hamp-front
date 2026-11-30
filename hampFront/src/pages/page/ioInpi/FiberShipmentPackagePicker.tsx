import { Fragment, useEffect, useState } from 'react'
import { fmtKg } from '@/utils/fiberWorkOrder'
import {
  isPartiallyPicked,
  sortedPackages,
  sumPackageQty,
  type PackagePicks,
  type ShippableLotGroup,
} from '@/utils/fiberShipment'

interface Props {
  lots: ShippableLotGroup[]
  picks: PackagePicks
  onChange: (next: PackagePicks) => void
  loading?: boolean
  disabled?: boolean
}

/**
 * 출고지시서에 실을 포장(베일·캔) 선택 표 (등록 / 상세 수정 공용)
 * - LOT을 체크하면 그 LOT의 고를 수 있는 포장 전부, 펼치기로 포장별로 고른다
 * - 출고 중량은 입력하지 않는다(고른 포장 무게 합계)
 * - lots = GET /shippable-packages 결과를 LOT별로 묶은 것 (다른 지시서(취소 제외)에 안 들어간 포장 + 수정 중이면 자기 지시서 포장)
 */
export function FiberShipmentPackagePicker({ lots, picks, onChange, loading, disabled }: Props) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set())

  // 목록이 새로 오면 일부만 고른 LOT은 펼쳐 둔다 (수정 진입 시 어떤 포장이 빠졌는지 바로 보이게)
  useEffect(() => {
    setExpanded(new Set(lots.filter((l) => isPartiallyPicked(l, picks)).map((l) => l.perfId)))
  }, [lots])

  const rows = lots.filter((l) => l.packages.length > 0)
  const allIds = rows.flatMap((l) => l.packages.map((p) => p.packageId))
  const allOn = allIds.length > 0 && allIds.every((id) => picks.has(id))
  const someOn = allIds.some((id) => picks.has(id))

  const setMany = (ids: number[], on: boolean) => {
    const next = new Set(picks)
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
    onChange(next)
  }

  const toggleExpand = (perfId: number) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(perfId)) next.delete(perfId)
      else next.add(perfId)
      return next
    })

  return (
    <div className="fwo-tableWrap">
      <table className="fwo-table fsh-lotTable">
        <thead>
          <tr>
            <th style={{ width: 44 }}>
              <input
                type="checkbox"
                className="fsh-check"
                aria-label="전체 선택"
                checked={allOn}
                ref={(el) => {
                  if (el) el.indeterminate = someOn && !allOn
                }}
                disabled={disabled || allIds.length === 0}
                onChange={(e) => setMany(allIds, e.target.checked)}
              />
            </th>
            <th>제품 LOT · 작업일</th>
            <th>제품</th>
            <th className="is-num">고를 수 있는 포장</th>
            <th className="is-num">고른 포장</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={6} className="fwo-empty">포장 목록을 불러오는 중...</td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="fwo-empty">
                고를 수 있는 포장이 없습니다. 이 수주는 전부 출고됐거나 다른 지시서에 들어가 있습니다.
              </td>
            </tr>
          ) : (
            rows.map((lot) => {
              const pkgs = sortedPackages(lot)
              const ids = pkgs.map((p) => p.packageId)
              const sel = pkgs.filter((p) => picks.has(p.packageId))
              const lotAll = sel.length === pkgs.length
              const lotSome = sel.length > 0 && !lotAll
              const open = expanded.has(lot.perfId)
              return (
                <Fragment key={lot.perfId}>
                  <tr className={`fsh-lotRow${sel.length ? ' fsh-on' : ''}`}>
                    <td>
                      <input
                        type="checkbox"
                        className="fsh-check"
                        aria-label={`${lot.productLotCode} 포장 전부 선택`}
                        checked={lotAll}
                        ref={(el) => {
                          if (el) el.indeterminate = lotSome
                        }}
                        disabled={disabled}
                        onChange={(e) => setMany(ids, e.target.checked)}
                      />
                    </td>
                    <td>
                      <span className="fwo-code">{lot.productLotCode}</span>
                      <span className="fwo-sub">{lot.workDate || '-'}</span>
                    </td>
                    <td>{lot.productItemNm || lot.productItemCode}</td>
                    <td className="is-num">
                      {pkgs.length}개 · {fmtKg(sumPackageQty(pkgs))} kg
                    </td>
                    <td className="is-num">
                      <b>
                        {sel.length}개 · {fmtKg(sumPackageQty(sel))} kg
                      </b>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="fsh-linkBtn"
                        aria-expanded={open}
                        onClick={() => toggleExpand(lot.perfId)}
                      >
                        {open ? '접기' : '펼치기'}
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="fsh-pkgRow">
                      <td />
                      <td colSpan={5}>
                        <div className="fsh-pkgPick">
                          {pkgs.map((p) => {
                            const on = picks.has(p.packageId)
                            return (
                              <label key={p.packageId} className={`fsh-pkChip${on ? ' is-on' : ''}`}>
                                <input
                                  type="checkbox"
                                  aria-label={`${p.packageCode} 선택`}
                                  checked={on}
                                  disabled={disabled}
                                  onChange={(e) => setMany([p.packageId], e.target.checked)}
                                />
                                <span>
                                  <span className="fwo-code">-{String(p.seq).padStart(2, '0')}</span>
                                  <small>{fmtKg(p.qty)} kg</small>
                                </span>
                              </label>
                            )
                          })}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )
}
