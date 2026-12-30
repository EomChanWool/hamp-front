import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

/** LOT 목록 조회 아이템 응답 */
export interface LotResponse {
    lotCode: string;
    perfId: number;
    itemCode: string;
    itemNm: string;
    unit: string;
    productionDate: string;
    productionQty: number;
    currentStatus: string;
    shipYn: number;
    labelPrintYn: number;
    createdAt: string;
}

/** LOT 라벨프린터 요청 */
export interface LotLabelPrintRequest {
    lotCodes: string[];
}

/** LOT 박스(포장) 목록 조회 아이템 응답 - 최종공정 산출 시 boxQty 만큼 LOT 하나에 박스가 생긴다 */
export interface LotBoxResponse {
    /** 박스 코드 (LOT번호-순번, 라벨 바코드 값) */
    boxCode: string;
    lotCode: string;
    /** 박스 순번 (1부터) */
    boxSeq: number;
    /** 같은 LOT의 전체 박스 수 */
    boxCount: number;
    itemCode: string;
    itemNm: string;
    unit: string;
    qty: number;
    productionDate: string;
    /** 0 = 미출고, 1 = 출고완료 */
    shipYn: number;
    /** 0 = 미출력, 1 = 출력완료 */
    labelPrintYn: number;
    createdAt: string;
}

/** LOT 박스 목록 조회 파라미터 (sort 가능: boxCode, lotCode, boxSeq, labelPrintYn, createdAt) */
export interface LotBoxListParams {
    /** 박스코드 또는 LOT번호 부분 검색 */
    keyword?: string;
    shipYn?: number;
    labelPrintYn?: number;
    productionDateFrom?: string;
    productionDateTo?: string;
    page?: number;
    size?: number;
    sort?: string[];
}

/** LOT 박스 라벨프린터 요청 */
export interface LotBoxLabelPrintRequest {
    boxCodes: string[];
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** LOT 단건/기본 응답 API 최종 응답 타입 */
export type ApiResponseLotResponse = ApiResponse<LotResponse>;

/** LOT 목록 페이징 데이터 타입 */
export type PageLotResponse = PageResponse<LotResponse>;

/** LOT 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageLotResponse = ApiResponsePage<LotResponse>;

/** LOT 박스 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageLotBoxResponse = ApiResponsePage<LotBoxResponse>;

// ── LOT 관리 API 함수 ────────────────────────────────────────────────────────

export const LotApi = {
    /** LOT 목록 조회 (페이징 및 검색 조건) */
    getList: async (params?: {
        lotCode?: string;
        shipYn?: number;
        productionDateFrom?: string;
        productionDateTo?: string;
        page?: number;
        size?: number;
        sort?: string[];
        [key: string]: any;
    }): Promise<ApiResponsePageLotResponse> => {
        const res = await apiClient.get('/lots', { params });
        return res.data;
    },

    /** LOT 단건 조회 */
    getDetail: async (lotCode: string): Promise<ApiResponseLotResponse> => {
        const res = await apiClient.get(`/lots/${lotCode}`);
        return res.data;
    },

    /** 선택한 LOT 라벨 출력 처리 */
    putLabelPrint: async (data: LotLabelPrintRequest): Promise<ApiResponse<string>> => {
        const res = await apiClient.put('/lots/label-print', data);
        return res.data;
    },

    /** LOT 박스 목록 조회 (사무동 라벨링 화면용) */
    getBoxList: async (params?: LotBoxListParams): Promise<ApiResponsePageLotBoxResponse> => {
        const res = await apiClient.get('/lots/boxes', { params });
        return res.data;
    },

    /** 선택한 LOT 박스 라벨 출력 처리 (출력 후 발급 여부를 완료로 변경) */
    putBoxLabelPrint: async (data: LotBoxLabelPrintRequest): Promise<ApiResponse<string>> => {
        const res = await apiClient.put('/lots/boxes/label-print', data);
        return res.data;
    },
}
