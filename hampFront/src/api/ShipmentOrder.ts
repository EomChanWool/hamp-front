import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

// ── 도메인 상수 및 타입 (Literal Types) ────────────────────────────────────────

/** 출고지시서 상태 (WAIT: 대기 / PROGRESS: 진행중 / DONE: 완료 / DELAY: 지연) */
export type ShipmentOrderStatus = 'WAIT' | 'PROGRESS' | 'DONE' | 'DELAY';

/** 출고지시서 상태 → 화면 표시 라벨 (태블릿/관리 화면 공용) */
export const SHIPMENT_STATUS_LABEL: Record<ShipmentOrderStatus, string> = {
    WAIT: '대기',
    PROGRESS: '진행중',
    DONE: '완료',
    DELAY: '지연',
};

// ── 요청 타입 ────────────────────────────────────────────────────────────────

/** 출고지시서 라인 요청 (등록 시) */
export interface ShipmentOrderLineRequest {
    /** 수주 라인 ID */
    salesOrderLineId: number;
    /** 출고 지시 수량 */
    instructQty: number;
}

/** 출고지시서 등록 요청 */
export interface ShipmentOrderCreateRequest {
    /** 수주 코드 (1자 이상) */
    orderCode: string;
    /** 출고일자 (예: "2026-10-20") */
    shipDate?: string;
    /** 담당자 ID (최대 30자) */
    managerId?: string;
    /** 출고지시서 라인 목록 (1개 이상) */
    lines: ShipmentOrderLineRequest[];
}

/** 출고지시서 스캔 확정 등록 요청 */
export interface ShipmentOrderScanConfirmRequest {
    /** 출고지시서 코드 */
    shipId: string;
    /** 스캔한 박스 코드 목록 (1개 이상) */
    boxCodes: string[];
}

/** 페이징 파라미터 (Spring Pageable) */
export interface PageableParams {
    page?: number;
    size?: number;
    sort?: string | string[];
}

/** 출고지시서 목록 조회 파라미터 */
export interface ShipmentOrderListParams extends PageableParams {
    orderCode?: string;
    status?: string;
    managerId?: string;
    /** 출고일자 시작 (yyyy-MM-dd) */
    shipDateFrom?: string;
    /** 출고일자 종료 (yyyy-MM-dd) */
    shipDateTo?: string;
    [key: string]: any;
}

// ── 응답 타입 ────────────────────────────────────────────────────────────────

/** 출고지시서 라인별 스캔 확정 LOT 상세 응답 */
export interface ShipmentOrderLineLotDetailResponse {
    /** 박스 코드 */
    boxCode: string;
    /** LOT 코드 */
    lotCode: string;
    /** 수량 */
    qty: number;
    /** 출고 확정(스캔) 일시 */
    scannedAt: string;
}

/** 출고지시서 라인 응답 */
export interface ShipmentOrderLineResponse {
    /** 출고지시서 라인 ID */
    shipOrderLineId: number;
    /** 수주 라인 ID */
    salesOrderLineId: number;
    itemCode: string;
    itemNm: string;
    unit: string;
    /** 출고 지시 수량 */
    instructQty: number;
    /** 스캔완료수량 (LOT 바코드 스캔으로 출고 확정된 수량 합) */
    scannedQty: number;
    /** 잔여수량 (지시수량 - 스캔완료수량) */
    remainingQty: number;
    /** 이 라인에 실제로 스캔 확정된 LOT별 내역 */
    lots: ShipmentOrderLineLotDetailResponse[];
}

/** 출고지시서 단건 응답 (lines 포함) */
export interface ShipmentOrderResponse {
    shipId: string;
    orderCode: string;
    bpNm: string;
    /** 납기일 */
    dueDate: string;
    /** 출고일자 */
    shipDate: string;
    status: string; // ShipmentOrderStatus 값이 오지만, 서버 값 확장에 대비해 string으로 받음
    managerId: string;
    managerNm: string;
    lines: ShipmentOrderLineResponse[];
    createdAt: string;
    updatedAt: string;
}

/** 출고지시서 목록 조회 아이템 응답 (요약 정보) */
export interface ShipmentOrderListResponse {
    shipId: string;
    orderCode: string;
    bpNm: string;
    shipDate: string;
    status: string;
    managerId: string;
    managerNm: string;
    /** 라인 수 */
    lineCount: number;
    /** 지시수량 합계 */
    totalInstructQty: number;
    createdAt: string;
    updatedAt: string;
}

/** 출고지시서 등록 화면용 수주 라인 응답 */
export interface ShipmentSalesOrderLineResponse {
    salesOrderLineId: number;
    itemCode: string;
    itemNm: string;
    unit: string;
    /** 주문수량 */
    planQty: number | null;
    availableQty: number | null;
    shippedQty: number | null;
    productionStatus: string;
}

