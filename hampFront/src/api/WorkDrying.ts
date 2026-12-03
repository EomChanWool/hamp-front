import { apiClient } from '@/api/apiClient';
import type { ApiResponse } from '@/api/Common';

/**
 * 건조 작업 API (WorkDrying)
 * - 태블릿 작업자 화면에서 쓰는 /work-performances/{workId}/drying/** 엔드포인트 모음
 * - 일반 공정 시작/종료(라인 단위)는 WorkPerformance.ts 에서 관리한다
 */

/** 건조 작업시작 요청 (투입량 등록) */
export interface WorkDryingStartRequest {
    /** 건조실 투입 헴프박 수량(kg) - 예: 14.2 */
    inputQty: number;
}

/** 건조 작업완료 요청 (산출량 등록) */
export interface WorkDryingCompleteRequest {
    /** 건조헴프박 산출수량(kg) - 투입량보다 줄어드는 게 정상(수분 손실) - 예: 13.5 */
    outputQty: number;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 건조 작업시작 API 최종 응답 타입 (data 없음) */
export type ApiResponseWorkDryingStart = ApiResponse<null>;

/**
 * 건조 작업완료 API 최종 응답 타입
 * - Swagger 예시상 data 가 string 으로 내려온다 (내용이 없으면 null)
 */
export type ApiResponseWorkDryingComplete = ApiResponse<string | null>;

// ── 건조 작업 API 함수 ────────────────────────────────────────────────────────

export const WorkDryingApi = {
    /**
     * 건조 작업시작 (투입량 등록)
     */
    startDrying: async (
        workId: string,
        data: WorkDryingStartRequest,
    ): Promise<ApiResponseWorkDryingStart> => {
        const res = await apiClient.post(
            `/work-performances/${encodeURIComponent(workId)}/drying/start`,
            data,
        );
        return res.data;
    },

    /**
     * 건조 작업완료 (산출량 등록)
     */
    completeDrying: async (
        workId: string,
        data: WorkDryingCompleteRequest,
    ): Promise<ApiResponseWorkDryingComplete> => {
        const res = await apiClient.post(
            `/work-performances/${encodeURIComponent(workId)}/drying/complete`,
            data,
        );
        return res.data;
    },
};
