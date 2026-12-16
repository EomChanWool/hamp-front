import { apiClient } from '@/api/apiClient';
import type { ApiResponse } from '@/api/Common';
import type { ItemOptionResponse } from '@/api/master/Item';
import type { ApiResponsePageWorkOrderResponse, MaterialIoType } from '@/api/seed/WorkOrder';

/**
 * 생산 실적 API (WorkPerformance)
 * - 태블릿 작업자 화면 / 포장구역 PC 화면에서 쓰는 /work-performances/** 엔드포인트 모음
 * - 작업지시 자체(등록/수정/조회/집계/스캔)는 WorkOrder.ts 에서 관리한다
 */

// ── 공정 시작/종료 요청 모델 ────────────────────────────────────────────────────────
// POST /work-performances/performance/start
// POST /work-performances/performance/finish

/** 공정 시작/종료 시 자재별 수량 */
export interface WorkOrderPerformanceMaterialQtyRequest {
    itemCode: string;
    qty: number;
}

/** 공정 종료 시 불량 수량 */
export interface WorkOrderPerformanceDefectRequest {
    defCode: string;
    qty: number;
}

/** 공정 시작 확정 요청 (투입수량 등록) */
export interface WorkOrderPerformanceStartRequest {
    /** 화면에서 라인을 직접 고르므로 어떤 라인인지 함께 보낸다 */
    workOrderLineId: number;
    operCode: string;
    materials: WorkOrderPerformanceMaterialQtyRequest[];
}

/** 공정 종료 확정 요청 */
export interface WorkOrderPerformanceFinishRequest {
    /** 화면에서 라인을 직접 고르므로 어떤 라인인지 함께 보낸다 */
    workOrderLineId: number;
    operCode: string;
    materials: WorkOrderPerformanceMaterialQtyRequest[];
    defects?: WorkOrderPerformanceDefectRequest[];
    /** LOT 발급 대상(최종공정)일 때 포장한 박스 수 - 최종공정이 아니면 무시, 생략하면 1박스 */
    boxQty?: number;
}

/** 공정 진행에 필요한 자재 (투입/산출 입력폼용) */
export interface WorkOrderRequiredMaterialResponse extends ItemOptionResponse {
    /** 낱개 규격(수량, 단위는 unit 기준) */
    standard?: number | null;
    /** 박스(포장) 1개당 수량 - 산출 수량으로 박스 수 기본값을 계산하는 데 사용 */
    packageUnitQty?: number | null;
}

/**
 * 작업지시 라인의 공정 진행 상태 (공정 시작/종료 입력 준비 정보)
 * GET /work-performances/lines/{workOrderLineId}/performance-status
 * - START_READY: 시작 전 → requiredMaterials 는 투입자재(IN) 목록
 * - FINISH_READY: 진행 중 → requiredMaterials 는 산출자재(OUT) 목록, perfId 있음
 * - 라우팅 자재가 정의되지 않았으면 requiredMaterials 는 빈 목록
 */
export type WorkOrderPerformanceAction = 'START_READY' | 'FINISH_READY';

export interface WorkOrderPerformanceStatusResponse {
    /** START_READY: 공정 시작 전(투입 수량 입력) / FINISH_READY: 공정 종료 전(산출 수량 입력) */
    action: WorkOrderPerformanceAction;
    workOrderLineId: number;
    operCode: string;
    operNm: string;
    operSeq: number;
    perfId: number | null;
    requiredMaterials?: WorkOrderRequiredMaterialResponse[];
}

/** @deprecated 설비 스캔 방식 제거 - WorkOrderPerformanceStatusResponse 를 사용 */
export type WorkOrderPerformanceScanResponse = WorkOrderPerformanceStatusResponse;

// ── 생산라인 현황(production-lines) 응답 모델 ──────────────────────────────────────
// GET /work-performances/{workId}/production-lines
// 태블릿 작업지시 상세에서 라인 카드를 그릴 때 쓰는 단순화된 상태

/**
 * 생산라인 단순화 상태
 * - LOCKED: 선행 라인이 끝나지 않아 잠김 (lockedReason 에 선행 라인명)
 * - READY: 투입 입력 가능 (작업 시작 전)
 * - PRODUCING: 생산 중 (실적 입력 대기)
 * - AWAITING_PACK: 생산실적 기록 완료, 포장 대기
 * - DONE: 완료 (finalQty 확정)
 */
export type ProductionLineStatus = 'LOCKED' | 'READY' | 'PRODUCING' | 'AWAITING_PACK' | 'DONE';

