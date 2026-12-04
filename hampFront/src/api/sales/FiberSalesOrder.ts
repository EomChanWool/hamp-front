import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';
import type { FiberDeliveryType } from '@/api/sales/FiberDelivery';


// ── 섬유 임가공 수주 상태 ─────────────────────────────────────────────────────

/**
 * 섬유 수주 상태
 * - RECEIVED    : 접수
 * - IN_PROGRESS : 진행중
 * - COMPLETED   : 완료
 * - CANCELLED   : 취소
 */
export type FiberSalesOrderStatus = 'RECEIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

/**
 * 섬유 수주현황 진행 단계 (수주현황 목록 / 그룹 요약)
 * - ORDERED   : 의뢰
 * - RECEIVED  : 입고
 * - PRODUCING : 생산 중
 * - PRODUCED  : 생산 완료
 * - SHIPPED   : 출고 완료
 * - CANCELLED : 취소
 */
export type FiberSalesOrderStage = 'ORDERED' | 'RECEIVED' | 'PRODUCING' | 'PRODUCED' | 'SHIPPED' | 'CANCELLED';

/**
 * 섬유 수주현황 도표용 진행 단계 (overview 전용, 진행 중 수주만 대상)
 * - RECEIVED         : 접수
 * - WORK_WAITING     : 작업 대기
 * - PRODUCING        : 생산 중
 * - PENDING_DELIVERY : 납품 대기
 */
export type FiberSalesOrderOverviewStage = 'RECEIVED' | 'WORK_WAITING' | 'PRODUCING' | 'PENDING_DELIVERY';

/**
 * 납기 구분
 * - OVERDUE   : 납기 지남
 * - THIS_WEEK : 7일 안 (오늘 포함)
 * - LATER     : 그 이후
 * - NO_DUE    : 납기 없음
 */
export type FiberSalesOrderDueBucket = 'OVERDUE' | 'THIS_WEEK' | 'LATER' | 'NO_DUE';

/** 작업지시 상태 */
export type FiberSalesOrderWorkStatus = 'WAITING' | 'IN_PROGRESS' | 'COMPLETED';

/** 출고지시서 상태 */
export type FiberSalesOrderShipStatus = 'WAITING' | 'CHECKING' | 'SCANNED' | 'SHIPPED';

/** 수주현황 그룹 요약 기준 (bp: 거래처 / item: 원물 품목 / order: 수주번호) */
export type FiberSalesOrderGroupBy = 'bp' | 'item' | 'order';


// ── 수주 요청 / 응답 타입 ─────────────────────────────────────────────────────

/**
 * 섬유 수주 라인(제품별 원물 배분) 등록/수정 요청
 * - 같은 수주 내 모든 라인의 allocatedInputQty 합계는 requestInputQty 와 같아야 한다.
 */
export interface FiberSalesOrderLineRequest {
    /** 라인 ID (수정 시 기존 라인이면 입력, 신규면 생략) */
    fiberSalesOrderLineId?: number | null;
    /** 가공 요청 제품 품목코드 (최대 30자, 예: FIBER_COTTON) */
    productItemCode: string;
    /** 이 제품에 배분할 원물 중량(kg, 0 이상) */
    allocatedInputQty: number;
}

/** 섬유 수주 등록 요청 */
export interface FiberSalesOrderCreateRequest {
    /** 원물 소유자 거래처코드 (최대 30자, 예: BP-0003) */
    bpCode: string;
    /** 투입원료(인피) 품목코드 (최대 30자, 예: HEMP_BAST) */
    rawItemCode: string;
    /** 투입원료 총량(kg, 0 이상) */
    requestInputQty: number;
    /** 제품별 원물 배분 (1건 이상, 배분량 합계 = 투입원료 총량) */
    lines: FiberSalesOrderLineRequest[];
    /** 약정 총 가공비(원, 선택) */
    processingFee?: number | null;
    /** 요청 제품 규격 및 포장 조건 (최대 255자, 선택) */
    requestSpec?: string | null;
    /** 수주일 (yyyy-MM-dd) */
    orderDate: string;
    /** 납기일 (yyyy-MM-dd, 선택) */
    dueDate?: string | null;
    /** 비고 (최대 255자) */
    note?: string | null;
}