/** 출고지시서 등록 화면용 수주 응답 */
export interface ShipmentSalesOrderResponse {
    orderCode: string;
    bpNm: string;
    dueDate: string;
    status: string;
    lines: ShipmentSalesOrderLineResponse[];
    shipmentOrderCount: number;
}

/** 박스 라벨 스캔 응답 (미리보기, 저장 안 함) - 서버가 현재 출고지시서의 라인과 매칭해서 내려줌 */
export interface ShipmentOrderLotScanResponse {
    /** 박스 코드 */
    boxCode: string;
    /** LOT 코드 */
    lotCode: string;
    /** 출고지시서 라인 ID */
    shipOrderLineId: number;
    itemCode: string;
    itemNm: string;
    unit: string;
    /** 박스 수량(추정치) */
    qty: number;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 출고지시서 등록 화면용 수주 조회 API 최종 응답 타입 */
export type ApiResponseShipmentSalesOrderResponse = ApiResponse<ShipmentSalesOrderResponse>;

/** 출고지시서 단건 조회/등록/스캔 확정 API 최종 응답 타입 */
export type ApiResponseShipmentOrderResponse = ApiResponse<ShipmentOrderResponse>;

/** 박스 라벨 스캔(미리보기) API 최종 응답 타입 */
export type ApiResponseShipmentOrderLotScanResponse = ApiResponse<ShipmentOrderLotScanResponse>;

/** 출고지시서 목록 페이징 데이터 타입 */
export type PageShipmentOrderListResponse = PageResponse<ShipmentOrderListResponse>;

/** 출고지시서 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageShipmentOrderListResponse = ApiResponsePage<ShipmentOrderListResponse>;

// ── 출고지시서 관리 API 함수 ────────────────────────────────────────────────────────

export const ShipmentOrderApi = {
    /** 출고지시서 목록 조회 (GET /shipment-orders) */
    getList: async (params?: ShipmentOrderListParams): Promise<ApiResponsePageShipmentOrderListResponse> => {
        const res = await apiClient.get<ApiResponsePageShipmentOrderListResponse>('/shipment-orders', { params });
        return res.data;
    },

    /** 내 출고지시서 목록 조회 - 태블릿 화면용, 완료되지 않은 건 전체 (GET /shipment-orders/my) */
    getMyList: async (params?: PageableParams): Promise<ApiResponsePageShipmentOrderListResponse> => {
        const res = await apiClient.get<ApiResponsePageShipmentOrderListResponse>('/shipment-orders/my', { params });
        return res.data;
    },

    /** 출고지시서 단건 조회 (GET /shipment-orders/{shipId}) */
    getDetail: async (shipId: string): Promise<ApiResponseShipmentOrderResponse> => {
        const res = await apiClient.get<ApiResponseShipmentOrderResponse>(
            `/shipment-orders/${encodeURIComponent(shipId)}`,
        );
        return res.data;
    },

    /** 출고지시서 등록 화면용 수주 조회 - 라인별 생산/출고 현황 포함 (GET /shipment-orders/sales-orders/{orderCode}) */
    getSalesOrderForShipment: async (orderCode: string): Promise<ApiResponseShipmentSalesOrderResponse> => {
        const res = await apiClient.get<ApiResponseShipmentSalesOrderResponse>(
            `/shipment-orders/sales-orders/${encodeURIComponent(orderCode)}`,
        );
        return res.data;
    },

    /** 출고지시서 등록 (POST /shipment-orders) */
    create: async (data: ShipmentOrderCreateRequest): Promise<ApiResponseShipmentOrderResponse> => {
        const res = await apiClient.post<ApiResponseShipmentOrderResponse>('/shipment-orders', data);
        return res.data;
    },

    /** 박스 라벨 스캔 - 미리보기, 저장 안 함 (GET /shipment-orders/{shipId}/scan-box?code=) */
    scanBox: async (shipId: string, code: string): Promise<ApiResponseShipmentOrderLotScanResponse> => {
        const res = await apiClient.get<ApiResponseShipmentOrderLotScanResponse>(
            `/shipment-orders/${encodeURIComponent(shipId)}/scan-box`,
            { params: { code } },
        );
        return res.data;
    },

    /** 출고지시서 스캔 확정 등록 (POST /shipment-orders/scan/confirm) */
    confirmScan: async (data: ShipmentOrderScanConfirmRequest): Promise<ApiResponseShipmentOrderResponse> => {
        const res = await apiClient.post<ApiResponseShipmentOrderResponse>('/shipment-orders/scan/confirm', data);
        return res.data;
    },
};
