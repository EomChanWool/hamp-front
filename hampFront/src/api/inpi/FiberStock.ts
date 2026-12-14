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

/** 포장 발생 구분 (PRODUCTION: 생산 등록, ADJUSTMENT: 재고 조정 증가) */
export type FiberStockPackageOrigin = 'PRODUCTION' | 'ADJUSTMENT';

/**
 * 포장 상태
 * TODO: 백엔드 enum 값 확정되면 리터럴 유니온으로 좁히기
 */
export type FiberStockPackageStatus = string;


// ── 요청 타입 ────────────────────────────────────────────────────────────────

interface FiberStockAdjustmentBase {
    itemCode: string;     // 품목 코드 (인피 원물/생산품)
    note?: string | null; // 비고 (조정 사유, 최대 255자)
}

/** 원물 재고 조정: qty 필수, LOT/포장 없음 */
export interface FiberStockRawAdjustmentRequest extends FiberStockAdjustmentBase {
    direction: FiberStockDirection;
    qty: number;          // 조정 수량(kg) (>= 0.01)
    lotCode?: never;
    packageIds?: never;
    packageQtys?: never;
}

/** 생산품 재고 감소: LOT 선택 후 뺄 포장 ID 목록 전송 */
export interface FiberStockProductDecreaseRequest extends FiberStockAdjustmentBase {
    direction: 'DECREASE';
    lotCode: string;      // 생산품 LOT 번호 (최대 30자)
    packageIds: number[]; // 뺄 포장 ID 목록
    qty?: number;         // 생략 시 서버에서 포장 무게 합계로 계산
    packageQtys?: never;
}

/** 생산품 재고 증가: LOT 선택 후 새 포장 무게 목록 전송 */
export interface FiberStockProductIncreaseRequest extends FiberStockAdjustmentBase {
    direction: 'INCREASE';
    lotCode: string;       // 생산품 LOT 번호 (최대 30자)
    packageQtys: number[]; // 새로 붙일 포장 무게(kg) 목록 (각 >= 0.01)
    qty?: number;          // 생략 시 서버에서 포장 무게 합계로 계산
    packageIds?: never;
}

/** 인피 재고 조정 등록 요청 (원물 / 생산품 감소 / 생산품 증가) */
export type FiberStockAdjustmentRequest =
    | FiberStockRawAdjustmentRequest
    | FiberStockProductDecreaseRequest
    | FiberStockProductIncreaseRequest;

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

/** 인피 생산품 조정 대상 LOT 조회 파라미터 */
export interface FiberStockLotParams {
    itemCode?: string; // 제품 품목코드
    lotCode?: string;  // 제품 LOT 번호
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

/** 인피 생산품 LOT의 재고 포장 */
export interface FiberStockLotPackage {
    packageId: number;                 // 섬유 포장 ID
    packageSeq: number;                // 포장 순번
    packageCode: string;               // 포장 바코드 번호 (라벨 출력용)
    packageQty: number;                // 포장 무게(kg)
    status: FiberStockPackageStatus;   // 포장 상태
    origin: FiberStockPackageOrigin;   // 발생 구분
}

/** 인피 생산품 재고 조정 대상 LOT */
export interface FiberStockLotResponse {
    lotCode: string;           // 제품 LOT 번호
    productItemCode: string;   // 제품 품목코드
    productItemNm: string;     // 제품명
    productionDate: string;    // 생산일 (yyyy-MM-dd)
    orderCode: string;         // 섬유 수주번호
    workId: string;            // 섬유 작업지시 번호
    stockPackageCount: number; // 재고 포장 수
    stockQty: number;          // 재고 중량(kg) = 재고 포장 무게 합계
    adjustedInQty: number;     // 재고 조정 증가량(kg) 합계
    adjustedOutQty: number;    // 재고 조정 감소량(kg) 합계
    packages: FiberStockLotPackage[]; // 재고 포장 목록 - 순번 순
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

/** 인피 생산품 조정 대상 LOT 목록 조회 API 최종 응답 타입 */
export type ApiResponseListFiberStockLotResponse = ApiResponse<FiberStockLotResponse[]>;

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

    /** 인피 생산품 재고 조정 대상 LOT 조회 (재고 포장이 있는 정상 LOT + 포장 목록) */
    getLots: async (
        params?: FiberStockLotParams
    ): Promise<ApiResponseListFiberStockLotResponse> => {
        const res = await apiClient.get('/fiber-stocks/lots', { params });
        return res.data;
    },

    /** 인피 재고이력(로그) 조회 */
    getHistories: async (
        params?: FiberStockHistoryParams
    ): Promise<ApiResponsePageFiberStockHistoryResponse> => {
        const res = await apiClient.get('/fiber-stocks/histories', { params });
        return res.data;
    },

    /** 인피 재고 조정 등록 (원물: qty / 생산품: lotCode + packageIds 또는 packageQtys) */
    adjust: async (
        data: FiberStockAdjustmentRequest
    ): Promise<ApiResponseFiberStockHistoryResponse> => {
        const res = await apiClient.post('/fiber-stocks/adjustments', data);
        return res.data;
    },
};
