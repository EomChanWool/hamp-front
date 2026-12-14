import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';


// ── 납품 요청 / 응답 타입 ─────────────────────────────────────────────────────

/** 납품 상태 - CONFIRMED: 완료, CANCELLED: 취소 */
export type DeliveryStatus = 'CONFIRMED' | 'CANCELLED';

/** 출고지시서 상태 */
export type DeliveryShipmentStatus = 'WAIT' | 'PROGRESS' | 'CONFIRMED' | 'DONE';

/**
 * 납품 등록 요청
 * - 등록 = 확인 (등록과 동시에 CONFIRMED 처리, 재고 차감, 수주 완료)
 */
export interface DeliveryRegisterRequest {
    /** 수주번호 (1자 이상) */
    orderCode: string;
    /** 납품일 (yyyy-MM-dd) */
    deliveryDate?: string | null;
    /** 납품장소 (최대 255자) */
    deliveryPlace?: string | null;
    /** 비고 (최대 255자) */
    note?: string | null;
}

/** 납품 취소 요청 */
export interface DeliveryCancelRequest {
    /** 취소 사유 (선택, 최대 255자) */
    cancelReason?: string | null;
}

/** 납품 응답 (목록 / 단건 공통) */
export interface DeliveryResponse {
    /** 납품코드 */
    deliCode: string;
    /** 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 상태 (CONFIRMED: 완료, CANCELLED: 취소) - 서버는 string 으로 내려줌 */
    status: DeliveryStatus | string;
    /** 납품일 */
    deliveryDate: string;
    /** 납품장소 */
    deliveryPlace: string | null;
    /** 납품량 - 등록 시점 관리자 승인(DONE) 출고 합계 */
    deliveryQty: number;
    /** 등록자 ID */
    registeredBy: string;
    /** 등록자명 */
    registeredByNm: string;
    /** 확인자 ID (등록자와 항상 같음) */
    confirmedBy: string;
    /** 확인자명 */
    confirmedByNm: string;
    /** 확인 일시 */
    confirmedAt: string;
    /** 취소 사유 (선택 입력이라 비어 있을 수 있음) */
    cancelReason: string | null;
    /** 취소자 ID */
    cancelledBy: string | null;
    /** 취소자명 */
    cancelledByNm: string | null;
    /** 취소 일시 */
    cancelledAt: string | null;
    /** 비고 */
    note: string | null;
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

/** 납품 상세 - 이 수주의 출고지시서 */
export interface DeliveryShipmentResponse {
    /** 출고지시서 번호 */
    shipId: string;
    /** 출고일 */
    shipDate: string;
    /** 상태 (WAIT/PROGRESS/CONFIRMED/DONE) */
    status: DeliveryShipmentStatus | string;
    /** 스캔 확정 수량 합계 */
    qty: number;
}

/** 납품 상세 조회 응답 */
export interface DeliveryDetailResponse {
    /** 납품 */
    delivery: DeliveryResponse;
    /** 이 수주의 출고지시서 목록 */
    shipments: DeliveryShipmentResponse[];
}

// ── 납품 등록 화면용 수주 타입 ────────────────────────────────────────────────

/** 품목별 DONE 출고 합계 */
export interface DeliverySalesOrderItemResponse {
    /** 품목 코드 */
    itemCode: string;
    /** 품목명 */
    itemNm: string;
    /** 단위 */
    unit: string;
    /** DONE 출고 합계 (이 품목의 예상 납품량) */
    doneQty: number;
}

/** 납품 등록 화면용 수주 응답 */
export interface DeliverySalesOrderResponse {
    /** 수주 코드 */
    orderCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 납기일 */
    dueDate: string;
    /** 수주 상태 */
    status: string;
    /** 이미 등록된(취소 아닌) 납품 코드 - 있으면 등록 불가 */
    activeDeliCode: string | null;
    /** 품목별 DONE 출고 합계 */
    items: DeliverySalesOrderItemResponse[];
    /** 예상 납품량 (품목별 합계의 총합) */
    totalDoneQty: number;
}

/**
 * 납품 목록 조회 요청 파라미터
 * - GET /deliveries 의 쿼리 파라미터
 */
export interface DeliveryListParams {
    /** 납품코드 */
    deliCode?: string;
    /** 수주번호 */
    orderCode?: string;
    /** 상태 (CONFIRMED/CANCELLED) */
    status?: DeliveryStatus | string;
    /** 납품일 시작 (yyyy-MM-dd) */
    deliveryDateFrom?: string;
    /** 납품일 종료 (yyyy-MM-dd) */
    deliveryDateTo?: string;
    /** 페이지 번호 (0부터) */
    page?: number;
    /** 페이지 크기 */
    size?: number;
    /** 정렬 (예: 'deliveryDate,desc') */
    sort?: string | string[];
    [key: string]: any;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 납품 단건 API 최종 응답 타입 (등록/취소) */
export type ApiResponseDeliveryResponse = ApiResponse<DeliveryResponse>;

/** 납품 상세 조회 API 최종 응답 타입 */
export type ApiResponseDeliveryDetailResponse = ApiResponse<DeliveryDetailResponse>;

/** 납품 목록 페이징 데이터 타입 */
export type PageDeliveryResponse = PageResponse<DeliveryResponse>;

/** 납품 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageDeliveryResponse = ApiResponsePage<DeliveryResponse>;

/** 납품 등록 화면용 수주 조회 API 최종 응답 타입 */
export type ApiResponseDeliverySalesOrderResponse = ApiResponse<DeliverySalesOrderResponse>;

/** 미등록 수주 목록 API 최종 응답 타입 */
export type ApiResponseListDeliverySalesOrderResponse = ApiResponse<DeliverySalesOrderResponse[]>;

// ── 납품 관리 API 함수 ────────────────────────────────────────────────────────

export const DeliveryApi = {
    /** 납품 목록 조회 (status: CONFIRMED/CANCELLED) */
    getList: async (params?: DeliveryListParams): Promise<ApiResponsePageDeliveryResponse> => {
        const res = await apiClient.get('/deliveries', { params });
        return res.data;
    },

    /** 납품 상세 조회 (이 수주에 달린 출고지시서 목록 포함) */
    getDetail: async (deliCode: string): Promise<ApiResponseDeliveryDetailResponse> => {
        const res = await apiClient.get(`/deliveries/${deliCode}`);
        return res.data;
    },

    /**
     * 납품 등록
     * - 등록 = 확인 (등록과 동시에 CONFIRMED)
     * - 재고 차감, 수주 완료 처리
     * - 해당 수주에 activeDeliCode 가 있으면 등록 불가
     */
    register: async (data: DeliveryRegisterRequest): Promise<ApiResponseDeliveryResponse> => {
        const res = await apiClient.post('/deliveries', data);
        return res.data;
    },

    /**
     * 납품 취소
     * - 완료(CONFIRMED) 건만 취소 가능
     * - 재고 복구, 수주 재오픈
     * - 취소 사유는 선택 입력
     */
    cancel: async (deliCode: string, data?: DeliveryCancelRequest): Promise<ApiResponseDeliveryResponse> => {
        const res = await apiClient.post(`/deliveries/${deliCode}/cancel`, data ?? {});
        return res.data;
    },

    /** 납품 등록 화면용 수주 조회 (품목별 DONE 출고 합계 포함) */
    getSalesOrder: async (orderCode: string): Promise<ApiResponseDeliverySalesOrderResponse> => {
        const res = await apiClient.get<ApiResponseDeliverySalesOrderResponse>(
            `/deliveries/sales-orders/${orderCode}`,
        );
        return res.data;
    },

    /** 미등록 수주 목록 조회 (품목별 DONE 출고 합계 포함) */
    getUnregisteredSalesOrders: async (): Promise<ApiResponseListDeliverySalesOrderResponse> => {
        const res = await apiClient.get<ApiResponseListDeliverySalesOrderResponse>(
            '/deliveries/sales-orders/unregistered',
        );
        return res.data;
    },
};
