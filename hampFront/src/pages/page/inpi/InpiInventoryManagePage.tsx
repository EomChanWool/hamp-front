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
import { formatDateTime } from '@/utils/common';
import {
    FiberStockApi,
    type FiberStockResponse,
    type FiberStockHistoryResponse,
    type FiberStockHistoryParams,
    type FiberStockDirection,
    type FiberStockIoType,
    type FiberStockCategory,
} from '@/api/inpi/FiberStock';
import '@pages/page/inpi/InpiStock.css';

const PAGE_SIZE = 10;
const NOTE_MAX = 255;
// 소수 둘째 자리까지 (백엔드 qty >= 0.01)
const QTY_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

const CATEGORY_LABEL: Record<number, string> = { 0: '원물', 2: '생산품' };
const CATEGORY_BADGE: Record<number, string> = { 0: 'badge warn', 2: 'badge info' };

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
   재고 조정 등록 모달
   ========================================================================= */
interface AdjustForm {
    itemCode: string;
    direction: FiberStockDirection;
    qtyText: string;
    note: string;
}

const EMPTY_FORM: AdjustForm = { itemCode: '', direction: 'INCREASE', qtyText: '', note: '' };

const DIRECTION_META = {
    INCREASE: { label: '증가', desc: '재고를 늘립니다', tone: 'in', Icon: PlusIcon },
    DECREASE: { label: '감소', desc: '재고를 줄입니다', tone: 'out', Icon: MinusIcon },
} as const;

function validateAdjust(form: AdjustForm, stock?: FiberStockResponse): string | null {
    if (!form.itemCode) return '품목을 선택해 주세요.';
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

interface AdjustModalProps {
    open: boolean;
    stocks: FiberStockResponse[];
    onClose: () => void;
    onSaved: (stock: FiberStockResponse | undefined) => void;
}

function AdjustModal({ open, stocks, onClose, onSaved }: AdjustModalProps) {
    const [form, setForm] = useState<AdjustForm>(EMPTY_FORM);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const dialogRef = useRef<HTMLDivElement>(null);

    // 열 때마다 초기화 + 포커스
    useEffect(() => {
        if (!open) return;
        setForm(EMPTY_FORM);
        setSubmitError(null);
        setIsSaving(false);
        requestAnimationFrame(() => dialogRef.current?.focus());
    }, [open]);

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

    const stock = stocks.find((s) => s.itemCode === form.itemCode);
    const unit = stock?.unit || 'kg';
    const qty = Number(form.qtyText) || 0;
    const delta = form.direction === 'INCREASE' ? qty : -qty;

    // 수량을 입력하기 시작한 뒤에만 실시간 검증 메시지 표시
    const liveQtyError = form.itemCode && form.qtyText ? validateAdjust(form, stock) : null;

    const update = (patch: Partial<AdjustForm>) => {
        setForm((prev) => ({ ...prev, ...patch }));
        setSubmitError(null);
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (isSaving) return;

        const err = validateAdjust(form, stock);
        if (err) {
            setSubmitError(err);
            return;
        }

        setIsSaving(true);
        try {
            await FiberStockApi.adjust({
                itemCode: form.itemCode,
                direction: form.direction,
                qty: Number(form.qtyText.trim()),
                note: form.note.trim() || null,
            });
            onSaved(stock);
        } catch (error) {
            console.error('인피 재고 조정 등록 실패:', error);
            const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
            setSubmitError(message || '재고 조정 등록에 실패했습니다.');
        } finally {
            setIsSaving(false);
        }
    };

    if (!open) return null;

    return (
        <div className="fstk-overlay">
            <div
                ref={dialogRef}
                className="fstk-modal"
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
                            onChange={(value) => update({ itemCode: value })}
                        />
                        <span className="fstk-hint">인피 원물 · 생산품만 고를 수 있습니다.</span>
                    </div>

                    <fieldset className="fstk-field">
                        <legend className="fstk-label">
                            증감구분 <span className="fstk-required">*</span>
                        </legend>
                        <div className="fstk-seg">
                            {(['INCREASE', 'DECREASE'] as const).map((dir) => {
                                const { label, desc, tone, Icon } = DIRECTION_META[dir];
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
                                            <small>{desc}</small>
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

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

                    <div className="fstk-preview" aria-live="polite">
                        <div>
                            <small>현재 재고</small>
                            <b>{stock ? `${fmtQty(stock.currentQty)} ${unit}` : '–'}</b>
                        </div>
                        <ArrowRightIcon width={18} height={18} className="fstk-preview__arrow" aria-hidden />
                        <div className="fstk-preview__after">
                            <small>
                                조정 후
                                {qty > 0 && (
                                    <em className={delta > 0 ? 'fstk-in' : 'fstk-out'}>
                                        {' '}
                                        {delta > 0 ? '+' : '−'}
                                        {fmtQty(qty)}
                                    </em>
                                )}
                            </small>
                            <b>{stock ? `${fmtQty(stock.currentQty + delta)} ${unit}` : '–'}</b>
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
                    { label: '원물', value: '0' },
                    { label: '생산품', value: '2' },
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

    const handleAdjustSaved = (stock: FiberStockResponse | undefined) => {
        setIsAdjustOpen(false);
        window.alert(`${stock?.itemNm ?? '선택한 품목'} 재고 조정이 등록되었습니다.`);
        setPage(0);
        setRefreshKey((prev) => prev + 1);
        loadStocks(); // 조정 후 현재 재고가 바뀌므로 옵션도 갱신
    };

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
        []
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
                <p className="fstk-caption">
                    입고 · 생산투입 · 생산입고 · 출고가 자동으로 쌓이는 로그입니다. 이력은 수정 · 삭제하지 않고, 실재고와
                    차이는 재고 조정 등록으로 맞춥니다. 수동 조정은 품목 단위라 LOT 번호가 없습니다.
                </p>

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
        </section>
    );
}
