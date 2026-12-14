import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

// 도메인 상수 및 타입 (Literal Types)

/** 섬유 작업지시 작업상태 */
export type FiberWorkOrderStatus = 'WAITING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

/**
 * [바코드] 스캔 결과 동작
 * - WORK_STARTED : 작업 시작 + 투입 기록 시작
 * - INPUT_OPENED : 투입 기록 시작
 * - INPUT_SCANNED: 원료 기록
 * - INPUT_CLOSED : 투입 기록 마감
 */
export type FiberWorkOrderScanAction = 'WORK_STARTED' | 'INPUT_OPENED' | 'INPUT_SCANNED' | 'INPUT_CLOSED';

/**
 * 섬유 작업지시 목록 조회 요청 파라미터
 * - GET /fiber-work-orders 의 쿼리 파라미터
 */
export interface FiberWorkOrderListParams {
    /** 작업지시번호 */
    workId?: string;
    /** 섬유 수주번호 */
    orderCode?: string;
    /** 거래처 코드 */
    bpCode?: string;
    /** 작업상태 (WAITING/IN_PROGRESS/COMPLETED/CANCELLED) */
    status?: FiberWorkOrderStatus | string;
    /** 담당자 ID */
    managerId?: string;
    /** 예정 작업 시작일 시작 (yyyy-MM-dd) */
    workDateFrom?: string;
    /** 예정 작업 시작일 종료 (yyyy-MM-dd) */
    workDateTo?: string;
    /**
     * 지금 출고지시서를 만들 수 있는 작업지시만 조회할지 여부 (출고지시서 등록 화면의 수주 선택용)
     * - true  : 작업지시 완료 + 수주가 완료/취소 아님 + 아직 출고지시서에 안 실린 포장이 남은 것만
     *           (취소된 출고지시서에 잡혔던 포장은 남은 것으로 침)
     * - false : 전체 조회 (서버 기본값)
     */
    shippableOnly?: boolean;
    /** 페이지 번호 (0부터 시작) */
    page?: number;
    /** 페이지 크기 */
    size?: number;
    /** 정렬 조건 (예: 'workDate,desc') */
    sort?: string | string[];
    [key: string]: any;
}

/** 섬유 작업지시 등록 요청 (수주 1건당 작업지시 1개, 취소 건 제외) */
export interface FiberWorkOrderCreateRequest {
    orderCode: string; // 섬유 임가공 수주번호 (최대 30자) 예: "FSO-0001"
    workDate: string; // 예정 작업 시작일 (작업지시번호 날짜에도 쓰임) 예: "2026-11-26"
    managerId?: string | null; // 담당자 ID (선택, 최대 30자)
    note?: string | null; // 작업 지시사항 및 비고 (최대 255자)
}

/** 섬유 작업지시 수정 요청 */
export interface FiberWorkOrderUpdateRequest {
    workDate?: string | null; // 예정 작업 시작일
    managerId?: string | null; // 담당자 ID (선택, 최대 30자)
    note?: string | null; // 작업 지시사항 및 비고 (최대 255자)
}

/** 섬유 작업지시 작업 완료 요청 (숙성 기간/가습 여부 입력) */
export interface FiberWorkOrderCompleteRequest {
    endAt?: string | null; // 작업 종료일시 - 비워 두면 서버가 지금 시각 사용. 시작일시보다 빠르거나 미래일 수 없음
    agingDays: number; // 숙성 기간(일) 0~365, 숙성하지 않았으면 0
    humidified: boolean; // 가습 여부
}

/** 섬유 작업지시 응답 (목록 아이템 / 등록·수정·시작취소·완료취소·완료·취소·투입마감 공통) */
export interface FiberWorkOrderResponse {
    workId: string; // 작업지시번호(작업지시서 바코드)
    orderCode: string; // 섬유 수주번호
    bpCode: string; // 거래처 코드
    bpNm: string; // 거래처명
    rawItemCode: string; // 투입원료(인피) 품목코드 - 수주 기준
    rawItemNm: string; // 투입원료명
    requestInputQty: number; // 수주 요청 원물 중량(kg) = 제품별 배분 합계
    dueDate: string; // 납기일
    workDate: string; // 예정 작업 시작일
    managerId: string | null; // 담당자 ID
    managerNm: string | null; // 담당자명
    status: FiberWorkOrderStatus | string; // 작업상태
    startAt: string | null; // 작업 시작일시 (현장 작업지시서 바코드 스캔 시점)
    endAt: string | null; // 작업 종료일시 (현장 PC에서 작업 완료 시 입력)
    inputScanStartedAt: string | null; // 원료 투입 스캔 기록 시작일시 (null이 아니면 지금 현장에서 기록 중)
    agingDays: number | null; // 숙성 기간(일) - 작업 완료 시 입력
    humidified: boolean | null; // 가습 여부 - 작업 완료 시 입력
    performanceCount: number; // 실적 줄 수
    inputQty: number; // 실적 실제 투입 합계(kg)
    outputQty: number; // 실적 생산 합계(kg)
    manualLotCount: number; // 수동 등록 LOT 수(취소 제외) - 실적 없이 이 작업지시 아래 올린 LOT
    manualLotQty: number; // 수동 등록 LOT 수량 합계(kg). 실제 생산량 = outputQty + manualLotQty
    note: string | null; // 작업 지시사항 및 비고
    createdAt: string; // 생성 일시
    updatedAt: string; // 수정 일시
}

