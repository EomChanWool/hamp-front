import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';


// ── 섬유 LOT 코드값 ───────────────────────────────────────────────────────────

/**
 * 섬유 LOT 등록 방식
 * - AUTO   : 실적 저장 시 자동 등록
 * - MANUAL : 수동 등록
 */
export type FiberLotSourceType = 'AUTO' | 'MANUAL';

/**
 * 섬유 LOT 상태
 * - NORMAL    : 정상
 * - CANCELLED : 취소 (원본 실적 삭제로 취소)
 */
export type FiberLotStatus = 'NORMAL' | 'CANCELLED';

/**
 * 섬유 LOT 출고 현황
 * - UNSHIPPED : 미출고
 * - PARTIAL   : 일부 출고
 * - SHIPPED   : 출고 완료
 * - 취소된 LOT 은 null
 */
export type FiberLotShipStatus = 'UNSHIPPED' | 'PARTIAL' | 'SHIPPED';

/**
 * 포장이 실린 출고지시서 상태
 * - WAITING  : 대기
 * - CHECKING : 검수 중
 * - SCANNED  : 스캔됨
 * - SHIPPED  : 출고 완료
 */
export type FiberLotShipmentStatus = 'WAITING' | 'CHECKING' | 'SCANNED' | 'SHIPPED';


// ── LOT 요청 타입 ─────────────────────────────────────────────────────────────

/** 섬유 LOT 수동 등록 - 포장(포대/베일) 항목 */
export interface FiberLotManualPackageRequest {
    /** 포장 무게(kg, 0 이상) */
    packageQty: number;
}

/**
 * 섬유 LOT 수동 등록 요청
 * - 수주는 workId(작업지시)의 수주로 정해짐
 * - packages 는 보낸 순서대로 순번과 바코드(LOT-01, -02 ...)가 붙음
 */
export interface FiberLotManualCreateRequest {
    /** 작업지시번호 (최대 30자) - 작업 중 또는 완료된 작업지시만. 수주는 이 작업지시의 수주로 정해짐 */
    workId: string;
    /** 제품 품목코드 (인피 생산품, 작업지시 수주에 배분된 제품, 1자 이상) */
    productItemCode: string;
    /** 생산일 (yyyy-MM-dd, 작업 시작일 이후, 미래 불가) */
    productionDate: string;
    /** 포장(포대/베일) 무게 목록 (1개 이상) */
    packages: FiberLotManualPackageRequest[];
    /** 비고 (최대 255자, 수동 등록 사유 등) */
    note?: string | null;
}


// ── LOT 응답 타입 ─────────────────────────────────────────────────────────────

