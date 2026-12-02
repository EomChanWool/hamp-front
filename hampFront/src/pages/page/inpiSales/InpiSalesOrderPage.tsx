import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Panel } from "@components/card/Panel";
import {
    SearchBand,
    type SearchField,
} from "@components/search/SearchBand";
import { CusTable } from "@components/table/CusTable";
import { CusPagination } from "@components/table/CusPagination";
import { useTableSorting } from "@/hooks/useTableSorting";
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from "@/api/sales/BusinessPartner";
import { ItemApi, type ItemOptionResponse } from "@/api/master/Item";
import {
    FiberSalesOrderApi,
    type FiberSalesOrderLineResponse,
    type FiberSalesOrderResponse,
} from "@/api/sales/FiberSalesOrder";
import { FiberAllocationMiniBar } from "@/components/common/FiberSalesOrderAllocationSection";
import {
    FIBER_QTY_UNIT,
    FIBER_RAW_ITEM_CATEGORY,
    FIBER_STATUS_LABEL,
    FIBER_STATUS_OPTIONS,
    formatKg,
    formatWon,
} from "@/utils/fiberSalesOrderAllocation";
import Spinner from "@/components/common/Spinner";
import "@/pages/page/inpiSales/InpiSales.css";

/**
 * 목록 행 타입
 * - 목록 API 응답에 제품별 배분(lines)이 포함된다.
 * - 응답 타입(FiberSalesOrderResponse)에 lines 가 이미 선언돼 있으면 이 교차 타입은 생략해도 된다.
 */
type FiberOrderRow = FiberSalesOrderResponse & {
    lines?: FiberSalesOrderLineResponse[];
};

const LIST_PATH = "/inpi-sales/sales-order";

/**
 * 완료(마감) 상태 코드
 * - FIBER_STATUS_OPTIONS 의 실제 완료 값과 다르면 이 값만 바꾸면 된다.
 * - 가능하면 utils/fiberSalesOrderAllocation 으로 옮겨서 공용 상수로 쓰는 것을 권장.
 */
const FIBER_STATUS_COMPLETED = "COMPLETED";

/**
 * 마감 처리 요청
 * TODO(API): 백엔드 연결 시 아래 주석을 해제하고 Promise.resolve() 를 지운다.
 *   return FiberSalesOrderApi.close(orderCode);
 */
async function requestCloseOrder(_orderCode: string): Promise<void> {
    return Promise.resolve();
}

/* ── 아이콘 ─────────────────────────────────────────────── */
const LockIcon = () => (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true">
        <rect x="3" y="7" width="10" height="7" rx="1.6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
);

const CheckIcon = ({ size = 12 }: { size?: number }) => (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="none" aria-hidden="true">
        <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

/* ── 마감 확인 모달 ─────────────────────────────────────── */
interface CloseConfirmDialogProps {
    order: FiberOrderRow;
    isSubmitting: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}

function FiberCloseConfirmDialog({ order, isSubmitting, onCancel, onConfirm }: CloseConfirmDialogProps) {
    // ESC 로 닫기 (처리 중에는 무시)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !isSubmitting) onCancel();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isSubmitting, onCancel]);

    return createPortal(
        <div
            className="fsoDialogBackdrop"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget && !isSubmitting) onCancel();
            }}
        >
            <div
                className="fsoDialog"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="fsoCloseTitle"
                aria-describedby="fsoCloseDesc"
            >
                <div className="fsoDialogIcon">
                    <LockIcon />
                </div>

                <h3 id="fsoCloseTitle" className="fsoDialogTitle">수주를 마감할까요?</h3>
                <p id="fsoCloseDesc" className="fsoDialogDesc">
                    마감하면 상태가 <b>완료</b>로 바뀌고 목록에서 더 이상 마감할 수 없습니다.
                </p>

                <dl className="fsoDialogSummary">
                    <div>
                        <dt>수주번호</dt>
                        <dd>{order.orderCode}</dd>
                    </div>
                    <div>
                        <dt>거래처</dt>
                        <dd>{order.bpNm || "-"}</dd>
                    </div>
                    <div>
                        <dt>투입원료</dt>
                        <dd>{order.rawItemNm || "-"}</dd>
                    </div>
                    <div>
                        <dt>투입원료 수량</dt>
                        <dd>{formatKg(order.requestInputQty)} {FIBER_QTY_UNIT}</dd>
                    </div>
                </dl>

                <div className="fsoDialogActions">
                    <button
                        type="button"
                        className="fsoDialogBtn fsoDialogBtn--ghost"
                        onClick={onCancel}
                        disabled={isSubmitting}
                        autoFocus
                    >
                        취소
                    </button>
                    <button
                        type="button"
                        className="fsoDialogBtn fsoDialogBtn--primary"
                        onClick={onConfirm}
                        disabled={isSubmitting}
                    >
                        {isSubmitting ? "처리 중…" : "마감하기"}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
}