/** 수주 제품별 배분 대비 실적 */
export interface FiberWorkOrderProductResponse {
    productItemCode: string; // 제품 품목코드
    productItemNm: string; // 제품명
    allocatedQty: number; // 수주에서 이 제품에 배분한 원물(kg) - 계획량
    inputQty: number; // 실적으로 투입한 원물 합계(kg)
    outputQty: number; // 실적 생산 합계(kg)
    remainingQty: number; // 남은 배분량(kg) = 배분 - 투입, 더 투입했으면 음수
}

/** 섬유 작업지시 단건 상세 조회 응답 */
export interface FiberWorkOrderDetailResponse {
    workOrder: FiberWorkOrderResponse; // 작업지시 헤더와 실적 합계
    products: FiberWorkOrderProductResponse[]; // 수주 제품별 배분 대비 실적
}

/** [바코드] 섬유동 작업지시서 / 원료 입고 라벨 스캔 응답 */
export interface FiberWorkOrderScanResponse {
    message: string; // 작업자에게 보여주거나 읽어줄 한 줄 안내
    action: FiberWorkOrderScanAction | string; // [신규] 스캔 결과 동작
    workId: string; // 작업지시번호
    status: FiberWorkOrderStatus | string; // 작업상태
    orderCode: string; // 섬유 수주번호
    bpNm: string; // 거래처명
    startAt: string | null; // 작업 시작일시
    inputScanOpen: boolean; // 투입 기록 중 여부
    receiptLotCode: string | null; // 찍은 입고 LOT 번호 (INPUT_SCANNED일 때)
    scannedCount: number; // 이번 기록에서 찍은 원료 수
    pendingCount: number; // PC 확인 전(미확정) 투입 스캔 수
}

/** 현장에서 찍은 투입 원료(스캔) 응답 */
export interface FiberWorkInputScanResponse {
    scanId: number; // 투입 스캔 ID
    receiptId: number; // 인피 입고 ID (실적 inputs[].receiptId로 그대로 보냄)
    receiptLotCode: string; // 입고 LOT 번호
    rawItemCode: string; // 원물 품목코드
    rawItemNm: string; // 원물명
    receiptQty: number; // 입고 중량(kg)
    remainingQty: number; // 더 투입할 수 있는 중량(kg) - kg 기본값으로 쓸 수 있음
    scannedAt: string; // 현장에서 찍은 일시
    perfId: number | null; // 확정된 실적 줄 ID (null이면 PC 확인 전)
}

