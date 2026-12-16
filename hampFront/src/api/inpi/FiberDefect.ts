import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

// ── 요청 타입 ────────────────────────────────────────────────────────────────

/** 섬유 불량 등록 요청 (재고 미반영) */
export interface FiberDefectCreateRequest {
    lotCode: string;      // 제품 LOT 번호 (최대 30자) - getLotOptions 목록의 LOT
    defCode: string;      // 불량코드 (최대 30자) - 기준관리 불량코드 (/defects/options)
    defectQty: number;    // 불량 중량(kg) (>= 0.01)
    note?: string | null; // 비고 (조치 내용 등, 최대 255자)
}

/** 섬유 불량 수정 요청 (LOT 출고 전만 가능, LOT 변경 불가) */
export interface FiberDefectUpdateRequest {
    defCode: string;      // 불량코드 (최대 30자)
    defectQty: number;    // 불량 중량(kg) (>= 0.01)
    note?: string | null; // 비고 (조치 내용 등, 최대 255자)
}

/** 섬유 불량 목록 조회 파라미터 */
export interface FiberDefectListParams {
    defectNo?: string;       // 불량번호 (FD-yyyyMMdd-NN)
    lotCode?: string;        // 제품 LOT 번호
    itemCode?: string;       // 제품 품목코드
    defCode?: string;        // 불량코드
    orderCode?: string;      // 섬유 수주번호
    bpCode?: string;         // 거래처 코드
    registeredFrom?: string; // yyyy-MM-dd
    registeredTo?: string;   // yyyy-MM-dd
    page?: number;
    size?: number;
    sort?: string | string[]; // 예: 'createdAt,desc'
    [key: string]: any;
}

/** 불량 등록 가능 LOT 조회 파라미터 */
export interface FiberDefectLotOptionParams {
    itemCode?: string; // 제품 품목코드
    lotCode?: string;  // 제품 LOT 번호
    [key: string]: any;
}


// ── 응답 타입 ────────────────────────────────────────────────────────────────

/** 섬유 불량 응답 (상세/목록/등록/수정 공통) */
export interface FiberDefectResponse {
    defectId: number;         // 섬유 불량 ID
    defectNo: string;         // 불량번호 (FD-yyyyMMdd-NN)
    lotCode: string;          // 제품 LOT 번호
    productItemCode: string;  // 제품 품목코드
    productItemNm: string;    // 제품명
    productionDate: string;   // 생산일 (yyyy-MM-dd)
    orderCode: string | null; // 섬유 수주번호 (수동 LOT은 없을 수 있음)
    bpCode: string | null;    // 거래처 코드 (수동 LOT은 없을 수 있음)
    bpNm: string | null;      // 거래처명 (수동 LOT은 없을 수 있음)
    workId: string | null;    // 섬유 작업지시 번호 (수동 LOT은 없을 수 있음)
    defCode: string;          // 불량코드
    defNm: string;            // 불량명
    defType: string;          // 불량유형
    defectQty: number;        // 불량 중량(kg)
    note: string | null;      // 비고
    registeredBy: string;     // 등록자 ID
    registeredByNm: string;   // 등록자명
    createdAt: string;        // 등록일시
    updatedAt: string;        // 수정일시
    editable: boolean;        // 수정/삭제 가능 여부 (LOT이 아직 출고 전일 때만 true)
}

/** 불량 등록 가능 LOT 셀렉트 아이템 */
export interface FiberDefectLotOptionResponse {
    lotCode: string;          // 제품 LOT 번호
    productItemCode: string;  // 제품 품목코드
    productItemNm: string;    // 제품명
    productionDate: string;   // 생산일 (yyyy-MM-dd)
    orderCode: string | null; // 섬유 수주번호 (수동 LOT은 없을 수 있음)
    bpCode: string | null;    // 거래처 코드 (수동 LOT은 없을 수 있음)
    bpNm: string | null;      // 거래처명 (수동 LOT은 없을 수 있음)
    workId: string | null;    // 섬유 작업지시 번호 (수동 LOT은 없을 수 있음)
    lotQty: number;           // LOT 수량(kg) - 생산 등록 기준
    unshippedQty: number;     // 출고 전 중량(kg) = 출고완료되지 않은 포장 무게 합계 (재고조정으로 뺀 포장 포함)
    defectQty: number;        // 이미 등록된 불량 중량(kg)
    availableQty: number;     // 더 등록할 수 있는 불량 중량(kg) = 출고 전 중량 - 등록된 불량
}


// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 섬유 불량 단건(상세/등록/수정) API 최종 응답 타입 */
export type ApiResponseFiberDefectResponse = ApiResponse<FiberDefectResponse>;

/** 섬유 불량 삭제 API 최종 응답 타입 */
export type ApiResponseFiberDefectDelete = ApiResponse<string>;

/** 불량 등록 가능 LOT 목록 조회 API 최종 응답 타입 */
export type ApiResponseListFiberDefectLotOptionResponse = ApiResponse<FiberDefectLotOptionResponse[]>;

/** 섬유 불량 목록 페이징 데이터 타입 */
export type PageFiberDefectResponse = PageResponse<FiberDefectResponse>;

/** 섬유 불량 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberDefectResponse = ApiResponsePage<FiberDefectResponse>;


// ── 섬유 인피 불량 등록 API 함수 ──────────────────────────────────────────────

export const FiberDefectApi = {
    /** 섬유 불량 목록 조회 */
    getList: async (
        params?: FiberDefectListParams
    ): Promise<ApiResponsePageFiberDefectResponse> => {
        const res = await apiClient.get('/fiber-defects', { params });
        return res.data;
    },

    /** 섬유 불량 상세 조회 */
    getDetail: async (defectId: number): Promise<ApiResponseFiberDefectResponse> => {
        const res = await apiClient.get(`/fiber-defects/${defectId}`);
        return res.data;
    },

    /** 불량 등록 가능 LOT 셀렉트 (출고완료되지 않은 포장이 있고 등록 가능 중량이 남은 정상 LOT) */
    getLotOptions: async (
        params?: FiberDefectLotOptionParams
    ): Promise<ApiResponseListFiberDefectLotOptionResponse> => {
        const res = await apiClient.get('/fiber-defects/lot-options', { params });
        return res.data;
    },

    /** 섬유 불량 등록 (LOT + 불량코드 + 불량 kg + 비고, 재고 미반영) */
    create: async (
        data: FiberDefectCreateRequest
    ): Promise<ApiResponseFiberDefectResponse> => {
        const res = await apiClient.post('/fiber-defects', data);
        return res.data;
    },

    /** 섬유 불량 수정 (불량코드/kg/비고, LOT 출고 전만) */
    update: async (
        defectId: number,
        data: FiberDefectUpdateRequest
    ): Promise<ApiResponseFiberDefectResponse> => {
        const res = await apiClient.put(`/fiber-defects/${defectId}`, data);
        return res.data;
    },

    /** 섬유 불량 삭제 (LOT 출고 전만) */
    delete: async (defectId: number): Promise<ApiResponseFiberDefectDelete> => {
        const res = await apiClient.delete(`/fiber-defects/${defectId}`);
        return res.data;
    },
};
