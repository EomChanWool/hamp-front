import { apiClient } from '@/api/apiClient';
import type { ApiResponse } from '@/api/Common';

// 도메인 타입

/** 상단 요약 숫자 */
export interface ProductionSummaryResponse {
    inputQty: number; // 지금 진행중(PROGRESS)인 작업지시들의 누적 원물 투입량(kg) - '오늘' 기준이 아니라 진행중인 작업 전체의 누적값
    inProgressCount: number; // 지금 작업 중인 작업지시 수
    remainingCount: number; // 기준일에 시작 예정인 대기 작업지시 수 (남은 작업)
    delayedCount: number; // 지연 - 예정 시작일이 기준일보다 지났는데 아직 시작하지 않은 작업지시 수
}

/** 수주 내 산출품목별 진행률 */
export interface ProductionOrderLineResponse {
    itemCode: string; // 산출품목 코드
    itemNm: string; // 산출품목명
    unit: string; // 단위 (kg/L 등 품목마다 다름)
    yieldConfirmed: boolean; // 수율 확정 품목 여부 - false(씨드/농축)면 expectedOutputQty/progressPercent는 항상 null이고 화면은 "산출량 미확정"으로 표시해야 함
    expectedOutputQty: number | null; // 예정 산출량 (투입 배분량에 수율을 반영한 예상 산출량, 수율 확정 품목만 - 그 외엔 null)
    producedQty: number; // 생산량 (지금까지 LOT/포장으로 산출 확정된 수량 합)
    progressPercent: number | null; // 진행률(%) = 생산량 ÷ 예정 산출량 x 100, 소수 1자리 (수율 확정 품목만 - 그 외엔 null)
}

/** 진행 중인 수주별 진행률 (납기 빠른 순) */
export interface ProductionOrderResponse {
    orderCode: string; // 수주번호
    bpCode: string; // 거래처 코드
    bpNm: string; // 거래처명
    status: string; // 수주 상태
    dueDate: string | null; // 납기일 (납기 없으면 null)
    dueDays: number | null; // 납기까지 남은 일수 (기준일 기준, 0 = 오늘, 음수 = 지남, 납기 없으면 null)
    workId: string | null; // 작업지시번호 (아직 없으면 null)
    workStatus: string | null; // 작업지시 상태 (WAIT/PROGRESS/DONE/DELAY, 아직 없으면 null)
    instructQtySum: number | null; // 이 작업지시에 입고된 원물 총량(kg) - RAW 그룹 라인이 없으면 null
    inputQty: number | null; // 전처리 실적으로 누적 투입한 원물(kg) - 전처리 실적이 없으면 null
    progressPercent: number | null; // 진행률(%) = 투입 ÷ 입고총량 x 100, 소수 1자리 (instructQtySum이 null이면 null)
    lines: ProductionOrderLineResponse[]; // 산출품목별 진행률 (작업지시가 없으면 빈 배열)
}

/** 담당자별 현황 (작업 중이거나, 기준일에 끝냈거나, 남은 작업이 있는 담당자) */
export interface ProductionManagerResponse {
    managerId: string | null; // 담당자 ID (담당자 미지정 작업지시는 null)
    managerNm: string | null; // 담당자명 (미지정이면 null)
    inProgressCount: number; // 지금 작업 중인 작업지시 수
    performanceCount: number; // 기준일에 끝낸(DONE) 실적 줄 수
    remainingCount: number; // 남은 작업 - 기준일까지 시작 예정인 대기 작업지시 수 (밀린 건 포함)
    inputQty: number; // 이 담당자가 지금 진행중인 작업들의 누적 원물 투입량(kg)
}

/** 지금 작업 중인 작업지시 (기준일과 관계없이 현재 시점, 먼저 시작한 순) */
export interface ProductionRunningWorkResponse {
    workId: string; // 작업지시번호
    orderCode: string; // 수주번호
    bpNm: string; // 거래처명
    instructQtySum: number | null; // 이 작업지시에 입고된 원물 총량(kg)
    performanceCount: number; // 지금까지 실적 줄 수
    inputQty: number | null; // 전처리 실적으로 지금까지 누적 투입한 원물(kg)
    managerId: string | null; // 담당자 ID
    managerNm: string | null; // 담당자명
    startAt: string; // 작업 시작일시 (전처리/건조/생산실적 중 가장 이른 시작시각)
    elapsedMinutes: number; // 경과 시간(분) - 응답 생성 시각 기준
}

/** 식품동 생산현황판 응답 */
export interface ProductionStatusResponse {
    baseDate: string; // 기준일 (요약 숫자와 담당자별 집계의 기준)
    generatedAt: string; // 응답 생성 시각 - 화면의 '마지막 갱신' 표시용
    summary: ProductionSummaryResponse; // 상단 요약 숫자
    orders: ProductionOrderResponse[]; // 진행 중인 수주별 진행률 (납기 빠른 순)
    managers: ProductionManagerResponse[]; // 담당자별 현황
    inProgress: ProductionRunningWorkResponse[]; // 지금 작업 중인 작업지시
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 식품동 생산현황판 조회 API 최종 응답 타입 */
export type ApiResponseProductionStatusResponse = ApiResponse<ProductionStatusResponse>;

// ── 식품동 생산현황판 API 함수 ────────────────────────────────────────────────────

export const ProductionStatusApi = {
    /** 식품동 생산현황판 조회 (date 생략 시 오늘) */
    getStatus: async (params?: {
        date?: string; // 기준일 (YYYY-MM-DD)
    }): Promise<ApiResponseProductionStatusResponse> => {
        const res = await apiClient.get('/production-status', { params });
        return res.data;
    },
};
