import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { Panel } from '@components/card/Panel';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import { CusTable } from '@components/table/CusTable';
import { CusPagination } from '@components/table/CusPagination';
import Spinner from '@/components/common/Spinner';
import { formatDateTime } from '@/utils/common';
import axios from 'axios';
import {
    StockHistoryApi,
    type StockHistoryResponse,
    type StockAdjustmentRequest,
} from '@/api/seed/StockHistory';
import { ItemApi, type ItemOptionResponse, type ItemCategory } from '@/api/master/Item';
import { PenIcon, RotateIcon, TriangleIcon } from "@/components/icons/CustomIcons";
import { SelectBox, type SelectBoxOption } from '@components/common/SelectBox';

const DIRECTION_OPTIONS: SelectBoxOption[] = [
    { value: 'INCREASE', label: '증가 (조정)' },
    { value: 'DECREASE', label: '감소 (조정)' },
];

/** 검색/등록에 노출할 품목 구분 (0: 원료, 2: 완제품 / 1: 반제품 제외) */
const SELECTABLE_CATEGORIES: ItemCategory[] = [0, 2];

/** 등록 중인 새 행 식별용 ID */
const NEW_ROW_ID = -999999;

/** 검색 조건 초기값 */
const EMPTY_FILTERS = {
    category: '',
    itemCode: '',
    itemNm: '',
    ioType: '',
};