/** 생산라인에 기록된 산출 자재 한 건 */
export interface WorkOrderProductionLineMaterialResponse {
    itemCode: string;
    itemNm: string;
    unit: string;
    ioType: MaterialIoType;
    qty: number;
}

/** 작업지시 생산라인 현황 한 건 */
export interface WorkOrderProductionLineResponse {
    /** 화면 표시 순서 (전체 공정 중 이 라인의 개념적 단계 - 중간에 비어있는 번호가 있을 수 있음) */
    seq: number;
    /** 이 라인이 생산하는(또는 전처리의 경우 투입되는) 품목 코드 */
    itemCode: string;
    itemNm: string;
    /** 대표 공정명 (화면 배지용 - 예: 전처리/선별/착유) */
    operNm: string;
    status: ProductionLineStatus;
    /** LOCKED 일 때만: 잠긴 이유(선행 라인명) */
    lockedReason?: string | null;
    /** 투입량 (작업시작 시 기록한 값, 시작 전이면 null) */
    inputQty: number | null;
    /** 생산실적으로 기록된 산출 자재 목록 (포장 전 - 품목에 따라 1건 또는 2건) */
    outputs: WorkOrderProductionLineMaterialResponse[];
    /** 포장 후 최종 산출량 (완료 전이면 null, 포장 단계가 없는 라인도 null) */
    finalQty: number | null;
}

// ── 산출 입력 대기(finish-ready) 응답 모델 ─────────────────────────────────────────
// GET /work-performances/finish-ready
// GET /work-performances/finish-ready/stream (SSE)
// 포장구역 PC 화면에서 최종공정 산출 입력 대기 목록을 그릴 때 쓴다

