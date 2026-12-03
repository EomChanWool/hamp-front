import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';
import type { FiberWorkOrderStatus } from '@/api/inpi/FiberWorkOrder';

/** 원물 LOT별 투입 요청 */
export interface FiberWorkPerformanceInputRequest {
  /** 투입한 인피 입고 ID (이 수주에 연결된 입고만 가능) */
  receiptId: number;
  /** 이 LOT에서 투입한 중량(kg) */
  inputQty: number;
}

/** 원물 LOT별 투입 응답 */
export interface FiberWorkPerformanceInputResponse {
  receiptId: number;
  receiptLotCode: string;
  rawItemCode: string;
  rawItemNm: string | null;
  inputQty: number;
}

/** 포장(포대/베일) 요청 */
export interface FiberWorkPackageRequest {
  /** 포장 무게(kg) */
  packageQty: number;
}

/** 포장(포대/베일) 응답 */
export interface FiberWorkPackageResponse {
  /** 섬유 포장 ID */
  packageId: number;
  /** 포장 순번 (1부터) */
  packageSeq: number;
  /** 포장 바코드 번호 (라벨에 인쇄, 제품 LOT-01, -02 ...) */
  packageCode: string;
  /** 포장 무게(kg) */
  packageQty: number;
}

/** 섬유 작업실적 등록 요청 */
export interface FiberWorkPerformanceCreateRequest {
  /** 작업지시번호 (작업 중 상태여야 함) */
  workId: string;
  /** 만든 제품 품목코드 (수주에 배분된 제품만 가능) */
  productItemCode: string;
  /** 작업일 (yyyy-MM-dd, 생략 시 오늘) */
  workDate?: string | null;
  /** 원물 LOT별 투입량 (≥ 1건) */
  inputs: FiberWorkPerformanceInputRequest[];
  /** 실제 생산 중량(kg) */
  outputQty: number;
  /** 계량한 잔재 중량(kg) - 미계량 시 생략 */
  residueQty?: number | null;
  /**
   * 포장별 무게 (최대 500건) - 합계가 outputQty와 같아야 함.
   * 보낸 순서대로 순번/바코드 발급. 비워 두면 생산 중량 전체를 포장 1개로 생성
   */
  packages?: FiberWorkPackageRequest[] | null;
  note?: string | null;
}

/** 섬유 작업실적 수정 요청 */
export interface FiberWorkPerformanceUpdateRequest {
  productItemCode: string;
  /** 작업일 (yyyy-MM-dd) */
  workDate: string;
  /** 원물 LOT별 투입량 (기존 내역을 이 값으로 교체) */
  inputs: FiberWorkPerformanceInputRequest[];
  outputQty: number;
  residueQty?: number | null;
  /**
   * 포장별 무게 (최대 500건) - 합계가 outputQty와 같아야 함.
   * 보낸 순서대로 순번/바코드 발급. 비워 두면 생산 중량 전체를 포장 1개로 생성
   */
  packages?: FiberWorkPackageRequest[] | null;
  note?: string | null;
}

/** 섬유 작업실적 응답 */
export interface FiberWorkPerformanceResponse {
  perfId: number;
  workId: string;
  /** 작업지시 상태 (작업 중일 때만 실적 수정/삭제 가능) */
  workStatus: FiberWorkOrderStatus | string;
  orderCode: string;
  bpNm: string | null;
  productItemCode: string;
  productItemNm: string | null;
  workDate: string;
  /** 인피 실제 투입 중량 합계(kg) = inputs 합계 */
  inputQty: number;
  outputQty: number;
  /** 잔재 중량(kg), 미계량 시 null */
  residueQty: number | null;
  /** 생산율(%) = 생산 중량 / 실제 투입 중량 x 100 */
  outputRate: number | null;
  /** 제품 LOT 번호 (실적 줄마다 발급) */
  productLotCode: string;
  /** 포장(포대/베일) 목록 - 포장마다 라벨 바코드 */
  packages: FiberWorkPackageResponse[];
  inputs: FiberWorkPerformanceInputResponse[];
  registeredBy: string | null;
  registeredByNm: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 섬유 작업실적 목록 조회 파라미터 */
export interface FiberWorkPerformanceListParams {
  workId?: string;
  orderCode?: string;
  productItemCode?: string;
  productLotCode?: string;
  workDateFrom?: string;
  workDateTo?: string;
  page?: number;
  size?: number;
  sort?: string | string[];
}

export type PageFiberWorkPerformanceResponse = PageResponse<FiberWorkPerformanceResponse>;
export type ApiResponsePageFiberWorkPerformanceResponse = ApiResponsePage<FiberWorkPerformanceResponse>;
export type ApiResponseFiberWorkPerformanceResponse = ApiResponse<FiberWorkPerformanceResponse>;

export const FiberWorkPerformanceApi = {
  /** 섬유 작업실적 목록 조회 (작업일 범위 검색) */
  getList: async (params?: FiberWorkPerformanceListParams): Promise<ApiResponsePageFiberWorkPerformanceResponse> => {
    const res = await apiClient.get<ApiResponsePageFiberWorkPerformanceResponse>('/fiber-work-performances', {
      params,
    });
    return res.data;
  },

  /** 섬유 작업실적 단건 조회 */
  getDetail: async (perfId: number): Promise<ApiResponseFiberWorkPerformanceResponse> => {
    const res = await apiClient.get<ApiResponseFiberWorkPerformanceResponse>(`/fiber-work-performances/${perfId}`);
    return res.data;
  },

  /** 섬유 작업실적 등록 (실적 한 줄 추가) */
  create: async (data: FiberWorkPerformanceCreateRequest): Promise<ApiResponseFiberWorkPerformanceResponse> => {
    const res = await apiClient.post<ApiResponseFiberWorkPerformanceResponse>('/fiber-work-performances', data);
    return res.data;
  },

  /** 섬유 작업실적 수정 (재고 재반영) */
  update: async (
    perfId: number,
    data: FiberWorkPerformanceUpdateRequest,
  ): Promise<ApiResponseFiberWorkPerformanceResponse> => {
    const res = await apiClient.put<ApiResponseFiberWorkPerformanceResponse>(
      `/fiber-work-performances/${perfId}`,
      data,
    );
    return res.data;
  },

  /** 섬유 작업실적 삭제 (재고 되돌림) */
  delete: async (perfId: number): Promise<ApiResponse<string>> => {
    const res = await apiClient.delete<ApiResponse<string>>(`/fiber-work-performances/${perfId}`);
    return res.data;
  },
};