/** 실적에 투입할 수 있는 원물 LOT 응답 */
export interface FiberInputReceiptResponse {
    receiptId: number; // 인피 입고 ID
    receiptLotCode: string; // 입고 LOT 번호
    rawItemCode: string; // 원물 품목코드
    rawItemNm: string; // 원물명
    receivedAt: string; // 입고일시
    receiptQty: number; // 입고 중량(kg)
    usedQty: number; // 실적으로 이미 투입된 중량(kg)
    remainingQty: number; // 더 투입할 수 있는 중량(kg)
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 섬유 작업지시 단건/기본 API 최종 응답 타입 */
export type ApiResponseFiberWorkOrderResponse = ApiResponse<FiberWorkOrderResponse>;

/** 섬유 작업지시 상세 조회 API 최종 응답 타입 */
export type ApiResponseFiberWorkOrderDetailResponse = ApiResponse<FiberWorkOrderDetailResponse>;

/** 섬유 작업지시 목록 페이징 데이터 타입 */
export type PageFiberWorkOrderResponse = PageResponse<FiberWorkOrderResponse>;

/** 섬유 작업지시 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberWorkOrderResponse = ApiResponsePage<FiberWorkOrderResponse>;

/** 섬유 작업지시서 / 원료 라벨 스캔 API 최종 응답 타입 */
export type ApiResponseFiberWorkOrderScanResponse = ApiResponse<FiberWorkOrderScanResponse>;

/** 현장 투입 스캔 목록 API 최종 응답 타입 */
export type ApiResponseListFiberWorkInputScanResponse = ApiResponse<FiberWorkInputScanResponse[]>;

/** 투입 가능 원물 LOT 목록 API 최종 응답 타입 */
export type ApiResponseFiberInputReceiptList = ApiResponse<FiberInputReceiptResponse[]>;

// ── 섬유 작업지시 관리 API 함수 ────────────────────────────────────────────────────

export const FiberWorkOrderApi = {
    /**
     * 섬유 작업지시 목록 조회 (페이징 및 검색 조건)
     * @param params.shippableOnly true면 지금 출고지시서를 만들 수 있는 작업지시만 (출고지시서 등록 화면용)
     */
    getList: async (params?: FiberWorkOrderListParams): Promise<ApiResponsePageFiberWorkOrderResponse> => {
        const res = await apiClient.get('/fiber-work-orders', { params });
        return res.data;
    },

    /** 섬유 작업지시 단건 상세 조회 */
    getDetail: async (workId: string): Promise<ApiResponseFiberWorkOrderDetailResponse> => {
        const res = await apiClient.get(`/fiber-work-orders/${workId}`);
        return res.data;
    },

    /** 섬유 작업지시 등록 */
    create: async (data: FiberWorkOrderCreateRequest): Promise<ApiResponseFiberWorkOrderResponse> => {
        const res = await apiClient.post('/fiber-work-orders', data);
        return res.data;
    },

    /** 섬유 작업지시 수정 */
    update: async (workId: string, data: FiberWorkOrderUpdateRequest): Promise<ApiResponseFiberWorkOrderResponse> => {
        const res = await apiClient.put(`/fiber-work-orders/${workId}`, data);
        return res.data;
    },

    /** 섬유 작업지시 삭제 */
    delete: async (workId: string): Promise<ApiResponse<string>> => {
        const res = await apiClient.delete(`/fiber-work-orders/${workId}`);
        return res.data;
    },

    /**
     * [바코드] 섬유동 작업지시서 / 원료 입고 라벨 스캔
     * - 작업지시서 스캔: 작업 시작(WORK_STARTED) 또는 투입 기록 시작/마감(INPUT_OPENED / INPUT_CLOSED)
     * - 원료 입고 라벨 스캔: 투입 원료 기록(INPUT_SCANNED)
     */
    scan: async (code: string): Promise<ApiResponseFiberWorkOrderScanResponse> => {
        const res = await apiClient.post('/fiber-work-orders/scan', null, {
            params: { code },
        });
        return res.data;
    },

    /** 섬유 작업지시 시작 취소 (잘못 스캔한 경우) */
    revertStart: async (workId: string): Promise<ApiResponseFiberWorkOrderResponse> => {
        const res = await apiClient.post(`/fiber-work-orders/${workId}/revert-start`);
        return res.data;
    },

    /** 섬유 작업지시 작업 완료 (숙성 기간/가습 여부 입력) */
    complete: async (workId: string, data: FiberWorkOrderCompleteRequest): Promise<ApiResponseFiberWorkOrderResponse> => {
        const res = await apiClient.post(`/fiber-work-orders/${workId}/complete`, data);
        return res.data;
    },

    /** 섬유 작업지시 완료 취소 (재개) */
    reopen: async (workId: string): Promise<ApiResponseFiberWorkOrderResponse> => {
        const res = await apiClient.post(`/fiber-work-orders/${workId}/reopen`);
        return res.data;
    },

    /** 섬유 작업지시 취소 */
    cancel: async (workId: string): Promise<ApiResponseFiberWorkOrderResponse> => {
        const res = await apiClient.post(`/fiber-work-orders/${workId}/cancel`);
        return res.data;
    },

    /** 원료 투입 스캔 기록 마감 (현장에서 마감 스캔을 빠뜨린 경우) */
    closeInputScan: async (workId: string): Promise<ApiResponseFiberWorkOrderResponse> => {
        const res = await apiClient.post(`/fiber-work-orders/${workId}/close-input-scan`);
        return res.data;
    },

    /**
     * 현장에서 찍은 투입 원료 목록 조회
     * @param pendingOnly true(기본값)면 PC 확인 전(미확정) 스캔만 조회
     */
    getInputScans: async (workId: string, pendingOnly: boolean = true): Promise<ApiResponseListFiberWorkInputScanResponse> => {
        const res = await apiClient.get(`/fiber-work-orders/${workId}/input-scans`, {
            params: { pendingOnly },
        });
        return res.data;
    },

    /** 현장 투입 스캔 삭제 (잘못 찍은 원료) */
    deleteInputScan: async (workId: string, scanId: number): Promise<ApiResponse<string>> => {
        const res = await apiClient.delete(`/fiber-work-orders/${workId}/input-scans/${scanId}`);
        return res.data;
    },

    /** 실적에 투입할 수 있는 원물 LOT 목록 조회 */
    getInputReceipts: async (workId: string): Promise<ApiResponseFiberInputReceiptList> => {
        const res = await apiClient.get(`/fiber-work-orders/${workId}/input-receipts`);
        return res.data;
    },
};
