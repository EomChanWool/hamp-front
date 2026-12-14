import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import axios from 'axios';
import { XMarkIcon, ArrowRightIcon, PlusIcon, MinusIcon } from '@heroicons/react/24/solid';
import { Panel } from '@components/card/Panel';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import { CusTable } from '@components/table/CusTable';
import { CusPagination } from '@components/table/CusPagination';
import Spinner from '@/components/common/Spinner';
import { SelectBox, type SelectBoxOption } from '@components/common/SelectBox';
import { LabelPrintModal, type LabelItem } from '@/components/modal/LabelPrintModal';
import { round2 } from '@/pages/page/inpi/inpiPerfUtils';
import { formatDateTime } from '@/utils/common';
import {
    FiberStockApi,
    type FiberStockResponse,
    type FiberStockHistoryResponse,
    type FiberStockHistoryParams,
    type FiberStockDirection,
    type FiberStockIoType,
    type FiberStockCategory,
    type FiberStockAdjustmentRequest,
    type FiberStockLotResponse,
    type FiberStockLotPackage,
} from '@/api/inpi/FiberStock';
import '@pages/page/inpi/InpiStock.css';

const PAGE_SIZE = 10;
const NOTE_MAX = 255;
const NEW_PACKAGE_MAX = 50;
// 소수 둘째 자리까지 (백엔드 qty / packageQtys >= 0.01)
const QTY_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

const CATEGORY_RAW = 0;
const CATEGORY_PRODUCT = 2;

const CATEGORY_LABEL: Record<number, string> = { 0: '원물', 2: '생산품' };
const CATEGORY_BADGE: Record<number, string> = { 0: 'badge warn', 2: 'badge info' };

// TODO: 포장 status 값이 확정되면 한글 표시명 채우기 (없는 값은 원문 그대로 표시)
const PACKAGE_STATUS_LABEL: Record<string, string> = {};

const IO_TYPES: FiberStockIoType[] = [
    '입고',
    '입고취소',
    '생산투입',
    '생산투입취소',
    '생산입고',
    '생산입고취소',
    '출고',
    '출고취소',
    '조정',
];

const fmtQty = (n: number | null | undefined) =>
    (n ?? 0).toLocaleString('ko-KR', { maximumFractionDigits: 2 });

/** 이 이력이 재고를 늘렸는지 (조정은 증감 방향을 따름) */
const isIncrease = (row: FiberStockHistoryResponse) => (row.increaseQty ?? 0) > 0;

/* =========================================================================
   포장 라벨 (생산품 증가로 새로 생긴 포장)
   ========================================================================= */
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * 라벨 출력 범위
 * - new: 방금 조정 증가로 생긴 포장
 * - adjusted: 이력의 조정 증가 줄에서 재출력 (LOT에 남은 조정 포장 전체)
 * - lot: 이력의 다른 생산품 줄에서 재출력 (LOT에 남은 재고 포장 전체)
 */
type LabelScope = 'new' | 'adjusted' | 'lot';

const LABEL_SCOPE_TEXT: Record<LabelScope, string> = {
    new: '조정 증가 포장',
    adjusted: '조정 포장 (재고)',
    lot: 'LOT 재고 포장',
};

const LABEL_SCOPE_NOTE: Partial<Record<LabelScope, string>> = {
    adjusted:
        '이 LOT에 재고 조정으로 붙인 포장 중 아직 재고로 남은 포장입니다. 같은 LOT에 조정 증가가 여러 번 있었다면 함께 표시됩니다.',
    lot: '이 LOT에 지금 재고로 남은 포장입니다. 출고 · 감소된 포장은 표시되지 않습니다.',
};

/** 라벨을 찍을 대상 */
interface AdjustLabelTarget {
    scope: LabelScope;
    lot: FiberStockLotResponse;
    packages: FiberStockLotPackage[];
    /** 배지 분모: 조정 후 LOT의 마지막 포장 순번 */
    totalSeq: number;
}

/** 새 포장 → 포장 라벨 목록 (실적 화면 buildPackageLabelItems와 같은 배치) */
function buildAdjustLabelItems({ lot, packages, totalSeq }: AdjustLabelTarget): LabelItem[] {
    const productNm = lot.productItemNm || lot.productItemCode;
    return [...packages]
        .sort((a, b) => a.packageSeq - b.packageSeq)
        .map((pkg) => ({
            id: pkg.packageCode,
            barcode: pkg.packageCode,
            title: productNm,
            badge: `${pad2(pkg.packageSeq)} / ${pad2(totalSeq)}`,
            subLeft: lot.orderCode || undefined,
            subRight: lot.productionDate ? `생산일 ${lot.productionDate}` : undefined,
            name: `제품 LOT ${lot.lotCode}`,
            qtyLabel: '중량',
            qty: Number(pkg.packageQty),
            unit: 'kg',
        }));
}

/** 조정 등록 뒤 LOT을 다시 조회해 새로 생긴 포장만 골라냄 (실패 시 null) */
async function findAddedPackages(
    before: FiberStockLotResponse
): Promise<{ packages: FiberStockLotPackage[]; totalSeq: number } | null> {
    try {
        const res = await FiberStockApi.getLots({ itemCode: before.productItemCode, lotCode: before.lotCode });
        const after = (res.data ?? []).find((l) => l.lotCode === before.lotCode);
        if (!after) return null;
        const prevIds = new Set(before.packages.map((p) => p.packageId));
        return {
            packages: after.packages.filter((p) => !prevIds.has(p.packageId) && p.origin === 'ADJUSTMENT'),
            totalSeq: Math.max(0, ...after.packages.map((p) => p.packageSeq)),
        };
    } catch (error) {
        console.error('조정 후 LOT 포장 재조회 실패:', error);
        return null;
    }
}

