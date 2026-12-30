import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import {
  ArchiveBoxArrowDownIcon,
  CheckIcon,
  ClockIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  TruckIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { Panel } from "@components/card/Panel";
import type { Belong } from "@/api/system/User";
import { useAuth } from "@/context/AuthContext";
import { CROP_MOCK, FOOD_MOCK, type DefectSummary, type DeliverySummary, type HullSummary, type OrderSummary, type ProductionSummary, type StageKey } from "./mockData";
import { useFoodDashboard } from "@/hooks/useFoodDashboard";
import styles from "./MainDashboardPage.module.css";

// ── 소속별 접근 규칙 ─────────────────────────────────────────────────────────
type Division = "food" | "crop";

const DIVISION_LABEL: Record<Division, string> = { food: "식품동", crop: "작물동" };

const ACCESS: Record<Belong, Division[]> = {
  식품: ["food"],
  작물: ["crop"],
  사무: ["food", "crop"],
};

/** 소속이 없거나 알 수 없는 값이면 아무것도 보여주지 않는다. */
function getAllowedDivisions(belong: string | null | undefined): Division[] {
  if (belong === "식품" || belong === "작물" || belong === "사무") {
    return ACCESS[belong];
  }
  return [];
}

// ── 화면 ─────────────────────────────────────────────────────────────────────
const STAGES: { key: StageKey; label: string; color: string }[] = [
  { key: "RECEIVING", label: "원료입고중", color: "#84b9f3" },
  { key: "PRODUCING", label: "생산중", color: "#519ced" },
  { key: "SHIPPING", label: "출고중", color: "#257de0" },
  { key: "PENDING_DELIVERY", label: "출고가능(납품대기)", color: "#1b64be" },
  { key: "COMPLETED", label: "납품완료", color: "#0f4a96" },
];

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function StatCard({ label, value, note, tone, Icon }: { label: string; value: number; note: string; tone: string; Icon: Icon }) {
  return (
    <div className={`${styles.stat} ${tone}`}>
      <div className={styles.statHead}>
        <span className={styles.statIcon} aria-hidden="true">
          <Icon />
        </span>
        <span className={styles.statLabel}>{label}</span>
      </div>
      <strong className={styles.statValue}>
        {value.toLocaleString()}
        <small>건</small>
      </strong>
      <em className={styles.statNote}>{note}</em>
    </div>
  );
}

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

/** 생산현황판과 같은 형식의 시계. status 는 날짜 뒤에 붙는 갱신 상태 */
function Clock({ live, status }: { live: boolean; status?: string }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <div className={styles.clock}>
      <strong>{two(now.getHours())}:{two(now.getMinutes())}</strong>
      <span className={styles.live}>
        {live && <i aria-hidden="true" />}
        {now.getFullYear()}-{two(now.getMonth() + 1)}-{two(now.getDate())} ({WEEK[now.getDay()]})
        {status ? ` · ${status}` : ""}
      </span>
    </div>
  );
}

interface DivisionData {
  orders: OrderSummary | null;
  production: ProductionSummary | null;
  delivery: DeliverySummary;
  defects: DefectSummary;
  hull?: HullSummary | null;
}

