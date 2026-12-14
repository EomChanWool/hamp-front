import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { Panel } from '@components/card/Panel';
import { SearchBand, type SearchField } from '@components/search/SearchBand';
import { CusTable } from '@components/table/CusTable';
import { CusPagination } from '@components/table/CusPagination';
import Spinner from '@/components/common/Spinner';
import { useTableSorting } from '@/hooks/useTableSorting';
import {
    DeliveryApi,
    type DeliveryListParams,
    type DeliveryResponse,
    type DeliverySalesOrderResponse,
    type DeliveryStatus,
} from '@/api/sales/Delivery';
import { SeedDeliveryRegisterModal } from './SeedDeliveryRegisterModal';
import { SeedDeliveryDetailModal } from './SeedDeliveryDetailModal';
import { SeedDeliveryCancelModal } from './SeedDeliveryCancelModal';
import { CodeBadge, DELIVERY_STATUS_LABEL, formatQty, formatShortDateTime } from './seedDeliveryShared';
import './SeedDelivery.css';
import '@/App.css';

type TabKey = 'list' | 'unregistered';
type StatusKey = '' | DeliveryStatus;
type StatusCounts = Record<'ALL' | DeliveryStatus, number>;

const PAGE_SIZE = 10;
const DEFAULT_SORT = ['deliveryDate,desc', 'deliCode,desc'];
const STATUS_TABS: { key: StatusKey; label: string; countKey: keyof StatusCounts }[] = [
    { key: '', label: '전체', countKey: 'ALL' },
    { key: 'CONFIRMED', label: '완료', countKey: 'CONFIRMED' },
    { key: 'CANCELLED', label: '취소', countKey: 'CANCELLED' },
];
const EMPTY_COUNTS: StatusCounts = { ALL: 0, CONFIRMED: 0, CANCELLED: 0 };

/**
 * 식품(씨드) 납품관리
 * - 수주 1건당 활성(취소 아닌) 납품 1건
 * - 승인 개념 없이 담당자가 수동 등록 → 즉시 완료 (재고 차감 + 수주 마감)
 * - 흐름: 출고 완료(DONE) → 미등록 수주 노출 → 납품 등록 → 납품 목록 / 상세 → 필요 시 취소
 */
