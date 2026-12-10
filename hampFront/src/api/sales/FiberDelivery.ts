import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';


// ── 섬유 납품 코드값 ──────────────────────────────────────────────────────────

/**
 * 섬유 납품 등록 방식
 * - NORMAL : 전량 출고
 * - FORCED : 미출고분 남기고 강제 마감
 */
export type FiberDeliveryType = 'NORMAL' | 'FORCED';

/**
 * 섬유 납품 상태
 * - UNCONFIRMED : 미확인 (등록 직후)
 * - CONFIRMED   : 완료 (확인 처리, 수주 완료)
 * - REJECTED    : 반려 (미확인 건만, 사유 필수)
 * - CANCELLED   : 취소 (미확인/반려 건만, 사유 선택) — 이후 아무 처리도 불가
 *
 * 상태 이동
 * - 미확인 → 확인(완료) / 반려 / 취소
 * - 반려   → 다시 확인(완료) / 취소
 * - 완료   → 확인 취소(미확인, 수주도 진행으로)
 * - 취소   → 끝 (수주는 미등록 수주 목록으로 돌아가고, 다시 등록하면 새 납품코드)
 */
export type FiberDeliveryStatus = 'UNCONFIRMED' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';

/**
 * 남은 예정 수익 단계
 * - PENDING_DELIVERY : 납품 대기
 * - PRODUCING        : 생산중
 * - RECEIVED         : 접수
 */
export type FiberDeliveryRevenueStage = 'PENDING_DELIVERY' | 'PRODUCING' | 'RECEIVED';

/**
 * 수익 집계 수주 구분
 * - REALIZED  : 실현
 * - REMAINING : 남은 예정
 */
export type FiberDeliveryRevenueKind = 'REALIZED' | 'REMAINING';


// ── 납품 요청 타입 ────────────────────────────────────────────────────────────

/**
 * 섬유 납품 등록 요청
 * - 미확인(UNCONFIRMED) 상태로 등록됨
 * - 미출고 포장이 남아 있으면 강제 마감(FORCED)되며 forceReason 필수
 */
export interface FiberDeliveryCompleteRequest {
    /** 섬유 수주번호 (1자 이상) */
    orderCode: string;
    /** 납품일 (yyyy-MM-dd, 없으면 마지막 출고일) */
    deliveryDate?: string | null;
    /** 납품장소 (최대 255자, 없으면 마지막 출고지시서의 인도 장소) */
    deliveryPlace?: string | null;
    /** 강제 마감 사유 (최대 255자, 미출고 포장이 남아 있으면 필수) */
    forceReason?: string | null;
    /** 비고 (최대 255자) */
    note?: string | null;
}

/**
 * 섬유 납품 수정 요청 (납품일/장소/사유/비고)
 * - 완료(CONFIRMED) 건은 수정 불가
 */
export interface FiberDeliveryUpdateRequest {
    /** 납품일 (yyyy-MM-dd) */
    deliveryDate?: string | null;
    /** 납품장소 (최대 255자) */
    deliveryPlace?: string | null;
    /** 강제 마감 사유 (최대 255자, FORCED 건만 반영, 비울 수 없음) */
    forceReason?: string | null;
    /** 비고 (최대 255자) */
    note?: string | null;
}

/**
 * 섬유 납품 반려 요청
 * - 미확인(UNCONFIRMED) 건만 반려 가능
 */
export interface FiberDeliveryRejectRequest {
    /** 반려 사유 (필수, 최대 255자) */
    rejectReason: string;
}

/**
 * 섬유 납품 취소 요청
 * - 미확인/반려 건만 취소 가능, 사유는 선택
 */
export interface FiberDeliveryCancelRequest {
    /** 취소 사유 (선택, 최대 255자) */
    cancelReason?: string | null;
}


// ── 납품 응답 타입 ────────────────────────────────────────────────────────────

/** 섬유 납품품목 (제품별 출고 중량) 응답 */
export interface FiberDeliveryProductResponse {
    /** 제품 품목 코드 */
    itemCode: string;
    /** 제품명 */
    itemNm: string;
    /** 단위 */
    unit: string;
    /** 출고(납품) 중량 */
    qty: number;
}

