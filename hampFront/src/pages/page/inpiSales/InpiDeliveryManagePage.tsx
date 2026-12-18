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
    type FiberDeliveryStatus,
} from '@/api/sales/FiberDelivery';
import { FiberDeliveryRegisterModal } from './FiberDeliveryRegisterModal';
import { FiberDeliveryDetailModal, type FiberDeliveryAction } from './FiberDeliveryDetailModal';
import { FiberDeliveryRejectModal } from './FiberDeliveryRejectModal';
import { FiberDeliveryCancelModal } from './FiberDeliveryCancelModal';
import {
    CodeBadge,
    DELIVERY_STATUS_LABEL,
    DELIVERY_TYPE_LABEL,
    FdConfirmDialog,
    WORK_STATUS_LABEL,
    formatDateTime,
    formatKg,
    formatShortDateTime,
} from './fiberDeliveryShared';
import './FiberDelivery.css';
import '@/App.css';

type TabKey = 'list' | 'pending';
type StatusKey = '' | FiberDeliveryStatus;
type StatusCounts = Record<'ALL' | FiberDeliveryStatus, number>;
type PendingDialog = { kind: 'confirm' | 'unconfirm'; delivery: FiberDeliveryResponse };

const PAGE_SIZE = 10;
const DEFAULT_SORT = ['deliveryDate,desc', 'deliCode,desc'];
const STATUS_TABS: { key: StatusKey; label: string; countKey: keyof StatusCounts }[] = [
    { key: '', label: '전체', countKey: 'ALL' },
    { key: 'UNCONFIRMED', label: '미확인', countKey: 'UNCONFIRMED' },
    { key: 'REJECTED', label: '반려', countKey: 'REJECTED' },
    { key: 'CONFIRMED', label: '완료', countKey: 'CONFIRMED' },
    { key: 'CANCELLED', label: '취소', countKey: 'CANCELLED' },
];
const EMPTY_COUNTS: StatusCounts = { ALL: 0, UNCONFIRMED: 0, REJECTED: 0, CONFIRMED: 0, CANCELLED: 0 };

