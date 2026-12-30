import { apiClient } from '@/api/apiClient';
import type { ApiResponse, ApiResponsePage, PageResponse } from '@/api/Common';


// ── 수주 요청 / 응답 타입 ─────────────────────────────────────────────────────

/** 수주 등록 요청 */
export interface SalesOrderCreateRequest {
    /** 거래처 코드 (최대 30자) */
    bpCode: string;
    /** 납기일 (yyyy-MM-dd) */
    dueDate?: string | null;
    /** 비고 (최대 255자) */
    note?: string | null;
    /** 투입원료 품목 코드 (최대 30자, 예: HEMP_SEED_RAW) */
    itemCode?: string | null;
    /** 투입원료 수량 */
    orderQty?: number | null;
    /** 가공비 */
    orderAmount?: number | null;
    /**
     * 투입원료 수량 오차범위(%) (0~100)
     * - 실제 입고량이 이 범위 안이면 작업지시 등록 시 방식(①②③)을 고르지 않고 계약 수량 그대로 진행
     * - 미입력 시 이 기능을 쓰지 않음
     */
    toleranceRate?: number | null;
    /** 산출 라인 목록 */
    lines?: SalesOrderLineRequest[];
}

/** 수주 정보 수정 요청 */
export interface SalesOrderUpdateRequest {
    /** 거래처 코드 (최대 30자) */
    bpCode: string;
    /** 납기일 (yyyy-MM-dd) */
    dueDate?: string | null;
    /** 상태 (최대 30자, 예: OPEN) */
    status?: string | null;
    /** 비고 (최대 255자) */
    note?: string | null;
    /** 투입원료 품목 코드 (최대 30자) */
    itemCode?: string | null;
    /** 투입원료 수량 */
    orderQty?: number | null;
    /** 가공비 */
    orderAmount?: number | null;
    /** 투입원료 수량 오차범위(%) (0~100) */
    toleranceRate?: number | null;
    /** 산출 라인 목록 */
    lines?: SalesOrderLineRequest[];
}

/**
 * 수주 기본 응답
 * - 목록 조회(content 아이템), 등록/수정 응답에서 공통 사용
 */
