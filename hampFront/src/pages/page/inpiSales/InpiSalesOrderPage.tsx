import { useEffect, useMemo, useRef, useState, useCallback } from "react";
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
import {
    buildFiberAllocationLegendItems,
    FiberAllocationMiniBar,
} from "@/components/common/FiberSalesOrderAllocationSection";
import { Badge } from "@/components/common/Badge";
import type { StatusTone } from "@/types";
import {
    FIBER_PRODUCT_ITEM_CATEGORY,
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
 * 상태 → 뱃지 톤 (접수 muted / 진행중 warn / 취소 danger / 완료 good)
 * - 상태 코드 값과 상관없이 동작하도록 라벨 글자로 판단한다.
 */
const getFiberStatusTone = (status?: string | null): StatusTone => {
    const label = (status && FIBER_STATUS_LABEL[status]) ?? status ?? "";
    if (label.includes("취소")) return "danger";
    if (label.includes("완료")) return "good";
    if (label.includes("진행")) return "warn";
    return "muted";
};

/* 상태 뱃지 (공용 Badge 사용) */
const renderStatusBadge = (status?: string | null) => {
    if (!status) return "-";
    return (
        <Badge tone={getFiberStatusTone(status)}>
            {FIBER_STATUS_LABEL[status] ?? status}
        </Badge>
    );
};

export function InpiSalesOrderPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();

    const [orders, setOrders] = useState<FiberOrderRow[]>([]);
    const [businessPartnerOptions, setBusinessPartnerOptions] = useState<BusinessPartnerOptionResponse[]>([]);
    const [rawItemOptions, setRawItemOptions] = useState<ItemOptionResponse[]>([]);

    const [totalElements, setTotalElements] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    // 범례용 가공 제품 옵션
    const [productOptions, setProductOptions] = useState<ItemOptionResponse[]>([]);

    const [isReady, setIsReady] = useState(false);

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

    // 거래처 / 투입원료 / 가공 제품 옵션 API 호출
    const loadOptions = useCallback(async () => {
        try {
            const [bpRes, rawItemRes, productRes] = await Promise.all([
                BusinessPartnerApi.getOptions(BP_DIVISION.FIBER),
                ItemApi.getOptions({ productType: 1, category: FIBER_RAW_ITEM_CATEGORY }),
                ItemApi.getOptions({ productType: 1, category: FIBER_PRODUCT_ITEM_CATEGORY }),
            ]);
            setBusinessPartnerOptions(bpRes.data ?? []);
            setRawItemOptions(rawItemRes.data ?? []);
            setProductOptions(productRes.data ?? []);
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
            //console.table(pageData.content?.flatMap((r) => r.lines ?? []));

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
                // 상태: 접수(muted) / 진행중(warn) / 취소(danger) / 완료(good) 뱃지
                accessorKey: "status",
                header: "상태",
                cell: ({ getValue }) => renderStatusBadge(getValue<string>()),
            },
        ],
        []
    );

    const fallbackLines = useMemo(
        () => orders.flatMap((order) => order.lines ?? []),
        [orders]
    );

    const legendItems = useMemo(
        () => buildFiberAllocationLegendItems(productOptions, fallbackLines),
        [productOptions, fallbackLines]
    );

    return (
        <section className="screenStack">
            <Panel
              title="수주 관리 목록"
              toolbar={
                <SearchBand
                  fields={searchFields}
                  onSearch={handleSearch}
                  onReset={handleReset}
                  onRegister={() => {
                    const queryString = searchParams.toString();
                    navigate(
                        `${LIST_PATH}/create${queryString ? `?${queryString}` : ""
                        }`
                    );
                }}
                />
              }
            >
            {legendItems.length > 0 && (
                <div className="fsoLegendBar" aria-label="제품별 배분 색상 범례">
                <span className="fsoLegendLabel">제품 종류</span>
                <ul className="fsoLegendList">
                    {legendItems.map((item) => (
                    <li key={item.code} className="fsoLegendItem">
                        <span
                        className={`fsoLegendDot fsoSeg--${item.colorIndex}`}
                        aria-hidden="true"
                        />
                        <span>{item.label}</span>
                    </li>
                    ))}
                </ul>
                </div>
            )}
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
        </section>
    );
}