/** 산출 입력 대기 라인 한 건 (최종공정만) */
export interface FinishReadyLineResponse {
    /** 작업지시 라인 ID */
    workOrderLineId: number;
    /** 작업지시 번호 */
    workId: string;
    /** 수주 번호 */
    orderCode: string;
    /** 산출 예정 품목코드 */
    itemCode: string;
    /** 산출 예정 품목명 */
    itemNm: string;
    /** 단위 */
    unit: string;
    /** 최종공정 코드 */
    operCode: string;
    /** 최종공정명 */
    operNm: string;
    /** 이 공정에 정의된 산출(OUT) 자재 목록 - 입력 화면이 그대로 입력폼으로 씀 */
    requiredMaterials: WorkOrderRequiredMaterialResponse[];
    /** 대기 시작 시각 (직전 자재공정이 끝난 시각, 자재공정이 이 하나뿐이면 null) */
    waitingSince: string | null;
    /** 작업지시 담당자 ID */
    managerId: string;
    /** 작업지시 담당자명 */
    managerNm: string;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 작업지시 생산라인 현황 조회 API 최종 응답 타입 */
export type ApiResponseListWorkOrderProductionLineResponse = ApiResponse<WorkOrderProductionLineResponse[]>;

/** 작업지시 라인 공정 진행 상태 조회 API 최종 응답 타입 */
export type ApiResponseWorkOrderPerformanceStatusResponse = ApiResponse<WorkOrderPerformanceStatusResponse>;

/** 산출 입력 대기 목록 조회 API 최종 응답 타입 (SSE 이벤트 payload 도 동일) */
export type ApiResponseListFinishReadyLineResponse = ApiResponse<FinishReadyLineResponse[]>;

/** 공정 시작/종료 확정 API 최종 응답 타입 (data 없음) */
export type ApiResponseVoid = ApiResponse<null>;

// ── SSE 구독 옵션 ─────────────────────────────────────────────────────────────

export interface FinishReadyStreamHandlers {
    /** 목록이 바뀔 때마다 전체 목록을 받는다 */
    onData: (list: FinishReadyLineResponse[]) => void;
    /** 연결 오류 (EventSource 는 기본적으로 자동 재연결을 시도한다) */
    onError?: (e: Event) => void;
    /** 연결 성공 */
    onOpen?: () => void;
    /**
     * 서버가 SseEmitter.event().name(...) 으로 이름 붙인 이벤트를 보내는 경우 그 이름
     * - 지정하지 않으면 기본 'message' 이벤트만 받는다
     */
    eventName?: string;
}

/** apiClient 의 baseURL 을 붙인 SSE 접속 URL 생성 */
const buildStreamUrl = (path: string): string => {
    const base = (apiClient.defaults.baseURL ?? '').replace(/\/+$/, '');
    return `${base}${path}`;
};

// ── 생산 실적 API 함수 ────────────────────────────────────────────────────────

export const WorkPerformanceApi = {
    /**
     * 내 작업지시 목록 조회 (태블릿 화면용, 완료되지 않은 건 전체)
     * GET /work-performances/my
     * - 페이징 파라미터(page, size, sort)는 쿼리스트링으로 개별 전달한다 (예: sort: "workDate,desc")
     */
    getMyList: async (params?: {
        page?: number;
        size?: number;
        sort?: string;
    }): Promise<ApiResponsePageWorkOrderResponse> => {
        const res = await apiClient.get('/work-performances/my', { params });
        return res.data;
    },

    /**
     * 작업지시 생산라인 현황 조회 (태블릿 화면용, 단순화된 상태)
     * GET /work-performances/{workId}/production-lines
     */
    getProductionLines: async (workId: string): Promise<ApiResponseListWorkOrderProductionLineResponse> => {
        const res = await apiClient.get(`/work-performances/${encodeURIComponent(workId)}/production-lines`);
        return res.data;
    },

    /**
     * 작업지시 라인의 공정 진행 상태 조회 (태블릿 화면용)
     * GET /work-performances/lines/{workOrderLineId}/performance-status
     * - 지금 입력할 공정(START_READY / FINISH_READY)과 입력할 자재 목록을 준다
     */
    getPerformanceStatus: async (
        workOrderLineId: number,
    ): Promise<ApiResponseWorkOrderPerformanceStatusResponse> => {
        const res = await apiClient.get(`/work-performances/lines/${workOrderLineId}/performance-status`);
        return res.data;
    },

    /**
     * 산출 입력 대기 목록 조회 (포장구역 PC 화면용, 최종공정만)
     * GET /work-performances/finish-ready
     * - 화면 최초 진입 시 한 번 불러오고, 이후 변경은 subscribeFinishReady 로 받는다
     */
    getFinishReadyList: async (): Promise<ApiResponseListFinishReadyLineResponse> => {
        const res = await apiClient.get('/work-performances/finish-ready');
        return res.data;
    },

    /**
     * 산출 입력 대기 목록 변경 구독 (SSE, 포장구역 PC 화면용)
     * GET /work-performances/finish-ready/stream
     * - 이벤트마다 ApiResponse<FinishReadyLineResponse[]> 형태의 전체 목록이 온다
     * - 반환값(해제 함수)을 컴포넌트 unmount 시 반드시 호출할 것
     *
     * 사용 예)
     *   useEffect(() => {
     *       const unsubscribe = WorkPerformanceApi.subscribeFinishReady({ onData: setList });
     *       return unsubscribe;
     *   }, []);
     */
    subscribeFinishReady: (handlers: FinishReadyStreamHandlers): (() => void) => {
        const { onData, onError, onOpen, eventName } = handlers;
        const es = new EventSource(buildStreamUrl('/work-performances/finish-ready/stream'), {
            withCredentials: true,
        });

        const handleMessage = (e: MessageEvent<string>) => {
            try {
                const parsed = JSON.parse(e.data) as ApiResponseListFinishReadyLineResponse | FinishReadyLineResponse[];
                // 응답 래퍼(ApiResponse)로 오든 배열 그대로 오든 처리
                const list = Array.isArray(parsed) ? parsed : (parsed?.data ?? []);
                onData(list);
            } catch (err) {
                console.error('[finish-ready/stream] 이벤트 파싱 실패', err, e.data);
            }
        };

        const type = eventName ?? 'message';
        es.addEventListener(type, handleMessage as EventListener);
        if (onOpen) es.onopen = () => onOpen();
        if (onError) es.onerror = (e) => onError(e);

        return () => {
            es.removeEventListener(type, handleMessage as EventListener);
            es.close();
        };
    },

    /**
     * 공정 시작 확정 (투입수량 등록)
     * POST /work-performances/performance/start
     */
    startPerformance: async (data: WorkOrderPerformanceStartRequest): Promise<ApiResponseVoid> => {
        const res = await apiClient.post('/work-performances/performance/start', data);
        return res.data;
    },

    /**
     * 공정 종료 확정
     * POST /work-performances/performance/finish
     * - 포장구역 PC 화면의 산출 입력도 이 API 로 확정한다 (FinishReadyLineResponse 의 workOrderLineId, operCode 사용)
     */
    finishPerformance: async (data: WorkOrderPerformanceFinishRequest): Promise<ApiResponseVoid> => {
        const res = await apiClient.post('/work-performances/performance/finish', data);
        return res.data;
    },
};
