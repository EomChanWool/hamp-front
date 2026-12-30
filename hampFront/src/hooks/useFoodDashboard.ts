import { useCallback, useEffect, useRef, useState } from "react";
// ⚠ 아래 3개 import 경로는 프로젝트의 실제 파일 위치에 맞게 확인해 주세요.
import { SalesOrderApi, type SalesOrderOverviewResponse } from "@/api/sales/SalesOrder";
import { ProductionStatusApi, type ProductionStatusResponse } from "@/api/seed/ProductionStatus";
import { HullReportApi, type HullReportResponse } from "@/api/seed/HullReport";
import type { HullSummary, OrderSummary, ProductionSummary, StageKey } from "@/pages/page/dashboard/mockData";

const POLL_MS = 60_000;

function toOrderSummary({ kpi, byStage }: SalesOrderOverviewResponse): OrderSummary {
  const stages: Record<StageKey, number> = {
    RECEIVING: 0,
    PRODUCING: 0,
    SHIPPING: 0,
    PENDING_DELIVERY: 0,
    COMPLETED: 0,
  };
  byStage.forEach(({ stage, count }) => {
    if (stage in stages) stages[stage as StageKey] = count;
  });

  return {
    total: kpi.totalCount,
    inProgress: kpi.openCount,
    completed: stages.COMPLETED,
    receivedThisMonth: kpi.receiptCompletedThisMonthCount,
    deliveredThisMonth: kpi.deliveredThisMonthCount,
    byStage: stages,
  };
}

function formatElapsed(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}시간 ${minutes}분째` : `${minutes}분째`;
}

function toProductionSummary({ baseDate, summary, inProgress }: ProductionStatusResponse): ProductionSummary {
  return {
    baseDate,
    inputKg: summary.inputQty,
    working: summary.inProgressCount,
    startingToday: summary.remainingCount,
    delayed: summary.delayedCount,
    workOrders: inProgress.map((work) => ({
      workOrderNo: work.workId,
      salesOrderNo: work.orderCode,
      customerName: work.bpNm,
      inputKg: work.inputQty,
      plannedKg: work.instructQtySum,
      elapsed: formatElapsed(work.elapsedMinutes),
    })),
  };
}

function toHullSummary(reports: HullReportResponse[]): HullSummary {
  // 가장 오래 기다린 신고를 대표로 보여준다.
  const [oldest, ...rest] = [...reports].sort(
    (a, b) => a.reportDate.localeCompare(b.reportDate) || a.reportId - b.reportId,
  );

  return {
    pendingCount: reports.length,
    // TODO: 껍질 현재고 - HullReportApi 에 없는 값. 재고 API 연결 후 주석 해제하고 조회 값을 넣기
    // stockG: stock.qty, // 재고 API 응답에 맞게 수정
    pendingNote: oldest
      ? `REPORT_ID ${oldest.reportId} · 신고일 ${oldest.reportDate.slice(0, 10)} · ${oldest.totalQty.toLocaleString()}KG 반납 승인 대기중` +
        (rest.length > 0 ? ` 외 ${rest.length}건` : "")
      : undefined,
  };
}

export interface FoodDashboard {
  orders: OrderSummary | null;
  production: ProductionSummary | null;
  hull: HullSummary | null;
  /** 직전 조회에서 실패한 항목 이름 */
  failed: string[];
  /** 마지막으로 전체 조회에 성공한 시각 */
  updatedAt: Date | null;
  loading: boolean;
  refetch: () => void;
}

/** enabled 인 동안 즉시 1회 조회 후 1분마다 다시 조회한다. */
export function useFoodDashboard(enabled: boolean): FoodDashboard {
  const [orders, setOrders] = useState<OrderSummary | null>(null);
  const [production, setProduction] = useState<ProductionSummary | null>(null);
  const [hull, setHull] = useState<HullSummary | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return; // 이전 요청이 끝나기 전에는 겹쳐 보내지 않음
    inFlight.current = true;
    setLoading(true);

    // 한 API 가 실패해도 나머지는 갱신하고, 실패한 항목은 이전 값을 유지한다.
    const errors: string[] = [];
    const run = async (name: string, task: () => Promise<void>) => {
      try {
        await task();
      } catch (error) {
        console.error(`[dashboard] ${name} 조회 실패`, error);
        errors.push(name);
      }
    };

    await Promise.all([
      run("수주현황", async () => {
        const res = await SalesOrderApi.getOverview();
        setOrders(toOrderSummary(res.data));
      }),
      run("생산현황", async () => {
        const res = await ProductionStatusApi.getStatus();
        setProduction(toProductionSummary(res.data));
      }),
      run("껍질 신고", async () => {
        const res = await HullReportApi.getList({ status: "PENDING" });
        setHull(toHullSummary(res.data));
      }),
    ]);

    setFailed(errors);
    if (errors.length === 0) setUpdatedAt(new Date());
    setLoading(false);
    inFlight.current = false;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, load]);

  const refetch = useCallback(() => void load(), [load]);

  return { orders, production, hull, failed, updatedAt, loading, refetch };
}