/** 섬유 납품 응답 (목록 아이템 / 등록 / 수정 / 확인 / 확인 취소 / 반려 / 취소) */
export interface FiberDeliveryResponse {
    /** 납품코드 */
    deliCode: string;
    /** 섬유 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 거래처 담당자명 */
    bpManagerNm: string | null;
    /** 등록 방식 (NORMAL: 전량 출고, FORCED: 미출고분 남기고 강제 마감) */
    deliveryType: FiberDeliveryType | string;
    /** 상태 (UNCONFIRMED: 미확인, CONFIRMED: 완료, REJECTED: 반려, CANCELLED: 취소) */
    status: FiberDeliveryStatus | string;
    /** 납품일 */
    deliveryDate: string;
    /** 납품장소 */
    deliveryPlace: string | null;
    /** 납품량(kg) - 등록 시점 출고 확정 중량 */
    deliveryQty: number;
    /** 미출고량(kg) - 강제 마감 때 남은 포장 무게 */
    unshippedQty: number;
    /** 강제 마감 사유 */
    forceReason: string | null;
    /** 등록자 ID (자동 등록은 마지막 출고 확인자) */
    registeredBy: string;
    /** 등록자명 */
    registeredByNm: string;
    /** 확인자 ID (완료 건) */
    confirmedBy: string | null;
    /** 확인자명 */
    confirmedByNm: string | null;
    /** 확인 일시 */
    confirmedAt: string | null;
    /** 반려 사유 (마지막 반려, 다시 확인해도 남음) */
    rejectReason: string | null;
    /** 반려자 ID */
    rejectedBy: string | null;
    /** 반려자명 */
    rejectedByNm: string | null;
    /** 반려 일시 */
    rejectedAt: string | null;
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
    /** 납품품목 (제품별 출고 중량) */
    products: FiberDeliveryProductResponse[];
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

/** 출고 완료된 출고지시서 응답 */
export interface FiberDeliveryShipmentResponse {
    /** 출고지시서 번호 */
    shipId: string;
    /** 출고 예정일 */
    shipDate: string;
    /** 실제 출고일시 */
    shippedAt: string;
    /** 인도 장소 */
    shipDest: string | null;
    /** 포장 수 */
    packageCount: number;
    /** 출고 중량 합계(kg) */
    shipQty: number;
}

/** 섬유 납품 상세 조회 응답 (출고 완료된 출고지시서 포함) */
export interface FiberDeliveryDetailResponse {
    /** 납품 */
    delivery: FiberDeliveryResponse;
    /** 출고 완료된 출고지시서 (최근 출고 순) */
    shipments: FiberDeliveryShipmentResponse[];
}

/** 섬유 납품 대기 수주 응답 */
export interface FiberDeliveryPendingResponse {
    /** 섬유 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 거래처 담당자명 */
    bpManagerNm: string | null;
    /** 수주 상태 */
    orderStatus: string;
    /** 작업지시 번호 */
    workId: string | null;
    /** 작업지시 상태 */
    workStatus: string | null;
    /** 생산 포장 중량 합계(kg) */
    producedQty: number;
    /** 출고 완료 중량(kg) */
    shippedQty: number;
    /** 미출고 중량(kg) - 출고 완료 지시서에 실리지 않은 포장 */
    unshippedQty: number;
    /** 미출고 포장 수 */
    unshippedPackageCount: number;
    /** 출고가 끝나지 않은 출고지시서 (대기/검수 중/스캔됨, 없으면 null) */
    openShipId: string | null;
    /** 마지막 출고지시서의 인도 장소 (납품장소 기본값) */
    lastShipDest: string | null;
    /** 마지막 출고일시 */
    lastShippedAt: string | null;
    /** 납품 등록 가능 여부 (등록하면 미확인) */
    completable: boolean;
    /** 처리하면 강제 마감(FORCED)이 되는지 - 미출고 포장이 남아 있으면 true, 사유 필수 */
    forced: boolean;
    /** 처리할 수 없는 이유 (가능하면 null) */
    blockReason: string | null;
}


// ── 수익 집계 응답 타입 ───────────────────────────────────────────────────────

/** 월별 실현 수익 */
export interface FiberDeliveryRevenueMonthly {
    /** 월 (yyyy-MM) */
    month: string;
    /** 실현 수익(원) */
    amount: number;
    /** 납품완료 건수 */
    count: number;
    /** 그중 강제 마감 건수 */
    forcedCount: number;
}

/** 남은 예정 수익 단계별 */
export interface FiberDeliveryRevenueStageSummary {
    /** 단계 (PENDING_DELIVERY/PRODUCING/RECEIVED) */
    stage: FiberDeliveryRevenueStage | string;
    /** 예정 수익(원) */
    amount: number;
    /** 수주 수 */
    count: number;
}

/** 거래처별 실현/남은 예정 수익 */
export interface FiberDeliveryRevenuePartner {
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 실현 수익(원) */
    realized: number;
    /** 남은 예정 수익(원) */
    remaining: number;
}

/** 수주별 목록 아이템 */
export interface FiberDeliveryRevenueOrder {
    /** 섬유 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 약정 가공비(원, 없으면 0) */
    processingFee: number;
    /** 구분 (REALIZED: 실현, REMAINING: 남은 예정) */
    kind: FiberDeliveryRevenueKind | string;
    /** 남은 예정 건의 단계 (실현 건은 null) */
    stage: FiberDeliveryRevenueStage | string | null;
    /** 납품코드 (실현 건) */
    deliCode: string | null;
    /** 납품 등록 방식 (NORMAL/FORCED, 실현 건) */
    deliveryType: FiberDeliveryType | string | null;
    /** 납품일 (실현 건) */
    deliveryDate: string | null;
    /** 납기 */
    dueDate: string | null;
}

/** 섬유 납품현황 수익 집계 응답 */
export interface FiberDeliveryRevenueResponse {
    /** 실현 수익 집계 시작일 (기간 첫 달 1일) */
    from: string;
    /** 실현 수익 집계 종료일 (오늘) */
    to: string;
    /** 실현 수익 합계(원) */
    realizedTotal: number;
    /** 실현 건수 (납품완료 수주 수) */
    realizedCount: number;
    /** 실현 건 중 강제 마감 건수 */
    forcedCount: number;
    /** 남은 예정 수익 합계(원) */
    remainingTotal: number;
    /** 남은 예정 건수 */
    remainingCount: number;
    /** 이번 달 실현 수익(원) */
    thisMonthRealized: number;
    /** 이번 달 납품완료 건수 */
    thisMonthCount: number;
    /** 이번 달 말까지 납기가 도래하는 미납품 수주의 가공비 합계(원, 납기 지난 건 포함) */
    dueThisMonthTotal: number;
    /** 이번 달 말까지 납기가 도래하는 미납품 수주 수 */
    dueThisMonthCount: number;
    /** 월별 실현 수익 (오래된 달부터, 납품 없는 달도 0으로 포함) */
    monthly: FiberDeliveryRevenueMonthly[];
    /** 남은 예정 수익 단계별 (PENDING_DELIVERY, PRODUCING, RECEIVED 순서 고정) */
    remainingByStage: FiberDeliveryRevenueStageSummary[];
    /** 거래처별 실현/남은 예정 (합계 큰 순) */
    byPartner: FiberDeliveryRevenuePartner[];
    /** 수주별 목록 - 남은 예정(납기 순) 다음 실현(납품일 최근 순) */
    orders: FiberDeliveryRevenueOrder[];
}


// ── 요청 파라미터 타입 ────────────────────────────────────────────────────────

/**
 * 섬유 납품 목록 조회 요청 파라미터
 * - GET /fiber-deliveries 의 쿼리 파라미터
 */
export interface FiberDeliveryListParams {
    /** 납품코드 */
    deliCode?: string;
    /** 섬유 수주번호 */
    orderCode?: string;
    /** 거래처 코드 */
    bpCode?: string;
    /** 등록 방식 (NORMAL/FORCED) */
    deliveryType?: FiberDeliveryType | string;
    /** 상태 (UNCONFIRMED/CONFIRMED/REJECTED/CANCELLED, 생략하면 취소 건 포함 전체) */
    status?: FiberDeliveryStatus | string;
    /** 납품일 시작 (yyyy-MM-dd) */
    deliveryDateFrom?: string;
    /** 납품일 종료 (yyyy-MM-dd) */
    deliveryDateTo?: string;
    /** 페이지 번호 (0부터 시작) */
    page?: number;
    /** 페이지 크기 */
    size?: number;
    /** 정렬 조건 (예: 'deliveryDate,desc') */
    sort?: string | string[];
    [key: string]: any;
}

/**
 * 섬유 납품현황 수익 집계 요청 파라미터
 * - GET /fiber-deliveries/revenue 의 쿼리 파라미터
 */
export interface FiberDeliveryRevenueParams {
    /** 집계 개월 수 (1~24, 이번 달 포함 최근 N개월, 서버 기본값 6) */
    months?: number;
    /** 거래처 코드 - 지정하면 해당 거래처만 집계, 생략 시 전체 */
    bpCode?: string;
}


// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 섬유 납품 등록/수정/확인/확인 취소/반려/취소 API 최종 응답 타입 */
export type ApiResponseFiberDeliveryResponse = ApiResponse<FiberDeliveryResponse>;

/** 섬유 납품 상세 조회 API 최종 응답 타입 */
export type ApiResponseFiberDeliveryDetailResponse = ApiResponse<FiberDeliveryDetailResponse>;

/** 섬유 납품 목록 페이징 데이터 타입 */
export type PageFiberDeliveryResponse = PageResponse<FiberDeliveryResponse>;

/** 섬유 납품 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberDeliveryResponse = ApiResponsePage<FiberDeliveryResponse>;

/** 섬유 납품 대기 수주 목록 API 최종 응답 타입 */
export type ApiResponseListFiberDeliveryPendingResponse = ApiResponse<FiberDeliveryPendingResponse[]>;

/** 섬유 납품현황 수익 집계 API 최종 응답 타입 */
export type ApiResponseFiberDeliveryRevenueResponse = ApiResponse<FiberDeliveryRevenueResponse>;


// ── 섬유 납품 관리 API 함수 ───────────────────────────────────────────────────

export const FiberDeliveryApi = {
    /** 섬유 납품 목록 조회 (deliveryType: NORMAL/FORCED, status: UNCONFIRMED/CONFIRMED/REJECTED/CANCELLED) */
    getList: async (params?: FiberDeliveryListParams): Promise<ApiResponsePageFiberDeliveryResponse> => {
        const res = await apiClient.get('/fiber-deliveries', { params });
        return res.data;
    },

    /** 섬유 납품 상세 조회 (출고 완료된 출고지시서 포함) */
    getDetail: async (deliCode: string): Promise<ApiResponseFiberDeliveryDetailResponse> => {
        const res = await apiClient.get(`/fiber-deliveries/${deliCode}`);
        return res.data;
    },

    /**
     * 섬유 납품 등록 (미확인으로 등록)
     * - 미출고분이 있으면 강제 마감(FORCED)되며 forceReason 필수
     * - deliveryDate / deliveryPlace 생략 시 마지막 출고일 / 마지막 출고지시서 인도 장소 사용
     */
    complete: async (data: FiberDeliveryCompleteRequest): Promise<ApiResponseFiberDeliveryResponse> => {
        const res = await apiClient.post('/fiber-deliveries', data);
        return res.data;
    },

    /**
     * 섬유 납품 수정 (납품일/장소/사유/비고)
     * - 완료(CONFIRMED) 건은 수정 불가
     * - forceReason 은 FORCED 건만 반영되며 비울 수 없음
     */
    update: async (
        deliCode: string,
        data: FiberDeliveryUpdateRequest,
    ): Promise<ApiResponseFiberDeliveryResponse> => {
        const res = await apiClient.put(`/fiber-deliveries/${deliCode}`, data);
        return res.data;
    },

    /**
     * 섬유 납품 취소 (미확인/반려 건만, 사유 선택)
     * - 기존 DELETE 를 대체 — 취소된 건은 이후 아무 처리도 불가
     * - 수주는 미등록 수주 목록으로 돌아가고, 다시 등록하면 새 납품코드 생성
     */
    cancel: async (
        deliCode: string,
        data: FiberDeliveryCancelRequest = {},
    ): Promise<ApiResponseFiberDeliveryResponse> => {
        const res = await apiClient.post(`/fiber-deliveries/${deliCode}/cancel`, data);
        return res.data;
    },

    /** 섬유 납품 확인 (완료 처리, 수주 완료) */
    confirm: async (deliCode: string): Promise<ApiResponseFiberDeliveryResponse> => {
        const res = await apiClient.post(`/fiber-deliveries/${deliCode}/confirm`);
        return res.data;
    },

    /** 섬유 납품 확인 취소 (완료 건을 미확인으로) */
    unconfirm: async (deliCode: string): Promise<ApiResponseFiberDeliveryResponse> => {
        const res = await apiClient.post(`/fiber-deliveries/${deliCode}/unconfirm`);
        return res.data;
    },

    /** 섬유 납품 반려 (미확인 건만, 사유 필수) */
    reject: async (
        deliCode: string,
        data: FiberDeliveryRejectRequest,
    ): Promise<ApiResponseFiberDeliveryResponse> => {
        const res = await apiClient.post(`/fiber-deliveries/${deliCode}/reject`, data);
        return res.data;
    },

    /** 섬유 납품 대기 수주 목록 조회 */
    getPending: async (): Promise<ApiResponseListFiberDeliveryPendingResponse> => {
        const res = await apiClient.get<ApiResponseListFiberDeliveryPendingResponse>('/fiber-deliveries/pending');
        return res.data;
    },

    /**
     * 섬유 납품현황 수익 집계
     * @param params.months 집계 개월 수 (1~24, 이번 달 포함, 생략 시 6)
     * @param params.bpCode 거래처 코드 (생략 시 전체)
     */
    getRevenue: async (params?: FiberDeliveryRevenueParams): Promise<ApiResponseFiberDeliveryRevenueResponse> => {
        const res = await apiClient.get<ApiResponseFiberDeliveryRevenueResponse>('/fiber-deliveries/revenue', {
            params,
        });
        return res.data;
    },
};
