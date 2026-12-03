import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

// ── 공통 타입 ────────────────────────────────────────────────────────────────

/** 인피 구분 (0: 원물, 2: 생산품) */
export type FiberStockCategory = 0 | 2;

/** 증감구분 */
export type FiberStockDirection = 'INCREASE' | 'DECREASE';

/** 재고 추이 기간 단위 */
export type FiberStockTrendPeriod = 'month' | 'quarter' | 'year';

/** 처리구분 */
export type FiberStockIoType =
    | '입고'
    | '입고취소'
    | '생산투입'
    | '생산투입취소'
    | '생산입고'
    | '생산입고취소'
    | '출고'
    | '출고취소'
    | '조정';


// ── 요청 타입 ────────────────────────────────────────────────────────────────

/** 인피 재고 조정 등록 요청 */
export interface FiberStockAdjustmentRequest {
    itemCode: string;               // 품목 코드 (인피 원물/생산품)
    direction: FiberStockDirection; // 증감구분
    qty: number;                    // 조정 수량(kg) (>= 0.01)
    note?: string | null;           // 비고 (조정 사유, 최대 255자)
}

/** 인피 재고이력 조회 파라미터 */
export interface FiberStockHistoryParams {
    category?: FiberStockCategory;
    itemCode?: string;
    lotCode?: string;
    ioType?: FiberStockIoType | string;
    processedFrom?: string; // yyyy-MM-dd
    processedTo?: string;   // yyyy-MM-dd
    page?: number;
    size?: number;
    sort?: string | string[]; // 예: 'createdAt,desc'
    [key: string]: any;
}


// ── 응답 타입 ────────────────────────────────────────────────────────────────

/** 인피 품목별 현재 재고 응답 아이템 */
export interface FiberStockResponse {
    itemCode: string;
    itemNm: string;
    category: number; // 구분 (0: 원물, 2: 생산품)
    unit: string;
    currentQty: number;
    lastUpdatedAt: string;
}

/** 인피 재고 추이 포인트 */
export interface FiberStockTrendPoint {
    periodStart: string; // 구간 시작일
    qty: number;         // 그 구간 종료 시점의 재고량
}

/** 인피 품목별 재고 추이 응답 */
export interface FiberStockTrendResponse {
    itemCode: string;
    itemNm: string;
    unit: string;
    period: string; // 기간 단위 (month/quarter/year)
    points: FiberStockTrendPoint[];
}

/** 인피 구분별 재고 요약 아이템 */
export interface FiberStockCategorySummary {
    category: number;         // 구분 (0: 원물, 2: 생산품)
    currentQty: number;       // 그 구분의 현재 재고량 합계
    todayIncreaseQty: number; // 그 구분의 금일 증가량 합계
    todayDecreaseQty: number; // 그 구분의 금일 감소량 합계
}

/** 인피 재고 요약 응답 */
export interface FiberStockSummaryResponse {
    grandTotalQty: number; // 전체 재고량 합계
    categories: FiberStockCategorySummary[];
}

/** 인피 재고이력 응답 아이템 */
export interface FiberStockHistoryResponse {
    sthiId: number;          // 재고이력 ID
    itemCode: string;
    itemNm: string;
    unit: string;
    category: number;        // 구분 (0: 원물, 2: 생산품)
    lotCode: string | null;  // LOT 번호 (입고 LOT FR-… / 제품 LOT FP-…, 수동 조정은 없음)
    ioType: string;          // 처리구분 (입고/입고취소/생산투입/.../조정)
    increaseQty: number;
    decreaseQty: number;
    processedDate: string;
    note: string | null;
    createdAt: string;
}


// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 인피 품목별 현재 재고 조회 API 최종 응답 타입 */
export type ApiResponseListFiberStockResponse = ApiResponse<FiberStockResponse[]>;

/** 인피 품목별 재고 추이 조회 API 최종 응답 타입 */
export type ApiResponseFiberStockTrendResponse = ApiResponse<FiberStockTrendResponse>;

/** 인피 재고 요약 조회 API 최종 응답 타입 */
export type ApiResponseFiberStockSummaryResponse = ApiResponse<FiberStockSummaryResponse>;

/** 인피 재고 조정 단건 응답 API 최종 응답 타입 */
export type ApiResponseFiberStockHistoryResponse = ApiResponse<FiberStockHistoryResponse>;

/** 인피 재고이력 목록 페이징 데이터 타입 */
export type PageFiberStockHistoryResponse = PageResponse<FiberStockHistoryResponse>;

/** 인피 재고이력 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberStockHistoryResponse = ApiResponsePage<FiberStockHistoryResponse>;


// ── 인피 재고현황/재고관리 API 함수 ───────────────────────────────────────────

export const FiberStockApi = {
    /** 인피 품목별 현재 재고 조회 (category 없으면 원물+생산품 전체) */
    getList: async (params?: {
        category?: FiberStockCategory;
        [key: string]: any;
    }): Promise<ApiResponseListFiberStockResponse> => {
        const res = await apiClient.get('/fiber-stocks', { params });
        return res.data;
    },

    /** 인피 품목별 재고 추이 조회 */
    getTrend: async (
        itemCode: string,
        params?: {
            period?: FiberStockTrendPeriod; // 기본값: 'month'
            [key: string]: any;
        }
    ): Promise<ApiResponseFiberStockTrendResponse> => {
        const res = await apiClient.get(
            `/fiber-stocks/${encodeURIComponent(itemCode)}/trend`,
            { params }
        );
        return res.data;
    },

    /** 인피 재고 요약 조회 (원물/생산품별 현재 재고, 금일 증가/감소) */
    getSummary: async (): Promise<ApiResponseFiberStockSummaryResponse> => {
        const res = await apiClient.get('/fiber-stocks/summary');
        return res.data;
    },

    /** 인피 재고이력(로그) 조회 */
    getHistories: async (
        params?: FiberStockHistoryParams
    ): Promise<ApiResponsePageFiberStockHistoryResponse> => {
        const res = await apiClient.get('/fiber-stocks/histories', { params });
        return res.data;
    },

    /** 인피 재고 조정 등록 */
    adjust: async (
        data: FiberStockAdjustmentRequest
    ): Promise<ApiResponseFiberStockHistoryResponse> => {
        const res = await apiClient.post('/fiber-stocks/adjustments', data);
        return res.data;
    },
};