/** 섬유 수주 수정 요청 */
export interface FiberSalesOrderUpdateRequest {
    /** 원물 소유자 거래처코드 (최대 30자) */
    bpCode: string;
    /** 투입원료(인피) 품목코드 (최대 30자) */
    rawItemCode: string;
    /** 투입원료 총량(kg, 0 이상) */
    requestInputQty: number;
    /** 제품별 원물 배분 (1건 이상, 기존 라인은 fiberSalesOrderLineId 지정, 신규 라인은 생략) */
    lines: FiberSalesOrderLineRequest[];
    /** 약정 총 가공비(원, 선택) */
    processingFee?: number | null;
    /** 요청 제품 규격 및 포장 조건 (최대 255자, 선택) */
    requestSpec?: string | null;
    /** 수주일 (yyyy-MM-dd) */
    orderDate: string;
    /** 납기일 (yyyy-MM-dd, 선택) */
    dueDate?: string | null;
    /** 수주 상태 (RECEIVED/IN_PROGRESS/COMPLETED/CANCELLED) - 수정 시 필수 */
    status: FiberSalesOrderStatus | string;
    /** 비고 (최대 255자) */
    note?: string | null;
}

/** 섬유 수주 목록 조회 아이템 응답 */
export interface FiberSalesOrderResponse {
    /** 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 투입원료 품목코드 */
    rawItemCode: string;
    /** 투입원료명 */
    rawItemNm: string;
    /** 투입원료 총량(kg) */
    requestInputQty: number;
    /** 약정 총 가공비(원) */
    processingFee: number | null;
    /** 요청 규격 및 포장 조건 */
    requestSpec: string | null;
    /** 수주일 */
    orderDate: string;
    /** 납기일 */
    dueDate: string | null;
    /** 수주 상태 */
    status: FiberSalesOrderStatus | string;
    /** 제품별 원물 배분 */
    lines: FiberSalesOrderLineResponse[];
    /** 비고 */
    note: string | null;
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

/** 섬유 수주 라인(제품별 원물 배분) 응답 */
export interface FiberSalesOrderLineResponse {
    /** 라인 ID */
    fiberSalesOrderLineId: number;
    /** 제품 품목코드 */
    productItemCode: string;
    /** 제품명 */
    productItemNm: string;
    /** 제품 단위 */
    productUnit: string;
    /** 배분한 원물 중량(kg) */
    allocatedInputQty: number;
    /** 투입원료 총량 대비 배분 비율(%) - 표시용 계산값, 총량이 없으면 null */
    allocationPercent: number | null;
}

/** 섬유 수주 상세 조회 응답 */
export interface FiberSalesOrderDetailResponse {
    /** 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 투입원료 품목코드 */
    rawItemCode: string;
    /** 투입원료명 */
    rawItemNm: string;
    /** 투입원료 단위 */
    rawUnit: string;
    /** 투입원료 총량(kg) */
    requestInputQty: number;
    /** 제품별 원물 배분 */
    lines: FiberSalesOrderLineResponse[];
    /** 약정 총 가공비(원) */
    processingFee: number | null;
    /** 요청 규격 및 포장 조건 */
    requestSpec: string | null;
    /** 수주일 */
    orderDate: string;
    /** 납기일 */
    dueDate: string | null;
    /** 수주 상태 */
    status: FiberSalesOrderStatus | string;
    /** 비고 */
    note: string | null;
    /** 실제 누적 입고 중량(kg) - 입고가 없으면 0 */
    receivedQty: number;
    /** 연결된 입고 건수 */
    receiptCount: number;
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

/** 섬유 수주 옵션 조회 응답 (셀렉트박스용) */
export interface FiberSalesOrderOptionResponse {
    /** 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 투입원료 품목코드 */
    rawItemCode: string;
    /** 투입원료명 */
    rawItemNm: string;
    /** 수주 상태 */
    status: FiberSalesOrderStatus | string;
}

/**
 * 섬유 수주 목록 조회 요청 파라미터
 * - GET /fiber-sales-orders 의 쿼리 파라미터
 */
export interface FiberSalesOrderListParams {
    /** 수주번호 */
    orderCode?: string;
    /** 거래처 코드 */
    bpCode?: string;
    /** 투입원료 품목코드 */
    rawItemCode?: string;
    /** 수주 상태 */
    status?: FiberSalesOrderStatus | string;
    /** 수주일 시작 (yyyy-MM-dd) */
    orderDateFrom?: string;
    /** 수주일 종료 (yyyy-MM-dd) */
    orderDateTo?: string;
    /** 페이지 번호 (0부터 시작) */
    page?: number;
    /** 페이지 크기 */
    size?: number;
    /** 정렬 조건 (예: 'orderDate,desc') */
    sort?: string | string[];
    [key: string]: any;
}

/**
 * 섬유 수주 옵션 조회 요청 파라미터
 * - GET /fiber-sales-orders/options 의 쿼리 파라미터
 */
export interface FiberSalesOrderOptionParams {
    /** 거래처 코드 - 지정하면 해당 거래처의 수주만 조회, 생략 시 전체 */
    bpCode?: string;
     /**
     * 미배정 수주만 조회할지 여부
     * - true  : 미배정 수주만 조회
     * - false : 전체 수주 조회 (서버 기본값)
     */
    unassignedOnly?: boolean;
}


// ── 수주현황 (의뢰 → 출고 단계) 요청 / 응답 타입 ──────────────────────────────

/**
 * 섬유 수주현황 목록 조회 요청 파라미터
 * - GET /fiber-sales-orders/status 의 쿼리 파라미터 (목록 조회와 같은 필터 + 페이징)
 */
export type FiberSalesOrderStatusListParams = FiberSalesOrderListParams;

/**
 * 섬유 수주현황 그룹 요약 요청 파라미터
 * - GET /fiber-sales-orders/status/summary 의 쿼리 파라미터 (페이징 없음)
 */
export interface FiberSalesOrderStatusSummaryParams {
    /** 그룹 기준 (필수) - bp | item | order */
    groupBy: FiberSalesOrderGroupBy;
    /** 수주번호 */
    orderCode?: string;
    /** 거래처 코드 */
    bpCode?: string;
    /** 투입원료 품목코드 */
    rawItemCode?: string;
    /** 수주 상태 */
    status?: FiberSalesOrderStatus | string;
    /** 수주일 시작 (yyyy-MM-dd) */
    orderDateFrom?: string;
    /** 수주일 종료 (yyyy-MM-dd) */
    orderDateTo?: string;
}

/**
 * 섬유 수주현황 도표 집계 요청 파라미터
 * - GET /fiber-sales-orders/status/overview 의 쿼리 파라미터
 */
export interface FiberSalesOrderOverviewParams {
    /** 거래처 코드 - 생략 시 전체 */
    bpCode?: string;
}

/** 섬유 수주현황 제품별 진행 라인 */
export interface FiberSalesOrderStatusLineResponse {
    /** 제품 품목코드 */
    productItemCode: string;
    /** 제품명 */
    productItemNm: string;
    /** 이 제품에 배분한 원물(kg) */
    allocatedQty: number;
    /** 실적으로 투입한 원물(kg) */
    inputQty: number;
    /** 생산량(kg) */
    outputQty: number;
    /** 출고 완료된 중량(kg) */
    shippedQty: number;
    /** 진행률(%) = 투입 ÷ 배분 x 100 (100을 넘을 수 있음) */
    inputPercent: number | null;
}

/** 섬유 수주현황 목록 아이템 응답 */
export interface FiberSalesOrderStatusResponse {
    /** 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 투입원료 품목코드 */
    rawItemCode: string;
    /** 투입원료 품목명 */
    rawItemNm: string;
    /** 수주일 */
    orderDate: string;
    /** 납기일 */
    dueDate: string | null;
    /** 납기까지 남은 일수 (0 = 오늘, 음수 = 지남, 납기 없으면 null) */
    dueDays: number | null;
    /** 수주 상태 */
    status: FiberSalesOrderStatus | string;
    /** 가공비(원) */
    processingFee: number | null;
    /** 현재 단계 */
    stage: FiberSalesOrderStage | string;
    /** 의뢰 원물(kg) */
    requestInputQty: number;
    /** 입고 원물(kg) */
    receivedQty: number;
    /** 입고 건수 */
    receiptCount: number;
    /** 제품에 배분한 원물 합계(kg) */
    allocatedQty: number;
    /** 실적으로 투입한 원물(kg) */
    inputQty: number;
    /** 생산량(kg) */
    outputQty: number;
    /** 출고 완료된 중량(kg) - 출고지시서가 SHIPPED 일 때만 집계 */
    shippedQty: number;
    /** 입고율(%) = 입고 ÷ 의뢰 */
    receivePercent: number | null;
    /** 진행률(%) = 투입 ÷ 배분 */
    inputPercent: number | null;
    /** 수율(%) = 생산 ÷ 투입 */
    yieldPercent: number | null;
    /** 출고율(%) = 출고 ÷ 생산 */
    shipPercent: number | null;
    /** 작업지시번호 (취소 제외, 없으면 null) */
    workId: string | null;
    /** 작업지시 상태 (없으면 null) */
    workStatus: FiberSalesOrderWorkStatus | string | null;
    /** 출고지시서 번호 (취소 제외, 없으면 null) */
    shipId: string | null;
    /** 출고지시서 상태 (없으면 null) */
    shipStatus: FiberSalesOrderShipStatus | string | null;
    /** 제품별 진행 */
    lines: FiberSalesOrderStatusLineResponse[];
}

/** 섬유 수주현황 그룹 요약 응답 */
export interface FiberSalesOrderStatusGroupResponse {
    /** 그룹 키 (거래처 코드 / 원물 품목코드 / 수주번호) */
    groupKey: string;
    /** 그룹 이름 (거래처명 / 원물 품목명 / 수주번호) */
    groupLabel: string;
    /** 수주 건수 */
    orderCount: number;
    /** 의뢰 원물 합계(kg) */
    requestInputQty: number;
    /** 입고 합계(kg) */
    receivedQty: number;
    /** 배분 합계(kg) */
    allocatedQty: number;
    /** 투입 합계(kg) */
    inputQty: number;
    /** 생산 합계(kg) */
    outputQty: number;
    /** 출고 완료 합계(kg) */
    shippedQty: number;
    /** 진행률(%) = 투입 ÷ 배분 */
    inputPercent: number | null;
    /** 단계별 수주 건수 - 6개 단계 모두 포함 (0건도 포함) */
    stageCounts: Record<FiberSalesOrderStage, number>;
}

/** 수주 상태별 건수 */
export interface FiberSalesOrderStatusCount {
    /** 수주 상태 */
    status: FiberSalesOrderStatus | string;
    /** 건수 */
    count: number;
}

/** 진행 단계별 건수 (overview) */
export interface FiberSalesOrderStageCount {
    /** 단계 */
    stage: FiberSalesOrderOverviewStage | string;
    /** 건수 */
    count: number;
}

/** 납기 구분별 건수 */
export interface FiberSalesOrderDueCount {
    /** 납기 구분 */
    due: FiberSalesOrderDueBucket | string;
    /** 건수 */
    count: number;
}

/** 거래처별 진행 중 수주 (overview) */
export interface FiberSalesOrderOverviewPartner {
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 진행 중 수주 수 */
    openCount: number;
    /** 그중 납기 지난 수 */
    overdueCount: number;
}

/** 진행 중 수주 목록 아이템 (overview, 도표 툴팁용) */
export interface FiberSalesOrderOverviewOrder {
    /** 섬유 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 수주일 */
    orderDate: string;
    /** 납기 */
    dueDate: string | null;
    /** 단계 */
    stage: FiberSalesOrderOverviewStage | string;
    /** 납기 구분 */
    due: FiberSalesOrderDueBucket | string;
    /** 납기까지 남은 일수 (지났으면 음수, 납기 없으면 null) */
    daysToDue: number | null;
}

/** 섬유 수주현황 도표 집계 응답 */
export interface FiberSalesOrderOverviewResponse {
    /** 기준일 (오늘) */
    asOf: string;
    /** 진행 중 수주 수 (취소 아니고 납품 전) */
    openCount: number;
    /** 진행 중 수주 중 납기가 지난 수 */
    overdueCount: number;
    /** 진행 중 수주 중 7일 안에 납기인 수 (오늘 포함) */
    dueThisWeekCount: number;
    /** 이번 달 접수 수주 수 (취소 제외) */
    receivedThisMonthCount: number;
    /** 이번 달 납품완료 수 */
    deliveredThisMonthCount: number;
    /** 수주 상태별 건수 - RECEIVED, IN_PROGRESS, COMPLETED, CANCELLED 순서 고정 */
    byStatus: FiberSalesOrderStatusCount[];
    /** 진행 중 수주 단계별 건수 - RECEIVED, WORK_WAITING, PRODUCING, PENDING_DELIVERY 순서 고정 */
    byStage: FiberSalesOrderStageCount[];
    /** 진행 중 수주 납기별 건수 - OVERDUE, THIS_WEEK, LATER, NO_DUE 순서 고정 */
    byDue: FiberSalesOrderDueCount[];
    /** 거래처별 진행 중 수주 (많은 순) */
    byPartner: FiberSalesOrderOverviewPartner[];
    /** 진행 중 수주 목록 (납기 순, 도표 툴팁용) */
    orders: FiberSalesOrderOverviewOrder[];
}


// ── 수주실적 요청 / 응답 타입 ─────────────────────────────────────────────────

/**
 * 섬유 수주실적 집계 요청 파라미터
 * - GET /fiber-sales-orders/performance 의 쿼리 파라미터
 */
export interface FiberSalesOrderPerformanceParams {
    /** 집계 개월 수 (1~24, 이번 달 포함 최근 N개월, 서버 기본값 6) */
    months?: number;
    /** 거래처 코드 - 생략 시 전체 */
    bpCode?: string;
}

/** 수주월별 실적 */
export interface FiberSalesOrderPerformanceMonthly {
    /** 수주월 (yyyy-MM) */
    month: string;
    /** 수주 금액(원, 취소 제외) */
    orderedAmount: number;
    /** 수주 수 (취소 제외) */
    orderedCount: number;
    /** 그중 완료 금액(원) */
    completedAmount: number;
    /** 그중 완료 수 */
    completedCount: number;
    /** 그중 강제 마감 수 */
    forcedCount: number;
    /** 취소 수 */
    cancelledCount: number;
    /** 완료율(%), 수주 금액이 0이면 null */
    completionRate: number | null;
}

/** 섬유 수주실적 수주 결과 구분 */
export type FiberSalesOrderPerformanceResult = 'COMPLETED' | 'IN_PROGRESS' | 'CANCELLED';

/** 거래처별 실적 (performance, 수주 금액 큰 순) */
export interface FiberSalesOrderPerformancePartner {
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 수주 금액(원, 취소 제외) */
    orderedAmount: number;
    /** 수주 수 (취소 제외) */
    orderedCount: number;
    /** 완료 금액(원) */
    completedAmount: number;
    /** 완료 수 */
    completedCount: number;
    /** 완료율(%), 수주 금액이 0이면 null */
    completionRate: number | null;
}

/** 수주별 목록 아이템 (performance, 수주일 순, 도표 툴팁용, 취소 포함) */
export interface FiberSalesOrderPerformanceOrder {
    /** 섬유 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 수주일 */
    orderDate: string;
    /** 납기 */
    dueDate: string | null;
    /** 약정 가공비(원) */
    processingFee: number;
    /** 수주 결과 (COMPLETED / IN_PROGRESS / CANCELLED) */
    result: FiberSalesOrderPerformanceResult | string;
    /** 납품 구분 (NORMAL / FORCED, 미완료/취소는 null) */
    deliveryType: FiberDeliveryType | string | null;
    /** 납품완료일 (미완료/취소는 null) */
    deliveryDate: string | null;
}

/** 섬유 수주실적 집계 응답 */
export interface FiberSalesOrderPerformanceResponse {
    /** 집계 시작일 (기간 첫 달 1일, 수주일 기준) */
    from: string;
    /** 집계 종료일 (오늘) */
    to: string;
    /** 수주 금액 합계(원, 취소 제외) */
    orderedTotal: number;
    /** 수주 수 (취소 제외) */
    orderedCount: number;
    /** 완료 금액(원) - 납품완료된 수주의 가공비 */
    completedTotal: number;
    /** 완료 수 */
    completedCount: number;
    /** 완료 중 강제 마감 수 */
    forcedCount: number;
    /** 완료율(%) = 완료 금액 ÷ 수주 금액 (소수 1자리, 수주 금액 0이면 null) */
    completionRate: number | null;
    /** 진행 중 금액(원) - 취소 아니고 아직 납품 전 */
    inProgressTotal: number;
    /** 진행 중 수 */
    inProgressCount: number;
    /** 취소 금액(원) */
    cancelledTotal: number;
    /** 취소 수 */
    cancelledCount: number;
    /** 평균 소요일 (수주일 → 납품일, 완료 건, 소수 1자리, 완료 없으면 null) */
    avgLeadDays: number | null;
    /** 납기 준수 수 (납기가 있는 완료 건 중 납품일 ≤ 납기) */
    onTimeCount: number;
    /** 납기 준수율(%) (소수 1자리, 대상 없으면 null) */
    onTimeRate: number | null;
    /** 수주월별 (오래된 달부터, 수주 없는 달도 0으로 포함) */
    monthly: FiberSalesOrderPerformanceMonthly[];
    /** 거래처별 (수주 금액 큰 순) */
    byPartner: FiberSalesOrderPerformancePartner[];
    /** 수주별 목록 (수주일 순, 도표 툴팁용, 취소 포함) */
    orders: FiberSalesOrderPerformanceOrder[];
}


// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 섬유 수주 등록/수정/상세 조회 API 최종 응답 타입 */
export type ApiResponseFiberSalesOrderDetailResponse = ApiResponse<FiberSalesOrderDetailResponse>;

/** 섬유 수주 목록 페이징 데이터 타입 */
export type PageFiberSalesOrderResponse = PageResponse<FiberSalesOrderResponse>;

/** 섬유 수주 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberSalesOrderResponse = ApiResponsePage<FiberSalesOrderResponse>;

/** 섬유 수주 옵션 목록 API 최종 응답 타입 */
export type ApiResponseListFiberSalesOrderOptionResponse = ApiResponse<FiberSalesOrderOptionResponse[]>;

/** 섬유 수주현황 목록 페이징 데이터 타입 */
export type PageFiberSalesOrderStatusResponse = PageResponse<FiberSalesOrderStatusResponse>;

/** 섬유 수주현황 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageFiberSalesOrderStatusResponse = ApiResponsePage<FiberSalesOrderStatusResponse>;

/** 섬유 수주현황 그룹 요약 API 최종 응답 타입 */
export type ApiResponseListFiberSalesOrderStatusGroupResponse = ApiResponse<FiberSalesOrderStatusGroupResponse[]>;

/** 섬유 수주현황 도표 집계 API 최종 응답 타입 */
export type ApiResponseFiberSalesOrderOverviewResponse = ApiResponse<FiberSalesOrderOverviewResponse>;

/** 섬유 수주실적 집계 API 최종 응답 타입 */
export type ApiResponseFiberSalesOrderPerformanceResponse = ApiResponse<FiberSalesOrderPerformanceResponse>;


// ── 섬유 수주 관리 API 함수 ───────────────────────────────────────────────────

export const FiberSalesOrderApi = {
    /** 섬유 수주 목록 조회 */
    getList: async (params?: FiberSalesOrderListParams): Promise<ApiResponsePageFiberSalesOrderResponse> => {
        const res = await apiClient.get('/fiber-sales-orders', { params });
        return res.data;
    },

    /** 섬유 수주 단건 상세 조회 (제품별 원물 배분 및 입고 현황 포함) */
    getDetail: async (orderCode: string): Promise<ApiResponseFiberSalesOrderDetailResponse> => {
        const res = await apiClient.get(`/fiber-sales-orders/${orderCode}`);
        return res.data;
    },

    /**
     * 섬유 수주 등록
     * - lines 의 allocatedInputQty 합계는 requestInputQty 와 같아야 한다.
     */
    create: async (data: FiberSalesOrderCreateRequest): Promise<ApiResponseFiberSalesOrderDetailResponse> => {
        const res = await apiClient.post('/fiber-sales-orders', data);
        return res.data;
    },

    /**
     * 섬유 수주 수정
     * - 기존 라인을 갱신하려면 lines 에 fiberSalesOrderLineId 를 지정, 신규 라인은 생략
     * - status 는 필수 (RECEIVED/IN_PROGRESS/COMPLETED/CANCELLED)
     */
    update: async (
        orderCode: string,
        data: FiberSalesOrderUpdateRequest,
    ): Promise<ApiResponseFiberSalesOrderDetailResponse> => {
        const res = await apiClient.put(`/fiber-sales-orders/${orderCode}`, data);
        return res.data;
    },

    /** 섬유 수주 삭제 */
    delete: async (orderCode: string): Promise<ApiResponse<string>> => {
        const res = await apiClient.delete(`/fiber-sales-orders/${orderCode}`);
        return res.data;
    },

    /**
     * 섬유 수주 셀렉트 옵션 조회
     * @param params.bpCode 거래처 코드 (생략 시 전체 조회)
     * @param params.unassignedOnly 미배정 수주만 조회할지 여부 (기본값 false, 생략 시 전체 조회)
     */
    getOptions: async (params?: FiberSalesOrderOptionParams): Promise<ApiResponseListFiberSalesOrderOptionResponse> => {
        const res = await apiClient.get<ApiResponseListFiberSalesOrderOptionResponse>('/fiber-sales-orders/options', {
            params,
        });
        return res.data;
    },

    // ── 수주현황 ──────────────────────────────────────────────────────────────

    /** 섬유 수주현황 목록 조회 (의뢰 → 출고 단계, 페이징) */
    getStatusList: async (
        params?: FiberSalesOrderStatusListParams,
    ): Promise<ApiResponsePageFiberSalesOrderStatusResponse> => {
        const res = await apiClient.get<ApiResponsePageFiberSalesOrderStatusResponse>('/fiber-sales-orders/status', {
            params,
        });
        return res.data;
    },

    /**
     * 섬유 수주현황 그룹 요약
     * @param params.groupBy 필수 - bp(거래처) | item(원물 품목) | order(수주번호)
     */
    getStatusSummary: async (
        params: FiberSalesOrderStatusSummaryParams,
    ): Promise<ApiResponseListFiberSalesOrderStatusGroupResponse> => {
        const res = await apiClient.get<ApiResponseListFiberSalesOrderStatusGroupResponse>(
            '/fiber-sales-orders/status/summary',
            { params },
        );
        return res.data;
    },

    /** 섬유 수주현황 도표 집계 (상태별/단계별/납기별/거래처별 건수) */
    getStatusOverview: async (
        params?: FiberSalesOrderOverviewParams,
    ): Promise<ApiResponseFiberSalesOrderOverviewResponse> => {
        const res = await apiClient.get<ApiResponseFiberSalesOrderOverviewResponse>(
            '/fiber-sales-orders/status/overview',
            { params },
        );
        return res.data;
    },

    // ── 수주실적 ──────────────────────────────────────────────────────────────

    /**
     * 섬유 수주실적 집계 (수주일 기준, 이번 달 포함 최근 N개월)
     * @param params.months 1~24 (생략 시 서버 기본값 6)
     * @param params.bpCode 거래처 코드 (생략 시 전체)
     */
    getPerformance: async (
        params?: FiberSalesOrderPerformanceParams,
    ): Promise<ApiResponseFiberSalesOrderPerformanceResponse> => {
        const res = await apiClient.get<ApiResponseFiberSalesOrderPerformanceResponse>(
            '/fiber-sales-orders/performance',
            { params },
        );
        return res.data;
    },
};