export function InpiSalesOrderPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();

    const [orders, setOrders] = useState<FiberOrderRow[]>([]);
    const [businessPartnerOptions, setBusinessPartnerOptions] = useState<BusinessPartnerOptionResponse[]>([]);
    const [rawItemOptions, setRawItemOptions] = useState<ItemOptionResponse[]>([]);

    const [totalElements, setTotalElements] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [isLoading, setIsLoading] = useState(false);

    const [isReady, setIsReady] = useState(false);

    // 마감 처리 상태
    const [closingTarget, setClosingTarget] = useState<FiberOrderRow | null>(null);
    const [isClosing, setIsClosing] = useState(false);
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    const {
        sorting,
        sortParams,
        handleSortingChange,
    } = useTableSorting();

    // 정확한 새로고침 감지 및 초기화 로직 (씨드 수주 목록과 동일)
    useEffect(() => {
        const handleBeforeUnload = () => {
            sessionStorage.setItem("is_browser_reload", "true");
        };
        window.addEventListener("beforeunload", handleBeforeUnload);

        const isReload = sessionStorage.getItem("is_browser_reload") === "true";
        if (isReload) {
            sessionStorage.removeItem("is_browser_reload");
            if (searchParams.toString()) {
                setSearchParams({}, { replace: true });
            }
        }
        setIsReady(true);

        return () => {
            window.removeEventListener("beforeunload", handleBeforeUnload);
        };
    }, []);

    // 토스트 자동 닫기
    useEffect(() => {
        if (!toastMessage) return;
        const timer = window.setTimeout(() => setToastMessage(null), 2400);
        return () => window.clearTimeout(timer);
    }, [toastMessage]);

    // URL에서 현재 검색조건 추출
    const currentPage = Number(searchParams.get("page") || "0");
    const queryOrderCode = searchParams.get("orderCode") || "";
    const queryBpCode = searchParams.get("bpCode") || "";
    const queryRawItemCode = searchParams.get("rawItemCode") || "";
    const queryStatus = searchParams.get("status") || "";
    const queryOrderDateFrom = searchParams.get("orderDateFrom") || "";
    const queryOrderDateTo = searchParams.get("orderDateTo") || "";

    // 검색 input
    const orderCodeRef = useRef<HTMLInputElement>(null);
    const bpCodeRef = useRef<HTMLSelectElement>(null);
    const rawItemCodeRef = useRef<HTMLSelectElement>(null);
    const statusRef = useRef<HTMLSelectElement>(null);
    const orderDateFromRef = useRef<HTMLInputElement>(null);
    const orderDateToRef = useRef<HTMLInputElement>(null);

    // 거래처 / 투입원료 옵션 API 호출
    const loadOptions = useCallback(async () => {
        try {
            const [bpRes, rawItemRes] = await Promise.all([
                BusinessPartnerApi.getOptions(BP_DIVISION.FIBER),
                ItemApi.getOptions({ productType: 1, category: FIBER_RAW_ITEM_CATEGORY }),
            ]);
            setBusinessPartnerOptions(bpRes.data ?? []);
            setRawItemOptions(rawItemRes.data ?? []);
        } catch (error) {
            console.error("옵션 목록 조회 실패:", error);
        }
    }, []);

    useEffect(() => {
        loadOptions();
    }, [loadOptions]);

    // 검색 필드 정의
    const searchFields: SearchField[] = useMemo(() => [
        {
            type: "input",
            label: "수주번호",
            ref: orderCodeRef,
            name: "orderCode",
            value: queryOrderCode,
        },
        {
            type: "select",
            label: "거래처명",
            ref: bpCodeRef as any,
            value: queryBpCode,
            options: [
                { label: "전체", value: "" },
                ...businessPartnerOptions.map((opt) => ({
                    label: `${opt.bpNm} (${opt.bpCode ?? '-'})`,
                    value: opt.bpCode,
                })),
            ],
        },
        {
            type: "select",
            label: "투입원료",
            ref: rawItemCodeRef as any,
            value: queryRawItemCode,
            options: [
                { label: "전체", value: "" },
                ...rawItemOptions.map((opt) => ({
                    label: `${opt.itemNm ?? opt.itemCode} (${opt.itemCode})`,
                    value: opt.itemCode,
                })),
            ],
        },
        {
            type: "select",
            label: "상태",
            ref: statusRef as any,
            value: queryStatus,
            options: [
                { label: "전체", value: "" },
                ...FIBER_STATUS_OPTIONS.map((opt) => ({ label: opt.label, value: opt.value })),
            ],
        },
        // 수주일 범위는 단일 날짜 필드 2개(시작/종료)로 구성
        {
            type: "single-date",
            label: "수주일(시작)",
            ref: orderDateFromRef,
            name: "orderDateFrom",
            value: queryOrderDateFrom,
        },
        {
            type: "single-date",
            label: "수주일(종료)",
            ref: orderDateToRef,
            name: "orderDateTo",
            value: queryOrderDateTo,
        },
        // URL 검색조건이 바뀌면(뒤로가기 등) 입력칸 값도 함께 갱신되도록 의존성에 포함
    ], [
        businessPartnerOptions, rawItemOptions,
        queryOrderCode, queryBpCode, queryRawItemCode, queryStatus, queryOrderDateFrom, queryOrderDateTo,
    ]);

    // 섬유 수주 목록 조회 (제품별 배분 lines 는 목록 응답에 포함되어 있다)
    const loadOrders = useCallback(async () => {
        if (!isReady) return;

        setIsLoading(true);

        try {
            const params: Record<string, any> = {
                page: currentPage,
                size: 10,
            };

            if (queryOrderCode) params.orderCode = queryOrderCode;
            if (queryBpCode) params.bpCode = queryBpCode;
            if (queryRawItemCode) params.rawItemCode = queryRawItemCode;
            if (queryStatus) params.status = queryStatus;
            if (queryOrderDateFrom) params.orderDateFrom = queryOrderDateFrom;
            if (queryOrderDateTo) params.orderDateTo = queryOrderDateTo;

            if (sortParams.length > 0) {
                params.sort = sortParams;
            }

            const response = await FiberSalesOrderApi.getList(params);
            const pageData = response.data;

            setOrders(pageData.content ?? []);
            setTotalElements(pageData.totalElements ?? 0);
            setTotalPages(pageData.totalPages ?? 0);
        } catch (error) {
            console.error("섬유 수주 목록 조회 실패:", error);
            window.alert("섬유 수주 목록을 불러오는 중 오류가 발생했습니다.");
        } finally {
            setIsLoading(false);
        }
    }, [
        isReady, currentPage, queryOrderCode, queryBpCode, queryRawItemCode,
        queryStatus, queryOrderDateFrom, queryOrderDateTo, sortParams,
    ]);

    useEffect(() => {
        loadOrders();
    }, [loadOrders]);

    // 검색 실행
    const handleSearch = () => {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set("page", "0");

        const entries: [string, string][] = [
            ["orderCode", orderCodeRef.current?.value.trim() || ""],
            ["bpCode", bpCodeRef.current?.value.trim() || ""],
            ["rawItemCode", rawItemCodeRef.current?.value.trim() || ""],
            ["status", statusRef.current?.value.trim() || ""],
            ["orderDateFrom", orderDateFromRef.current?.value.trim() || ""],
            ["orderDateTo", orderDateToRef.current?.value.trim() || ""],
        ];

        // 값이 있으면 설정, 비어 있으면 파라미터 제거
        entries.forEach(([key, value]) => {
            if (value) nextParams.set(key, value);
            else nextParams.delete(key);
        });

        setSearchParams(nextParams);
    };

    // 검색 초기화
    const handleReset = () => {
        [orderCodeRef, orderDateFromRef, orderDateToRef].forEach((ref) => {
            if (ref.current) ref.current.value = "";
        });
        [bpCodeRef, rawItemCodeRef, statusRef].forEach((ref) => {
            if (ref.current) ref.current.value = "";
        });

        setSearchParams({ page: "0" }, { replace: true });
    };

    // 페이지 이동
    const handlePageChange = (newPage: number) => {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set("page", String(newPage));
        setSearchParams(nextParams);
    };

    // 상세 페이지 이동 (검색조건 유지)
    const handleRowClick = (orderCode: string) => {
        const queryString = searchParams.toString();
        navigate(
            `${LIST_PATH}/${encodeURIComponent(orderCode)}${queryString ? `?${queryString}` : ""
            }`
        );
    };

    // 마감 모달 닫기
    const handleCloseDialogCancel = useCallback(() => {
        setClosingTarget(null);
    }, []);

    // 마감 확정
    const handleConfirmClose = async () => {
        if (!closingTarget || isClosing) return;

        const targetCode = closingTarget.orderCode;
        setIsClosing(true);

        try {
            await requestCloseOrder(targetCode);

            // API 연결 전: 화면 상태만 완료로 갱신
            // API 연결 후: 서버 값과 맞추려면 이 부분 대신 loadOrders() 로 재조회해도 된다.
            setOrders((prev) =>
                prev.map((order) =>
                    order.orderCode === targetCode
                        ? { ...order, status: FIBER_STATUS_COMPLETED as FiberOrderRow["status"] }
                        : order
                )
            );

            setClosingTarget(null);
            setToastMessage(`${targetCode} 수주가 마감되었습니다.`);
        } catch (error) {
            console.error("섬유 수주 마감 실패:", error);
            window.alert("수주 마감 중 오류가 발생했습니다.");
        } finally {
            setIsClosing(false);
        }
    };

    // 테이블 컬럼 정의
    const columns: ColumnDef<FiberOrderRow>[] = useMemo(
        () => [
            { accessorKey: "orderCode", header: "수주번호" },
            {
                accessorKey: "bpNm",
                header: "거래처명",
                cell: ({ getValue }) => getValue<string>() || "-",
            },
            {
                accessorKey: "rawItemNm",
                header: "투입원료",
                cell: ({ getValue }) => getValue<string>() || "-",
            },
            {
                accessorKey: "requestInputQty",
                header: "투입원료 수량",
                cell: ({ getValue }) => `${formatKg(getValue<number>())} ${FIBER_QTY_UNIT}`,
            },
            {
                // 제품별 배분: 한 줄 미니 막대 (마우스를 올리면 제품별 kg/비율 툴팁)
                id: "allocation",
                header: "제품별 배분",
                enableSorting: false,
                cell: ({ row }) => (
                    <FiberAllocationMiniBar
                        lines={row.original.lines}
                        totalQty={row.original.requestInputQty}
                    />
                ),
            },
            {
                accessorKey: "processingFee",
                header: "가공비",
                cell: ({ getValue }) => formatWon(getValue<number | null>()),
            },
            {
                accessorKey: "orderDate",
                header: "수주일",
                cell: ({ getValue }) => getValue<string>() || "-",
            },
            {
                accessorKey: "dueDate",
                header: "납기일",
                cell: ({ getValue }) => getValue<string>() || "-",
            },
            {
                accessorKey: "status",
                header: "상태",
                cell: ({ getValue }) => {
                    const status = getValue<string>();
                    return FIBER_STATUS_LABEL[status] ?? (status || "-");
                },
            },
            {
                // 마감: 완료가 아닌 수주만 버튼 노출, 완료면 '마감됨' 표시
                id: "close",
                header: "마감",
                enableSorting: false,
                cell: ({ row }) => {
                    const order = row.original;

                    if (order.status === FIBER_STATUS_COMPLETED) {
                        return (
                            <span className="fsoClosedTag">
                                <CheckIcon />
                                마감됨
                            </span>
                        );
                    }

                    return (
                        <button
                            type="button"
                            className="fsoCloseBtn"
                            // 행 클릭(상세 이동)으로 번지지 않게 막는다
                            onClick={(e) => {
                                e.stopPropagation();
                                setClosingTarget(order);
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                            aria-label={`${order.orderCode} 수주 마감`}
                        >
                            <LockIcon />
                            마감
                        </button>
                    );
                },
            },
        ],
        []
    );

    return (
        <section className="screenStack">
            <SearchBand
                fields={searchFields}
                onSearch={handleSearch}
                onReset={handleReset}
            />

            <Panel
                title="수주 관리 목록"
                action="등록"
                onAction={() => {
                    const queryString = searchParams.toString();
                    navigate(
                        `${LIST_PATH}/create${queryString ? `?${queryString}` : ""
                        }`
                    );
                }}
            >
                <div className="relative min-h-[300px]">
                    {isLoading ? (
                        <div className="absolute inset-0 flex items-center justify-center">
                            <Spinner />
                        </div>
                    ) : (
                        <>
                            <CusTable
                                data={orders}
                                columns={columns}
                                sorting={sorting}
                                onSortingChange={handleSortingChange}
                                onRowClick={(row) => handleRowClick(row.orderCode)}
                                noDataMessage="조회된 데이터가 없습니다."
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

            {closingTarget && (
                <FiberCloseConfirmDialog
                    order={closingTarget}
                    isSubmitting={isClosing}
                    onCancel={handleCloseDialogCancel}
                    onConfirm={handleConfirmClose}
                />
            )}

            {toastMessage &&
                createPortal(
                    <div className="fsoToast" role="status" aria-live="polite">
                        <span className="fsoToastIcon">
                            <CheckIcon size={11} />
                        </span>
                        {toastMessage}
                    </div>,
                    document.body
                )}
        </section>
    );
}
