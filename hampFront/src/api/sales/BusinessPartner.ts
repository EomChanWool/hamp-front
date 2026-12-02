import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

// ── 소속 구분 ────────────────────────────────────────────────────────────────

/** 거래처 소속 - FOOD(식품, 씨드영업관리) / FIBER(섬유, 인피영업관리) */
export const BP_DIVISION = {
    FOOD: 'FOOD',
    FIBER: 'FIBER',
} as const;

export type BpDivision = (typeof BP_DIVISION)[keyof typeof BP_DIVISION];

/** 소속 표시 라벨 */
export const BP_DIVISION_LABEL: Record<BpDivision, string> = {
    FOOD: '식품',
    FIBER: '섬유',
};

// ── 요청/응답 타입 ────────────────────────────────────────────────────────────

/** 거래처 등록 요청 */
export interface BusinessPartnerCreateRequest {
    bpCode: string;
    /** 소속 (등록 후 변경 불가) */
    bpDivision: BpDivision;
    bpNm?: string | null;
    ceoNm?: string | null;
    phone?: string | null;
    address?: string | null;
    managerNm?: string | null;
    managerPhone?: string | null;
}

/** 거래처 정보 수정 요청 (소속은 변경 불가하므로 포함하지 않음) */
export interface BusinessPartnerUpdateRequest {
    bpNm?: string | null;
    ceoNm?: string | null;
    phone?: string | null;
    address?: string | null;
    managerNm?: string | null;
    managerPhone?: string | null;
}

/** 거래처 응답 */
export interface BusinessPartnerResponse {
    bpCode: string;
    bpDivision: BpDivision;
    bpNm: string;
    ceoNm: string;
    phone: string;
    address: string;
    managerNm: string;
    managerPhone: string;
    createdAt: string;
    updatedAt: string;
}

/** 거래처 옵션 조회 응답 */
export interface BusinessPartnerOptionResponse {
    bpCode: string;
    bpNm: string;
}

/** 거래처 목록 조회 파라미터 */
export interface BusinessPartnerListParams {
    division?: BpDivision;
    bpCode?: string;
    bpNm?: string;
    ceoNm?: string;
    page?: number;
    size?: number;
    sort?: string[];
    [key: string]: any;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 거래처 단건/기본 응답 API 최종 응답 타입 */
export type ApiResponseBusinessPartnerResponse = ApiResponse<BusinessPartnerResponse>;

/** 거래처 목록 페이징 데이터 타입 */
export type PageBusinessPartnerResponse = PageResponse<BusinessPartnerResponse>;

/** 거래처 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageBusinessPartnerResponse = ApiResponsePage<BusinessPartnerResponse>;

/** 거래처 옵션 목록 API 최종 응답 타입 */
export type ApiResponseListBusinessPartnerOptionResponse = ApiResponse<BusinessPartnerOptionResponse[]>;

// ── 거래처 관리 API 함수 ────────────────────────────────────────────────────────

export const BusinessPartnerApi = {
    /** 거래처 목록 조회 (division=FOOD/FIBER로 소속별) */
    getList: async (params?: BusinessPartnerListParams): Promise<ApiResponsePageBusinessPartnerResponse> => {
        const res = await apiClient.get('/business-partners', { params });
        return res.data;
    },

    /** 거래처 단건 상세 조회 */
    getDetail: async (bpCode: string): Promise<ApiResponseBusinessPartnerResponse> => {
        const res = await apiClient.get(`/business-partners/${encodeURIComponent(bpCode)}`);
        return res.data;
    },

    /** 거래처 등록 */
    create: async (data: BusinessPartnerCreateRequest): Promise<ApiResponseBusinessPartnerResponse> => {
        const res = await apiClient.post('/business-partners', data);
        return res.data;
    },

    /** 거래처 수정 */
    update: async (bpCode: string, data: BusinessPartnerUpdateRequest): Promise<ApiResponseBusinessPartnerResponse> => {
        const res = await apiClient.put(`/business-partners/${encodeURIComponent(bpCode)}`, data);
        return res.data;
    },

    /** 거래처 삭제 */
    delete: async (bpCode: string): Promise<ApiResponse<string>> => {
        const res = await apiClient.delete(`/business-partners/${encodeURIComponent(bpCode)}`);
        return res.data;
    },

    /** 거래처 셀렉트 옵션 조회 (division 생략 시 전체) */
    getOptions: async (division?: BpDivision): Promise<ApiResponseListBusinessPartnerOptionResponse> => {
        const res = await apiClient.get<ApiResponseListBusinessPartnerOptionResponse>('/business-partners/options', {
            params: division ? { division } : undefined,
        });
        return res.data;
    },
};
