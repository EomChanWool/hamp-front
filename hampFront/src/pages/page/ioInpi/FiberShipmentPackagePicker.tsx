import { useEffect, useState } from "react";
import type { PackagePicks, ShippableLotGroup } from "@/utils/fiberShipment";
import "./FiberShipmentPackagePicker.css";

// 타입은 utils/fiberShipment 한 곳에서만 정의한다 (여기서 따로 선언하면 한쪽만 바뀌어 어긋남)
export type { PackagePicks, ShippableLotGroup } from "@/utils/fiberShipment";
type ShippablePackage = ShippableLotGroup["packages"][number];

interface Props {
  lots?: ShippableLotGroup[];
  picks?: PackagePicks;
  onChange?: (next: PackagePicks) => void;
  loading?: boolean;
  disabled?: boolean;
}

/**
 * LOT 구분 키.
 * perfId는 수동(MANUAL) LOT에서 null이라 여러 LOT이 같은 키가 되므로 쓰면 안 된다.
 * 제품 LOT 번호(productLotCode)는 LOT마다 유일하다.
 */
const lotKeyOf = (lot: ShippableLotGroup) => lot.productLotCode;

const fmtKg = (val: number) =>
  Number(val || 0).toLocaleString("ko-KR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

const sortedPackages = (lot: ShippableLotGroup) => [...lot.packages].sort((a, b) => a.seq - b.seq);

const sumPackageQty = (pkgs: ShippablePackage[]) => pkgs.reduce((acc, p) => acc + (Number(p.qty) || 0), 0);

const isPartiallyPicked = (lot: ShippableLotGroup, picks: PackagePicks) => {
  if (lot.packages.length === 0) return false;
  const pickedCount = lot.packages.filter((p) => picks.has(p.packageId)).length;
  return pickedCount > 0 && pickedCount < lot.packages.length;
};

const DEMO_LOTS: ShippableLotGroup[] = [
  {
    perfId: 101,
    productLotCode: "LOT-20261203-01",
    workDate: "2026-12-03",
    productItemCode: "FBR-PSF-001",
    productItemNm: "폴리에스터 단섬유 1.5D × 38mm (고강력)",
    packages: [
      { packageId: 1001, packageCode: "PKG-1001", seq: 1, qty: 248.5 },
      { packageId: 1002, packageCode: "PKG-1002", seq: 2, qty: 251.0 },
      { packageId: 1003, packageCode: "PKG-1003", seq: 3, qty: 249.2 },
      { packageId: 1004, packageCode: "PKG-1004", seq: 4, qty: 250.4 },
      { packageId: 1005, packageCode: "PKG-1005", seq: 5, qty: 247.8 },
      { packageId: 1006, packageCode: "PKG-1006", seq: 6, qty: 250.0 },
    ],
  },
  {
    perfId: 102,
    productLotCode: "LOT-20261202-04",
    workDate: "2026-12-02",
    productItemCode: "FBR-PSF-002",
    productItemNm: "재생 폴리에스터 단섬유 3.0D × 51mm",
    packages: [
      { packageId: 2001, packageCode: "PKG-2001", seq: 1, qty: 252.0 },
      { packageId: 2002, packageCode: "PKG-2002", seq: 2, qty: 249.6 },
      { packageId: 2003, packageCode: "PKG-2003", seq: 3, qty: 251.3 },
      { packageId: 2004, packageCode: "PKG-2004", seq: 4, qty: 248.9 },
    ],
  },
  {
    // 수동 LOT 예시 (perfId 없음)
    perfId: null,
    productLotCode: "LOT-20261204-M1",
    workDate: "2026-12-04",
    productItemCode: "FBR-PSF-002",
    productItemNm: "재생 폴리에스터 단섬유 3.0D × 51mm",
    packages: [{ packageId: 3001, packageCode: "PKG-3001", seq: 1, qty: 10.0 }],
  },
];

export function FiberShipmentPackagePicker({
  lots = DEMO_LOTS,
  picks: controlledPicks,
  onChange,
  loading = false,
  disabled = false,
}: Props) {
  const [internalPicks, setInternalPicks] = useState<PackagePicks>(() => new Set([1001, 1002]));
  const picks = controlledPicks ?? internalPicks;
  const handleChange = (next: PackagePicks) => {
    if (controlledPicks === undefined) {
      setInternalPicks(next);
    }
    onChange?.(next);
  };

  // 펼친 LOT (productLotCode 기준)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      lots.forEach((l) => {
        if (isPartiallyPicked(l, picks)) next.add(lotKeyOf(l));
      });
      return next;
    });
  }, [lots]);

  const rows = lots.filter((l) => l.packages.length > 0);
  const allPackages = rows.flatMap((l) => l.packages);
  const allIds = allPackages.map((p) => p.packageId);
  const allOn = allIds.length > 0 && allIds.every((id) => picks.has(id));
  const someOn = allIds.some((id) => picks.has(id));

  const selectedPackages = allPackages.filter((p) => picks.has(p.packageId));
  const totalSelectedCount = selectedPackages.length;
  const totalSelectedWeight = sumPackageQty(selectedPackages);
  const totalAvailableWeight = sumPackageQty(allPackages);

  const setMany = (ids: number[], on: boolean) => {
    if (disabled) return;
    const next = new Set(picks);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    handleChange(next);
  };

  const toggleExpand = (lotKey: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(lotKey)) next.delete(lotKey);
      else next.add(lotKey);
      return next;
    });

  return (
    <>
      <div className={`fpk${disabled ? " is-disabled" : ""}`}>
        <div className="fpk__bar">
          <label className="fpk__all">
            <input
              type="checkbox"
              className="fpk__check"
              aria-label="전체 포장 선택"
              checked={allOn}
              ref={(el) => {
                if (el) el.indeterminate = someOn && !allOn;
              }}
              disabled={disabled || allIds.length === 0}
              onChange={(e) => setMany(allIds, e.target.checked)}
            />
            <span>전체 선택</span>
          </label>

          <p className="fpk__sum">
            선택됨 <b>{totalSelectedCount}</b> / {allIds.length}개 · <b>{fmtKg(totalSelectedWeight)}</b> kg
            <span className="fpk__sumTotal">/ 전체 {fmtKg(totalAvailableWeight)} kg</span>
          </p>
        </div>

        {loading ? (
          <p className="fpk__empty">포장 목록을 불러오는 중입니다...</p>
        ) : rows.length === 0 ? (
          <p className="fpk__empty">
            출고 가능한 포장이 없습니다. 해당 수주 물량이 모두 출고되었거나 다른 출고지시서에 배정되었습니다.
          </p>
        ) : (
          <ul className="fpk__list">
            {rows.map((lot) => {
              const lotKey = lotKeyOf(lot);
              const pkgs = sortedPackages(lot);
              const ids = pkgs.map((p) => p.packageId);
              const sel = pkgs.filter((p) => picks.has(p.packageId));
              const lotAll = sel.length === pkgs.length;
              const lotSome = sel.length > 0 && !lotAll;
              const open = expanded.has(lotKey);
              const ratio = pkgs.length > 0 ? Math.round((sel.length / pkgs.length) * 100) : 0;

              return (
                <li key={lotKey} className={`fpk__lot${sel.length > 0 ? " is-on" : ""}`}>
                  <div className="fpk__row">
                    <input
                      type="checkbox"
                      className="fpk__check fpk__lotCheck"
                      aria-label={`${lot.productLotCode} 포장 전체 선택`}
                      checked={lotAll}
                      ref={(el) => {
                        if (el) el.indeterminate = lotSome;
                      }}
                      disabled={disabled}
                      onChange={(e) => setMany(ids, e.target.checked)}
                    />

                    <div className="fpk__info">
                      <span className="fpk__code">{lot.productLotCode}</span>
                      <span className="fpk__date">{lot.workDate || "-"}</span>
                    </div>

                    <div className="fpk__product">{lot.productItemNm || lot.productItemCode}</div>

                    <div className="fpk__count">
                      <span className="fpk__countText">
                        <b>{sel.length}</b> / {pkgs.length}개
                      </span>
                      <span className="fpk__meter" aria-hidden="true">
                        <i style={{ width: `${ratio}%` }} />
                      </span>
                      <small>
                        {fmtKg(sumPackageQty(sel))} / {fmtKg(sumPackageQty(pkgs))} kg
                      </small>
                    </div>

                    <button
                      type="button"
                      className="fpk__toggle"
                      aria-expanded={open}
                      onClick={() => toggleExpand(lotKey)}
                    >
                      <span>{open ? "접기" : "상세"}</span>
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path
                          d="M4 6L8 10L12 6"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </div>

                  {open && (
                    <div className="fpk__pkgs">
                      <div className="fpk__chips">
                        {pkgs.map((p) => {
                          const on = picks.has(p.packageId);
                          return (
                            <label key={p.packageId} className={`fpk__chip${on ? " is-on" : ""}`}>
                              <input
                                type="checkbox"
                                className="fpk__chipInput"
                                aria-label={`${p.packageCode} 선택`}
                                checked={on}
                                disabled={disabled}
                                onChange={(e) => setMany([p.packageId], e.target.checked)}
                              />
                              <span className="fpk__chipSeq">-{String(p.seq).padStart(2, "0")}</span>
                              <span className="fpk__chipQty">{fmtKg(p.qty)} kg</span>
                              <span className="fpk__tick" aria-hidden="true">
                                <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                                  <path
                                    d="M2.5 6L5 8.5L9.5 3.5"
                                    stroke="currentColor"
                                    strokeWidth="1.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

export default function App() {
  return (
    <div style={{ padding: 24, maxWidth: 960, margin: "0 auto" }}>
      <FiberShipmentPackagePicker />
    </div>
  );
}