export function SeedInventoryManagePage() {
    const [historyList, setHistoryList] = useState<StockHistoryResponse[]>([]);
    // 등록/수정 행에서 쓰는 품목 옵션 (원료 + 완제품 전체)
    const [itemOptions, setItemOptions] = useState<ItemOptionResponse[]>([]);
    const [totalElements, setTotalElements] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [isLoading, setIsLoading] = useState(false);

    const [refreshKey, setRefreshKey] = useState(0);
    const [page, setPage] = useState(0);

    const [selectedDirection, setSelectedDirection] = useState<'INCREASE' | 'DECREASE'>('INCREASE');
    // 등록/수정 행에서 선택한 품목 (수량 입력칸 옆 단위 표시용)
    const [selectedItemCode, setSelectedItemCode] = useState('');
    const selectedItemUnit = itemOptions.find((opt) => opt.itemCode === selectedItemCode)?.unit ?? '';

    // SelectBox 내부 useMemo가 options 참조에 의존하므로 반드시 메모이제이션
    const itemSelectOptions = useMemo<SelectBoxOption[]>(
        () =>
            itemOptions.map((opt) => ({
                value: opt.itemCode,
                label: `${opt.itemNm ?? '-'} (${opt.itemCode})`,
            })),
        [itemOptions]
    );

    const [searchFilters, setSearchFilters] = useState(EMPTY_FILTERS);

    const [sorting, setSorting] = useState<SortingState>([]);

    const sortParams = useMemo(() => {
        return sorting.map((sort) => `${sort.id},${sort.desc ? 'desc' : 'asc'}`);
    }, [sorting]);

    const handleSortingChange = (newSorting: SortingState) => {
        setSorting(newSorting);
        setPage(0);
        setEditingId(null);
        setIsCreatingNewRow(false);
    };

    const [editingId, setEditingId] = useState<number | null>(null);
    const [isCreatingNewRow, setIsCreatingNewRow] = useState(false);

    const editFormRef = useRef<{
        itemCode?: string;
        direction?: 'INCREASE' | 'DECREASE';
        qty?: number;
        note?: string;
    }>({
        itemCode: '',
        direction: 'INCREASE',
        qty: 1,
        note: '',
    });

    const [isUpdating, setIsUpdating] = useState(false);
    const [isDeletingId, setIsDeletingId] = useState<number | null>(null);

    // 검색 refs: input 2개는 상단 통합 검색, select 2개는 필터 패널
    const itemCodeRef = useRef<HTMLInputElement>(null);
    const itemNmRef = useRef<HTMLInputElement>(null);
    const categoryRef = useRef<HTMLSelectElement>(null);
    const ioTypeRef = useRef<HTMLSelectElement>(null);

    const fetchItemOptions = useCallback(async () => {
        try {
            // 씨드(0) 품목 중 반제품(1) 제외: 원료(0), 완제품(2)만 조회
            const res = await ItemApi.getOptions({
                productType: 0,
                category: SELECTABLE_CATEGORIES,
            });
            setItemOptions(res.data ?? []);
        } catch (error) {
            console.error('품목 옵션 조회 실패:', error);
        }
    }, []);

    useEffect(() => {
        fetchItemOptions();
    }, [fetchItemOptions]);

    // 검색 필드 정의
    // - input: [검색 조건 select + 검색어 input] 통합 검색으로 상단에 노출
    // - select: 필터 버튼을 누르면 열리는 패널에 노출
    const searchFields: SearchField[] = useMemo(
        () => [
            { type: 'input', label: '품목코드', ref: itemCodeRef, name: 'itemCode' },
            { type: 'input', label: '품목명', ref: itemNmRef, name: 'itemNm' },
            {
                type: 'select',
                label: '구분',
                ref: categoryRef,
                name: 'category',
                options: [
                    { label: '전체', value: '' },
                    { label: '원료', value: '0' },
                    { label: '완제품', value: '2' },
                ],
            },
            {
                type: 'select',
                label: '처리구분',
                ref: ioTypeRef,
                name: 'ioType',
                options: [
                    { label: '전체', value: '' },
                    { label: '신고입고', value: '신고입고' },
                    { label: '신고입고취소', value: '신고입고취소' },
                    { label: '조정', value: '조정' },
                ],
            },
        ],
        []
    );

    const loadHistories = useCallback(async () => {
        setIsLoading(true);
        try {
            const params: Record<string, any> = {
                productType: 0,
                page,
                size: 10,
            };
            if (searchFilters.category !== '') params.category = Number(searchFilters.category);
            if (searchFilters.itemCode) params.itemCode = searchFilters.itemCode;
            if (searchFilters.itemNm) params.itemNm = searchFilters.itemNm;
            if (searchFilters.ioType) params.ioType = searchFilters.ioType;

            if (sortParams.length > 0) {
                params.sort = sortParams;
            }

            const response = await StockHistoryApi.getList(params);
            const pageData = response.data;

            setHistoryList(pageData?.content ?? []);
            setTotalElements(pageData?.totalElements ?? 0);
            setTotalPages(pageData?.totalPages ?? 0);
        } catch (error) {
            console.error('재고이력 목록 조회 실패:', error);
            window.alert('데이터를 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page, searchFilters, sortParams, refreshKey]);

    useEffect(() => {
        loadHistories();
    }, [loadHistories]);

    const handleSearch = () => {
        setPage(0);

        setSearchFilters({
            category: categoryRef.current?.value || '',
            itemCode: itemCodeRef.current?.value.trim() || '',
            itemNm: itemNmRef.current?.value.trim() || '',
            ioType: ioTypeRef.current?.value.trim() || '',
        });

        setEditingId(null);
        setIsCreatingNewRow(false);
    };

    const handleReset = () => {
        if (categoryRef.current) categoryRef.current.value = '';
        if (itemCodeRef.current) itemCodeRef.current.value = '';
        if (itemNmRef.current) itemNmRef.current.value = '';
        if (ioTypeRef.current) ioTypeRef.current.value = '';

        setPage(0);
        setSearchFilters(EMPTY_FILTERS);
        setSorting([]);
        setEditingId(null);
        setIsCreatingNewRow(false);
    };

    const handlePageChange = (newPage: number) => {
        setEditingId(null);
        setIsCreatingNewRow(false);
        setPage(newPage);
    };

    const handleStartCreate = () => {
        if (isCreatingNewRow) return;
        setEditingId(null);
        editFormRef.current = {
            itemCode: '',
            direction: 'INCREASE',
            qty: 1,
            note: '',
        };
        setSelectedDirection('INCREASE');
        setSelectedItemCode('');
        setIsCreatingNewRow(true);
    };

    const handleCancelCreate = () => {
        setIsCreatingNewRow(false);
    };

    const handleSaveCreate = async () => {
        if (isUpdating) return;

        const itemCode = editFormRef.current.itemCode?.trim();
        if (!itemCode) {
            window.alert('품목을 선택해주세요.');
            return;
        }

        const qty = Number(editFormRef.current.qty);
        if (!qty || qty <= 0) {
            window.alert('조정 수량은 0보다 커야 합니다.');
            return;
        }

        setIsUpdating(true);
        try {
            const payload: StockAdjustmentRequest = {
                productType: 0,
                itemCode,
                direction: editFormRef.current.direction ?? 'INCREASE',
                qty,
                note: editFormRef.current.note || null,
            };

            await StockHistoryApi.adjust(payload);
            window.alert('재고 조정이 등록되었습니다.');
            setIsCreatingNewRow(false);
            setPage(0);
            setRefreshKey((prev) => prev + 1);
        } catch (err) {
            console.error('등록 실패:', err);
            const errorMessage = axios.isAxiosError(err) ? err.response?.data?.message : null;
            window.alert(errorMessage || '등록에 실패했습니다.');
        } finally {
            setIsUpdating(false);
        }
    };

    const handleStartEdit = (row: StockHistoryResponse) => {
        if (row.ioType !== '조정') {
            window.alert('신고입고 및 신고입고취소 내역은 수정할 수 없습니다. (조정 건만 수정 가능)');
            return;
        }
        setIsCreatingNewRow(false);
        const direction = row.increaseQty > 0 ? 'INCREASE' : 'DECREASE';
        editFormRef.current = {
            itemCode: row.itemCode ?? '',
            direction,
            qty: row.increaseQty > 0 ? row.increaseQty : row.decreaseQty,
            note: row.note ?? '',
        };
        setSelectedDirection(direction);
        setSelectedItemCode(row.itemCode ?? '');
        setEditingId(row.sthiId);
    };

    const handleCancelEdit = () => {
        setEditingId(null);
    };

    const handleSaveEdit = async (_sthiId: number) => {
        if (isUpdating) return;
        window.alert(`[목업] sthiId: ${_sthiId} 수정 API 연동 대기 중입니다.`);
        setEditingId(null);
    };

    const handleDelete = async (row: StockHistoryResponse) => {
        if (row.ioType !== '조정') {
            window.alert('조정 건만 삭제할 수 있습니다.');
            return;
        }
        if (isDeletingId) return;

        const confirmed = window.confirm(`[${row.itemNm}] 해당 재고이력 항목을 삭제하시겠습니까?`);
        if (!confirmed) return;

        setIsDeletingId(row.sthiId);
        try {
            window.alert(`[목업] sthiId: ${row.sthiId} 삭제 API 연동 대기 중입니다.`);
            setRefreshKey((prev) => prev + 1);
        } catch (error) {
            console.error('삭제 실패:', error);
            window.alert('삭제에 실패했습니다.');
        } finally {
            setIsDeletingId(null);
        }
    };

    /**
     * 증가/감소 수량 셀 공용 렌더
     * - 등록/수정 행: 선택한 증감구분과 같은 컬럼에만 수량 입력칸 표시
     * - 조회 행: 값이 있으면 +/− 수량, 없으면 '-'
     */
    const renderQtyCell = (item: StockHistoryResponse, kind: 'INCREASE' | 'DECREASE') => {
        const isNew = item.sthiId === NEW_ROW_ID;
        const isEditing = item.sthiId === editingId;
        const unit = (isNew || isEditing ? selectedItemUnit : '') || item.unit || '';

        if (isNew || isEditing) {
            if (selectedDirection !== kind) return '-';
            return (
                <div className="stockQtyInput">
                    <input
                        className="tableInput"
                        type="number"
                        min="0.01"
                        step="any"
                        aria-label={kind === 'INCREASE' ? '증가 수량' : '감소 수량'}
                        defaultValue={editFormRef.current.qty}
                        onChange={(e) => {
                            editFormRef.current.qty = e.target.value === '' ? undefined : Number(e.target.value);
                        }}
                    />
                    {unit && <span className="stockQtyInput__unit">{unit}</span>}
                </div>
            );
        }

        const qty = kind === 'INCREASE' ? item.increaseQty : item.decreaseQty;
        if (qty == null || qty <= 0) return '-';

        return (
            <span className={kind === 'INCREASE' ? 'qtyIncreaseText' : 'qtyDecreaseText'}>
                {kind === 'INCREASE' ? '+' : '-'}
                {qty.toLocaleString()}
                {unit && <span className="stockQtyUnit"> {unit}</span>}
            </span>
        );
    };

    const columns: ColumnDef<StockHistoryResponse>[] = useMemo(
        () => [
            {
                accessorKey: 'processedDate',
                header: '처리일자',
                cell: ({ row }) => {
                    const isNew = row.original.sthiId === NEW_ROW_ID;
                    if (isNew) return '-';
                    return row.original.processedDate ? row.original.processedDate.slice(0, 10) : '-';
                },
            },
            {
                accessorKey: 'itemCode',
                header: '품목명',
                cell: ({ row }) => {
                    const isNew = row.original.sthiId === NEW_ROW_ID;
                    const isEditing = row.original.sthiId === editingId;

                    if (isNew || isEditing) {
                        return (
                            <SelectBox
                                className="selectBox--cell"
                                ariaLabel="품목 선택"
                                placeholder="품목 선택"
                                searchable
                                searchPlaceholder="품목명 / 코드 검색"
                                value={selectedItemCode}
                                options={itemSelectOptions}
                                onChange={(value) => {
                                    editFormRef.current.itemCode = value;
                                    setSelectedItemCode(value);
                                }}
                            />
                        );
                    }

                    const categoryLabel =
                        row.original.category === 0 ? '원료' : row.original.category === 1 ? '반제품' : '완제품';
                    return (
                        <div className="itemCell">
                            <span className="itemCell__name">{row.original.itemNm} ({categoryLabel})</span>
                            <span className="itemCell__code">{row.original.itemCode}</span>
                        </div>
                    );
                },
            },
            {
                accessorKey: 'ioType',
                header: '처리구분',
                cell: ({ row }) => {
                    const isNew = row.original.sthiId === NEW_ROW_ID;
                    const isEditing = row.original.sthiId === editingId;

                    if (isNew || isEditing) {
                        return (
                            <SelectBox
                                className="selectBox--cell"
                                ariaLabel="증감 구분"
                                value={selectedDirection}
                                options={DIRECTION_OPTIONS}
                                onChange={(value) => {
                                    const dir = value as 'INCREASE' | 'DECREASE';
                                    editFormRef.current.direction = dir;
                                    setSelectedDirection(dir);
                                }}
                            />
                        );
                    }

                    const ioType = row.original.ioType;

                    let badgeClass = 'badge info';
                    let iconNode = null;

                    if (ioType === '조정') {
                        badgeClass = 'badge warn';
                        iconNode = <PenIcon />;
                    } else if (ioType === '신고입고취소') {
                        badgeClass = 'badge muted';
                        iconNode = <RotateIcon />;
                    } else if (ioType === '생산투입') {
                        badgeClass = 'badge info';
                        iconNode = (
                            <span style={{ display: 'inline-flex', transform: 'rotate(180deg)' }}>
                                <TriangleIcon />
                            </span>
                        );
                    } else {
                        badgeClass = 'badge danger';
                        iconNode = <TriangleIcon />;
                    }

                    return (
                        <span className={badgeClass} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            {iconNode}
                            {ioType}
                        </span>
                    );
                },
            },
            {
                accessorKey: 'increaseQty',
                header: '증가수량',
                cell: ({ row }) => renderQtyCell(row.original, 'INCREASE'),
            },
            {
                accessorKey: 'decreaseQty',
                header: '감소수량',
                cell: ({ row }) => renderQtyCell(row.original, 'DECREASE'),
            },
            {
                accessorKey: 'note',
                header: '비고',
                cell: ({ row }) => {
                    const isNew = row.original.sthiId === NEW_ROW_ID;
                    const isEditing = row.original.sthiId === editingId;

                    if (isNew || isEditing) {
                        return (
                            <input
                                className="tableInput"
                                type="text"
                                placeholder="조정 사유 입력"
                                maxLength={255}
                                defaultValue={editFormRef.current.note}
                                onChange={(e) => {
                                    editFormRef.current.note = e.target.value;
                                }}
                            />
                        );
                    }
                    return row.original.note || '-';
                },
            },
            {
                accessorKey: 'createdAt',
                header: '등록일시',
                cell: ({ row }) => {
                    const isNew = row.original.sthiId === NEW_ROW_ID;
                    if (isNew) return '-';
                    return row.original.createdAt ? formatDateTime(row.original.createdAt) : '-';
                },
            },
            {
                id: 'actions',
                header: '관리',
                cell: ({ row }) => {
                    const isNew = row.original.sthiId === NEW_ROW_ID;
                    const isEditing = row.original.sthiId === editingId;
                    const isAdjustable = row.original.ioType === '조정';

                    if (isNew || isEditing) {
                        return (
                            <div className="rowActions">
                                <button
                                    type="button"
                                    className="miniButton primary compact"
                                    disabled={isUpdating}
                                    onClick={() => (isNew ? handleSaveCreate() : handleSaveEdit(row.original.sthiId))}
                                >
                                    {isUpdating ? '저장 중' : '저장'}
                                </button>
                                <button
                                    type="button"
                                    className="miniButton danger"
                                    disabled={isUpdating}
                                    onClick={isNew ? handleCancelCreate : handleCancelEdit}
                                >
                                    취소
                                </button>
                            </div>
                        );
                    }

                    return (
                        <div className="rowActions">
                            {isAdjustable ? (
                                <>
                                    <button
                                        type="button"
                                        className="miniButton"
                                        onClick={() => handleStartEdit(row.original)}
                                    >
                                        수정
                                    </button>
                                    <button
                                        type="button"
                                        className="miniButton danger"
                                        onClick={() => handleDelete(row.original)}
                                    >
                                        삭제
                                    </button>
                                </>
                            ) : (
                                <span className="text-xs text-gray-400">읽기 전용</span>
                            )}
                        </div>
                    );
                },
            },
        ],
        // selectedItemCode / itemSelectOptions 가 빠지면 품목 셀렉트가 이전 값으로 고정됨
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            editingId,
            isCreatingNewRow,
            isUpdating,
            itemSelectOptions,
            selectedItemCode,
            selectedDirection,
            selectedItemUnit,
        ]
    );

    const displayList = useMemo(() => {
        if (isCreatingNewRow) {
            const dummyNewRow: StockHistoryResponse = {
                sthiId: NEW_ROW_ID,
                itemCode: '',
                itemNm: '',
                unit: '',
                category: 0,
                ioType: '조정',
                increaseQty: 0,
                decreaseQty: 0,
                processedDate: '',
                note: '',
                createdAt: '',
            };
            return [dummyNewRow, ...historyList];
        }
        return historyList;
    }, [isCreatingNewRow, historyList]);

    return (
        <section className="screenStack">
            <Panel
              title="재고이력 관리 목록"
              toolbar={
                <SearchBand
                  fields={searchFields}
                  onSearch={handleSearch}
                  onReset={handleReset}
                  onRegister={handleStartCreate}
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
                                data={displayList}
                                columns={columns}
                                sorting={sorting}
                                onSortingChange={handleSortingChange}
                                noDataMessage="조회된 재고이력 데이터가 없습니다."
                            />
                            <CusPagination
                                page={page}
                                totalPages={totalPages}
                                totalCount={totalElements}
                                onPageChange={handlePageChange}
                            />
                        </>
                    )}
                </div>
            </Panel>
        </section>
    );
}