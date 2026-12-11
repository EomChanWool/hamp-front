import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

/** 인피(섬유) 입고 상태 (NORMAL: 정상, CANCELLED: 취소) */
export type FiberReceiptStatus = 'NORMAL' | 'CANCELLED';

/** 목록 조회 상태 필터 (생략 시 NORMAL만, CANCELLED: 취소만, ALL: 전체) */
export type FiberReceiptStatusFilter = FiberReceiptStatus | 'ALL';

/** 인피(섬유) 입고 등록 요청 */
export interface FiberReceiptCreateRequest {
  /** 원물 소유자 거래처코드 (최대 30자) */
  bpCode: string;
  /** 섬유 임가공 수주번호 (선택, 최대 30자) */
  orderCode?: string;
  /** 입고 원료 품목코드 (최대 30자) */
  rawItemCode: string;
  /** 입고 시 계량한 인피 실중량(kg), 0 이상 */
  receiptQty: number;
  /** 보관 창고코드 (선택, 최대 30자) */
  storId?: string;
  /** 실제 입고일시 */
  receivedAt: string;
  /** 비고 (최대 255자) */
  note?: string;
}

/** 인피(섬유) 입고 수정 요청 */
export type FiberReceiptUpdateRequest = FiberReceiptCreateRequest;

/** 인피(섬유) 입고 취소 요청 (투입 전 입고만 취소 가능) */
export interface FiberReceiptCancelRequest {
  /** 취소 사유 (선택, 최대 255자) */
  cancelReason?: string;
}

/** 인피(섬유) 입고 응답 */
export interface FiberReceiptResponse {
  receiptId: number;
  /** 입고 LOT 번호 (라벨 바코드 값) */
  receiptLotCode: string;
  bpCode: string;
  bpNm: string | null;
  orderCode: string | null;
  rawItemCode: string;
  rawItemNm: string | null;
  unit: string | null;
  receiptQty: number;
  storId: string | null;
  receivedAt: string;
  receivedBy: string | null;
  labelPrinted: boolean;
  /** 상태 (NORMAL: 정상, CANCELLED: 취소) */
  status: FiberReceiptStatus;
  note: string | null;
  /** 취소 사유 */
  cancelReason: string | null;
  /** 취소자 ID */
  cancelledBy: string | null;
  /** 취소 일시 */
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 인피(섬유) 입고 목록 조회 파라미터 */
export interface FiberReceiptListParams {
  receiptLotCode?: string;
  bpCode?: string;
  orderCode?: string;
  rawItemCode?: string;
  labelPrinted?: boolean;
  receivedAtFrom?: string;
  receivedAtTo?: string;
  /** 상태 필터: 생략 시 NORMAL(정상)만, CANCELLED(취소)만, ALL(전체) */
  status?: FiberReceiptStatusFilter;
  page?: number;
  size?: number;
  sort?: string | string[];
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

export type ApiResponseFiberReceiptResponse = ApiResponse<FiberReceiptResponse>;

export type PageFiberReceiptResponse = PageResponse<FiberReceiptResponse>;

export type ApiResponsePageFiberReceiptResponse = ApiResponsePage<FiberReceiptResponse>;

// ── 인피 입고 API 함수 ────────────────────────────────────────────────────────

export const FiberReceiptApi = {
  /** 인피 입고 목록 조회 (status 생략 시 정상 건만) */
  getList: async (params?: FiberReceiptListParams): Promise<ApiResponsePageFiberReceiptResponse> => {
    const res = await apiClient.get<ApiResponsePageFiberReceiptResponse>('/fiber-receipts', { params });
    return res.data;
  },

  /** 인피 입고 단건 조회 */
  getDetail: async (receiptId: number): Promise<ApiResponseFiberReceiptResponse> => {
    const res = await apiClient.get<ApiResponseFiberReceiptResponse>(`/fiber-receipts/${receiptId}`);
    return res.data;
  },

  /** 인피 입고 등록 */
  create: async (data: FiberReceiptCreateRequest): Promise<ApiResponseFiberReceiptResponse> => {
    const res = await apiClient.post<ApiResponseFiberReceiptResponse>('/fiber-receipts', data);
    return res.data;
  },

  /** 인피 입고 수정 */
  update: async (receiptId: number, data: FiberReceiptUpdateRequest): Promise<ApiResponseFiberReceiptResponse> => {
    const res = await apiClient.put<ApiResponseFiberReceiptResponse>(`/fiber-receipts/${receiptId}`, data);
    return res.data;
  },

  /** 인피 입고 취소 (투입 전 입고만, 사유 선택) */
  cancel: async (receiptId: number, data: FiberReceiptCancelRequest = {}): Promise<ApiResponseFiberReceiptResponse> => {
    const res = await apiClient.post<ApiResponseFiberReceiptResponse>(`/fiber-receipts/${receiptId}/cancel`, data);
    return res.data;
  },

  /** 인피 입고 LOT 라벨 인쇄 완료 표시 */
  markPrinted: async (receiptIds: number[]): Promise<ApiResponse<string>> => {
    const res = await apiClient.post<ApiResponse<string>>('/fiber-receipts/mark-printed', receiptIds);
    return res.data;
  },
};
