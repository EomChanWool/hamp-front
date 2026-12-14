import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';

// ── 도메인 상수 및 타입 (Literal Types) ────────────────────────────────────────

/**
 * 섬유 출고지시서 상태
 * WAITING: 출고 대기 / CHECKING: 현장 검수 중(지시서 바코드 → 포대 라벨 찍는 중)
 * SCANNED: 검수 완료(포대를 다 찍고 지시서를 다시 찍음, PC 출고 확인 대기)
 * SHIPPED: 출고 완료(재고 차감) / CANCELLED: 취소(들어 있던 포장이 풀림)
 */
export type FiberShipmentStatus = 'WAITING' | 'CHECKING' | 'SCANNED' | 'SHIPPED' | 'CANCELLED';

/** 제품 LOT 생성 구분 - AUTO: 작업실적에서 자동 생성 / MANUAL: 수동 생성(작업실적 없음, perfId null) */
export type FiberLotSourceType = 'AUTO' | 'MANUAL';

/** 섬유 출고지시서 상태 → 화면 표시 라벨 */
export const FIBER_SHIPMENT_STATUS_LABEL: Record<FiberShipmentStatus, string> = {
    WAITING: '출고 대기',
    CHECKING: '현장 검수 중',
    SCANNED: '검수 완료',
    SHIPPED: '출고 완료',
    CANCELLED: '취소',
};

// ── 요청 타입 ────────────────────────────────────────────────────────────────

/** 섬유 출고지시서 등록 요청 */
export interface FiberShipmentCreateRequest {
    /** 섬유 수주번호 (최대 30자) - 작업지시가 완료된 수주만, 수주 1건에 지시서 여러 장 가능 */
    orderCode: string;
    /** 출고 예정일 (지시서 번호 날짜에도 쓰임) 예: "2026-11-28" */
    shipDate?: string;
    /** 고객이 지정한 인도 장소 (최대 255자) */
    shipDest?: string;
    /** 출고 담당자 ID (선택, 지시서 인쇄용 - 출고자는 PC에서 출고 확인을 누른 사람) */
    managerId?: string;
    /** 인수자 및 출고 특이사항 (최대 255자) */
    note?: string;
    /** 실을 포장 ID (1개 이상, LOT·순번 순). 포장 하나는 취소 제외 지시서 1장에만 들어감 */
    packageIds: number[];
}

/** 섬유 출고지시서 수정 요청 (출고 대기일 때만) */
export interface FiberShipmentUpdateRequest {
    /** 출고 예정일 (지시서 번호는 처음 예정일 그대로 유지) */
    shipDate?: string;
    /** 고객이 지정한 인도 장소 (최대 255자) */
    shipDest?: string;
    /** 출고 담당자 ID (선택, 지시서 인쇄용) */
    managerId?: string;
    /** 인수자 및 출고 특이사항 (최대 255자) */
    note?: string;
    /** 실을 포장 ID (기존 라인을 이 목록으로 교체, 1개 이상) */
    packageIds: number[];
}

/** 섬유 출고지시서 목록 조회 파라미터 */
export interface FiberShipmentListParams {
    shipId?: string;
    orderCode?: string;
    bpCode?: string;
    status?: FiberShipmentStatus | string;
    managerId?: string;
    shipDateFrom?: string;
    shipDateTo?: string;
    page?: number;
    size?: number;
    sort?: string | string[];
    [key: string]: any;
}

// ── 응답 타입 ────────────────────────────────────────────────────────────────