export interface SalesOrderResponse {
    /** 수주 코드 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 납기일 */
    dueDate: string;
    /** 상태 */
    status: string;
    /** 비고 */
    note: string;
    /** 투입원료 품목 코드 */
    itemCode: string | null;
    /** 투입원료 품목명 */
    itemNm: string | null;
    /** 투입원료 단위 */
    unit: string | null;
    /** 투입원료 수량 */
    orderQty: number | null;
    /** 가공비 */
    orderAmount: number | null;
    /** 투입원료 수량 오차범위(%) - 미설정이면 null */
    toleranceRate: number | null;
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

/** 수주 상세 조회 응답 */
export interface SalesOrderDetailResponse {
    /** 수주 코드 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 납기일 */
    dueDate: string;
    /** 상태 */
    status: string;
    /** 비고 */
    note: string;
    /** 투입원료 품목 코드 */
    itemCode: string | null;
    /** 투입원료 품목명 */
    itemNm: string | null;
    /** 투입원료 단위 */
    unit: string | null;
    /** 투입원료 수량 (계약) */
    orderQty: number | null;
    /** 투입원료 누적 입고수량 (실제) */
    receivedQty: number | null;
    /**
     * 실제 누적 입고수량을 전처리(탈각) 수율로 환산한 탈피씨드 가능량
     * - 투입원료가 HEMP_SEED 가 아니거나 입고가 없으면 null
     */
    receivedSemiSeedQty: number | null;
    /** 가공비 */
    orderAmount: number | null;
    /** 투입원료 수량 오차범위(%) - 미설정이면 null */
    toleranceRate: number | null;
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
    /** 산출 라인 목록 */
    lines: SalesOrderLineResponse[];
}

/** 배분 그룹 키 - 원물(탈피씨드) 분기는 RAW, 부산물(헴프박) 재투입 분기는 PARK */
export type SalesOrderAllocationGroup = 'RAW' | 'PARK';

/** 수주라인(산출 라인) 등록/수정 요청 */
export interface SalesOrderLineRequest {
    /** 수주 라인 ID (수정 시 기존 라인을 그대로 갱신하려면 지정, 신규 라인은 생략) */
    salesOrderLineId?: number;
    /** 산출 품목 코드 (최대 30자) */
    itemCode: string;
    /**
     * 배분 그룹 키 (최대 20자)
     * - 같은 투입 품목을 기준으로 나뉘는 분기를 묶는 키
     * - 예: 원물 분기는 'RAW', 부산물 재투입 분기는 'PARK'
     * - 서버는 string 으로 받으므로 string 도 허용 (SalesOrderAllocationGroup 권장)
     */
    allocationGroup?: SalesOrderAllocationGroup | string | null;
    /**
     * allocationGroup 내 배분 비율(%) (0~100)
     * - 같은 그룹 라인들의 합이 100이어야 함
     */
    allocationPercent?: number | null;
}

/** 수주라인(산출 라인) 응답 */
export interface SalesOrderLineResponse {
    /** 수주 라인 ID */
    salesOrderLineId: number;
    /** 수주 코드 */
    orderCode: string;
    /** 산출 품목 코드 */
    itemCode: string;
    /** 산출 품목명 */
    itemNm: string;
    /** 단위 */
    unit: string;
    /** 예정 산출수량 - 수율이 불확실한 분기는 null */
    planQty: number | null;
    /** 배분 그룹 키 (예: RAW, PARK) - 미사용 라인은 null */
    allocationGroup: string | null;
    /** allocationGroup 내 배분 비율(%) - 미사용 라인은 null */
    allocationPercent: number | null;
    /**
     * 배분된 투입량 - 미사용 라인은 null
     * (RAW 그룹 = 탈피씨드, PARK 그룹 = 건조헴프박 기준)
     */
    allocatedInputQty: number | null;
    /** 생산완료수량 (기존 produceQty 에서 이름 변경) */
    producedQty: number;
    /** 출고가능수량 (생산완료 중 아직 출고 안 된 LOT 수량 합) */
    availableQty: number;
    /** 기출고수량 (출고 확정된 LOT 수량 합) */
    shippedQty: number;
    /** 생산현황 (생산완료/일부생산/생산중) */
    productionStatus: string;
    /** 생성 일시 */
    createdAt: string;
    /** 수정 일시 */
    updatedAt: string;
}

// ── 작업지시 지시수량 미리보기 타입 ───────────────────────────────────────────
//
// GET /sales-orders/{orderCode}/instruct-qty-preview
//
// 투입량 계산 방식
//  - 방식① 원료 비율 유지   (ratioKept*)       : 입고량이 달라져도 배분 비율을 유지하고 투입량을 환산
//  - 방식② 목표 산출량 유지 (targetYieldKept*) : 목표 산출량을 맞추도록 투입량을 환산
//  - 방식③ 직접입력                            : 프론트가 outputYieldPercent 등 수율 값으로 직접 계산
//
// 계산은 항상 "실제 누적 입고수량" 기준이다. (계약 수량 기준 아님)

/**
 * 지시수량 미리보기 라인 (RAW/PARK 그룹 공통)
 * - "수율 확정 라인만, 그 외엔 null" 로 표기된 필드는 수율이 불확실한 분기에서 null
 */
export interface InstructQtyPreviewLineResponse {
    /** 수주 라인 ID */
    salesOrderLineId: number;
    /** 품목 코드 */
    itemCode: string;
    /** 품목명 */
    itemNm: string;
    /** 방식① 원료 비율 유지 - 투입량 */
    ratioKeptQty: number;
    /** 방식① 원료 비율 유지 - 예상 산출량 (수율 확정 라인만, 그 외엔 null) */
    ratioKeptOutputQty: number | null;
    /** 방식② 목표 산출량 유지 - 투입량 */
    targetYieldKeptQty: number;
    /** 방식② 목표 산출량 유지 - 예상 산출량 (수율 확정 라인만, 그 외엔 null) */
    targetYieldKeptOutputQty: number | null;
    /**
     * 투입량 대비 산출량 비율(%) - 수율 확정 라인만, 그 외엔 null
     * - 직접입력 시 프론트 계산: 예상 산출량 = 투입량 × outputYieldPercent ÷ 100
     */
    outputYieldPercent: number | null;
    /**
     * 투입량 대비 부산물(헴프박) 발생 비율(%) - 헴프오일 라인만, 그 외엔 null
     * - 직접입력 시 프론트 계산: 건조 전 헴프박 발생량 = 오일 투입량 × byproductYieldPercent ÷ 100
     * - 건조까지 거치려면 park.dryYieldPercent 를 한 번 더 곱한다
     */
    byproductYieldPercent: number | null;
}

/** 지시수량 미리보기 - RAW 그룹 (원물 → 오일/씨드) */
export interface InstructQtyPreviewRawGroupResponse {
    /** 실제 누적 입고수량 */
    receivedQty: number;
    /**
     * 실제 누적 입고수량을 전처리(탈각) 수율로 환산한 탈피씨드 가능량
     * - 투입원료가 HEMP_SEED 가 아니거나 입고가 없으면 null
     */
    receivedSemiSeedQty: number | null;
    /** 수주에 설정된 투입원료 수량 오차범위(%) - 미설정이면 null */
    toleranceRate: number | null;
    /**
     * 실제 누적 입고수량이 오차범위 안인지
     * - true  : 계량 오차 수준의 차이 → 투입량 계산 방식(①②③) 선택 UI를 숨기고 ①을 그대로 사용
     * - 계산 자체는 오차범위와 무관하게 항상 실제 입고량 기준이므로,
     *   ratioKeptQty/targetYieldKeptQty 가 계약값과 같다는 보장은 없음 (UI 노출 판단용 플래그)
     * - toleranceRate 미설정이면 항상 false
     */
    withinTolerance: boolean;
    /** RAW 그룹 라인 목록 (헴프오일/헴프씨드) */
    lines: InstructQtyPreviewLineResponse[];
}

/** 지시수량 미리보기 - PARK 그룹 (헴프박 → 파우더/농축) */
export interface InstructQtyPreviewParkGroupResponse {
    /** 방식① 원료 비율 유지 - 예상 헴프박 수량 (건조 전, 오일 부산물) */
    ratioKeptByproductQty: number;
    /** 방식① 원료 비율 유지 - 건조 후 수량 (= 이 방식에서 파우더/농축에 실제 배분 가능한 풀) */
    ratioKeptDryQty: number;
    /** 방식② 목표 산출량 유지 - 예상 헴프박 수량 (건조 전, 오일 부산물) */
    targetYieldKeptByproductQty: number;
    /** 방식② 목표 산출량 유지 - 건조 후 수량 (= 이 방식에서 파우더/농축에 실제 배분 가능한 풀) */
    targetYieldKeptDryQty: number;
    /**
     * 헴프박 → 건조헴프박 수율(%)
     * - 직접입력 시 프론트 계산: 건조 후 수량 = 헴프박 발생량 × dryYieldPercent ÷ 100
     */
    dryYieldPercent: number;
    /** PARK 그룹 라인 목록 (단백질파우더/헴프박농축액) */
    lines: InstructQtyPreviewLineResponse[];
}

/** 작업지시 지시수량 미리보기 응답 */
export interface InstructQtyPreviewResponse {
    /** RAW 그룹 (원물 → 오일/씨드) 정보 */
    raw: InstructQtyPreviewRawGroupResponse;
    /** PARK 그룹 (헴프박 → 파우더/농축) 정보 */
    park: InstructQtyPreviewParkGroupResponse;
}

// ── 수주현황 / 실적현황 타입 ──────────────────────────────────────────────────

/** 수주현황 조회 아이템 응답 (GET /sales-orders/status) */
export interface SalesOrderStatusLineResponse {
    /** 수주 라인 ID */
    salesOrderLineId: number;
    /** 수주 코드 */
    orderCode: string;
    /** 산출 품목 코드 */
    itemCode: string;
    /** 산출 품목명 */
    itemNm: string;
    /** 단위 */
    unit: string;
    /** 예정 산출수량 */
    planQty: number;
    /** 생산량 */
    producedQty: number;
    /** 진행률(%, 예정 산출수량 대비 생산량) */
    progressRate: number;
}

/** 수주현황 그룹별 생산 진행률 응답 (GET /sales-orders/status/summary) */
export interface SalesOrderStatusGroupResponse {
    /** 그룹 키 (품목코드/거래처코드/수주코드) */
    groupKey: string;
    /** 그룹 라벨 (품목명/거래처명/수주코드) */
    groupLabel: string;
    /** 합산된 라인 건수 */
    lineCount: number;
    /** 합산 예정 산출수량 */
    totalPlanQty: number;
    /** 합산 생산량 */
    totalProducedQty: number;
    /** 진행률(%, 예정 산출수량 대비 생산량) */
    progressRate: number;
}

/** 수주실적현황 기간별 추이 데이터 포인트 응답 */
export interface SalesOrderPerformanceTrendPointResponse {
    /** 기간 라벨 (예: 2026-03, 25.Q4, 2024) */
    periodLabel: string;
    /** 기간 시작일 */
    periodStart: string;
    /** 기간 종료일 */
    periodEnd: string;
    /** 해당 기간 납기 기준 합산 예정 산출수량 */
    totalPlanQty: number;
    /** 해당 기간 실제 생산일자 기준 합산 생산량 */
    totalProducedQty: number;
    /** 진행률(%, 예정 산출수량 대비 생산량) */
    progressRate: number;
}

/** 수주실적현황 기간별 추이 시리즈 응답 (GET /sales-orders/performance/trend) */
export interface SalesOrderPerformanceTrendSeriesResponse {
    /** 그룹 키 (품목코드/거래처코드) */
    groupKey: string;
    /** 그룹 라벨 (품목명/거래처명) */
    groupLabel: string;
    /** 기간별 데이터 포인트 */
    points: SalesOrderPerformanceTrendPointResponse[];
}

/** 수주실적현황 KPI 응답 (GET /sales-orders/performance/kpi) */
export interface SalesOrderPerformanceKpiResponse {
    /** 조회 기간 단위 (month/quarter/year) */
    period: string;
    /** 조회 기간 시작일 */
    periodStart: string;
    /** 조회 기간 종료일 */
    periodEnd: string;
    /** 해당 기간 라인 건수 */
    totalLineCount: number;
    /** 합산 예정 산출수량 */
    totalPlanQty: number;
    /** 합산 생산량 */
    totalProducedQty: number;
    /** 진행률(%, 예정 산출수량 대비 생산량) */
    progressRate: number;
    /** 완료(생산량이 예정 산출수량 이상인) 라인 건수 */
    completedLineCount: number;
}

// ── 수주실적현황 금액/납기 집계 타입 ──────────────────────────────────────────
//
// GET /sales-orders/performance/summary
// 수주일 기준, 이번 달을 포함한 최근 N개월의 금액/납기 집계

/** 수주실적 결과 */
export type SalesOrderPerformanceResult = 'COMPLETED' | 'IN_PROGRESS';

/** 수주실적현황 금액/납기 집계 조회 요청 파라미터 */
export interface SalesOrderPerformanceSummaryParams {
    /** 조회 개월 수 (1~24, 이번 달 포함 최근 N개월, 서버 기본값 6) */
    months?: number;
    /** 거래처 코드 */
    bpCode?: string;
}

/** 금액/납기 집계 - 수주월별 */
export interface SalesOrderPerformanceMonthly {
    /** 수주월 (yyyy-MM) */
    month: string;
    /** 수주 금액(원) */
    orderedAmount: number;
    /** 수주 수 */
    orderedCount: number;
    /** 그중 완료 금액(원) */
    completedAmount: number;
    /** 그중 완료 수 */
    completedCount: number;
    /** 완료율(%) - 수주 금액이 0이면 null */
    completionRate: number | null;
}

/** 금액/납기 집계 - 거래처별 */
export interface SalesOrderPerformancePartner {
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 수주 금액(원) */
    orderedAmount: number;
    /** 수주 수 */
    orderedCount: number;
    /** 완료 금액(원) */
    completedAmount: number;
    /** 완료 수 */
    completedCount: number;
    /** 완료율(%) - 수주 금액이 0이면 null */
    completionRate: number | null;
}

/** 금액/납기 집계 - 수주별 목록 행 (도표 툴팁용) */
export interface SalesOrderPerformanceOrder {
    /** 수주번호 */
    orderCode: string;
    /** 거래처 코드 */
    bpCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 수주일 */
    orderDate: string;
    /** 납기 - 미입력 수주는 null */
    dueDate: string | null;
    /** 수주 금액(원) - 미입력 수주는 null */
    orderAmount: number | null;
    /** 결과 (COMPLETED/IN_PROGRESS) */
    result: SalesOrderPerformanceResult | string;
    /** 납품일 - 완료 건만 값이 있고, 그 외엔 null */
    deliveryDate: string | null;
}

/** 수주실적현황 금액/납기 집계 응답 (GET /sales-orders/performance/summary) */
export interface SalesOrderPerformanceSummaryResponse {
    /** 집계 시작일 (기간 첫 달 1일, 수주일 기준) */
    from: string;
    /** 집계 종료일 (오늘) */
    to: string;
    /** 수주 금액 합계(원) */
    orderedTotal: number;
    /** 수주 수 */
    orderedCount: number;
    /** 완료 금액(원) - 그중 납품완료된 수주 금액 */
    completedTotal: number;
    /** 완료 수 */
    completedCount: number;
    /** 완료율(%) = 완료 금액 ÷ 수주 금액 (소수 1자리) - 수주 금액이 0이면 null */
    completionRate: number | null;
    /** 진행 중 금액(원) - 아직 납품 전 */
    inProgressTotal: number;
    /** 진행 중 수 */
    inProgressCount: number;
    /** 평균 소요일 (수주일 → 납품일, 완료 건, 소수 1자리) - 완료가 없으면 null */
    avgLeadDays: number | null;
    /** 납기 준수 수 (납기가 있는 완료 건 중 납품일 ≤ 납기) */
    onTimeCount: number;
    /** 납기 준수율(%) = 납기 준수 수 ÷ 납기가 있는 완료 수 (소수 1자리) - 대상이 없으면 null */
    onTimeRate: number | null;
    /** 수주월별 집계 (오래된 달부터, 수주 없는 달도 0으로 포함) */
    monthly: SalesOrderPerformanceMonthly[];
    /** 거래처별 집계 (수주 금액 큰 순) */
    byPartner: SalesOrderPerformancePartner[];
    /** 수주별 목록 (수주일 순, 도표 툴팁용) */
    orders: SalesOrderPerformanceOrder[];
}

// ── 수주현황 오버뷰 타입 ──────────────────────────────────────────────────────
//
// GET /sales-orders/overview
// KPI + 진행단계별 집계 + 수주 상태별 집계 + 수주 목록을 한 번에 반환

/**
 * 수주 진행단계
 * - CLOSED(수주종료: 납품 없이 종료된 수주)는 백엔드 추가 예정 - 미리 정의해 둠
 */
export type SalesOrderStage =
    | 'RECEIVING'
    | 'PRODUCING'
    | 'SHIPPING'
    | 'PENDING_DELIVERY'
    | 'COMPLETED'
    | 'CLOSED';

/** 수주 상태 원본값 */
export type SalesOrderStatus = 'OPEN' | 'COMPLETED';

/** 출고지시서 상태 */
export type SalesOrderShipmentStatus = 'WAIT' | 'PROGRESS' | 'CONFIRMED' | 'DONE';

/** 수주현황 오버뷰 조회 요청 파라미터 */
export interface SalesOrderOverviewParams {
    orderCode?: string;
    bpCode?: string;
    itemCode?: string;
    /** 진행단계 필터 */
    stage?: SalesOrderStage | string;
}

/** 오버뷰 KPI */
export interface SalesOrderOverviewKpiResponse {
    /** 전체 수주 건수 */
    totalCount: number;
    /** 진행중 수주 건수 (OPEN이고 납품 전) */
    openCount: number;
    /** 이번달 접수 건수 (수주 등록일 기준) */
    receivedThisMonthCount: number;
    /** 출고가능(납품 대기) 건수 */
    pendingDeliveryCount: number;
    /** 이번달 납품완료 건수 (납품 확정일 기준) */
    deliveredThisMonthCount: number;
    /** 이번달 입고완료 건수 (계약 원료수량 달성/초과 전환일 기준) */
    receiptCompletedThisMonthCount: number;
}

/** 오버뷰 진행단계별 건수 */
export interface SalesOrderOverviewStageCountResponse {
    /** 진행단계 */
    stage: SalesOrderStage | string;
    /** 진행단계 표시용 한글명 */
    label: string;
    /** 건수 */
    count: number;
}

/** 오버뷰 수주 상태별 건수 */
export interface SalesOrderOverviewStatusCountResponse {
    /** 수주 상태 */
    status: SalesOrderStatus | string;
    /** 건수 */
    count: number;
}

/** 오버뷰 행 상세 - 생산 라인별 예정/실제 산출량 */
export interface SalesOrderOverviewProductionLineResponse {
    /** 산출 품목코드 */
    itemCode: string;
    /** 산출 품목명 */
    itemNm: string;
    /** 예정 산출수량 (수율 불확실 분기면 null) */
    planQty: number | null;
    /** 실제 생산량 */
    producedQty: number;
}

/** 오버뷰 행 상세 - 출고지시서 */
export interface SalesOrderOverviewShipmentOrderResponse {
    /** 출고지시서 번호 */
    shipId: string;
    /** 출고예정일 */
    shipDate: string;
    /** 상태 (WAIT/PROGRESS/CONFIRMED/DONE) */
    status: SalesOrderShipmentStatus | string;
}

/** 오버뷰 수주 목록 행 */
export interface SalesOrderOverviewLineResponse {
    /** 수주코드 */
    orderCode: string;
    /** 거래처명 */
    bpNm: string;
    /** 납기일 */
    dueDate: string;
    /** 수주 상태 원본값 (OPEN/COMPLETED) */
    orderStatus: SalesOrderStatus | string;
    /** 단위 */
    unit: string;
    /** 계약 투입원료 수량 */
    orderQty: number;
    /** 누적 입고수량 */
    receivedQty: number;
    /** 입고 건수 */
    receiptCount: number;
    /** 작업지시 상태 (없으면 null) */
    workOrderStatus: string | null;
    /** 예정 산출수량 합계 */
    productionPlanQtySum: number;
    /** 생산량 합계 */
    productionProducedQtySum: number;
    /** 미출고 가용수량 */
    availableQty: number;
    /** 출고지시서 건수 */
    shipmentOrderCount: number;
    /** 출고지시서 중 DONE 건수 */
    shipmentDoneCount: number;
    /** 납품코드 (없으면 null) */
    deliCode: string | null;
    /** 납품 상태 (없으면 null) */
    deliStatus: string | null;
    /** 진행단계 (RECEIVING/PRODUCING/SHIPPING/PENDING_DELIVERY/COMPLETED, CLOSED 추가 예정) */
    stage: SalesOrderStage | string;
    /** 진행단계 표시용 한글명 */
    stageLabel: string;
    /** 행 클릭 상세용 - 생산 라인별 예정/실제 산출량 */
    productionLines: SalesOrderOverviewProductionLineResponse[];
    /** 행 클릭 상세용 - 출고지시서 목록 */
    shipmentOrders: SalesOrderOverviewShipmentOrderResponse[];
}

/** 수주현황 오버뷰 응답 */
export interface SalesOrderOverviewResponse {
    /** KPI */
    kpi: SalesOrderOverviewKpiResponse;
    /** 진행단계별 건수 */
    byStage: SalesOrderOverviewStageCountResponse[];
    /** 수주 상태별 건수 */
    byStatus: SalesOrderOverviewStatusCountResponse[];
    /** 수주 목록 */
    orders: SalesOrderOverviewLineResponse[];
}

// ── 옵션 타입 ─────────────────────────────────────────────────────────────────

/** 수주 옵션 조회 응답 */
export interface SalesOrderOptionResponse {
    /** 수주 코드 */
    orderCode: string;
    /** 거래처명 */
    bpNm: string;
}

/**
 * 수주 옵션 조회 요청 파라미터
 * - GET /sales-orders/options 의 쿼리 파라미터
 */
export interface SalesOrderOptionParams {
    /**
     * 미배정 수주만 조회할지 여부
     * - true  : 미배정 수주만 조회
     * - false : 전체 수주 조회 (서버 기본값)
     */
    unassignedOnly?: boolean;
}

// ── 시뮬레이션 타입 ───────────────────────────────────────────────────────────

/** 시뮬레이션 부산물 추정량 */
export interface SalesOrderSimulationByproduct {
    /** 부산물 품목코드 */
    itemCode: string;
    /** 부산물 품목명 */
    itemNm: string;
    /** 부산물 품목 단위 */
    unit: string;
    /** 부산물 추정량(해당 품목 단위 기준, 올림) */
    qty: number | null;
}

/** 시뮬레이션 공통 구간(분기 전) 생산 가능량 */
export interface SalesOrderSimulationCapacity {
    /** 다음 단계로 이어지는 품목코드 - 더 진행할 수 없으면 null */
    itemCode: string | null;
    /** 다음 단계로 이어지는 품목명 */
    itemNm: string | null;
    /** 다음 단계로 이어지는 품목 단위 */
    unit: string | null;
    /** 다음 단계로 이어지는 수량 - 계산 불가하면 null */
    qty: number | null;
    /** 이 구간에서 함께 발생하는 부산물 추정량 - 없으면 빈 리스트 */
    byproducts: SalesOrderSimulationByproduct[];
    /** 계산 가정/상태 설명(참고용) */
    note: string | null;
}

/** 시뮬레이션 분기별 배분 결과 (수율 불확실 분기는 qty가 항상 null) */
export interface SalesOrderSimulationAllocationBase {
    /** 이 분기에 배분한 비율(%) */
    percent: number;
    /** 이 분기의 품목코드 */
    itemCode: string;
    /** 이 분기의 품목명 */
    itemNm: string;
    /** 이 분기의 품목 단위 */
    unit: string;
    /** 이 분기의 산출량 - 수율 확정 분기만 값이 있고, 불확실한 분기는 null */
    qty: number | null;
    /** 이 분기에서 함께 발생하는 부산물 추정량 - 없으면 빈 리스트 */
    byproducts: SalesOrderSimulationByproduct[];
    /** 계산 가정/상태 설명(참고용) */
    note: string | null;
}

/** 원물 시뮬레이션 분기 (탈피씨드 배분) */
export interface SalesOrderSemiSeedAllocation extends SalesOrderSimulationAllocationBase {
    /** 이 분기에 배분된 탈피씨드 투입량 */
    semiSeedQty: number | null;
}

/** 부산물 시뮬레이션 분기 (건조 헴프박 배분) */
export interface SalesOrderParkAllocation extends SalesOrderSimulationAllocationBase {
    /** 이 분기에 배분된 건조 헴프박 투입량 */
    dryParkQty: number | null;
}

/** 원물 투입 시뮬레이션 요청 */
export interface SalesOrderRawMaterialSimulationRequest {
    /** 투입할 원물(HEMP_SEED) 무게 */
    rawWeight: number;
    /** 탈피씨드 중 헴프오일에 배분할 비율(%) - 나머지는 헴프씨드(포장)에 배분 */
    oilPercent: number;
}

/** 원물 투입 시뮬레이션 응답 */
export interface SalesOrderRawMaterialSimulationResponse {
    /** 원물 품목코드 (고정값) */
    rawItemCode: string;
    /** 원물 품목명 */
    rawItemNm: string;
    /** 원물 품목 단위 */
    rawUnit: string;
    /** 요청으로 받은 원물 투입 무게 */
    rawWeight: number;
    /** 전처리 단계 생산 가능량 (탈피씨드 + 부산물 껍질, 분기 전 공통 구간) */
    semiSeedCapacity: SalesOrderSimulationCapacity;
    /** 헴프오일 분기 (수율 확정) */
    oilCapacity: SalesOrderSemiSeedAllocation;
    /** 헴프씨드(포장) 분기 (수율 불확실 - qty 항상 null) */
    seedCapacity: SalesOrderSemiSeedAllocation;
}

/** 부산물(헴프박) 재투입 시뮬레이션 요청 */
export interface SalesOrderByproductSimulationRequest {
    /** 재투입할 헴프박(HEMP_PARK) 무게 */
    parkWeight: number;
    /** 헴프박 중 헴프박분말에 배분할 비율(%) - 나머지는 헴프박농축에 배분 */
    powderPercent: number;
}

/** 부산물(헴프박) 재투입 시뮬레이션 응답 */
export interface SalesOrderByproductSimulationResponse {
    /** 재투입 대상 부산물 품목코드 (고정값) */
    parkItemCode: string;
    /** 재투입 대상 부산물 품목명 */
    parkItemNm: string;
    /** 재투입 대상 부산물 품목 단위 */
    parkUnit: string;
    /** 요청으로 받은 헴프박 투입 무게 */
    parkWeight: number;
    /** 건조 단계 생산 가능량 (HEMP_PARK_DRY, 분기 전 공통 구간 - 수율 100%) */
    dryParkCapacity: SalesOrderSimulationCapacity;
    /** 헴프박분말 분기 (수율 확정) */
    powderCapacity: SalesOrderParkAllocation;
    /** 헴프박농축 분기 (수율 불확실 - qty 항상 null) */
    concCapacity: SalesOrderParkAllocation;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 수주 단건/기본 응답 API 최종 응답 타입 (등록/수정) */
export type ApiResponseSalesOrderResponse = ApiResponse<SalesOrderResponse>;

/** 수주 상세 조회 API 최종 응답 타입 */
export type ApiResponseSalesOrderDetailResponse = ApiResponse<SalesOrderDetailResponse>;

/** 작업지시 지시수량 미리보기 API 최종 응답 타입 */
export type ApiResponseInstructQtyPreviewResponse = ApiResponse<InstructQtyPreviewResponse>;

/** 수주 목록 페이징 데이터 타입 */
export type PageSalesOrderResponse = PageResponse<SalesOrderResponse>;

/** 수주 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageSalesOrderResponse = ApiResponsePage<SalesOrderResponse>;

/** 수주현황 목록 페이징 데이터 타입 */
export type PageSalesOrderStatusLineResponse = PageResponse<SalesOrderStatusLineResponse>;

/** 수주현황 목록 페이징 API 최종 응답 타입 */
export type ApiResponsePageSalesOrderStatusLineResponse = ApiResponsePage<SalesOrderStatusLineResponse>;

/** 수주현황 그룹별 생산 진행률 목록 API 최종 응답 타입 */
export type ApiResponseListSalesOrderStatusGroupResponse = ApiResponse<SalesOrderStatusGroupResponse[]>;

/** 수주실적현황 기간별 추이 API 최종 응답 타입 */
export type ApiResponseListSalesOrderPerformanceTrendSeriesResponse = ApiResponse<SalesOrderPerformanceTrendSeriesResponse[]>;

/** 수주실적현황 KPI API 최종 응답 타입 */
export type ApiResponseSalesOrderPerformanceKpiResponse = ApiResponse<SalesOrderPerformanceKpiResponse>;

/** 수주실적현황 금액/납기 집계 API 최종 응답 타입 */
export type ApiResponseSalesOrderPerformanceSummaryResponse = ApiResponse<SalesOrderPerformanceSummaryResponse>;

/** 수주현황 오버뷰 API 최종 응답 타입 */
export type ApiResponseSalesOrderOverviewResponse = ApiResponse<SalesOrderOverviewResponse>;

/** 수주 옵션 목록 API 최종 응답 타입 */
export type ApiResponseListSalesOrderOptionResponse = ApiResponse<SalesOrderOptionResponse[]>;

/** 원물 투입 시뮬레이션 API 최종 응답 타입 */
export type ApiResponseSalesOrderRawMaterialSimulationResponse = ApiResponse<SalesOrderRawMaterialSimulationResponse>;

/** 부산물 재투입 시뮬레이션 API 최종 응답 타입 */
export type ApiResponseSalesOrderByproductSimulationResponse = ApiResponse<SalesOrderByproductSimulationResponse>;

// ── 수주 관리 API 함수 ────────────────────────────────────────────────────────

export const SalesOrderApi = {
    /** 수주 목록 조회 */
    getList: async (params?: {
        orderCode?: string;
        bpCode?: string;
        status?: string;
        dueDate?: string;
        page?: number;
        size?: number;
        [key: string]: any;
    }): Promise<ApiResponsePageSalesOrderResponse> => {
        const res = await apiClient.get('/sales-orders', { params });
        return res.data;
    },

    /** 수주 단건 상세 조회 (산출 라인의 배분/생산/출고 정보 포함) */
    getDetail: async (orderCode: string): Promise<ApiResponseSalesOrderDetailResponse> => {
        const res = await apiClient.get(`/sales-orders/${orderCode}`);
        return res.data;
    },

    /**
     * 작업지시 지시수량 미리보기
     * - GET /sales-orders/{orderCode}/instruct-qty-preview
     * - 방식① 원료 비율 유지 / 방식② 목표 산출량 유지 기준의 투입량·예상 산출량을
     *   실제 누적 입고수량 기준으로 계산해서 반환 (RAW/PARK 그룹별)
     * - raw.withinTolerance 가 true 면 방식 선택 UI 없이 ① 을 그대로 사용
     */
    getInstructQtyPreview: async (orderCode: string): Promise<ApiResponseInstructQtyPreviewResponse> => {
        const res = await apiClient.get<ApiResponseInstructQtyPreviewResponse>(
            `/sales-orders/${orderCode}/instruct-qty-preview`,
        );
        return res.data;
    },

    /**
     * 수주 등록
     * - lines 의 같은 allocationGroup 내 allocationPercent 합은 100 이어야 한다.
     */
    create: async (data: SalesOrderCreateRequest): Promise<ApiResponseSalesOrderResponse> => {
        const res = await apiClient.post('/sales-orders', data);
        return res.data;
    },

    /**
     * 수주 수정
     * - 기존 라인을 갱신하려면 lines 에 salesOrderLineId 를 지정, 신규 라인은 생략
     */
    update: async (orderCode: string, data: SalesOrderUpdateRequest): Promise<ApiResponseSalesOrderResponse> => {
        const res = await apiClient.put(`/sales-orders/${orderCode}`, data);
        return res.data;
    },

    /** 수주 삭제 */
    delete: async (orderCode: string): Promise<ApiResponse<string>> => {
        const res = await apiClient.delete(`/sales-orders/${orderCode}`);
        return res.data;
    },

    /** 원물 투입 시뮬레이션 (RAW 그룹 배분 미리보기, 참고용 추정치) */
    simulateRawMaterial: async (
        data: SalesOrderRawMaterialSimulationRequest,
    ): Promise<ApiResponseSalesOrderRawMaterialSimulationResponse> => {
        const res = await apiClient.post('/sales-orders/simulate-raw-material', data);
        return res.data;
    },

    /** 부산물(헴프박) 재투입 시뮬레이션 (PARK 그룹 배분 미리보기, 참고용 추정치) */
    simulateByproduct: async (
        data: SalesOrderByproductSimulationRequest,
    ): Promise<ApiResponseSalesOrderByproductSimulationResponse> => {
        const res = await apiClient.post('/sales-orders/simulate-byproduct', data);
        return res.data;
    },

    /** 수주현황 조회 (라인 단위, 페이징) */
    getStatusList: async (params?: {
        orderCode?: string;
        bpCode?: string;
        itemCode?: string;
        page?: number;
        size?: number;
        [key: string]: any;
    }): Promise<ApiResponsePageSalesOrderStatusLineResponse> => {
        const res = await apiClient.get('/sales-orders/status', { params });
        return res.data;
    },

    /** 수주현황 그룹별 생산 진행률 조회 */
    getStatusSummary: async (params: {
        orderCode?: string;
        bpCode?: string;
        itemCode?: string;
        groupBy: string;
        [key: string]: any;
    }): Promise<ApiResponseListSalesOrderStatusGroupResponse> => {
        const res = await apiClient.get('/sales-orders/status/summary', { params });
        return res.data;
    },

    /** 수주실적현황 기간별 추이 조회 */
    getPerformanceTrend: async (params: {
        groupBy: string;
        /** 기간 단위 (month/quarter/year) */
        period: string;
        orderCode?: string;
        bpCode?: string;
        itemCode?: string;
        [key: string]: any;
    }): Promise<ApiResponseListSalesOrderPerformanceTrendSeriesResponse> => {
        const res = await apiClient.get('/sales-orders/performance/trend', { params });
        return res.data;
    },

    /**
     * 수주실적현황 금액/납기 집계 조회
     * - GET /sales-orders/performance/summary
     * - 수주일 기준, 이번 달 포함 최근 N개월 (months: 1~24, 생략 시 서버 기본값 6)
     */
    getPerformanceSummary: async (
        params?: SalesOrderPerformanceSummaryParams,
    ): Promise<ApiResponseSalesOrderPerformanceSummaryResponse> => {
        const res = await apiClient.get<ApiResponseSalesOrderPerformanceSummaryResponse>(
            '/sales-orders/performance/summary',
            { params },
        );
        return res.data;
    },

    /** 수주실적현황 KPI 조회 */
    getPerformanceKpi: async (params: {
        /** 기간 단위 (month/quarter/year) */
        period: string;
        orderCode?: string;
        bpCode?: string;
        itemCode?: string;
        [key: string]: any;
    }): Promise<ApiResponseSalesOrderPerformanceKpiResponse> => {
        const res = await apiClient.get('/sales-orders/performance/kpi', { params });
        return res.data;
    },

    /**
     * 수주현황 오버뷰 조회
     * - GET /sales-orders/overview
     * - KPI + 진행단계별 집계 + 수주 상태별 집계 + 수주 목록을 한 번에 반환
     */
    getOverview: async (params?: SalesOrderOverviewParams): Promise<ApiResponseSalesOrderOverviewResponse> => {
        const res = await apiClient.get<ApiResponseSalesOrderOverviewResponse>('/sales-orders/overview', { params });
        return res.data;
    },

    /**
     * 수주 셀렉트 옵션 조회
     * @param params.unassignedOnly 미배정 수주만 조회할지 여부 (기본값 false, 생략 시 전체 조회)
     */
    getOptions: async (params?: SalesOrderOptionParams): Promise<ApiResponseListSalesOrderOptionResponse> => {
        const res = await apiClient.get<ApiResponseListSalesOrderOptionResponse>('/sales-orders/options', {
            // 파라미터를 생략하면 서버 기본값(false)이 적용된다
            params: { unassignedOnly: params?.unassignedOnly ?? false },
        });
        return res.data;
    },
};
