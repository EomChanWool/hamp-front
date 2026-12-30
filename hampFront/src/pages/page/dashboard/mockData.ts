// 화면 데이터 타입과 목업 값.
// 식품동의 수주·생산현황·껍질신고는 useFoodDashboard 에서 API 로 조회합니다.

export type StageKey = "RECEIVING" | "PRODUCING" | "SHIPPING" | "PENDING_DELIVERY" | "COMPLETED";

export interface OrderSummary {
  total: number;
  inProgress: number;
  completed: number;
  /** 이번달에 계약 원료수량을 채운 수주 건수 */
  receivedThisMonth: number;
  deliveredThisMonth: number;
  byStage: Record<StageKey, number>;
}

export interface WorkOrder {
  workOrderNo: string;
  salesOrderNo: string;
  customerName: string;
  inputKg: number | null;
  plannedKg: number | null;
  elapsed: string;
}

export interface ProductionSummary {
  baseDate: string;
  /** 식품: 진행중 누적 투입량 */
  inputKg?: number;
  /** 작물: 오늘 생산량 (섬유 작업현황의 outputQty) */
  outputKg?: number;
  working: number;
  startingToday: number;
  delayed: number;
  workOrders: WorkOrder[];
}

export interface DeliverySummary {
  onTime: number;
  completed: number;
  latestNote?: string;
}

export interface DefectSummary {
  total: number;
  items: { type: string; count: number }[];
}

export interface HullSummary {
  pendingCount: number;
  // TODO: 껍질 현재고 - 재고 API 연결 후 주석 해제
  // stockG: number;
  pendingNote?: string;
}

export interface DashboardData {
  orders: OrderSummary;
  production: ProductionSummary;
  delivery: DeliverySummary;
  defects: DefectSummary;
  /** 껍질 신고반납: 식품동만 사용 */
  hull?: HullSummary;
}

// 식품: 아직 API 를 연결하지 않은 항목만 남김
export const FOOD_MOCK: Pick<DashboardData, "delivery" | "defects"> = {
  delivery: {
    onTime: 1,
    completed: 1,
    latestNote: "SO-0010 · 납기 2026-12-24, 실제납품 2026-12-15 (9일 조기, DEL-20261215-01)",
  },
  defects: { total: 0, items: [] },
};

// 작물: 실제 데이터가 아닌 화면 확인용 예시 값
export const CROP_MOCK: DashboardData = {
  orders: {
    total: 8,
    inProgress: 6,
    completed: 2,
    receivedThisMonth: 7,
    deliveredThisMonth: 2,
    byStage: { RECEIVING: 1, PRODUCING: 3, SHIPPING: 1, PENDING_DELIVERY: 1, COMPLETED: 2 },
  },
  production: {
    baseDate: "2026-12-29",
    outputKg: 1240,
    working: 2,
    startingToday: 1,
    delayed: 0,
    workOrders: [
      { workOrderNo: "예시-WO-01", salesOrderNo: "예시-SO-01", customerName: "예시거래처 A", inputKg: 600, plannedKg: 900, elapsed: "3시간 10분째" },
      { workOrderNo: "예시-WO-02", salesOrderNo: "예시-SO-02", customerName: "예시거래처 B", inputKg: 900, plannedKg: 900, elapsed: "1시간 25분째" },
    ],
  },
  delivery: { onTime: 2, completed: 2 },
  defects: {
    total: 5,
    items: [
      { type: "이물혼입", count: 2 },
      { type: "성형불량", count: 3 },
    ],
  },
};
