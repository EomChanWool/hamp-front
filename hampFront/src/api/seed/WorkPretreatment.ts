import { apiClient } from '@/api/apiClient';
import type { ApiResponse } from '@/api/Common';

/* ============================================================================
 * WorkPretreatment — 작업지시 단위 전처리 작업 API
 * (작업지시 목록 → 상세 → 탈각씨드(전처리) 라인에서 사용)
 *
 * Swagger: /api/work-performances/...
 *   GET  /work-performances/pretreatment?status=          전처리 대기중/작업중 작업지시 목록
 *   GET  /work-performances/pretreatment/{workId}         전처리 작업지시 단건 (스캔된 입고건 포함)
 *   POST /work-performances/{workId}/pretreatment/scan-receipt   입고라벨 스캔
 *   POST /work-performances/{workId}/pretreatment/start          전처리 작업시작 (WAITING → PROGRESS)
 *   POST /work-performances/{workId}/pretreatment/complete       전처리 작업완료 (PROGRESS → DONE)
 *
 * ========================================================================== */

/** 진행상태 (Swagger 설명: WAITING / PROGRESS / DONE) */
export type WorkPretreatmentStatus = 'WAITING' | 'PROGRESS' | 'DONE';

/** 스캔된 입고건 */
export interface WorkPretreatmentReceiptResponse {
  /** 입고건 ID */
  receiptId: number;
  /** 품목코드 */
  itemCode: string;
  /** 스캔 당시 입고건 수량 스냅샷 */
  inputQty: number;
  /** 스캔 일시 */
  scannedAt: string;
}

/** 전처리 대기중/작업중 작업지시 목록 한 건 */
export interface WorkPretreatmentListItemResponse {
  workId: string;
  workDate: string;
  orderCode: string | null;
  bpCode: string | null;
  bpNm: string | null;
  /** RAW 그룹 라인 지시수량 합계(목표) */
  instructQtySum: number;
  /** 입고라벨 누적 스캔 수량 */
  inputQty: number;
  status: WorkPretreatmentStatus | string;
  /** 작업 시작 일시 (시작 전이면 null) */
  startAt: string | null;
}

/** 전처리 작업지시 단건 (스캔된 입고건 목록 포함) */
export interface WorkPretreatmentDetailResponse extends WorkPretreatmentListItemResponse {
  receipts: WorkPretreatmentReceiptResponse[];
}

/** 입고라벨 스캔 요청 */
export interface WorkPretreatmentScanReceiptRequest {
  /** 입고라벨 QR 문자열 (1자 이상) */
  code: string;
}

/** 입고라벨 스캔 응답 */
export interface WorkPretreatmentScanReceiptResponse {
  /** 입고라벨 누적 스캔 수량 */
  inputQty: number;
  /** RAW 그룹 라인 지시수량 합계(목표) */
  instructQtySum: number;
  /** 목표 수량과 정확히 일치해 작업시작이 가능한지 여부 */
  canStart: boolean;
}

/** 전처리 작업완료 요청 (계량 결과) */
export interface WorkPretreatmentCompleteRequest {
  /** 껍질 수량 (≥ 0) */
  hullQty: number;
  /** 탈각씨드 수량 (≥ 0) */
  semiSeedQty: number;
}

/**
 * 입고라벨 스캔 실패 시 백엔드 에러 코드(ApiResponse.code) → 화면 안내 문구.
 * 모르는 코드면 서버 message 를 그대로 보여준다.
 */
export const WORK_PRETREATMENT_SCAN_ERROR_MESSAGE: Record<string, string> = {
  WORK_PRETREATMENT_RECEIPT_ALREADY_USED: '이미 스캔(사용)된 입고라벨입니다.',
  INVALID_BARCODE: '입고라벨 형식이 올바르지 않습니다.',
  WORK_PRETREATMENT_RECEIPT_ORDER_MISMATCH: '이 작업지시의 수주와 다른 입고건입니다.',
  WORK_PRETREATMENT_RECEIPT_ITEM_NOT_IN_LINES: '이 작업지시에 없는 품목의 입고건입니다.',
};

const WORK_PT_BASE = '/work-performances';
const enc = encodeURIComponent;

export const WorkPretreatmentApi = {
  /** 전처리 대기중/작업중 작업지시 목록 */
  getList: async (status: string) => {
    const res = await apiClient.get<ApiResponse<WorkPretreatmentListItemResponse[]>>(`${WORK_PT_BASE}/pretreatment`, {
      params: { status },
    });
    return res.data;
  },

  /** 전처리 작업지시 단건 조회 */
  getDetail: async (workId: string) => {
    const res = await apiClient.get<ApiResponse<WorkPretreatmentDetailResponse>>(
      `${WORK_PT_BASE}/pretreatment/${enc(workId)}`,
    );
    return res.data;
  },

  /** 입고라벨 스캔 */
  scanReceipt: async (workId: string, code: string) => {
    // QR/키보드 입력 끝에 공백·개행이 섞여 들어오는 경우가 있어 trim
    const body: WorkPretreatmentScanReceiptRequest = { code: code.trim() };
    const res = await apiClient.post<ApiResponse<WorkPretreatmentScanReceiptResponse>>(
      `${WORK_PT_BASE}/${enc(workId)}/pretreatment/scan-receipt`,
      body,
    );
    return res.data;
  },

  /**
   * 전처리 작업시작
   * 성공하면 상태가 WAITING → PROGRESS 로 바뀐다. (응답 data 는 Void)
   */
  start: async (workId: string) => {
    const res = await apiClient.post<ApiResponse<null>>(`${WORK_PT_BASE}/${enc(workId)}/pretreatment/start`);
    return res.data;
  },

  /**
   * 전처리 작업완료 (계량 결과 입력)
   * body: { hullQty: 껍질 수량, semiSeedQty: 탈각씨드 수량 }
   * 성공하면 상태가 PROGRESS → DONE 으로 바뀐다. (응답 data 는 Void)
   */
  complete: async (workId: string, req: WorkPretreatmentCompleteRequest) => {
    const body: WorkPretreatmentCompleteRequest = {
      hullQty: req.hullQty,
      semiSeedQty: req.semiSeedQty,
    };
    const res = await apiClient.post<ApiResponse<null>>(
      `${WORK_PT_BASE}/${enc(workId)}/pretreatment/complete`,
      body,
    );
    return res.data;
  },
};