/** 섬유 출고지시서 헤더 응답 (목록/등록/수정/취소/출고확인 공용) */
export interface FiberShipmentResponse {
    /** 출고지시서 번호(지시서 바코드) */
    shipId: string;
    /** 섬유 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 출고 예정일 */
    shipDate: string;
    /** 인도 장소 */
    shipDest: string | null;
    /** 출고 담당자 ID */
    managerId: string | null;
    /** 출고 담당자명 */
    managerNm: string | null;
    /** 출고 상태 - FiberShipmentStatus 값이 오지만, 서버 값 확장에 대비해 string으로 받음 */
    status: string;
    /** 현장 검수 마감 시각 (SCANNED부터) */
    scannedAt: string | null;
    /** 실제 출고일시 (출고 확인 시 검수 마감 시각으로 기록) */
    shippedAt: string | null;
    /** 출고 확인 처리자 ID (PC에서 확인을 누른 사용자) */
    shippedBy: string | null;
    /** 출고 처리자명 */
    shippedByNm: string | null;
    /** 실을 포장 수 */
    lineCount: number;
    /** 현장에서 라벨을 찍어 확인한 포장 수 (검수 진행률) */
    checkedCount: number;
    /** 출고 중량 합계(kg) = 포장 무게 합계 */
    totalShipQty: number;
    /** 인수자 및 출고 특이사항 */
    note: string | null;
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

/** 섬유 출고지시서 라인 응답 (라인 1개 = 포장 1개) */
export interface FiberShipmentLineResponse {
    /** 출고지시서 라인 ID */
    shipLineId: number;
    /** 포장 ID */
    packageId: number;
    /** 포장 바코드 (포대 라벨) 예: FP-20261124-02-01 */
    packageCode: string;
    /** 포장 순번 */
    packageSeq: number;
    /** 섬유 작업실적 ID (수동 LOT은 null) */
    perfId: number | null;
    /** 제품 LOT 번호(FP-) - LOT 구분은 이 값으로 */
    productLotCode: string;
    /** 제품 품목코드 */
    productItemCode: string;
    /** 제품명 */
    productItemNm: string;
    /** 작업일(생산일) */
    workDate: string;
    /** 출고 중량(kg) = 포장 무게 */
    shipQty: number;
    /** 현장에서 포대 라벨을 찍은 시각 (안 찍었으면 null) */
    checkedAt: string | null;
}

/** 섬유 출고지시서 단건 상세 응답 (헤더 + 라인) */
export interface FiberShipmentDetailResponse {
    /** 출고지시서 헤더 */
    shipment: FiberShipmentResponse;
    /** 실을 포장 목록 (제품 LOT·순번 순) */
    lines: FiberShipmentLineResponse[];
}

/** 바코드 스캔 결과 구분 */
export type FiberShipmentScanAction = 'CHECK_STARTED' | 'PACKAGE_CHECKED' | 'CHECK_FINISHED';

/** 섬유동 바코드 스캔 응답 (지시서 바코드 / 포대 라벨 공용) */
export interface FiberShipmentScanResponse {
    /** 작업자에게 보여주거나 읽어줄 한 줄 안내 */
    message: string;
    /** CHECK_STARTED: 검수 시작(지시서 첫 스캔) / PACKAGE_CHECKED: 포대 확인 / CHECK_FINISHED: 검수 마감(지시서 재스캔) */
    action: FiberShipmentScanAction | string;
    /** 출고지시서 번호 */
    shipId: string;
    /** 출고 상태 (CHECKING 또는 SCANNED) */
    status: string;
    /** 섬유 수주번호 */
    orderCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 방금 찍은 포장 바코드 (PACKAGE_CHECKED일 때만) */
    packageCode: string | null;
    /** 방금 찍은 포장 무게(kg) (PACKAGE_CHECKED일 때만) */
    packageQty: number | null;
    /** 지금까지 확인한 포장 수 */
    checkedCount: number;
    /** 지시서의 포장 수 */
    lineCount: number;
    /** 지시서 출고 중량 합계(kg) */
    totalShipQty: number;
    /** 검수 마감 시각 (CHECK_FINISHED일 때, 출고 확인 시 출고일시가 됨) */
    scannedAt: string | null;
}

/** 출고지시서에 넣을 수 있는 포장 1개 (다른 지시서(취소 제외)에 안 들어간 것 + excludeShipId 지시서의 포장) */
export interface FiberShippablePackageResponse {
    /** 섬유 포장 ID */
    packageId: number;
    /** 포장 바코드 (포대 라벨) */
    packageCode: string;
    /** 포장 순번 */
    packageSeq: number;
    /** 포장 무게(kg) */
    packageQty: number;
    /** 섬유 작업실적 ID (수동 LOT은 null) */
    perfId: number | null;
    /** 제품 LOT 번호(FP-) - LOT 구분은 이 값으로 */
    productLotCode: string;
    /** 제품 품목코드 */
    productItemCode: string;
    /** 제품명 */
    productItemNm: string;
    /** 작업일(생산일) */
    workDate: string;
    /** LOT 생성 구분 (AUTO: 실적에서 자동 생성 / MANUAL: 수동 생성) */
    lotSourceType?: FiberLotSourceType | string;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 섬유 출고지시서 등록/수정/취소/스캔취소/출고취소 API 최종 응답 타입 */
export type ApiResponseFiberShipmentResponse = ApiResponse<FiberShipmentResponse>;

/** 섬유 출고지시서 단건 상세 조회 API 최종 응답 타입 */
export type ApiResponseFiberShipmentDetailResponse = ApiResponse<FiberShipmentDetailResponse>;

/** 섬유 출고지시서 목록 페이징 데이터 타입 */
export type PageFiberShipmentResponse = PageResponse<FiberShipmentResponse>;

/** 섬유 출고지시서 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberShipmentResponse = ApiResponsePage<FiberShipmentResponse>;

/** 섬유 출고 확인(일괄) API 최종 응답 타입 */
export type ApiResponseListFiberShipmentResponse = ApiResponse<FiberShipmentResponse[]>;

/** 섬유 바코드 스캔 API 최종 응답 타입 */
export type ApiResponseFiberShipmentScanResponse = ApiResponse<FiberShipmentScanResponse>;

/** 출고 가능 포장 목록 API 최종 응답 타입 */
export type ApiResponseListFiberShippablePackageResponse = ApiResponse<FiberShippablePackageResponse[]>;

/** 섬유 출고지시서 삭제 API 최종 응답 타입 */
export type ApiResponseFiberShipmentDelete = ApiResponse<string>;

// ── 섬유 출고지시서 API 함수 ────────────────────────────────────────────────────

const BASE_URL = '/fiber-shipments';

export const FiberShipmentApi = {
    /** 섬유 출고지시서 목록 조회 */
    getList: async (params?: FiberShipmentListParams): Promise<ApiResponsePageFiberShipmentResponse> => {
        const res = await apiClient.get<ApiResponsePageFiberShipmentResponse>(BASE_URL, { params });
        return res.data;
    },

    /** 섬유 출고지시서 단건 상세 조회 */
    getDetail: async (shipId: string): Promise<ApiResponseFiberShipmentDetailResponse> => {
        const res = await apiClient.get<ApiResponseFiberShipmentDetailResponse>(
            `${BASE_URL}/${encodeURIComponent(shipId)}`,
        );
        return res.data;
    },

    /** 출고지시서에 넣을 수 있는 포장 목록 조회 (수정 화면에서는 excludeShipId로 자기 지시서 포장 포함) */
    getShippablePackages: async (
        orderCode: string,
        excludeShipId?: string,
    ): Promise<ApiResponseListFiberShippablePackageResponse> => {
        const res = await apiClient.get<ApiResponseListFiberShippablePackageResponse>(
            `${BASE_URL}/shippable-packages`,
            { params: { orderCode, excludeShipId } },
        );
        return res.data;
    },

    /** 섬유 출고지시서 등록 */
    create: async (data: FiberShipmentCreateRequest): Promise<ApiResponseFiberShipmentResponse> => {
        const res = await apiClient.post<ApiResponseFiberShipmentResponse>(BASE_URL, data);
        return res.data;
    },

    /** 섬유 출고지시서 수정 (packageIds는 기존 라인을 통째로 교체) */
    update: async (shipId: string, data: FiberShipmentUpdateRequest): Promise<ApiResponseFiberShipmentResponse> => {
        const res = await apiClient.put<ApiResponseFiberShipmentResponse>(
            `${BASE_URL}/${encodeURIComponent(shipId)}`,
            data,
        );
        return res.data;
    },

    /** 섬유 출고지시서 삭제 */
    remove: async (shipId: string): Promise<ApiResponseFiberShipmentDelete> => {
        const res = await apiClient.delete<ApiResponseFiberShipmentDelete>(`${BASE_URL}/${encodeURIComponent(shipId)}`);
        return res.data;
    },

    /** 섬유 출고지시서 취소 */
    cancel: async (shipId: string): Promise<ApiResponseFiberShipmentResponse> => {
        const res = await apiClient.post<ApiResponseFiberShipmentResponse>(
            `${BASE_URL}/${encodeURIComponent(shipId)}/cancel`,
        );
        return res.data;
    },

    /**
     * [바코드] 섬유동 현장 검수 스캔 - 지시서 바코드와 포대 라벨 모두 이 API
     * 대기 지시서 → 검수 중 / 포대 라벨 → 확인 기록 / 검수 중 지시서 다시 → 검수 완료(빠진 포대 없을 때)
     */
    scan: async (code: string): Promise<ApiResponseFiberShipmentScanResponse> => {
        const res = await apiClient.post<ApiResponseFiberShipmentScanResponse>(`${BASE_URL}/scan`, null, {
            params: { code },
        });
        return res.data;
    },

    /** 섬유 출고지시서 스캔 취소 (검수 중/검수 완료 → 대기, 포대 확인 기록도 지움) */
    revertScan: async (shipId: string): Promise<ApiResponseFiberShipmentResponse> => {
        const res = await apiClient.post<ApiResponseFiberShipmentResponse>(
            `${BASE_URL}/${encodeURIComponent(shipId)}/revert-scan`,
        );
        return res.data;
    },

    /** 섬유 출고 확인 (검수 완료 지시서 일괄 출고 처리 - 검수 완료 → 출고 완료) */
    confirm: async (shipIds: string[]): Promise<ApiResponseListFiberShipmentResponse> => {
        const res = await apiClient.post<ApiResponseListFiberShipmentResponse>(`${BASE_URL}/confirm`, shipIds);
        return res.data;
    },

    /** 섬유 출고 취소 (출고 완료 → 검수 완료) */
    revertShip: async (shipId: string): Promise<ApiResponseFiberShipmentResponse> => {
        const res = await apiClient.post<ApiResponseFiberShipmentResponse>(
            `${BASE_URL}/${encodeURIComponent(shipId)}/revert-ship`,
        );
        return res.data;
    },
};
