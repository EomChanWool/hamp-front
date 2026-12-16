import { useEffect } from "react";
import { Badge } from "@/components/common/Badge";
import type { StatusTone } from "@/types";
import type {
  SalesOrderStage,
  SalesOrderOverviewLineResponse,
} from "@/api/sales/SalesOrder";

// ── 모달 내부 전용 상수 / 헬퍼 (export 하지 않음) ─────────────────────────────

const STAGE_META: { key: SalesOrderStage; label: string; tone: StatusTone }[] = [
  { key: "RECEIVING", label: "원료입고중", tone: "muted" },
  { key: "PRODUCING", label: "생산중", tone: "info" },
  { key: "SHIPPING", label: "출고중", tone: "warn" },
  { key: "PENDING_DELIVERY", label: "출고가능(납품대기)", tone: "danger" },
  { key: "COMPLETED", label: "납품완료", tone: "good" },
  { key: "CLOSED", label: "수주종료", tone: "muted" },
];

const WORK_ORDER_STATUS_LABEL: Record<string, string> = {
  WAIT: "대기",
  PROGRESS: "진행중",
  DONE: "완료",
  DELAY: "지연",
};

const SHIPMENT_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  WAIT: { label: "대기", tone: "muted" },
  PROGRESS: { label: "진행중", tone: "info" },
  CONFIRMED: { label: "확정", tone: "warn" },
  DONE: { label: "완료", tone: "good" },
};

const DELIVERY_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  CONFIRMED: { label: "확정", tone: "good" },
};

const fmt = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 });

function getRowStageBadge(o: SalesOrderOverviewLineResponse): { label: string; tone: StatusTone } {
  const stage =
    o.stage === "COMPLETED" && !o.deliCode && o.orderStatus === "COMPLETED"
      ? "CLOSED"
      : o.stage;
  const meta = STAGE_META.find((s) => s.key === stage);
  return {
    label: (stage === o.stage ? o.stageLabel : null) || meta?.label || stage || "-",
    tone: meta?.tone ?? "muted",
  };
}

function ModalQtyBar({
  done,
  plan,
  unit,
}: {
  done: number | null | undefined;
  plan: number | null | undefined;
  unit?: string | null;
}) {
  const planValue = plan ?? 0;
  const doneValue = done ?? 0;
  const pct = planValue <= 0 ? 0 : Math.min(100, Math.round((doneValue / planValue) * 100));

  return (
    <div className="sos-bar">
      <div
        className="sos-bar__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div
          className={`sos-bar__fill${pct >= 100 ? " isFull" : ""}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="sos-bar__text">
        {fmt(doneValue)}/{fmt(planValue)}
        {unit ? <span className="sos-bar__unit">{unit}</span> : null}
      </span>
    </div>
  );
}

// ── 모달 컴포넌트 ─────────────────────────────────────────────────────────────

interface SalesOrderDetailModalProps {
  order: SalesOrderOverviewLineResponse | null;
  onClose: () => void;
}

export function SalesOrderDetailModal({ order, onClose }: SalesOrderDetailModalProps) {
  useEffect(() => {
    if (!order) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [order, onClose]);

  if (!order) return null;

  const stageBadge = getRowStageBadge(order);
  const deliMeta = order.deliStatus ? DELIVERY_STATUS_META[order.deliStatus] : undefined;

  return (
    <div
      className="sos-modal__overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sos-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sos-modal-title"
      >
        <div className="sos-modal__head">
          <div>
            <h2 id="sos-modal-title" className="sos-modal__title">
              {order.orderCode}
            </h2>
            <div className="sos-modal__sub">
              <span>{order.bpNm || "-"}</span>
              <span>·</span>
              <span>
                계약 {fmt(order.orderQty)}
                {order.unit ?? ""}
              </span>
              <span>·</span>
              <span>납기 {order.dueDate || "-"}</span>
              <Badge tone={stageBadge.tone}>{stageBadge.label}</Badge>
            </div>
          </div>
          <button
            type="button"
            className="sos-modal__close"
            onClick={onClose}
            aria-label="닫기"
          >
            &times;
          </button>
        </div>

        <div className="sos-modal__body">
          {/* 원료입고 */}
          <section className="sos-modal__section">
            <h4>원료입고</h4>
            <div className="sos-modal__receipt">
              <ModalQtyBar done={order.receivedQty} plan={order.orderQty} unit={order.unit} />
              <span className="sos-modal__receiptCount">입고 {fmt(order.receiptCount)}건</span>
            </div>
          </section>

          {/* 생산 */}
          <section className="sos-modal__section">
            <h4>
              생산 (작업지시{" "}
              {order.workOrderStatus
                ? WORK_ORDER_STATUS_LABEL[order.workOrderStatus] ?? order.workOrderStatus
                : "없음"}
              )
            </h4>
            {(order.productionLines?.length ?? 0) === 0 ? (
              <div className="sos-modal__empty">작업지시가 아직 등록되지 않았습니다.</div>
            ) : (
              <table className="sos-modal__table sos-modal__table--prod">
                <thead>
                  <tr>
                    <th>산출품목</th>
                    <th className="sos-num">예정</th>
                    <th className="sos-num">실제</th>
                    <th className="sos-num">진행률</th>
                  </tr>
                </thead>
                <tbody>
                  {order.productionLines.map((l) => {
                    const pct = l.planQty
                      ? Math.round((l.producedQty / l.planQty) * 100)
                      : null;
                    return (
                      <tr key={l.itemCode}>
                        <td>{l.itemNm || l.itemCode}</td>
                        <td className="sos-num">
                          {l.planQty != null ? (
                            fmt(l.planQty)
                          ) : (
                            <span className="sos-muted">수율 미확정</span>
                          )}
                        </td>
                        <td className="sos-num">{fmt(l.producedQty)}</td>
                        <td className="sos-num">
                          {pct === null ? <span className="sos-muted">-</span> : `${pct}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {/* 출고 · 납품 */}
          <section className="sos-modal__section">
            <h4>출고 · 납품</h4>
            {(order.shipmentOrders?.length ?? 0) === 0 && !order.deliCode ? (
              <div className="sos-modal__empty">등록된 출고지시서가 없습니다.</div>
            ) : (
              <table className="sos-modal__table sos-modal__table--ship">
                <thead>
                  <tr>
                    <th>구분</th>
                    <th>문서번호</th>
                    <th>출고예정일</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {(order.shipmentOrders ?? []).map((s) => {
                    const meta = SHIPMENT_STATUS_META[s.status];
                    return (
                      <tr key={s.shipId}>
                        <td>출고</td>
                        <td className="sos-code">{s.shipId}</td>
                        <td>{s.shipDate || "-"}</td>
                        <td>
                          <Badge tone={meta?.tone ?? "muted"}>{meta?.label ?? s.status}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                  {order.deliCode && (
                    <tr>
                      <td>납품</td>
                      <td className="sos-code">{order.deliCode}</td>
                      <td>
                        <span className="sos-muted">-</span>
                      </td>
                      <td>
                        {order.deliStatus ? (
                          <Badge tone={deliMeta?.tone ?? "good"}>
                            {deliMeta?.label ?? order.deliStatus}
                          </Badge>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}