/* =========================================================================
   재고 조정 등록 모달
   - 원물: 수량(kg) 입력
   - 생산품: LOT 선택 → 감소는 뺄 포장 선택, 증가는 새 포장 무게 입력
   ========================================================================= */
interface AdjustForm {
    itemCode: string;
    direction: FiberStockDirection;
    qtyText: string;     // 원물 조정 수량
    lotCode: string;     // 생산품 LOT
    pickedIds: number[]; // 생산품 감소: 뺄 포장 ID
    newQtys: string[];   // 생산품 증가: 새 포장 무게
    note: string;
}

const EMPTY_FORM: AdjustForm = {
    itemCode: '',
    direction: 'INCREASE',
    qtyText: '',
    lotCode: '',
    pickedIds: [],
    newQtys: [''],
    note: '',
};

const DIRECTION_META = {
    INCREASE: { label: '증가', desc: '재고를 늘립니다', productDesc: '새 포장을 붙입니다', tone: 'in', Icon: PlusIcon },
    DECREASE: { label: '감소', desc: '재고를 줄입니다', productDesc: '포장을 뺍니다', tone: 'out', Icon: MinusIcon },
} as const;

/** 포장 무게 한 칸 검증 */
function packageQtyError(raw: string): string | null {
    if (!raw) return '무게를 입력해 주세요.';
    if (!QTY_PATTERN.test(raw)) return '소수점 둘째 자리까지 입력할 수 있습니다.';
    if (Number(raw) < 0.01) return '0.01 이상이어야 합니다.';
    return null;
}

function validateAdjust(
    form: AdjustForm,
    stock?: FiberStockResponse,
    lot?: FiberStockLotResponse
): string | null {
    if (!form.itemCode) return '품목을 선택해 주세요.';

    if (stock?.category === CATEGORY_PRODUCT) {
        if (!form.lotCode) return 'LOT을 선택해 주세요.';
        if (!lot) return '선택한 LOT을 찾을 수 없습니다. LOT 목록을 다시 불러와 주세요.';
        if (form.direction === 'DECREASE') {
            return form.pickedIds.length === 0 ? '뺄 포장을 하나 이상 골라 주세요.' : null;
        }
        if (form.newQtys.length === 0) return '새 포장을 하나 이상 추가해 주세요.';
        for (let i = 0; i < form.newQtys.length; i += 1) {
            const err = packageQtyError(form.newQtys[i].trim());
            if (err) return `${i + 1}번째 새 포장: ${err}`;
        }
        return null;
    }

    const raw = form.qtyText.trim();
    if (!raw) return '조정 수량을 입력해 주세요.';
    if (!QTY_PATTERN.test(raw)) return '조정 수량은 소수점 둘째 자리까지 입력할 수 있습니다.';
    const qty = Number(raw);
    if (qty < 0.01) return '조정 수량은 0.01 이상이어야 합니다.';
    if (form.direction === 'DECREASE' && stock && qty > stock.currentQty) {
        return `현재 재고(${fmtQty(stock.currentQty)} ${stock.unit || 'kg'})보다 많이 감소시킬 수 없습니다.`;
    }
    return null;
}

interface AdjustSavedResult {
    stock: FiberStockResponse | undefined;
    /** 생산품 증가일 때만: 라벨 출력 대상 (조회 실패 시 packages = null) */
    label?: {
        lot: FiberStockLotResponse;
        added: { packages: FiberStockLotPackage[]; totalSeq: number } | null;
        expectedCount: number;
    };
}

interface AdjustModalProps {
    open: boolean;
    stocks: FiberStockResponse[];
    onClose: () => void;
    onSaved: (result: AdjustSavedResult) => void;
}

