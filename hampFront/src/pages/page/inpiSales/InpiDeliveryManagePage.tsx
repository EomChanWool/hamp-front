import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { Panel } from '@components/card/Panel';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import { CusTable } from '@components/table/CusTable';
import { CusPagination } from '@components/table/CusPagination';
import Spinner from '@/components/common/Spinner';
import { useTableSorting } from '@/hooks/useTableSorting';
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from '@/api/sales/BusinessPartner';
import {
    FiberDeliveryApi,
    type FiberDeliveryListParams,
    type FiberDeliveryPendingResponse,
    type FiberDeliveryResponse,
} from '@/api/sales/FiberDelivery';
import { FiberDeliveryCompleteModal } from './FiberDeliveryCompleteModal';
import { FiberDeliveryDetailModal } from './FiberDeliveryDetailModal';
import {
    CodeBadge,
    DELIVERY_TYPE_LABEL,
    WORK_STATUS_LABEL,
    formatDateTime,
    formatKg,
} from './fiberDeliveryShared';
import './FiberDelivery.css';
import '@/App.css';

type TabKey = 'pending' | 'done';
const PAGE_SIZE = 10;
const DEFAULT_SORT = ['deliveryDate,desc', 'deliCode,desc'];

export function InpiDeliveryManagePage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const [isReady, setIsReady] = useState(false);

    // 납품 대기
    const [pendingList, setPendingList] = useState<FiberDeliveryPendingResponse[]>([]);
    const [isPendingLoading, setIsPendingLoading] = useState(false);

    // 납품완료 목록
    const [deliveryList, setDeliveryList] = useState<FiberDeliveryResponse[]>([]);
    const [totalElements, setTotalElements] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [isDoneLoading, setIsDoneLoading] = useState(false);

    // 탭 배지용 납품완료 전체 건수 (검색조건 무관)
    const [doneCount, setDoneCount] = useState(0);

    const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);

    // 모달
    const [completeTarget, setCompleteTarget] = useState<FiberDeliveryPendingResponse | null>(null);
    const [detailDeliCode, setDetailDeliCode] = useState<string | null>(null);

    // 처리 후 같은 조건으로 다시 불러오기 위한 키
    const [refreshKey, setRefreshKey] = useState(0);

    const { sorting, sortParams, handleSortingChange } = useTableSorting();

    // 새로고침 감지 → 검색조건 초기화 (SeedOrderStatusPage 와 동일)
    useEffect(() => {
        const handleBeforeUnload = () => sessionStorage.setItem('is_browser_reload', 'true');
        window.addEventListener('beforeunload', handleBeforeUnload);

        if (sessionStorage.getItem('is_browser_reload') === 'true') {
            sessionStorage.removeItem('is_browser_reload');
            if (searchParams.toString()) setSearchParams({}, { replace: true });
        }
        setIsReady(true);

        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, []);

    // URL 에서 현재 조건 추출
    const tab: TabKey = searchParams.get('tab') === 'done' ? 'done' : 'pending';
    const currentPage = Number(searchParams.get('page') || '0');
    const qDeliCode = searchParams.get('deliCode') || '';
    const qOrderCode = searchParams.get('orderCode') || '';
    const qBpCode = searchParams.get('bpCode') || '';
    const qType = searchParams.get('deliveryType') || '';
    const qFrom = searchParams.get('deliveryDateFrom') || '';
    const qTo = searchParams.get('deliveryDateTo') || '';

    // 검색 입력 Ref
    const deliCodeRef = useRef<HTMLInputElement>(null);
    const orderCodeRef = useRef<HTMLInputElement>(null);
    const bpCodeRef = useRef<HTMLSelectElement>(null);
    const typeRef = useRef<HTMLSelectElement>(null);
    const fromRef = useRef<HTMLInputElement>(null);
    const toRef = useRef<HTMLInputElement>(null);

    // 거래처 옵션 (섬유 거래처만)
    useEffect(() => {
        BusinessPartnerApi.getOptions(BP_DIVISION.FIBER)
            .then((res) => setBpOptions(res.data ?? []))
            .catch((error) => console.error('거래처 옵션 조회 실패:', error));
    }, []);

    // ── 조회 ──────────────────────────────────────────────────────────────────
    const fetchPending = useCallback(async () => {
        if (!isReady) return;
        setIsPendingLoading(true);
        try {
            const res = await FiberDeliveryApi.getPending();
            setPendingList(res?.data ?? []);
        } catch (error) {
            console.error('납품 대기 목록 조회 실패:', error);
            window.alert('납품 대기 목록을 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsPendingLoading(false);
        }
    }, [isReady, refreshKey]);

    const fetchDone = useCallback(async () => {
        if (!isReady || tab !== 'done') return;
        setIsDoneLoading(true);
        try {
            const params: FiberDeliveryListParams = { page: currentPage, size: PAGE_SIZE };
            if (qDeliCode) params.deliCode = qDeliCode;
            if (qOrderCode) params.orderCode = qOrderCode;
            if (qBpCode) params.bpCode = qBpCode;
            if (qType) params.deliveryType = qType;
            if (qFrom) params.deliveryDateFrom = qFrom;
            if (qTo) params.deliveryDateTo = qTo;
            params.sort = sortParams.length > 0 ? sortParams : DEFAULT_SORT;

            const res = await FiberDeliveryApi.getList(params);
            if (res?.data) {
                setDeliveryList(res.data.content || []);
                setTotalElements(res.data.totalElements || 0);
                setTotalPages(res.data.totalPages || 0);
            }
        } catch (error) {
            console.error('납품 목록 조회 실패:', error);
            window.alert('납품 목록을 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsDoneLoading(false);
        }
    }, [isReady, tab, currentPage, qDeliCode, qOrderCode, qBpCode, qType, qFrom, qTo, sortParams, refreshKey]);

    // 탭 배지용: 검색조건과 상관없이 전체 납품완료 건수 (탭과 무관하게 항상 조회)
    const fetchDoneCount = useCallback(async () => {
        if (!isReady) return;
        try {
            const res = await FiberDeliveryApi.getList({ page: 0, size: 1 });
            setDoneCount(res?.data?.totalElements ?? 0);
        } catch (error) {
            console.error('납품완료 건수 조회 실패:', error);
        }
    }, [isReady, refreshKey]);

    useEffect(() => {
        fetchPending();
    }, [fetchPending]);

    useEffect(() => {
        fetchDoneCount();
    }, [fetchDoneCount]);

    useEffect(() => {
        fetchDone();
    }, [fetchDone]);

    // ── 검색 (납품완료 탭) ────────────────────────────────────────────────────
    // value / startValue / endValue 로 URL 값을 넘기면 SearchBand 가 입력 UI 를 알아서 복원함
    const searchFields: SearchField[] = useMemo(
        () => [
            { type: 'input', label: '납품코드', ref: deliCodeRef, name: 'deliCode', value: qDeliCode, placeholder: 'FDL- 일부 입력' },
            { type: 'input', label: '수주번호', ref: orderCodeRef, name: 'orderCode', value: qOrderCode, placeholder: 'FSO- 일부 입력' },
            {
                type: 'select',
                label: '거래처',
                ref: bpCodeRef,
                name: 'bpCode',
                value: qBpCode,
                options: [
                    { label: '전체', value: '' },
                    ...bpOptions.map((opt) => ({ label: `${opt.bpNm} (${opt.bpCode ?? '-'})`, value: opt.bpCode })),
                ],
            },
            {
                type: 'select',
                label: '등록 방식',
                ref: typeRef,
                name: 'deliveryType',
                value: qType,
                options: [
                    { label: '전체', value: '' },
                    { label: '전량 출고', value: 'NORMAL' },
                    { label: '강제 마감', value: 'FORCED' },
                ],
            },
            {
                type: 'date',
                label: '납품일',
                startRef: fromRef,
                endRef: toRef,
                name: 'deliveryDate',
                startValue: qFrom,
                endValue: qTo,
            },
        ],
        [bpOptions, qDeliCode, qOrderCode, qBpCode, qType, qFrom, qTo],
    );

    const handleSearch = () => {
        const from = fromRef.current?.value || '';
        const to = toRef.current?.value || '';
        if (from && to && from > to) {
            window.alert('납품일 시작이 종료보다 늦습니다.');
            return;
        }

        const next = new URLSearchParams();
        next.set('tab', 'done');
        next.set('page', '0');
        const entries: [string, string][] = [
            ['deliCode', deliCodeRef.current?.value.trim() || ''],
            ['orderCode', orderCodeRef.current?.value.trim() || ''],
            ['bpCode', bpCodeRef.current?.value || ''],
            ['deliveryType', typeRef.current?.value || ''],
            ['deliveryDateFrom', from],
            ['deliveryDateTo', to],
        ];
        entries.forEach(([k, v]) => v && next.set(k, v));
        setSearchParams(next);
    };

    // 입력 UI 는 SearchBand 가 비우므로 URL 만 초기화
    const handleReset = () => {
        setSearchParams({ tab: 'done', page: '0' }, { replace: true });
    };

    const handlePageChange = (newPage: number) => {
        const next = new URLSearchParams(searchParams);
        next.set('page', String(newPage));
        setSearchParams(next);
    };

    const handleTabChange = (key: TabKey) => {
        const next = new URLSearchParams(searchParams);
        next.set('tab', key);
        setSearchParams(next);
    };

    // ── 처리 후 ───────────────────────────────────────────────────────────────
    const handleCompleted = (d: FiberDeliveryResponse) => {
        setCompleteTarget(null);
        window.alert(
            `${d.orderCode} ${d.deliveryType === 'FORCED' ? '강제 마감' : '납품완료'} 처리했습니다. (${d.deliCode})`,
        );
        // 새 납품이 맨 위에 보이도록 조건 없이 납품완료 탭으로 이동
        setSearchParams({ tab: 'done', page: '0' });
        setRefreshKey((k) => k + 1);
    };

    const handleDetailChanged = (kind: 'updated' | 'cancelled') => {
        setDetailDeliCode(null);
        if (kind === 'cancelled') handleTabChange('pending');
        setRefreshKey((k) => k + 1);
    };

    // ── 컬럼 ──────────────────────────────────────────────────────────────────
    const pendingColumns: ColumnDef<FiberDeliveryPendingResponse>[] = useMemo(
        () => [
            {
                accessorKey: 'orderCode',
                header: '수주번호',
                cell: ({ row }) => <span className="fdCode">{row.original.orderCode}</span>,
            },
            {
                accessorKey: 'bpNm',
                header: '거래처',
                cell: ({ row }) => (
                    <div className="fdStackCell">
                        <span>{row.original.bpNm}</span>
                        {row.original.bpManagerNm && <span className="fdSub">담당 {row.original.bpManagerNm}</span>}
                    </div>
                ),
            },
            {
                accessorKey: 'workStatus',
                header: '작업지시',
                cell: ({ row }) => (
                    <div className="fdStackCell">
                        <CodeBadge map={WORK_STATUS_LABEL} code={row.original.workStatus} />
                        {row.original.workId && <span className="fdSub">{row.original.workId}</span>}
                    </div>
                ),
            },
            {
                id: 'qty',
                header: '생산 · 출고 · 미출고 (kg)',
                cell: ({ row }) => {
                    const p = row.original;
                    const pct = p.producedQty ? Math.min((p.shippedQty / p.producedQty) * 100, 100) : 0;
                    return (
                        <div className="fdQtyStack">
                            <div
                                className="fdMiniBar"
                                role="img"
                                aria-label={`생산 ${formatKg(p.producedQty)} 중 출고 ${formatKg(p.shippedQty)}`}
                            >
                                <span style={{ width: `${pct}%` }} />
                            </div>
                            <div className="fdQtyLegend">
                                <span>생산 <b>{formatKg(p.producedQty)}</b></span>
                                <span>출고 <b>{formatKg(p.shippedQty)}</b></span>
                                <span className={p.unshippedPackageCount > 0 ? 'isLeft' : ''}>
                                    미출고 <b>{formatKg(p.unshippedQty)}</b> ({p.unshippedPackageCount}포)
                                </span>
                            </div>
                        </div>
                    );
                },
            },
            {
                accessorKey: 'openShipId',
                header: '진행 중 출고지시서',
                cell: ({ row }) =>
                    row.original.openShipId ? (
                        <span className="fdCode">{row.original.openShipId}</span>
                    ) : (
                        <span className="fdDash">없음</span>
                    ),
            },
            {
                accessorKey: 'lastShippedAt',
                header: '마지막 출고',
                cell: ({ row }) => (
                    <div className="fdStackCell">
                        <span className="fdNum">{formatDateTime(row.original.lastShippedAt)}</span>
                        {row.original.lastShipDest && <span className="fdSub">{row.original.lastShipDest}</span>}
                    </div>
                ),
            },
            {
                id: 'actions',
                header: '처리',
                meta: { width: '200px' },
                cell: ({ row }) => {
                    const p = row.original;
                    if (!p.completable) {
                        return (
                            <div className="fdActCell">
                                <button type="button" className="miniButton primary compact" disabled>
                                    납품완료
                                </button>
                                {p.blockReason && <p className="fdBlockReason">{p.blockReason}</p>}
                            </div>
                        );
                    }
                    return (
                        <div className="fdActCell">
                            <button
                                type="button"
                                className={p.forced ? 'miniButton fdWarnMini' : 'miniButton primary compact'}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setCompleteTarget(p);
                                }}
                            >
                                {p.forced ? '강제 마감' : '납품완료'}
                            </button>
                        </div>
                    );
                },
            },
        ],
        [],
    );

    const doneColumns: ColumnDef<FiberDeliveryResponse>[] = useMemo(
        () => [
            {
                accessorKey: 'deliCode',
                header: '납품코드',
                cell: ({ row }) => <span className="fdCode">{row.original.deliCode}</span>,
            },
            {
                accessorKey: 'orderCode',
                header: '수주번호',
                cell: ({ row }) => <span className="fdCode">{row.original.orderCode}</span>,
            },
            {
                accessorKey: 'bpNm',
                header: '거래처',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="fdStackCell">
                        <span>{row.original.bpNm}</span>
                        {row.original.bpManagerNm && <span className="fdSub">담당 {row.original.bpManagerNm}</span>}
                    </div>
                ),
            },
            {
                id: 'products',
                header: '납품품목',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="fdProdCell">
                        {row.original.products.map((p) => (
                            <span key={p.itemCode}>
                                {p.itemNm}
                                <em>{formatKg(p.qty)}</em>
                            </span>
                        ))}
                    </div>
                ),
            },
            {
                accessorKey: 'deliveryQty',
                header: '납품량',
                cell: ({ row }) => (
                    <div className="fdQtyUnit">
                        <span className="fdQtyUnit__value">{formatKg(row.original.deliveryQty)}</span>
                        <span className="fdQtyUnit__label">kg</span>
                    </div>
                ),
            },
            {
                accessorKey: 'unshippedQty',
                header: '미출고',
                cell: ({ row }) =>
                    row.original.unshippedQty > 0 ? (
                        <div className="fdQtyUnit">
                            <span className="fdQtyUnit__value valueText warn">{formatKg(row.original.unshippedQty)}</span>
                            <span className="fdQtyUnit__label">kg</span>
                        </div>
                    ) : (
                        <span className="fdDash">–</span>
                    ),
            },
            {
                accessorKey: 'deliveryPlace',
                header: '납품장소',
                cell: ({ row }) => row.original.deliveryPlace || <span className="fdDash">–</span>,
            },
            { accessorKey: 'deliveryDate', header: '납품일' },
            {
                accessorKey: 'deliveryType',
                header: '방식',
                cell: ({ row }) => <CodeBadge map={DELIVERY_TYPE_LABEL} code={row.original.deliveryType} />,
            },
            {
                accessorKey: 'completedByNm',
                header: '처리자',
                enableSorting: false,
                cell: ({ row }) => row.original.completedByNm || '-',
            },
        ],
        [],
    );

    return (
        <section className="screenStack fdScope">
            <div className="toggleGroup" role="tablist" aria-label="보기 전환">
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'pending'}
                    className={`toggleButton${tab === 'pending' ? ' isActive' : ''}`}
                    onClick={() => handleTabChange('pending')}
                >
                    납품 대기 <span className="toggleCount">{pendingList.length}</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'done'}
                    className={`toggleButton${tab === 'done' ? ' isActive' : ''}`}
                    onClick={() => handleTabChange('done')}
                >
                    납품완료 <span className="toggleCount">{doneCount}</span>
                </button>
            </div>

            {tab === 'pending' ? (
                <Panel title="납품 대기 수주">
                    <p className="fdPanelDesc fdPanelDesc--top">
                        출고가 한 번 이상 끝났고 아직 납품완료가 아닌 수주입니다. 미출고 포장이 0개면 <b>납품완료</b>, 남아 있으면{' '}
                        <b>강제 마감</b>(사유 필수)으로 처리됩니다. 출고가 끝나지 않은 지시서가 있으면 처리할 수 없습니다.
                    </p>
                    <div className="relative min-h-[300px]">
                        {isPendingLoading ? (
                            <div className="absolute inset-0 flex items-center justify-center">
                                <Spinner />
                            </div>
                        ) : (
                            <CusTable
                                data={pendingList}
                                columns={pendingColumns}
                                noDataMessage="납품 대기 중인 수주가 없습니다."
                            />
                        )}
                    </div>
                </Panel>
            ) : (
                <>
                    <SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />

                    <Panel title="납품 목록">
                        <p className="fdPanelDesc fdPanelDesc--top">
                            납품량 · 미출고량은 납품완료 시점 값으로 고정됩니다. 행을 누르면 상세 · 수정 · 취소할 수 있습니다.
                        </p>
                        <div className="relative min-h-[300px]">
                            {isDoneLoading ? (
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <Spinner />
                                </div>
                            ) : (
                                <>
                                    <CusTable
                                        data={deliveryList}
                                        columns={doneColumns}
                                        sorting={sorting}
                                        onSortingChange={handleSortingChange}
                                        onRowClick={(row: FiberDeliveryResponse) => setDetailDeliCode(row.deliCode)}
                                        noDataMessage="조건에 맞는 납품이 없습니다."
                                    />
                                    <CusPagination
                                        page={currentPage}
                                        totalPages={totalPages}
                                        totalCount={totalElements}
                                        onPageChange={handlePageChange}
                                    />
                                </>
                            )}
                        </div>
                    </Panel>
                </>
            )}

            {completeTarget && (
                <FiberDeliveryCompleteModal
                    target={completeTarget}
                    onClose={() => setCompleteTarget(null)}
                    onCompleted={handleCompleted}
                />
            )}

            {detailDeliCode && (
                <FiberDeliveryDetailModal
                    deliCode={detailDeliCode}
                    onClose={() => setDetailDeliCode(null)}
                    onChanged={handleDetailChanged}
                />
            )}
        </section>
    );
}
