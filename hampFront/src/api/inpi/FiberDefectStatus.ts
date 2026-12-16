import { apiClient } from '@/api/apiClient';
import type { ApiResponse } from '@/api/Common';

// ── 요청 타입 ────────────────────────────────────────────────────────────────

/** 인피 불량현황판 조회 파라미터 */
export interface FiberDefectStatusParams {
    date?: string; // 기준일 (yyyy-MM-dd) - 생략 시 오늘
    year?: number; // 월별 추이 연도 - 생략 시 기준일의 연도
    [key: string]: any;
}


// ── 응답 타입 ────────────────────────────────────────────────────────────────

/** 오늘 등록된 불량 목록 아이템 */
export interface FiberDefectStatusTodayItem {
    defectId: number;         // 섬유 불량 ID
    defectNo: string;         // 불량번호 (FD-yyyyMMdd-NN)
    createdAt: string;        // 등록일시
    lotCode: string;          // 제품 LOT 번호
    productItemCode: string;  // 제품 품목코드
    productItemNm: string;    // 제품명
    defCode: string;          // 불량코드
    defNm: string;            // 불량명
    defectQty: number;        // 불량 중량(kg)
    note: string | null;      // 비고
    registeredByNm: string;   // 등록자명
}

/** 오늘의 불량 */
export interface FiberDefectStatusToday {
    count: number;                       // 오늘 등록 건수
    qty: number;                         // 오늘 불량 중량(kg)
    lotCount: number;                    // 오늘 불량이 등록된 LOT 수
    yesterdayCount: number;              // 어제 등록 건수 - 증감 표시용
    yesterdayQty: number;                // 어제 불량 중량(kg)
    items: FiberDefectStatusTodayItem[]; // 오늘 등록된 불량 목록 (최근 순)
}

/** 유형(불량코드)별 불량 아이템 */
export interface FiberDefectStatusType {
    defCode: string; // 불량코드
    defNm: string;   // 불량명
    defType: string; // 불량유형
    count: number;   // 건수
    qty: number;     // 불량 중량(kg)
    ratio: number;   // 기간 내 불량 중량 중 비율(%)
}

/** 기간별 유형(불량코드)별 불량 (이번 주/이번 달/올해 공통) */
export interface FiberDefectStatusPeriod {
    from: string;                   // 기간 시작일 (yyyy-MM-dd)
    to: string;                     // 기간 끝일 (yyyy-MM-dd) = 기준일
    totalCount: number;             // 기간 내 건수
    totalQty: number;               // 기간 내 불량 중량(kg)
    types: FiberDefectStatusType[]; // 불량코드별 (불량 중량 많은 순)
}

/** 월별 불량 추이 아이템 */
export interface FiberDefectStatusMonth {
    month: number;         // 월 (1~12)
    count: number;         // 건수
    qty: number;           // 불량 중량(kg)
    prevYearCount: number; // 전년 같은 달 건수
    prevYearQty: number;   // 전년 같은 달 불량 중량(kg)
}

/** 연간 월별 불량 추이 (전년 같은 달과 비교) */
export interface FiberDefectStatusTrend {
    year: number;                     // 연도
    totalCount: number;               // 연간 건수
    totalQty: number;                 // 연간 불량 중량(kg)
    prevYearTotalCount: number;       // 전년 건수 (전년 같은 기간이 아니라 전년 전체)
    prevYearTotalQty: number;         // 전년 불량 중량(kg)
    months: FiberDefectStatusMonth[]; // 1~12월 (데이터 없는 달은 0)
}

/** 인피 불량현황판 응답 */
export interface FiberDefectStatusResponse {
    baseDate: string;               // 기준일 (yyyy-MM-dd) - 오늘 / 주·월·년 기간의 기준
    generatedAt: string;            // 응답 생성 시각 - '마지막 갱신' 표시용
    today: FiberDefectStatusToday;  // 오늘의 불량
    week: FiberDefectStatusPeriod;  // 유형별 불량 - 이번 주 (월요일~기준일)
    month: FiberDefectStatusPeriod; // 유형별 불량 - 이번 달 (1일~기준일)
    year: FiberDefectStatusPeriod;  // 유형별 불량 - 올해 (1월 1일~기준일)
    trend: FiberDefectStatusTrend;  // 연간 월별 불량 추이 (전년 같은 달과 비교)
}


// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 인피 불량현황판 조회 API 최종 응답 타입 */
export type ApiResponseFiberDefectStatusResponse = ApiResponse<FiberDefectStatusResponse>;


// ── 섬유 인피 불량현황판 API 함수 ─────────────────────────────────────────────

export const FiberDefectStatusApi = {
    /** 인피 불량현황판 조회 (date 생략 시 오늘, year 생략 시 기준일의 연도) */
    getStatus: async (
        params?: FiberDefectStatusParams
    ): Promise<ApiResponseFiberDefectStatusResponse> => {
        const res = await apiClient.get('/fiber-defect-status', { params });
        return res.data;
    },
};