function AdjustModal({ open, stocks, onClose, onSaved }: AdjustModalProps) {
    const [form, setForm] = useState<AdjustForm>(EMPTY_FORM);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const dialogRef = useRef<HTMLDivElement>(null);

    // 생산품 LOT 목록 (품목 + 재조회 키 기준으로 응답을 구분)
    const [lotReloadKey, setLotReloadKey] = useState(0);
    const [lotResult, setLotResult] = useState<{
        key: string;
        lots: FiberStockLotResponse[];
        failed: boolean;
    } | null>(null);

    // 열 때마다 초기화 + 포커스
    useEffect(() => {
        if (!open) return;
        setForm(EMPTY_FORM);
        setSubmitError(null);
        setIsSaving(false);
        setLotResult(null);
        requestAnimationFrame(() => dialogRef.current?.focus());
    }, [open]);

    const stock = stocks.find((s) => s.itemCode === form.itemCode);
    const isProduct = stock?.category === CATEGORY_PRODUCT;
    const unit = stock?.unit || 'kg';
    const lotKey = `${form.itemCode}#${lotReloadKey}`;

    useEffect(() => {
        if (!open || !isProduct || !form.itemCode) return;
        let ignore = false;
        const key = `${form.itemCode}#${lotReloadKey}`;
        FiberStockApi.getLots({ itemCode: form.itemCode })
            .then((res) => {
                if (!ignore) setLotResult({ key, lots: res.data ?? [], failed: false });
            })
            .catch((error) => {
                if (ignore) return;
                console.error('인피 생산품 LOT 조회 실패:', error);
                setLotResult({ key, lots: [], failed: true });
            });
        return () => {
            ignore = true;
        };
    }, [open, isProduct, form.itemCode, lotReloadKey]);

    const lotsLoading = isProduct && lotResult?.key !== lotKey;
    const lotsFailed = isProduct && !lotsLoading && !!lotResult?.failed;
    const lots = useMemo(
        () => (isProduct && lotResult?.key === lotKey ? lotResult.lots : []),
        [isProduct, lotResult, lotKey]
    );
    const lot = lots.find((l) => l.lotCode === form.lotCode);

    // 원물 → 생산품 순, 그룹 안에서는 이름순
    const itemOptions = useMemo<SelectBoxOption[]>(
        () =>
            [...stocks]
                .sort((a, b) => a.category - b.category || a.itemNm.localeCompare(b.itemNm, 'ko'))
                .map((s) => ({
                    value: s.itemCode,
                    label: `[${CATEGORY_LABEL[s.category] ?? '-'}] ${s.itemNm} (${s.itemCode}) · 현재 ${fmtQty(s.currentQty)} ${s.unit || 'kg'}`,
                })),
        [stocks]
    );

    const lotOptions = useMemo<SelectBoxOption[]>(
        () =>
            lots.map((l) => ({
                value: l.lotCode,
                label: `${l.lotCode} · 생산 ${l.productionDate ?? '-'} · 포장 ${l.stockPackageCount}개 / ${fmtQty(l.stockQty)} kg`,
            })),
        [lots]
    );

    // 생산품: 고른 포장 / 새 포장 합계
    const pickedPackages = useMemo(
        () => (lot ? lot.packages.filter((p) => form.pickedIds.includes(p.packageId)) : []),
        [lot, form.pickedIds]
    );
    const pickedQty = round2(pickedPackages.reduce((sum, p) => sum + Number(p.packageQty ?? 0), 0));
    const newQtySum = round2(
        form.newQtys.reduce((sum, t) => {
            const v = t.trim();
            return QTY_PATTERN.test(v) ? sum + Number(v) : sum;
        }, 0)
    );

    // 이번 조정으로 바뀌는 양 (부호 없음)
    const changeQty = isProduct
        ? form.direction === 'DECREASE'
            ? pickedQty
            : newQtySum
        : Number(form.qtyText) || 0;
    const delta = form.direction === 'INCREASE' ? changeQty : -changeQty;
    const packageDelta = form.direction === 'INCREASE' ? form.newQtys.length : -pickedPackages.length;

    // 원물: 수량을 입력하기 시작한 뒤에만 실시간 검증 메시지 표시
    const liveQtyError = !isProduct && form.itemCode && form.qtyText ? validateAdjust(form, stock) : null;

    const update = (patch: Partial<AdjustForm>) => {
        setForm((prev) => ({ ...prev, ...patch }));
        setSubmitError(null);
    };

    const handleItemChange = (itemCode: string) => {
        update({ itemCode, qtyText: '', lotCode: '', pickedIds: [], newQtys: [''] });
    };

    const togglePackage = (packageId: number) => {
        setForm((prev) => ({
            ...prev,
            pickedIds: prev.pickedIds.includes(packageId)
                ? prev.pickedIds.filter((id) => id !== packageId)
                : [...prev.pickedIds, packageId],
        }));
        setSubmitError(null);
    };

    const allPicked = !!lot && lot.packages.length > 0 && pickedPackages.length === lot.packages.length;
    const toggleAllPackages = () => {
        if (!lot) return;
        update({ pickedIds: allPicked ? [] : lot.packages.map((p) => p.packageId) });
    };

    const setNewQty = (index: number, value: string) => {
        setForm((prev) => ({ ...prev, newQtys: prev.newQtys.map((t, i) => (i === index ? value : t)) }));
        setSubmitError(null);
    };
    const addNewPackage = () => {
        setForm((prev) =>
            prev.newQtys.length >= NEW_PACKAGE_MAX ? prev : { ...prev, newQtys: [...prev.newQtys, ''] }
        );
    };
    const removeNewPackage = (index: number) => {
        setForm((prev) =>
            prev.newQtys.length <= 1 ? prev : { ...prev, newQtys: prev.newQtys.filter((_, i) => i !== index) }
        );
        setSubmitError(null);
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (isSaving) return;

        const err = validateAdjust(form, stock, lot);
        if (err) {
            setSubmitError(err);
            return;
        }

        const note = form.note.trim() || null;
        let body: FiberStockAdjustmentRequest;
        if (isProduct && lot) {
            body =
                form.direction === 'DECREASE'
                    ? {
                          itemCode: form.itemCode,
                          direction: 'DECREASE',
                          lotCode: lot.lotCode,
                          packageIds: form.pickedIds,
                          note,
                      }
                    : {
                          itemCode: form.itemCode,
                          direction: 'INCREASE',
                          lotCode: lot.lotCode,
                          packageQtys: form.newQtys.map((t) => Number(t.trim())),
                          note,
                      };
        } else {
            body = {
                itemCode: form.itemCode,
                direction: form.direction,
                qty: Number(form.qtyText.trim()),
                note,
            };
        }

        setIsSaving(true);
        try {
            await FiberStockApi.adjust(body);

            const result: AdjustSavedResult = { stock };
            if (isProduct && lot && form.direction === 'INCREASE') {
                // 조정 응답에 새 포장 정보가 없어서 LOT을 다시 조회해 비교
                const added = await findAddedPackages(lot);
                result.label = { lot, added, expectedCount: form.newQtys.length };
            }
            onSaved(result);
        } catch (error) {
            console.error('인피 재고 조정 등록 실패:', error);
            const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
            setSubmitError(message || '재고 조정 등록에 실패했습니다.');
            // 다른 사람이 같은 LOT을 먼저 바꿨을 수 있으므로 LOT 목록 갱신
            if (isProduct) setLotReloadKey((k) => k + 1);
        } finally {
            setIsSaving(false);
        }
    };

    if (!open) return null;

    const previewBefore = isProduct
        ? lot
            ? `${lot.stockPackageCount}개 · ${fmtQty(lot.stockQty)} kg`
            : '–'
        : stock
          ? `${fmtQty(stock.currentQty)} ${unit}`
          : '–';
    const previewAfter = isProduct
        ? lot
            ? `${lot.stockPackageCount + packageDelta}개 · ${fmtQty(round2(lot.stockQty + delta))} kg`
            : '–'
        : stock
          ? `${fmtQty(round2(stock.currentQty + delta))} ${unit}`
          : '–';

    return (
        <div className="fstk-overlay">
            <div
                ref={dialogRef}
                className={`fstk-modal${isProduct ? ' fstk-modal--wide' : ''}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="fstkAdjustTitle"
                tabIndex={-1}
                onKeyDown={(e) => {
                    if (e.key === 'Escape' && !isSaving) onClose();
                }}
            >
                <form className="fstk-modal__body" onSubmit={handleSubmit} noValidate>
                    <div className="fstk-modal__head">
                        <h3 id="fstkAdjustTitle">재고 조정 등록</h3>
                        <button
                            type="button"
                            className="fstk-iconButton"
                            aria-label="닫기"
                            onClick={onClose}
                            disabled={isSaving}
                        >
                            <XMarkIcon width={18} height={18} aria-hidden />
                        </button>
                    </div>

                    {/* 품목 */}
                    <div className="fstk-field">
                        <span className="fstk-label">
                            품목 <span className="fstk-required">*</span>
                        </span>
                        <SelectBox
                            ariaLabel="조정할 품목"
                            placeholder="품목 선택"
                            searchable
                            searchPlaceholder="품목명 / 코드 검색"
                            value={form.itemCode}
                            options={itemOptions}
                            onChange={handleItemChange}
                        />
                        <span className="fstk-hint">
                            인피 원물 · 생산품만 고를 수 있습니다. 생산품은 LOT과 포장 단위로 조정합니다.
                        </span>
                    </div>

                    {/* 증감구분 */}
                    <fieldset className="fstk-field">
                        <legend className="fstk-label">
                            증감구분 <span className="fstk-required">*</span>
                        </legend>
                        <div className="fstk-seg">
                            {(['INCREASE', 'DECREASE'] as const).map((dir) => {
                                const { label, desc, productDesc, tone, Icon } = DIRECTION_META[dir];
                                const checked = form.direction === dir;
                                return (
                                    <label key={dir} className={`fstk-seg__item is-${tone}${checked ? ' is-checked' : ''}`}>
                                        <input
                                            type="radio"
                                            name="fstkDirection"
                                            value={dir}
                                            checked={checked}
                                            onChange={() => update({ direction: dir })}
                                        />
                                        <span className="fstk-seg__icon" aria-hidden="true">
                                            <Icon />
                                        </span>
                                        <span className="fstk-seg__text">
                                            <b>{label}</b>
                                            <small>{isProduct ? productDesc : desc}</small>
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

                    {isProduct ? (
                        <>
                            {/* 생산품: LOT 선택 */}
                            <div className="fstk-field">
                                <span className="fstk-label">
                                    LOT <span className="fstk-required">*</span>
                                </span>
                                {lotsLoading ? (
                                    <span className="fstk-hint">LOT 목록을 불러오는 중…</span>
                                ) : lotsFailed ? (
                                    <div className="fstk-errorBox fstk-errorBox--row" role="alert">
                                        LOT 목록을 불러오지 못했습니다.
                                        <button
                                            type="button"
                                            className="fstk-linkButton"
                                            onClick={() => setLotReloadKey((k) => k + 1)}
                                        >
                                            다시 시도
                                        </button>
                                    </div>
                                ) : lots.length === 0 ? (
                                    <span className="fstk-hint">이 제품은 재고 포장이 남아 있는 LOT이 없습니다.</span>
                                ) : (
                                    <SelectBox
                                        ariaLabel="조정할 LOT"
                                        placeholder="LOT 선택"
                                        searchable
                                        searchPlaceholder="LOT 번호 검색"
                                        value={form.lotCode}
                                        options={lotOptions}
                                        onChange={(value) => update({ lotCode: value, pickedIds: [] })}
                                    />
                                )}

                                {lot && (
                                    <dl className="fstk-lotInfo">
                                        <div>
                                            <dt>생산일</dt>
                                            <dd>{lot.productionDate ?? '-'}</dd>
                                        </div>
                                        <div>
                                            <dt>작업지시 · 수주</dt>
                                            <dd className="fstk-mono">
                                                {[lot.workId, lot.orderCode].filter(Boolean).join(' · ') || '-'}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt>재고</dt>
                                            <dd>
                                                {lot.stockPackageCount}개 · {fmtQty(lot.stockQty)} kg
                                            </dd>
                                        </div>
                                        <div>
                                            <dt>조정 누적</dt>
                                            <dd>
                                                <span className="fstk-in">+{fmtQty(lot.adjustedInQty)}</span>
                                                {' / '}
                                                <span className="fstk-out">−{fmtQty(lot.adjustedOutQty)}</span> kg
                                            </dd>
                                        </div>
                                    </dl>
                                )}
                            </div>

                            {/* 생산품 감소: 뺄 포장 선택 */}
                            {lot && form.direction === 'DECREASE' && (
                                <fieldset className="fstk-field">
                                    <legend className="fstk-label">
                                        뺄 포장 <span className="fstk-required">*</span>
                                    </legend>
                                    <div className="fstk-pkgHead">
                                        <label className="fstk-check">
                                            <input type="checkbox" checked={allPicked} onChange={toggleAllPackages} />
                                            전체 선택
                                        </label>
                                        <span className="fstk-hint" aria-live="polite">
                                            {pickedPackages.length}개 · {fmtQty(pickedQty)} kg 선택
                                        </span>
                                    </div>
                                    <ul className="fstk-pkgList">
                                        {lot.packages.map((p) => {
                                            const checked = form.pickedIds.includes(p.packageId);
                                            return (
                                                <li key={p.packageId}>
                                                    <label className={`fstk-pkgRow${checked ? ' is-checked' : ''}`}>
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => togglePackage(p.packageId)}
                                                        />
                                                        <span className="fstk-pkgRow__seq">#{p.packageSeq}</span>
                                                        <span className="fstk-pkgRow__code fstk-mono">{p.packageCode}</span>
                                                        {p.origin === 'ADJUSTMENT' && (
                                                            <span className="fstk-tag">조정</span>
                                                        )}
                                                        {p.status && (
                                                            <span className="fstk-tag muted">
                                                                {PACKAGE_STATUS_LABEL[p.status] ?? p.status}
                                                            </span>
                                                        )}
                                                        <span className="fstk-pkgRow__qty">{fmtQty(p.packageQty)} kg</span>
                                                    </label>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </fieldset>
                            )}

                            {/* 생산품 증가: 새 포장 무게 */}
                            {lot && form.direction === 'INCREASE' && (
                                <fieldset className="fstk-field">
                                    <legend className="fstk-label">
                                        새 포장 무게 <span className="fstk-required">*</span>
                                    </legend>
                                    <ol className="fstk-newPkgList">
                                        {form.newQtys.map((text, i) => {
                                            const err = text.trim() ? packageQtyError(text.trim()) : null;
                                            return (
                                                <li key={i} className="fstk-newPkgRow">
                                                    <span className="fstk-pkgRow__seq">{i + 1}</span>
                                                    <span className="fstk-suffix">
                                                        <input
                                                            className="fstk-input"
                                                            inputMode="decimal"
                                                            placeholder="0.00"
                                                            aria-label={`${i + 1}번째 새 포장 무게`}
                                                            aria-invalid={err ? true : undefined}
                                                            value={text}
                                                            onChange={(e) => setNewQty(i, e.target.value)}
                                                        />
                                                        <span>kg</span>
                                                    </span>
                                                    <button
                                                        type="button"
                                                        className="fstk-iconButton"
                                                        aria-label={`${i + 1}번째 새 포장 삭제`}
                                                        disabled={form.newQtys.length <= 1}
                                                        onClick={() => removeNewPackage(i)}
                                                    >
                                                        <XMarkIcon width={16} height={16} aria-hidden />
                                                    </button>
                                                    {err && <span className="fstk-fieldError fstk-newPkgRow__err">{err}</span>}
                                                </li>
                                            );
                                        })}
                                    </ol>
                                    <div className="fstk-pkgHead">
                                        <button
                                            type="button"
                                            className="fstk-addButton"
                                            onClick={addNewPackage}
                                            disabled={form.newQtys.length >= NEW_PACKAGE_MAX}
                                        >
                                            <PlusIcon width={14} height={14} aria-hidden /> 포장 추가
                                        </button>
                                        <span className="fstk-hint" aria-live="polite">
                                            {form.newQtys.length}개 · {fmtQty(newQtySum)} kg
                                        </span>
                                    </div>
                                    <span className="fstk-hint">
                                        등록하면 새 포장마다 바코드가 붙고 라벨 출력 창이 열립니다.
                                    </span>
                                </fieldset>
                            )}
                        </>
                    ) : (
                        /* 원물: 조정 수량 */
                        <label className="fstk-field">
                            <span className="fstk-label">
                                조정 수량 <span className="fstk-required">*</span>
                            </span>
                            <span className="fstk-suffix">
                                <input
                                    className="fstk-input"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    value={form.qtyText}
                                    aria-invalid={liveQtyError ? true : undefined}
                                    aria-describedby="fstkQtyMsg"
                                    onChange={(e) => update({ qtyText: e.target.value })}
                                />
                                <span>{unit}</span>
                            </span>
                            <span id="fstkQtyMsg" className={liveQtyError ? 'fstk-fieldError' : 'fstk-hint'}>
                                {liveQtyError ?? '0.01 이상, 소수 둘째 자리까지. 감소는 현재 재고를 넘을 수 없습니다.'}
                            </span>
                        </label>
                    )}

                    {/* 현재 → 조정 후 */}
                    <div className="fstk-preview" aria-live="polite">
                        <div>
                            <small>{isProduct ? 'LOT 현재 재고' : '현재 재고'}</small>
                            <b>{previewBefore}</b>
                        </div>
                        <ArrowRightIcon width={18} height={18} className="fstk-preview__arrow" aria-hidden />
                        <div className="fstk-preview__after">
                            <small>
                                조정 후
                                {changeQty > 0 && (
                                    <em className={delta > 0 ? 'fstk-in' : 'fstk-out'}>
                                        {' '}
                                        {delta > 0 ? '+' : '−'}
                                        {fmtQty(changeQty)}
                                    </em>
                                )}
                            </small>
                            <b>{previewAfter}</b>
                        </div>
                    </div>

                    <label className="fstk-field">
                        <span className="fstk-label">비고 (조정 사유)</span>
                        <textarea
                            className="fstk-input fstk-textarea"
                            maxLength={NOTE_MAX}
                            placeholder="예: 월말 실사 차이 반영"
                            value={form.note}
                            onChange={(e) => update({ note: e.target.value })}
                        />
                        <span className="fstk-hint fstk-hint--right">
                            {form.note.length} / {NOTE_MAX}
                        </span>
                    </label>

                    {submitError && (
                        <div className="fstk-errorBox" role="alert">
                            {submitError}
                        </div>
                    )}

                    <div className="fstk-modal__foot">
                        <button type="button" className="fstk-button" onClick={onClose} disabled={isSaving}>
                            취소
                        </button>
                        <button type="submit" className="fstk-button primary" disabled={isSaving}>
                            {isSaving ? '등록 중' : '등록'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

/* =========================================================================
   인피 재고관리 (재고 이력 로그)
   - 입고 · 생산투입 · 생산입고 · 출고 등이 자동으로 쌓이는 로그
   - 이력은 수정 · 삭제하지 않고 차이는 조정 등록으로 맞춘다
   ========================================================================= */
interface HistorySearchFilters {
    processedFrom: string;
    processedTo: string;
    category: string;
    itemCode: string;
    ioType: string;
    lotCode: string;
}

const EMPTY_FILTERS: HistorySearchFilters = {
    processedFrom: '',
    processedTo: '',
    category: '',
    itemCode: '',
    ioType: '',
    lotCode: '',
};

export function InpiInventoryManagePage() {
    const [historyList, setHistoryList] = useState<FiberStockHistoryResponse[]>([]);
    const [totalElements, setTotalElements] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [page, setPage] = useState(0);
    const [refreshKey, setRefreshKey] = useState(0);

    // 품목 옵션 + 현재 재고 (검색 셀렉트, 조정 모달 미리보기 공용)
    const [stocks, setStocks] = useState<FiberStockResponse[]>([]);
    // 검색바 "구분" 선택값 — 품목 옵션을 구분에 맞게 좁힘
    const [searchCategory, setSearchCategory] = useState('');
    const [searchFilters, setSearchFilters] = useState<HistorySearchFilters>(EMPTY_FILTERS);
    const [sorting, setSorting] = useState<SortingState>([]);
    const [isAdjustOpen, setIsAdjustOpen] = useState(false);
    // 생산품 증가 조정으로 새로 생긴 포장 라벨 출력 대상
    const [labelTarget, setLabelTarget] = useState<AdjustLabelTarget | null>(null);
    const labelItems = useMemo(() => (labelTarget ? buildAdjustLabelItems(labelTarget) : []), [labelTarget]);
    // 이력 줄에서 라벨 재출력용 LOT 조회 중인 sthiId
    const [labelLoadingId, setLabelLoadingId] = useState<number | null>(null);

    const processedFromRef = useRef<HTMLInputElement>(null);
    const processedToRef = useRef<HTMLInputElement>(null);
    const categoryRef = useRef<HTMLSelectElement>(null);
    const itemCodeRef = useRef<HTMLSelectElement>(null);
    const ioTypeRef = useRef<HTMLSelectElement>(null);
    const lotCodeRef = useRef<HTMLInputElement>(null);

    const sortParams = useMemo(
        () => sorting.map((sort) => `${sort.id},${sort.desc ? 'desc' : 'asc'}`),
        [sorting]
    );

    const loadStocks = useCallback(async () => {
        try {
            const res = await FiberStockApi.getList();
            setStocks(res.data ?? []);
        } catch (error) {
            console.error('인피 품목 옵션 조회 실패:', error);
        }
    }, []);

    useEffect(() => {
        loadStocks();
    }, [loadStocks]);

    const searchItemOptions = useMemo(
        () =>
            stocks
                .filter((s) => searchCategory === '' || String(s.category) === searchCategory)
                .sort((a, b) => a.category - b.category || a.itemNm.localeCompare(b.itemNm, 'ko')),
        [stocks, searchCategory]
    );

    const searchFields: SearchField[] = useMemo(
        () => [
            {
                type: 'date',
                label: '처리일자',
                startRef: processedFromRef,
                endRef: processedToRef,
            },
            {
                type: 'select',
                label: '구분',
                ref: categoryRef,
                name: 'category',
                options: [
                    { label: '전체', value: '' },
                    { label: '원물', value: String(CATEGORY_RAW) },
                    { label: '생산품', value: String(CATEGORY_PRODUCT) },
                ],
                // 이전에 고른 품목이 새 옵션에 없으면 SearchBand 쪽에서 '전체'로 되돌린다.
                onChange: (value: string) => setSearchCategory(value),
            },
            {
                type: 'select',
                label: '품목',
                ref: itemCodeRef,
                name: 'itemCode',
                options: [
                    { label: '전체', value: '' },
                    ...searchItemOptions.map((s) => ({
                        label: `${s.itemNm} (${s.itemCode})`,
                        value: s.itemCode,
                    })),
                ],
            },
            {
                type: 'select',
                label: '처리구분',
                ref: ioTypeRef,
                name: 'ioType',
                options: [{ label: '전체', value: '' }, ...IO_TYPES.map((t) => ({ label: t, value: t }))],
            },
            {
                type: 'input',
                label: 'LOT 번호',
                ref: lotCodeRef,
                name: 'lotCode',
            },
        ],
        [searchItemOptions]
    );

    const loadHistories = useCallback(async () => {
        setIsLoading(true);
        try {
            const params: FiberStockHistoryParams = { page, size: PAGE_SIZE };
            if (searchFilters.category !== '') params.category = Number(searchFilters.category) as FiberStockCategory;
            if (searchFilters.itemCode) params.itemCode = searchFilters.itemCode;
            if (searchFilters.ioType) params.ioType = searchFilters.ioType;
            if (searchFilters.lotCode) params.lotCode = searchFilters.lotCode;
            if (searchFilters.processedFrom) params.processedFrom = searchFilters.processedFrom;
            if (searchFilters.processedTo) params.processedTo = searchFilters.processedTo;
            if (sortParams.length > 0) params.sort = sortParams;

            const response = await FiberStockApi.getHistories(params);
            const pageData = response.data;

            setHistoryList(pageData?.content ?? []);
            setTotalElements(pageData?.totalElements ?? 0);
            setTotalPages(pageData?.totalPages ?? 0);
        } catch (error) {
            console.error('인피 재고이력 조회 실패:', error);
            window.alert('데이터를 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsLoading(false);
        }
        // refreshKey: 조정 등록 후 같은 조건으로 다시 조회
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page, searchFilters, sortParams, refreshKey]);

    useEffect(() => {
        loadHistories();
    }, [loadHistories]);

    const handleSearch = () => {
        const processedFrom = processedFromRef.current?.value ?? '';
        const processedTo = processedToRef.current?.value ?? '';

        if (processedFrom && processedTo && processedFrom > processedTo) {
            window.alert('처리일자 시작일이 종료일보다 늦을 수 없습니다.');
            return;
        }

        setPage(0);
        setSearchFilters({
            processedFrom,
            processedTo,
            category: categoryRef.current?.value ?? '',
            itemCode: itemCodeRef.current?.value ?? '',
            ioType: ioTypeRef.current?.value ?? '',
            lotCode: lotCodeRef.current?.value.trim() ?? '',
        });
    };

    const handleReset = () => {
        [processedFromRef, processedToRef, lotCodeRef].forEach((ref) => {
            if (ref.current) ref.current.value = '';
        });
        [categoryRef, itemCodeRef, ioTypeRef].forEach((ref) => {
            if (ref.current) ref.current.value = '';
        });

        setSearchCategory('');
        setPage(0);
        setSearchFilters(EMPTY_FILTERS);
        setSorting([]);
    };

    const handleSortingChange = (newSorting: SortingState) => {
        setSorting(newSorting);
        setPage(0);
    };

    const handleAdjustSaved = ({ stock, label }: AdjustSavedResult) => {
        setIsAdjustOpen(false);
        setPage(0);
        setRefreshKey((prev) => prev + 1);
        loadStocks(); // 조정 후 현재 재고가 바뀌므로 옵션도 갱신

        const name = stock?.itemNm ?? '선택한 품목';
        if (!label) {
            window.alert(`${name} 재고 조정이 등록되었습니다.`);
            return;
        }

        const { lot, added, expectedCount } = label;
        const packages = added?.packages ?? [];
        if (!added || packages.length === 0) {
            window.alert(
                `${name} 재고 조정이 등록되었습니다.\n` +
                    `새 포장 정보를 불러오지 못해 라벨 출력 창을 열 수 없습니다. (LOT ${lot.lotCode})`
            );
            return;
        }
        if (packages.length !== expectedCount) {
            window.alert(
                `${name} 재고 조정이 등록되었습니다.\n` +
                    `새 포장 ${expectedCount}개 중 ${packages.length}개만 확인되어 그 포장만 라벨 출력 창에 표시합니다.`
            );
        }
        setLabelTarget({ scope: 'new', lot, packages, totalSeq: added.totalSeq });
    };

    /** 이력 줄 → 그 LOT의 재고 포장 라벨 재출력 (조정 증가 줄은 조정 포장만) */
    const openHistoryLabels = useCallback(async (row: FiberStockHistoryResponse) => {
        if (!row.lotCode) return;
        setLabelLoadingId(row.sthiId);
        try {
            const res = await FiberStockApi.getLots({ itemCode: row.itemCode, lotCode: row.lotCode });
            const lot = (res.data ?? []).find((l) => l.lotCode === row.lotCode);
            if (!lot || lot.packages.length === 0) {
                window.alert(`${row.lotCode}에는 재고로 남은 포장이 없어 라벨을 출력할 수 없습니다.`);
                return;
            }
            const scope: LabelScope = row.ioType === '조정' && isIncrease(row) ? 'adjusted' : 'lot';
            const packages =
                scope === 'adjusted' ? lot.packages.filter((p) => p.origin === 'ADJUSTMENT') : lot.packages;
            if (packages.length === 0) {
                window.alert(`${row.lotCode}에는 재고 조정으로 붙인 포장 중 재고로 남은 포장이 없습니다.`);
                return;
            }
            setLabelTarget({
                scope,
                lot,
                packages,
                totalSeq: Math.max(0, ...lot.packages.map((p) => p.packageSeq)),
            });
        } catch (error) {
            console.error('라벨 출력용 LOT 조회 실패:', error);
            const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
            window.alert(message || '라벨 출력할 포장 정보를 불러오지 못했습니다.');
        } finally {
            setLabelLoadingId(null);
        }
    }, []);

    const columns: ColumnDef<FiberStockHistoryResponse>[] = useMemo(
        () => [
            {
                accessorKey: 'processedDate',
                header: '처리일자',
                cell: ({ row }) => (
                    <span className="fstk-time">{row.original.processedDate?.slice(0, 10) || '-'}</span>
                ),
            },
            {
                accessorKey: 'category',
                header: '구분',
                enableSorting: false,
                cell: ({ row }) => {
                    const { category } = row.original;
                    return (
                        <span className={CATEGORY_BADGE[category] ?? 'badge muted'}>
                            {CATEGORY_LABEL[category] ?? '-'}
                        </span>
                    );
                },
            },
            {
                accessorKey: 'itemCode',
                header: '품목',
                cell: ({ row }) => (
                    <div className="itemCell">
                        <span className="itemCell__name">{row.original.itemNm || '-'}</span>
                        <span className="itemCell__code">{row.original.itemCode}</span>
                    </div>
                ),
            },
            {
                accessorKey: 'lotCode',
                header: 'LOT 번호',
                cell: ({ row }) =>
                    row.original.lotCode ? (
                        <span className="fstk-lot">{row.original.lotCode}</span>
                    ) : (
                        <span className="fstk-dash" aria-label="없음">–</span>
                    ),
            },
            {
                accessorKey: 'ioType',
                header: '처리구분',
                cell: ({ row }) => (
                    <span className={`fstk-io ${isIncrease(row.original) ? 'in' : 'out'}`}>
                        {row.original.ioType}
                    </span>
                ),
            },
            {
                accessorKey: 'increaseQty',
                header: '증가수량',
                cell: ({ row }) => {
                    const { increaseQty, unit } = row.original;
                    return increaseQty != null && increaseQty > 0 ? (
                        <span className="fstk-qty in">
                            +{fmtQty(increaseQty)}
                            {unit && <span className="fstk-unit"> {unit}</span>}
                        </span>
                    ) : (
                        <span className="fstk-dash">–</span>
                    );
                },
            },
            {
                accessorKey: 'decreaseQty',
                header: '감소수량',
                cell: ({ row }) => {
                    const { decreaseQty, unit } = row.original;
                    return decreaseQty != null && decreaseQty > 0 ? (
                        <span className="fstk-qty out">
                            −{fmtQty(decreaseQty)}
                            {unit && <span className="fstk-unit"> {unit}</span>}
                        </span>
                    ) : (
                        <span className="fstk-dash">–</span>
                    );
                },
            },
            {
                id: 'packageLabel',
                header: '포장 · 라벨',
                enableSorting: false,
                cell: ({ row }) => {
                    const { category, lotCode, sthiId } = row.original;
                    // 원물이거나 LOT이 없는 줄은 포장 단위가 아님
                    if (category !== CATEGORY_PRODUCT || !lotCode) {
                        return <span className="fstk-dash">–</span>;
                    }
                    const loading = labelLoadingId === sthiId;
                    return (
                        <button
                            type="button"
                            className="miniButton fstk-labelButton"
                            aria-label={`${lotCode} 포장 라벨 출력`}
                            disabled={labelLoadingId != null}
                            onClick={() => void openHistoryLabels(row.original)}
                        >
                            {loading ? '조회 중' : '라벨'}
                        </button>
                    );
                },
            },
            {
                accessorKey: 'note',
                header: '비고',
                enableSorting: false,
                cell: ({ row }) =>
                    row.original.note ? (
                        <span className="fstk-note">{row.original.note}</span>
                    ) : (
                        <span className="fstk-dash">–</span>
                    ),
            },
            {
                accessorKey: 'createdAt',
                header: '등록일시',
                cell: ({ row }) => (
                    <span className="fstk-time">
                        {row.original.createdAt ? formatDateTime(row.original.createdAt) : '-'}
                    </span>
                ),
            },
        ],
        [labelLoadingId, openHistoryLabels]
    );

    return (
        <section className="screenStack">
            <Panel
                title={
                    <span>
                        인피 재고 이력 <small className="fstk-count">총 {totalElements.toLocaleString()}건</small>
                    </span>
                }
                toolbar={
                    <SearchBand
                        fields={searchFields}
                        onSearch={handleSearch}
                        onReset={handleReset}
                        onRegister={() => setIsAdjustOpen(true)}
                        registerLabel="재고 조정 등록"
                    />
                }
            >
                <div className="relative min-h-[300px]">
                    {isLoading ? (
                        <div className="absolute inset-0 flex items-center justify-center">
                            <Spinner />
                        </div>
                    ) : (
                        <>
                            <CusTable
                                data={historyList}
                                columns={columns}
                                sorting={sorting}
                                onSortingChange={handleSortingChange}
                                noDataMessage="조건에 맞는 재고 이력이 없습니다."
                            />
                            <CusPagination
                                page={page}
                                totalPages={totalPages}
                                totalCount={totalElements}
                                onPageChange={setPage}
                            />
                        </>
                    )}
                </div>
            </Panel>

            <AdjustModal
                open={isAdjustOpen}
                stocks={stocks}
                onClose={() => setIsAdjustOpen(false)}
                onSaved={handleAdjustSaved}
            />

            {/* 포장 라벨 출력 (조정 증가 직후 / 이력 줄에서 재출력) */}
            <LabelPrintModal
                key={labelTarget ? `${labelTarget.scope}-${labelTarget.lot.lotCode}` : 'none'}
                isOpen={labelTarget != null}
                onClose={() => setLabelTarget(null)}
                items={labelItems}
                selectable
                modalTitle={labelTarget ? `포장 라벨 출력 · ${labelTarget.lot.lotCode}` : undefined}
                subtitle={
                    labelTarget
                        ? `${labelTarget.lot.productItemNm || labelTarget.lot.productItemCode} · ${
                              LABEL_SCOPE_TEXT[labelTarget.scope]
                          } ${labelTarget.packages.length}개 / ${fmtQty(
                              round2(labelTarget.packages.reduce((sum, p) => sum + Number(p.packageQty ?? 0), 0))
                          )} kg`
                        : undefined
                }
                footerNote={labelTarget ? LABEL_SCOPE_NOTE[labelTarget.scope] : undefined}
            />
        </section>
    );
}