export function SeedDeliveryManagePage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const [isReady, setIsReady] = useState(false);

    // 미등록 수주
    const [unregList, setUnregList] = useState<DeliverySalesOrderResponse[]>([]);
    const [isUnregLoading, setIsUnregLoading] = useState(false);

    // 납품 목록
    const [deliveryList, setDeliveryList] = useState<DeliveryResponse[]>([]);
    const [totalElements, setTotalElements] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [isListLoading, setIsListLoading] = useState(false);

    // 탭 / 상태 필터 배지용 건수 (검색조건 무관)
    const [statusCounts, setStatusCounts] = useState<StatusCounts>(EMPTY_COUNTS);

    // 모달
    const [registerOrderCode, setRegisterOrderCode] = useState<string | null>(null);
    const [detailDeliCode, setDetailDeliCode] = useState<string | null>(null);
    const [cancelTarget, setCancelTarget] = useState<DeliveryResponse | null>(null);

    // 처리 후 같은 조건으로 다시 불러오기 위한 키
    const [refreshKey, setRefreshKey] = useState(0);
    const refresh = () => setRefreshKey((k) => k + 1);

    const { sorting, sortParams, handleSortingChange } = useTableSorting();

    // 새로고침 감지 → 검색조건 초기화 (InpiDeliveryManagePage 와 동일)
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
    const tab: TabKey = searchParams.get('tab') === 'unregistered' ? 'unregistered' : 'list';
    const currentPage = Number(searchParams.get('page') || '0');
    const qStatus = (searchParams.get('status') || '') as StatusKey;
    const qDeliCode = searchParams.get('deliCode') || '';
    const qOrderCode = searchParams.get('orderCode') || '';
    const qFrom = searchParams.get('deliveryDateFrom') || '';
    const qTo = searchParams.get('deliveryDateTo') || '';

    // 검색 입력 Ref
    const deliCodeRef = useRef<HTMLInputElement>(null);
    const orderCodeRef = useRef<HTMLInputElement>(null);
    const fromRef = useRef<HTMLInputElement>(null);
    const toRef = useRef<HTMLInputElement>(null);

    // ── 조회 ──────────────────────────────────────────────────────────────────
    const fetchUnregistered = useCallback(async () => {
        if (!isReady) return;
        setIsUnregLoading(true);
        try {
            const res = await DeliveryApi.getUnregisteredSalesOrders();
            setUnregList(res?.data ?? []);
        } catch (error) {
            console.error('미등록 수주 목록 조회 실패:', error);
            window.alert('미등록 수주 목록을 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsUnregLoading(false);
        }
    }, [isReady, refreshKey]);

    const fetchList = useCallback(async () => {
        if (!isReady || tab !== 'list') return;
        setIsListLoading(true);
        try {
            const params: DeliveryListParams = { page: currentPage, size: PAGE_SIZE };
            if (qStatus) params.status = qStatus;
            if (qDeliCode) params.deliCode = qDeliCode;
            if (qOrderCode) params.orderCode = qOrderCode;
            if (qFrom) params.deliveryDateFrom = qFrom;
            if (qTo) params.deliveryDateTo = qTo;
            params.sort = sortParams.length > 0 ? sortParams : DEFAULT_SORT;

            const res = await DeliveryApi.getList(params);
            if (res?.data) {
                setDeliveryList(res.data.content || []);
                setTotalElements(res.data.totalElements || 0);
                setTotalPages(res.data.totalPages || 0);
            }
        } catch (error) {
            console.error('납품 목록 조회 실패:', error);
            window.alert('납품 목록을 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsListLoading(false);
        }
    }, [isReady, tab, currentPage, qStatus, qDeliCode, qOrderCode, qFrom, qTo, sortParams, refreshKey]);

    // 탭 / 상태 필터 배지용: 검색조건과 상관없이 상태별 전체 건수
    const fetchCounts = useCallback(async () => {
        if (!isReady) return;
        try {
            const results = await Promise.all(
                STATUS_TABS.map((t) => DeliveryApi.getList({ page: 0, size: 1, ...(t.key ? { status: t.key } : {}) })),
            );
            const next = { ...EMPTY_COUNTS };
            STATUS_TABS.forEach((t, i) => {
                next[t.countKey] = results[i]?.data?.totalElements ?? 0;
            });
            setStatusCounts(next);
        } catch (error) {
            console.error('납품 건수 조회 실패:', error);
        }
    }, [isReady, refreshKey]);

    useEffect(() => {
        fetchUnregistered();
    }, [fetchUnregistered]);

    useEffect(() => {
        fetchCounts();
    }, [fetchCounts]);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    // ── 검색 (납품 목록 탭) ───────────────────────────────────────────────────
    // 거래처 검색은 API 에 bpCode 조건이 생기면 추가
    const searchFields: SearchField[] = useMemo(
        () => [
            {
                type: 'date',
                label: '납품일',
                startRef: fromRef,
                endRef: toRef,
                name: 'deliveryDate',
                startValue: qFrom,
                endValue: qTo,
            },
            { type: 'input', label: '납품코드', ref: deliCodeRef, name: 'deliCode', value: qDeliCode },
            { type: 'input', label: '수주번호', ref: orderCodeRef, name: 'orderCode', value: qOrderCode },
        ],
        [qDeliCode, qOrderCode, qFrom, qTo],
    );

    const handleSearch = () => {
        const from = fromRef.current?.value || '';
        const to = toRef.current?.value || '';
        if (from && to && from > to) {
            window.alert('납품일 시작이 종료보다 늦습니다.');
            return;
        }

        const next = new URLSearchParams();
        next.set('tab', 'list');
        next.set('page', '0');
        const entries: [string, string][] = [
            ['status', qStatus], // 상태 필터는 검색과 따로 유지
            ['deliCode', deliCodeRef.current?.value.trim() || ''],
            ['orderCode', orderCodeRef.current?.value.trim() || ''],
            ['deliveryDateFrom', from],
            ['deliveryDateTo', to],
        ];
        entries.forEach(([k, v]) => v && next.set(k, v));
        setSearchParams(next);
    };

    // 입력 UI 는 SearchBand 가 비우므로 URL 만 초기화 (상태 필터는 유지)
    const handleReset = () => {
        const next: Record<string, string> = { tab: 'list', page: '0' };
        if (qStatus) next.status = qStatus;
        setSearchParams(next, { replace: true });
    };

    const handleStatusChange = (status: StatusKey) => {
        const next = new URLSearchParams(searchParams);
        next.set('tab', 'list');
        next.set('page', '0');
        if (status) next.set('status', status);
        else next.delete('status');
        setSearchParams(next);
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

    // ── 처리 ──────────────────────────────────────────────────────────────────
    /** 등록 후: 조건 없이 납품 목록으로 가서 새 납품이 맨 위에 보이게 */
    const handleRegistered = (d: DeliveryResponse) => {
        setRegisterOrderCode(null);
        window.alert(`${d.deliCode} 등록 완료 — 재고 차감 및 수주 ${d.orderCode} 마감 처리되었습니다.`);
        setSearchParams({ tab: 'list', page: '0' });
        refresh();
    };

    /** 취소 후: 상세가 열려 있었으면 같이 닫음 */
    const handleCancelled = (d: DeliveryResponse) => {
        setCancelTarget(null);
        setDetailDeliCode(null);
        window.alert(`${d.deliCode} 취소했습니다. 재고가 복구되고 수주 ${d.orderCode}는 미등록 수주로 돌아갑니다.`);
        refresh();
    };

    // ── 컬럼 ──────────────────────────────────────────────────────────────────
    const listColumns: ColumnDef<DeliveryResponse>[] = useMemo(
        () => [
            {
                accessorKey: 'deliCode',
                header: '납품코드',
                cell: ({ row }) => <span className="sdCode">{row.original.deliCode}</span>,
            },
            {
                accessorKey: 'orderCode',
                header: '수주번호 · 거래처',
                cell: ({ row }) => (
                    <div className="sdStackCell">
                        <span>{row.original.orderCode}</span>
                        <span className="sdSub">{row.original.bpNm || '-'}</span>
                    </div>
                ),
            },
            {
                accessorKey: 'deliveryDate',
                header: '납품일',
                cell: ({ row }) => <span className="sdNum">{row.original.deliveryDate}</span>,
            },
            {
                accessorKey: 'deliveryQty',
                header: '납품량',
                cell: ({ row }) => <span className="sdNum">{formatQty(row.original.deliveryQty)}</span>,
            },
            {
                id: 'people',
                header: '등록 · 확인',
                enableSorting: false,
                cell: ({ row }) => {
                    const d = row.original;
                    return (
                        <div className="sdStackCell">
                            <span>{d.confirmedByNm || d.registeredByNm || '-'}</span>
                            <span className="sdSub">{formatShortDateTime(d.confirmedAt ?? d.createdAt)}</span>
                        </div>
                    );
                },
            },
            {
                accessorKey: 'status',
                header: '상태',
                enableSorting: false,
                cell: ({ row }) => {
                    const d = row.original;
                    const cancelLine =
                        d.status === 'CANCELLED'
                            ? `${d.cancelReason ? `사유: ${d.cancelReason}` : '사유 없음'} · ${formatShortDateTime(d.cancelledAt)}`
                            : null;
                    return (
                        <div className="sdStackCell">
                            <CodeBadge map={DELIVERY_STATUS_LABEL} code={d.status} />
                            {cancelLine && (
                                <span className="sdCancelLine" title={cancelLine}>
                                    {cancelLine}
                                </span>
                            )}
                        </div>
                    );
                },
            },
            {
                accessorKey: 'note',
                header: '비고',
                enableSorting: false,
                cell: ({ row }) =>
                    row.original.note ? (
                        <span className="sdNoteCell" title={row.original.note}>
                            {row.original.note}
                        </span>
                    ) : (
                        <span className="sdDash">-</span>
                    ),
            },
            {
                id: 'actions',
                header: '처리',
                enableSorting: false,
                meta: { width: '110px' },
                cell: ({ row }) => {
                    const d = row.original;
                    if (d.status !== 'CONFIRMED') return <span className="sdDash">–</span>;
                    return (
                        <button
                            type="button"
                            className="miniButton danger"
                            onClick={(e) => {
                                e.stopPropagation();
                                setCancelTarget(d);
                            }}
                        >
                            취소
                        </button>
                    );
                },
            },
        ],
        [],
    );

    const unregColumns: ColumnDef<DeliverySalesOrderResponse>[] = useMemo(
        () => [
            {
                accessorKey: 'orderCode',
                header: '수주번호',
                cell: ({ row }) => <span className="sdCode">{row.original.orderCode}</span>,
            },
            {
                accessorKey: 'bpNm',
                header: '거래처',
            },
            {
                accessorKey: 'dueDate',
                header: '납기일',
                cell: ({ row }) => <span className="sdNum">{row.original.dueDate || '-'}</span>,
            },
            {
                accessorKey: 'totalDoneQty',
                header: '출고 합계',
                cell: ({ row }) => <span className="sdNum">{formatQty(row.original.totalDoneQty)}</span>,
            },
            {
                id: 'itemCount',
                header: '품목 수',
                cell: ({ row }) => <span className="sdNum">{row.original.items?.length ?? 0}</span>,
            },
            {
                id: 'actions',
                header: '처리',
                meta: { width: '120px' },
                cell: ({ row }) => (
                    <button
                        type="button"
                        className="miniButton primary compact"
                        disabled={!!row.original.activeDeliCode}
                        title={row.original.activeDeliCode ? `이미 등록된 납품 ${row.original.activeDeliCode}` : undefined}
                        onClick={(e) => {
                            e.stopPropagation();
                            setRegisterOrderCode(row.original.orderCode);
                        }}
                    >
                        납품 등록
                    </button>
                ),
            },
        ],
        [],
    );

    return (
        <section className="screenStack sdScope">
            <div className="toggleGroup" role="tablist" aria-label="보기 전환">
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'list'}
                    className={`toggleButton${tab === 'list' ? ' isActive' : ''}`}
                    onClick={() => handleTabChange('list')}
                >
                    납품 목록 <span className="toggleCount">{statusCounts.ALL}</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'unregistered'}
                    className={`toggleButton${tab === 'unregistered' ? ' isActive' : ''}`}
                    onClick={() => handleTabChange('unregistered')}
                >
                    미등록 수주 <span className="toggleCount">{unregList.length}</span>
                </button>
            </div>

            {tab === 'list' ? (
                <Panel
                    title="납품 목록"
                    toolbar={<SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />}
                >
                    <div className="sdPanelHead sdPanelHead--top">
                        <span className="sdPanelDesc">
                            총 {totalElements.toLocaleString('ko-KR')}건 · 수주 1건당 완료(취소 아닌) 납품은 최대 1건입니다.
                        </span>
                        <div className="toggleGroup" role="group" aria-label="상태 필터">
                            {STATUS_TABS.map((t) => (
                                <button
                                    key={t.key || 'ALL'}
                                    type="button"
                                    className={`toggleButton${qStatus === t.key ? ' isActive' : ''}`}
                                    aria-pressed={qStatus === t.key}
                                    onClick={() => handleStatusChange(t.key)}
                                >
                                    {t.label}
                                    <b>{statusCounts[t.countKey]}</b>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* 로딩 중에도 표를 유지하고 위에 스피너만 덮어 높이가 접히지 않게 */}
                    <div className={`sdTableArea${isListLoading ? ' isLoading' : ''}`} aria-busy={isListLoading}>
                        <CusTable
                            data={deliveryList}
                            columns={listColumns}
                            sorting={sorting}
                            onSortingChange={handleSortingChange}
                            onRowClick={(row: DeliveryResponse) => setDetailDeliCode(row.deliCode)}
                            noDataMessage="조건에 맞는 납품이 없습니다."
                        />
                        <CusPagination
                            page={currentPage}
                            totalPages={totalPages}
                            totalCount={totalElements}
                            onPageChange={handlePageChange}
                        />
                        {isListLoading && (
                            <div className="sdTableArea__spinner">
                                <Spinner />
                            </div>
                        )}
                    </div>
                </Panel>
            ) : (
                <Panel title="미등록 수주">
                    <div className="sdPanelHead sdPanelHead--top">
                        <span className="sdPanelDesc">
                            관리자 승인된 출고 합계가 있고, 아직 납품을 등록하지 않은 수주 <b>{unregList.length}</b>건
                        </span>
                    </div>

                    <div className={`sdTableArea${isUnregLoading ? ' isLoading' : ''}`} aria-busy={isUnregLoading}>
                        <CusTable
                            data={unregList}
                            columns={unregColumns}
                            noDataMessage="납품 등록을 기다리는 수주가 없습니다."
                        />
                        {isUnregLoading && (
                            <div className="sdTableArea__spinner">
                                <Spinner />
                            </div>
                        )}
                    </div>
                </Panel>
            )}

            {registerOrderCode && (
                <SeedDeliveryRegisterModal
                    orderCode={registerOrderCode}
                    onClose={() => setRegisterOrderCode(null)}
                    onRegistered={handleRegistered}
                />
            )}

            {detailDeliCode && (
                <SeedDeliveryDetailModal
                    deliCode={detailDeliCode}
                    isBlocked={!!cancelTarget}
                    onClose={() => setDetailDeliCode(null)}
                    onCancel={(d) => setCancelTarget(d)}
                />
            )}

            {cancelTarget && (
                <SeedDeliveryCancelModal
                    delivery={cancelTarget}
                    onClose={() => setCancelTarget(null)}
                    onCancelled={handleCancelled}
                />
            )}
        </section>
    );
}