function DivisionDashboard({ division, data }: { division: Division; data: DivisionData }) {
  const { orders, production, delivery, defects, hull } = data;
  const isFood = division === "food";
  const onTimeRate = delivery.completed > 0 ? Math.round((delivery.onTime / delivery.completed) * 100) : null;
  // 식품동에서 납기 준수율·불량 현황만 아직 목업
  const mockBadge = isFood ? <span className={styles.mockBadge}>목업 데이터</span> : null;

  return (
    <div className={styles.content}>
      {orders ? (
        <>
          <div className={styles.statGrid}>
            <StatCard label="전체 수주" value={orders.total} note={`진행중 ${orders.inProgress} · 완료 ${orders.completed}`} tone={styles.toneBlue} Icon={DocumentTextIcon} />
            <StatCard label="이번달 입고완료" value={orders.receivedThisMonth} note="계약 원료수량을 채운 수주" tone={styles.toneGreen} Icon={CheckIcon} />
            <StatCard label="생산중" value={orders.byStage.PRODUCING} note="작업지시가 아직 완료되지 않음" tone={styles.toneAmber} Icon={ClockIcon} />
            <StatCard label="출고가능(납품대기)" value={orders.byStage.PENDING_DELIVERY} note="재고는 다 나갔고 납품만 남음" tone={styles.toneBlue} Icon={ArchiveBoxArrowDownIcon} />
            <StatCard label="이번달 납품완료" value={orders.deliveredThisMonth} note="납품 확정 기준" tone={styles.toneGreen} Icon={TruckIcon} />
          </div>

          <Panel title="프로세스 단계별 현황" className={styles.dashPanel}>
            <p className={styles.panelSub}>전체 수주 {orders.total}건의 현재 단계</p>
            <div className={styles.stageRows}>
              {STAGES.map((stage) => {
                const count = orders.byStage[stage.key];
                const pct = orders.total > 0 ? (count / orders.total) * 100 : 0;
                return (
                  <div key={stage.key} className={styles.stageRow}>
                    <span className={styles.stageName}>{stage.label}</span>
                    <span className={styles.stageTrack}>
                      <span className={styles.stageFill} style={{ width: `${pct}%`, background: stage.color }}>
                        {count > 0 ? `${count}건` : ""}
                      </span>
                    </span>
                    <span className={styles.stageCount}>
                      {count}
                      <small>/{orders.total}</small>
                    </span>
                  </div>
                );
              })}
            </div>
            <p className={styles.note}>
              작업지시 없음: 원료입고중 → 작업지시 미완료: 생산중 → 완료 후 가용재고 있음: 출고중, 없음: 출고가능 → 납품 확정: 납품완료
            </p>
          </Panel>
        </>
      ) : (
        <p className={styles.note}>수주 현황 데이터가 아직 없습니다.</p>
      )}

      <div className={isFood ? styles.splitRow : undefined}>
        <Panel title="생산현황 요약" className={styles.dashPanel}>
          {production ? (
            <>
              <p className={styles.panelSub}>기준일 {production.baseDate}</p>
              <div className={styles.miniGrid}>
                <div className={styles.mini}>
                  <small>{isFood ? "진행중 누적 투입량" : "오늘 생산량"}</small>
                  <b>{((isFood ? production.inputKg : production.outputKg) ?? 0).toLocaleString()}kg</b>
                </div>
                <div className={styles.mini}><small>작업 중</small><b>{production.working}건</b></div>
                <div className={styles.mini}><small>오늘 시작 예정</small><b>{production.startingToday}건</b></div>
                <div className={styles.mini}>
                  <small>시작 지연</small>
                  <b className={production.delayed > 0 ? styles.textDanger : undefined}>{production.delayed}건</b>
                </div>
              </div>
              {production.workOrders.length === 0 ? (
                <p className={styles.note}>진행중인 작업지시가 없습니다.</p>
              ) : (
                <ul className={styles.workList}>
                  {production.workOrders.map((wo) => (
                    <li key={wo.workOrderNo} className={styles.workItem}>
                      <span>
                        <b>{wo.workOrderNo}</b> · {wo.salesOrderNo} {wo.customerName} · 투입 {wo.inputKg?.toLocaleString() ?? "-"}/
                        {wo.plannedKg?.toLocaleString() ?? "-"}kg
                      </span>
                      <span className={styles.elapsed}>{wo.elapsed}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className={styles.note}>생산현황 데이터가 아직 없습니다.</p>
          )}
        </Panel>

        {isFood && (
          <Panel title="껍질 신고반납 현황" className={styles.dashPanel}>
            {hull ? (
              <>
                <p className={styles.panelSub}>지금 시점 기준</p>
                <div className={`${styles.flag} ${styles.flagWarn}`}>
                  <span className={styles.flagIcon} aria-hidden="true">
                    <ExclamationTriangleIcon />
                  </span>
                  <div className={styles.flagBody}>
                    <b>{hull.pendingCount > 0 ? `승인 대기 신고 ${hull.pendingCount}건` : "승인 대기 신고 없음"}</b>
                    {hull.pendingNote && <span>{hull.pendingNote}</span>}
                  </div>
                  {/* TODO: 껍질 현재고 - 재고 API 연결 후 주석 해제
                  <div className={styles.flagFigure}>
                    <span>껍질 현재고</span>
                    <strong>{hull.stockG.toLocaleString()}G</strong>
                  </div>
                  */}
                </div>
                <p className={styles.note}>승인되면 신고 총수량만큼 껍질 재고가 차감됩니다. 승인 전까지는 재고가 유지됩니다.</p>
              </>
            ) : (
              <p className={styles.note}>껍질 신고 데이터가 아직 없습니다.</p>
            )}
          </Panel>
        )}
      </div>

      <div className={styles.splitRow}>
        <Panel title="납기 준수율" className={styles.dashPanel}>
          <p className={styles.panelSub}>완료 수주의 납품일이 납기일 이내였는지 {mockBadge}</p>
          <div className={`${styles.flag} ${styles.flagGood}`}>
            <span className={styles.flagIcon} aria-hidden="true">
              <CheckIcon />
            </span>
            <div className={styles.flagBody}>
              <b>정시(조기 포함) 납품 {delivery.onTime}건 / 완료 {delivery.completed}건</b>
              {delivery.latestNote && <span>{delivery.latestNote}</span>}
            </div>
            <div className={styles.flagFigure}>
              <span>준수율</span>
              <strong>{onTimeRate === null ? "-" : `${onTimeRate}%`}</strong>
            </div>
          </div>
          {delivery.completed > 0 && delivery.completed < 5 && (
            <p className={styles.note}>완료 건수가 적어 추이 판단보다는 건별 확인용입니다.</p>
          )}
        </Panel>

        <Panel title="불량/폐기 현황" className={styles.dashPanel}>
          <p className={styles.panelSub}>공정종료 확정 시 기록되는 불량 내역 {mockBadge}</p>
          <div className={styles.flag}>
            <span className={styles.flagIcon} aria-hidden="true">
              <XCircleIcon />
            </span>
            <div className={styles.flagBody}>
              <b>{defects.total === 0 ? "기록된 불량 없음" : "누적 불량"}</b>
              {defects.items.length > 0 && (
                <span>{defects.items.map((d) => `${d.type} ${d.count}건`).join(" · ")}</span>
              )}
            </div>
            <div className={styles.flagFigure}>
              <span>누적 불량</span>
              <strong>{defects.total}건</strong>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function MainDashboardPage() {
  const belong = useAuth().user?.belong;
  const allowed = getAllowedDivisions(belong);
  const [selected, setSelected] = useState<Division>("food");
  const pageRef = useRef<HTMLDivElement>(null);

  // 선택값이 권한 밖이면 허용된 첫 번째 화면을 사용
  const division: Division | undefined = allowed.includes(selected) ? selected : allowed[0];
  // 식품동 화면일 때만 1분 폴링
  const food = useFoodDashboard(division === "food");

  if (!division) {
    return (
      <div className={styles.page}>
        <div className={styles.message}>대시보드를 볼 수 있는 소속 정보가 없습니다. 관리자에게 문의하세요.</div>
      </div>
    );
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void pageRef.current?.requestFullscreen();
  };

  // 시계 아래 줄에 표시할 갱신 상태 (작물동은 목업이라 표시하지 않음)
  const updateStatus =
    division !== "food"
      ? undefined
      : food.updatedAt
        ? `마지막 갱신 ${food.updatedAt.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`
        : food.loading
          ? "불러오는 중"
          : undefined;

  const data: DivisionData =
    division === "food"
      ? { orders: food.orders, production: food.production, hull: food.hull, ...FOOD_MOCK }
      : CROP_MOCK;

  return (
    <div className={`screenStack ${styles.page}`} ref={pageRef}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{DIVISION_LABEL[division]} 통합 대시보드</h1>
          <p className={styles.subtitle}>
            조회 전용 · 수주~생산~납기~품질 전체 프로세스 요약{" "}
            {division === "crop" && <span className={styles.mockBadge}>목업 데이터</span>}
          </p>
        </div>
        <div className={styles.headerRight}>
          <div className={styles.controls}>
            {allowed.length > 1 && (
              <div className="toggleGroup" role="group" aria-label="대시보드 선택">
                {allowed.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={d === division}
                    className={`toggleButton${d === division ? " isActive" : ""}`}
                    onClick={() => setSelected(d)}
                  >
                    {DIVISION_LABEL[d]}
                  </button>
                ))}
              </div>
            )}

            <button type="button" className="ghostButton" onClick={division === "food" ? food.refetch : () => window.location.reload()}>새로고침</button>
            <button type="button" className="ghostButton" onClick={toggleFullscreen}>전체화면</button>
          </div>
          <Clock live={division === "food"} status={updateStatus} />
        </div>
      </header>

      {division === "food" && food.failed.length > 0 && (
        <p className={styles.errorText} role="alert">
          {food.failed.join(", ")} 조회에 실패했습니다. 이전에 받은 값이 있으면 그대로 표시하며, 1분 뒤 다시 시도합니다.
        </p>
      )}

      {/* key: 탭을 바꾸면 이전 화면 데이터가 남지 않도록 새로 마운트 */}
      <DivisionDashboard key={division} division={division} data={data} />
    </div>
  );
}