/** 섬유 LOT 응답 (목록 아이템 / 상세의 LOT 정보) */
export interface FiberLotResponse {
    /** 제품 LOT 번호 (FP-) */
    lotCode: string;
    /** 등록 방식 (AUTO: 실적 저장, MANUAL: 수동 등록) */
    sourceType: FiberLotSourceType | string;
    /** 상태 (NORMAL: 정상, CANCELLED: 원본 실적 삭제로 취소) */
    status: FiberLotStatus | string;
    /** 제품 품목코드 */
    productItemCode: string;
    /** 제품명 */
    productItemNm: string;
    /** 생산일 */
    productionDate: string;
    /** LOT 수량(kg) = 포장 무게 합계 */
    lotQty: number;
    /** 섬유 수주번호 (수동 LOT 은 없을 수 있음) */
    orderCode: string | null;
    /** 거래처 코드 */
    bpCode: string | null;
    /** 거래처명 */
    bpNm: string | null;
    /** 섬유 작업지시 번호 (자동만) */
    workId: string | null;
    /** 섬유 작업실적 ID (자동만, 취소된 LOT 은 이미 지워진 실적) */
    perfId: number | null;
    /** 포장 수 */
    packageCount: number;
    /** 출고 완료된 포장 수 */
    shippedPackageCount: number;
    /** 출고 완료 중량(kg) */
    shippedQty: number;
    /** 출고 현황 (UNSHIPPED/PARTIAL/SHIPPED, 취소된 LOT 은 null) */
    shipStatus: FiberLotShipStatus | string | null;
    /** 투입한 원료(입고) LOT 번호 (자동만) */
    rawLotCodes: string[];
    /** 등록자 ID */
    registeredBy: string;
    /** 등록자명 */
    registeredByNm: string;
    /** 비고 */
    note: string | null;
    /** 등록 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

/** 섬유 LOT 포장(포대/베일) 응답 */
export interface FiberLotDetailPackage {
    /** 섬유 포장 ID */
    packageId: number;
    /** 포장 순번 (1부터) */
    packageSeq: number;
    /** 포장 바코드 번호 (라벨에 인쇄) */
    packageCode: string;
    /** 포장 무게(kg) */
    packageQty: number;
    /** 실린 출고지시서 번호 (취소된 지시서 제외, 없으면 null) */
    shipId: string | null;
    /** 그 출고지시서 상태 (WAITING/CHECKING/SCANNED/SHIPPED) */
    shipmentStatus: FiberLotShipmentStatus | string | null;
}

/** 섬유 LOT 투입 원료 응답 */
export interface FiberLotDetailInput {
    /** 투입한 인피 입고 ID */
    receiptId: number;
    /** 입고 LOT 번호 */
    receiptLotCode: string;
    /** 원물 품목코드 */
    rawItemCode: string;
    /** 원물명 */
    rawItemNm: string;
    /** 이 LOT 에서 투입한 중량(kg) */
    inputQty: number;
}

/** 섬유 LOT 상세 조회 / 수동 등록 응답 (포장/출고 현황, 투입 원료 포함) */
export interface FiberLotDetailResponse {
    /** LOT 정보 */
    lot: FiberLotResponse;
    /** 포장(포대/베일) 목록 - 순번 순 */
    packages: FiberLotDetailPackage[];
    /** 투입 원료 LOT 별 중량 (자동 LOT 만, 수동/취소 LOT 은 빈 목록) */
    inputs: FiberLotDetailInput[];
}


// ── 요청 파라미터 타입 ────────────────────────────────────────────────────────

/**
 * 섬유 LOT 목록 조회 요청 파라미터
 * - GET /fiber-lots 의 쿼리 파라미터
 */
export interface FiberLotListParams {
    /** 제품 LOT 번호 */
    lotCode?: string;
    /** 제품 품목코드 */
    productItemCode?: string;
    /** 섬유 수주번호 */
    orderCode?: string;
    /** 거래처 코드 */
    bpCode?: string;
    /** 등록 방식 (AUTO/MANUAL) */
    sourceType?: FiberLotSourceType | string;
    /** 상태 (NORMAL/CANCELLED) */
    status?: FiberLotStatus | string;
    /** 출고 현황 (UNSHIPPED/PARTIAL/SHIPPED) */
    shipStatus?: FiberLotShipStatus | string;
    /** 생산일 시작 (yyyy-MM-dd) */
    productionDateFrom?: string;
    /** 생산일 종료 (yyyy-MM-dd) */
    productionDateTo?: string;
    /** 페이지 번호 (0부터 시작) */
    page?: number;
    /** 페이지 크기 */
    size?: number;
    /** 정렬 조건 (예: 'productionDate,desc') */
    sort?: string | string[];
    [key: string]: any;
}


// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 섬유 LOT 상세 조회 / 수동 등록 API 최종 응답 타입 */
export type ApiResponseFiberLotDetailResponse = ApiResponse<FiberLotDetailResponse>;

/** 섬유 LOT 목록 페이징 데이터 타입 */
export type PageFiberLotResponse = PageResponse<FiberLotResponse>;

/** 섬유 LOT 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberLotResponse = ApiResponsePage<FiberLotResponse>;


// ── 섬유 LOT 관리 API 함수 ────────────────────────────────────────────────────

export const FiberLotApi = {
    /** 섬유 LOT 목록 조회 (sourceType: AUTO/MANUAL, status: NORMAL/CANCELLED, shipStatus: UNSHIPPED/PARTIAL/SHIPPED) */
    getList: async (params?: FiberLotListParams): Promise<ApiResponsePageFiberLotResponse> => {
        const res = await apiClient.get('/fiber-lots', { params });
        return res.data;
    },

    /** 섬유 LOT 상세 조회 (포장/출고 현황, 투입 원료) */
    getDetail: async (lotCode: string): Promise<ApiResponseFiberLotDetailResponse> => {
        const res = await apiClient.get(`/fiber-lots/${encodeURIComponent(lotCode)}`);
        return res.data;
    },

    /**
     * 섬유 LOT 수동 등록
     * - workId 는 작업 중 또는 완료된 작업지시만 가능, 수주는 이 작업지시의 수주로 정해짐
     * - productItemCode 는 작업지시 수주에 배분된 제품이어야 함
     * - productionDate 는 작업 시작일 이후, 미래 불가
     * - packages 순서대로 순번과 바코드(LOT-01, -02 ...)가 붙음
     */
    create: async (data: FiberLotManualCreateRequest): Promise<ApiResponseFiberLotDetailResponse> => {
        const res = await apiClient.post('/fiber-lots', data);
        return res.data;
    },
};