export function InpiDeliveryManagePage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const [isReady, setIsReady] = useState(false);

    // 미등록 수주
    const [pendingList, setPendingList] = useState<FiberDeliveryPendingResponse[]>([]);
    const [isPendingLoading, setIsPendingLoading] = useState(false);

    // 납품 목록
    const [deliveryList, setDeliveryList] = useState<FiberDeliveryResponse[]>([]);
    const [totalElements, setTotalElements] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [isListLoading, setIsListLoading] = useState(false);

    // 탭 / 상태 필터 배지용 건수 (검색조건 무관)
    const [statusCounts, setStatusCounts] = useState<StatusCounts>(EMPTY_COUNTS);

    const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);

    // 모달
    const [registerTarget, setRegisterTarget] = useState<FiberDeliveryPendingResponse | null>(null);
    const [detailDeliCode, setDetailDeliCode] = useState<string | null>(null);
    const [rejectTarget, setRejectTarget] = useState<FiberDeliveryResponse | null>(null);
    const [cancelTarget, setCancelTarget] = useState<FiberDeliveryResponse | null>(null);
    const [dialog, setDialog] = useState<PendingDialog | null>(null);

    // 처리 후 같은 조건으로 다시 불러오기 위한 키
    const [refreshKey, setRefreshKey] = useState(0);
    const refresh = () => setRefreshKey((k) => k + 1);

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
    const tab: TabKey = searchParams.get('tab') === 'pending' ? 'pending' : 'list';
    const currentPage = Number(searchParams.get('page') || '0');
    const qStatus = (searchParams.get('status') || '') as StatusKey;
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
            console.error('미등록 수주 목록 조회 실패:', error);
            window.alert('미등록 수주 목록을 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsPendingLoading(false);
        }
    }, [isReady, refreshKey]);

    const fetchList = useCallback(async () => {
        if (!isReady || tab !== 'list') return;
        setIsListLoading(true);
        try {
            const params: FiberDeliveryListParams = { page: currentPage, size: PAGE_SIZE };
            if (qStatus) params.status = qStatus;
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
            setIsListLoading(false);
        }
    }, [isReady, tab, currentPage, qStatus, qDeliCode, qOrderCode, qBpCode, qType, qFrom, qTo, sortParams, refreshKey]);

    // 탭 / 상태 필터 배지용: 검색조건과 상관없이 상태별 전체 건수
    const fetchCounts = useCallback(async () => {
        if (!isReady) return;
        try {
            const keys = STATUS_TABS.map((t) => t.key);
            const results = await Promise.all(
                keys.map((status) => FiberDeliveryApi.getList({ page: 0, size: 1, ...(status ? { status } : {}) })),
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
        fetchPending();
    }, [fetchPending]);

    useEffect(() => {
        fetchCounts();
    }, [fetchCounts]);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    // 미등록 탭 요약 (처리 가능 / 불가)
    const pendingReadyCount = useMemo(() => pendingList.filter((p) => p.completable).length, [pendingList]);
    const pendingBlockedCount = pendingList.length - pendingReadyCount;

    // ── 검색 (납품 목록 탭) ───────────────────────────────────────────────────
    // value / startValue / endValue 로 URL 값을 넘기면 SearchBand 가 입력 UI 를 알아서 복원함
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
        next.set('tab', 'list');
        next.set('page', '0');
        const entries: [string, string][] = [
            ['status', qStatus], // 상태 필터는 검색과 따로 유지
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
    /** 등록 후: 조건 없이 납품 목록으로 가서 새 납품(미확인)이 맨 위에 보이게 */
    const handleRegistered = (d: FiberDeliveryResponse) => {
        setRegisterTarget(null);
        window.alert(
            `${d.orderCode} ${d.deliveryType === 'FORCED' ? '강제 마감' : '납품'} 등록했습니다. (${d.deliCode} · 미확인)\n납품 목록에서 확인해야 수주가 완료됩니다.`,
        );
        setSearchParams({ tab: 'list', page: '0' });
        refresh();
    };

    /** 확인 · 반려 · 확인 취소 · 취소가 끝난 뒤 공통 */
    const afterAction = (message: string) => {
        setDialog(null);
        setRejectTarget(null);
        setCancelTarget(null);
        setDetailDeliCode(null);
        window.alert(message);
        refresh();
    };

    /** 목록 행 버튼 / 상세 모달 버튼에서 공통으로 호출 */
    const openAction = (action: FiberDeliveryAction, delivery: FiberDeliveryResponse) => {
        if (action === 'reject') setRejectTarget(delivery);
        else if (action === 'cancel') setCancelTarget(delivery);
        else setDialog({ kind: action, delivery });
    };

    const dialogProps = (() => {
        if (!dialog) return null;
        const d = dialog.delivery;
        switch (dialog.kind) {
            case 'confirm':
                return {
                    title: `${d.deliCode} ${d.status === 'REJECTED' ? '다시 확인' : '확인'}할까요?`,
                    description: `확인하면 납품이 완료되고 수주 ${d.orderCode}도 완료(COMPLETED)로 닫힙니다. 완료된 납품은 수정 · 취소할 수 없습니다(필요하면 확인 취소).`,
                    okLabel: d.status === 'REJECTED' ? '다시 확인' : '확인',
                    okClassName: 'primaryButton',
                    onOk: async () => {
                        await FiberDeliveryApi.confirm(d.deliCode);
                        afterAction(`${d.deliCode} 확인 완료 · 수주 ${d.orderCode} 완료`);
                    },
                };
            case 'unconfirm':
                return {
                    title: `${d.deliCode} 확인을 취소할까요?`,
                    description: `완료 → 미확인으로 되돌리고 수주 ${d.orderCode}는 진행(IN_PROGRESS)으로 다시 열립니다. 그 뒤 수정 · 반려 · 취소할 수 있습니다.`,
                    okLabel: '확인 취소',
                    okClassName: 'btnDanger',
                    onOk: async () => {
                        await FiberDeliveryApi.unconfirm(d.deliCode);
                        afterAction(`${d.deliCode} 확인을 취소했습니다. (미확인)`);
                    },
                };
        }
    })();

    // ── 컬럼 ──────────────────────────────────────────────────────────────────
    // 읽는 순서: 언제 → 무엇(코드·수주) → 누구 → 무슨 품목 → 얼마 → 상태 → 누가 처리 → 처리 버튼
    const listColumns: ColumnDef<FiberDeliveryResponse>[] = useMemo(
        () => [
            {
                accessorKey: 'deliveryDate',
                header: '납품일',
                cell: ({ row }) => <span className="fdNum">{row.original.deliveryDate}</span>,
            },
            {
                accessorKey: 'deliCode',
                header: '납품코드 · 수주번호',
                cell: ({ row }) => (
                    <div className="fdStackCell">
                        <span className="fdCode">{row.original.deliCode}</span>
                        <span className="fdSub">{row.original.orderCode}</span>
                    </div>
                ),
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
                    <div className="fdQtyCell">
                        <div className="fdQtyUnit">
                            <span className="fdQtyUnit__value">{formatKg(row.original.deliveryQty)}</span>
                            <span className="fdQtyUnit__label">kg</span>
                        </div>
                        {row.original.unshippedQty > 0 && (
                            <span className="fdSub fdWarnText">미출고 {formatKg(row.original.unshippedQty)}</span>
                        )}
                    </div>
                ),
            },
            {
                accessorKey: 'status',
                header: '상태',
                enableSorting: false,
                cell: ({ row }) => {
                    const d = row.original;
                    const reason =
                        d.status === 'REJECTED' ? d.rejectReason : d.status === 'CANCELLED' ? d.cancelReason : null;
                    return (
                        <div className="fdStackCell">
                            <div className="fdBadgeRow">
                                <CodeBadge map={DELIVERY_STATUS_LABEL} code={d.status} />
                                {/* 강제 마감만 예외로 표시 (대부분 전량 출고라 별도 컬럼 불필요) */}
                                {d.deliveryType === 'FORCED' && (
                                    <CodeBadge map={DELIVERY_TYPE_LABEL} code={d.deliveryType} />
                                )}
                            </div>
                            {reason && (
                                <span
                                    className={d.status === 'REJECTED' ? 'fdRejectLine' : 'fdCancelLine'}
                                    title={reason}
                                >
                                    {reason}
                                </span>
                            )}
                        </div>
                    );
                },
            },
            {
                id: 'people',
                header: '등록 · 확인',
                enableSorting: false,
                cell: ({ row }) => {
                    const d = row.original;
                    return (
                        <div className="fdStackCell">
                            <span>{d.registeredByNm || '-'}</span>
                            <span className="fdSub">
                                {d.status === 'CANCELLED'
                                    ? `취소 ${d.cancelledByNm || '-'} · ${formatShortDateTime(d.cancelledAt)}`
                                    : d.confirmedByNm
                                      ? `확인 ${d.confirmedByNm} · ${formatShortDateTime(d.confirmedAt)}`
                                      : '확인 전'}
                            </span>
                        </div>
                    );
                },
            },
            {
                id: 'actions',
                header: '처리',
                enableSorting: false,
                meta: { width: '150px' },
                cell: ({ row }) => {
                    const d = row.original;
                    if (d.status === 'CONFIRMED' || d.status === 'CANCELLED') return <span className="fdDash">–</span>;
                    return (
                        <div className="fdRowActs">
                            {d.status === 'UNCONFIRMED' && (
                                <button
                                    type="button"
                                    className="miniButton fdRejectMini"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        openAction('reject', d);
                                    }}
                                >
                                    반려
                                </button>
                            )}
                            <button
                                type="button"
                                className="miniButton primary compact"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    openAction('confirm', d);
                                }}
                            >
                                {d.status === 'REJECTED' ? '다시 확인' : '확인'}
                            </button>
                        </div>
                    );
                },
            },
        ],
        [],
    );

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
                cell: ({ row }) => {
                    const p = row.original;
                    return (
                        <div className="fdStackCell">
                            <CodeBadge map={WORK_STATUS_LABEL} code={p.workStatus} />
                            {p.workId && <span className="fdSub">{p.workId}</span>}
                            {/* 등록 불가 사유는 처리 컬럼이 아니라 여기에 둬서 버튼 위치가 행마다 흔들리지 않게 */}
                            {!p.completable && p.blockReason && <span className="fdBlockReason">{p.blockReason}</span>}
                        </div>
                    );
                },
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
                id: 'shipInfo',
                header: '출고 현황',
                cell: ({ row }) => {
                    const p = row.original;
                    return (
                        <div className="fdStackCell">
                            {p.openShipId ? (
                                <span className="fdCode">{p.openShipId}</span>
                            ) : (
                                <span className="fdDash">진행 중 출고지시서 없음</span>
                            )}
                            <span className="fdSub">
                                {p.lastShippedAt
                                    ? `마지막 출고 ${formatDateTime(p.lastShippedAt)}${p.lastShipDest ? ` · ${p.lastShipDest}` : ''}`
                                    : '출고 이력 없음'}
                            </span>
                        </div>
                    );
                },
            },
            {
                id: 'actions',
                header: '처리',
                meta: { width: '160px' },
                cell: ({ row }) => {
                    const p = row.original;
                    if (!p.completable) {
                        return (
                            <div className="fdActCell">
                                <button type="button" className="miniButton primary compact" disabled>
                                    납품 등록
                                </button>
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
                                    setRegisterTarget(p);
                                }}
                            >
                                {p.forced ? '강제 마감 등록' : '납품 등록'}
                            </button>
                        </div>
                    );
                },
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
                    aria-selected={tab === 'list'}
                    className={`toggleButton${tab === 'list' ? ' isActive' : ''}`}
                    onClick={() => handleTabChange('list')}
                >
                    납품 목록 <span className="toggleCount">{statusCounts.ALL}</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'pending'}
                    className={`toggleButton${tab === 'pending' ? ' isActive' : ''}`}
                    onClick={() => handleTabChange('pending')}
                >
                    미등록 수주 <span className="toggleCount">{pendingList.length}</span>
                </button>
            </div>

            {tab === 'list' ? (
                <>
                    <Panel
                        title="납품 목록"
                        toolbar={<SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />}
                    >
                        <div className="fdPanelHead fdPanelHead--top">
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
                            <span className="fdPanelDesc">
                                총 {totalElements.toLocaleString('ko-KR')}건 · 납품일 최근 순
                            </span>
                            
                        </div>

                        {/* 로딩 중에도 표를 유지하고 위에 스피너만 덮어 높이가 접히지 않게 */}
                        <div className={`fdTableArea${isListLoading ? ' isLoading' : ''}`} aria-busy={isListLoading}>
                            <CusTable
                                data={deliveryList}
                                columns={listColumns}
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
                            {isListLoading && (
                                <div className="fdTableArea__spinner">
                                    <Spinner />
                                </div>
                            )}
                        </div>
                    </Panel>
                </>
            ) : (
                <Panel title="납품 미등록 수주">
                    <div className="fdPanelHead fdPanelHead--top">
                        <span className="fdPanelDesc">
                            납품 등록 가능 <b>{pendingReadyCount}</b>건
                            {pendingBlockedCount > 0 && <> · 등록 불가 {pendingBlockedCount}건</>}
                        </span>
                    </div>

                    <div className={`fdTableArea${isPendingLoading ? ' isLoading' : ''}`} aria-busy={isPendingLoading}>
                        <CusTable
                            data={pendingList}
                            columns={pendingColumns}
                            noDataMessage="납품을 등록할 수주가 없습니다."
                        />
                        {isPendingLoading && (
                            <div className="fdTableArea__spinner">
                                <Spinner />
                            </div>
                        )}
                    </div>
                </Panel>
            )}

            {registerTarget && (
                <FiberDeliveryRegisterModal
                    target={registerTarget}
                    onClose={() => setRegisterTarget(null)}
                    onRegistered={handleRegistered}
                />
            )}

            {detailDeliCode && (
                <FiberDeliveryDetailModal
                    deliCode={detailDeliCode}
                    isBlocked={!!dialog || !!rejectTarget || !!cancelTarget}
                    onClose={() => setDetailDeliCode(null)}
                    onSaved={() => {
                        setDetailDeliCode(null);
                        refresh();
                    }}
                    onAction={openAction}
                />
            )}

            {rejectTarget && (
                <FiberDeliveryRejectModal
                    delivery={rejectTarget}
                    onClose={() => setRejectTarget(null)}
                    onRejected={(d) => afterAction(`${d.deliCode} 반려했습니다.`)}
                />
            )}

            {cancelTarget && (
                <FiberDeliveryCancelModal
                    delivery={cancelTarget}
                    onClose={() => setCancelTarget(null)}
                    onCancelled={(d) =>
                        afterAction(`${d.deliCode} 취소했습니다. 수주 ${d.orderCode}는 미등록 수주로 돌아갑니다.`)
                    }
                />
            )}

            {dialog && dialogProps && (
                <FdConfirmDialog
                    key={`${dialog.kind}-${dialog.delivery.deliCode}`}
                    {...dialogProps}
                    onClose={() => setDialog(null)}
                />
            )}
        </section>
    );
}