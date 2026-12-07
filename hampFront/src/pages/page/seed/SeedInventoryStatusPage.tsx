import { useState, useEffect, useMemo, type ReactNode } from "react";
import {
  CubeIcon,
  ArchiveBoxIcon,
  Squares2X2Icon,
  ArrowUpIcon,
  ArrowDownIcon,
} from "@heroicons/react/24/solid";
import { Panel } from "@components/card/Panel";
import { formatDateTime } from "@/utils/common";
import {
  ItemStockApi,
  type ItemStockResponse,
  type ItemStockTrendResponse,
  type ItemStockSummaryResponse,
} from "@/api/seed/ItemStock";
// 리스트/차트/KPI 스타일은 Seed.css + 인피 재고현황 CSS(InpiStock.css)를 같이 사용
import "@pages/page/seed/Seed.css";
import "@pages/page/inpi/InpiStock.css";
import "@/App.css";

type SeedCategory = "원료" | "완제품";
type TrendTab = "월별" | "분기별" | "연도별";
type KpiTone = "total" | "raw" | "finished";

interface SeedInventoryStatusRow {
  itemCode: string;
  itemName: string;
  category: SeedCategory;
  currentStock: number;
  unit: string;
  updateTime: string;
}

interface ItemGroup {
  label: SeedCategory;
  items: SeedInventoryStatusRow[];
}

// 백엔드 category 코드 → 카테고리 문자열 (1 = 반제품은 화면에서 사용하지 않음)
const CATEGORY_CODE_MAP: Record<number, SeedCategory | undefined> = {
  0: "원료",
  2: "완제품",
};

const CATEGORY_ORDER: SeedCategory[] = ["원료", "완제품"];
const TREND_TABS: TrendTab[] = ["월별", "분기별", "연도별"];

// 구분 → CSS modifier 클래스 (Seed.css 의 raw / finished 색)
const CATEGORY_CLASS_MAP: Record<SeedCategory, "raw" | "finished"> = {
  원료: "raw",
  완제품: "finished",
};

const CATEGORY_ICON_MAP: Record<SeedCategory, typeof CubeIcon> = {
  원료: CubeIcon,
  완제품: ArchiveBoxIcon,
};

const TREND_PERIOD_MAP: Record<TrendTab, "month" | "quarter" | "year"> = {
  월별: "month",
  분기별: "quarter",
  연도별: "year",
};

const formatQty = (n: number | null | undefined) => (n ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 });

/* =========================================================================
   Y축 스케일 계산
   ========================================================================= */
const Y_AXIS_TARGET_TICKS = 5;
const Y_AXIS_PADDING_RATIO = 1.1;

interface YAxisScale {
  max: number;
  step: number;
  tickCount: number;
}

const cleanFloat = (n: number) => Number(n.toPrecision(12));

function calcYAxisScale(rawMax: number): YAxisScale {
  if (!Number.isFinite(rawMax) || rawMax <= 0) {
    return { max: Y_AXIS_TARGET_TICKS, step: 1, tickCount: Y_AXIS_TARGET_TICKS };
  }

  const padded = rawMax * Y_AXIS_PADDING_RATIO;
  const roughStep = padded / Y_AXIS_TARGET_TICKS;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const residual = roughStep / magnitude;
  const niceResidual = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  const step = cleanFloat(niceResidual * magnitude);
  const tickCount = Math.max(Math.ceil(padded / step - 1e-9), 1);

  return { max: cleanFloat(step * tickCount), step, tickCount };
}

function formatYAxisLabel(value: number, step: number) {
  const decimals = step >= 1 ? 0 : Math.min(Math.ceil(-Math.log10(step)), 4);
  return value.toLocaleString(undefined, { maximumFractionDigits: decimals });
}

// 백엔드 periodStart → 축 라벨 ("2026-01-01", "2026-01", "2026-Q1" 형태 모두 대응)
function formatPeriodLabel(periodStart: string, tab: TrendTab) {
  if (tab === "월별") return periodStart.substring(0, 7);
  if (tab === "연도별") return periodStart.substring(0, 4);

  const [year, monthOrQ] = periodStart.split(/[-Q]/);
  if (year && monthOrQ) {
    const m = parseInt(monthOrQ, 10);
    const q = m <= 3 ? 1 : m <= 6 ? 2 : m <= 9 ? 3 : 4;
    return `${year.slice(-2)} Q${q}`;
  }
  return periodStart.replace(/^20/, "");
}

/* =========================================================================
   요약 카드 (클릭 기능 없음)
   ========================================================================= */
interface StockKpiCardProps {
  tone: KpiTone;
  icon: typeof CubeIcon;
  label: string;
  value: string;
  meta: ReactNode;
}

function StockKpiCard({ tone, icon: Icon, label, value, meta }: StockKpiCardProps) {
  return (
    <article className="inpiKpiCard">
      <div className="inpiKpiCard__head">
        <div className={`inpiKpiCard__icon ${tone}`} aria-hidden="true">
          <Icon width={16} height={16} />
        </div>
        <div className="inpiKpiCard__label">{label}</div>
      </div>

      <div className="inpiKpiCard__value">
        <span>{value}</span>
        <small>kg</small>
      </div>

      <div className="inpiKpiCard__meta">{meta}</div>
    </article>
  );
}

/* =========================================================================
   씨드 재고 현황 페이지
   ========================================================================= */
export function SeedInventoryStatusPage() {
  const [selectedCode, setSelectedCode] = useState("");
  const [trendTab, setTrendTab] = useState<TrendTab>("월별");

  const [items, setItems] = useState<SeedInventoryStatusRow[]>([]);
  const [summaryData, setSummaryData] = useState<ItemStockSummaryResponse | null>(null);
  const [trendData, setTrendData] = useState<ItemStockTrendResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [trendLoading, setTrendLoading] = useState(false);

  // 차트 툴팁: 마우스가 올라간 막대 index
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);

  // 1. 품목 목록(원료+완제품 전체)과 요약을 한 번에 조회
  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      setLoading(true);
      try {
        const [listRes, summaryRes] = await Promise.all([
          ItemStockApi.getList({ productType: 0 }),
          ItemStockApi.getSummary({ productType: 0 }),
        ]);
        if (cancelled) return;

        const mapped: SeedInventoryStatusRow[] = (listRes?.data ?? [])
          // 반제품(category 1)은 제외
          .filter((item: ItemStockResponse) => CATEGORY_CODE_MAP[item.category] !== undefined)
          .map((item: ItemStockResponse) => ({
            itemCode: item.itemCode,
            itemName: item.itemNm,
            category: CATEGORY_CODE_MAP[item.category] as SeedCategory,
            currentStock: item.currentQty ?? 0,
            unit: item.unit,
            updateTime: item.lastUpdatedAt ? formatDateTime(item.lastUpdatedAt) : "-",
          }))
          // 구분 순서(원료 → 완제품) 안에서 재고 많은 순
          .sort(
            (a, b) =>
              CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
              b.currentStock - a.currentStock,
          );

        setItems(mapped);
        setSummaryData(summaryRes?.data ?? null);
      } catch (error) {
        if (!cancelled) console.error("재고 데이터 조회 실패:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setHoveredBar(null);
  }, [selectedCode, trendTab]);

  // 선택한 품목이 없으면 첫 품목으로
  const selectedItem = useMemo(
    () => items.find((item) => item.itemCode === selectedCode) ?? items[0] ?? null,
    [items, selectedCode],
  );

  const itemGroups = useMemo<ItemGroup[]>(
    () =>
      CATEGORY_ORDER.map((label) => ({
        label,
        items: items.filter((item) => item.category === label),
      })).filter((group) => group.items.length > 0),
    [items],
  );

  // 2. 선택 품목 / 기간 단위가 바뀌면 추이 조회
  const selectedItemCode = selectedItem?.itemCode;
  useEffect(() => {
    if (!selectedItemCode) {
      setTrendData(null);
      return;
    }

    let cancelled = false;

    const fetchTrend = async () => {
      setTrendLoading(true);
      try {
        const res = await ItemStockApi.getTrend(selectedItemCode, {
          period: TREND_PERIOD_MAP[trendTab],
          productType: 0,
        });
        if (!cancelled) setTrendData(res?.data ?? null);
      } catch (error) {
        if (!cancelled) {
          console.error("재고 추이 데이터 조회 실패:", error);
          setTrendData(null);
        }
      } finally {
        if (!cancelled) setTrendLoading(false);
      }
    };

    fetchTrend();
    return () => {
      cancelled = true;
    };
  }, [selectedItemCode, trendTab]);

  const currentTrendData = useMemo(
    () =>
      (trendData?.points ?? []).map((p) => ({
        label: formatPeriodLabel(p.periodStart, trendTab),
        value: p.qty ?? 0,
      })),
    [trendData, trendTab],
  );

  const yAxisScale = useMemo(
    () => calcYAxisScale(currentTrendData.reduce((max, d) => Math.max(max, d.value), 0)),
    [currentTrendData],
  );
  const trendMax = yAxisScale.max;

  const yAxisLabels = useMemo(() => {
    const { max, step, tickCount } = yAxisScale;
    return Array.from({ length: tickCount + 1 }, (_, i) => formatYAxisLabel(cleanFloat(max - step * i), step));
  }, [yAxisScale]);

  const gridlineValues = useMemo(() => {
    const { step, tickCount } = yAxisScale;
    return Array.from({ length: tickCount }, (_, i) => cleanFloat(step * (i + 1)));
  }, [yAxisScale]);

  // ── 요약 카드 ──────────────────────────────────────────────────────────
  const categoryCount = (category: SeedCategory) => items.filter((item) => item.category === category).length;

  // 전체 재고 = 원료 + 완제품 (반제품 제외)
  const totalQty = (summaryData?.categories ?? [])
    .filter((c) => CATEGORY_CODE_MAP[c.category] !== undefined)
    .reduce((sum, c) => sum + (c.currentQty ?? 0), 0);

  const getCategorySummary = (catCode: number) => {
    const found = summaryData?.categories?.find((c) => c.category === catCode);
    return {
      currentQty: formatQty(found?.currentQty),
      todayIncrease: `+${formatQty(found?.todayIncreaseQty)} kg`,
      todayDecrease: `−${formatQty(found?.todayDecreaseQty)} kg`,
    };
  };

  const renderCategoryCard = (category: SeedCategory, catCode: number) => {
    const summary = getCategorySummary(catCode);

    return (
      <StockKpiCard
        tone={CATEGORY_CLASS_MAP[category]}
        icon={CATEGORY_ICON_MAP[category]}
        label={`${category} 재고`}
        value={summary.currentQty}
        meta={
          <>
            <span className="inpiKpiCard__delta in">
              <ArrowUpIcon width={12} height={12} aria-hidden="true" />
              금일 입고 <b>{summary.todayIncrease}</b>
            </span>
            <span className="inpiKpiCard__delta out">
              <ArrowDownIcon width={12} height={12} aria-hidden="true" />
              금일 출고 <b>{summary.todayDecrease}</b>
            </span>
          </>
        }
      />
    );
  };

  const unitLabel = selectedItem?.unit || "kg";
  const selectedClass = selectedItem ? CATEGORY_CLASS_MAP[selectedItem.category] : "";

  return (
    <section className={`screenStack${loading ? " screenStack--loading" : ""}`}>
      {/* 요약 카드 — 정보 표시 전용 */}
      <section className="inpiKpiGrid" aria-label="재고 요약">
        <StockKpiCard
          tone="total"
          icon={Squares2X2Icon}
          label="전체 재고 (원료 + 완제품)"
          value={formatQty(totalQty)}
          meta={
            <>
              <span>품목 {items.length}개</span>
              <span>
                원료 {categoryCount("원료")} · 완제품 {categoryCount("완제품")}
              </span>
            </>
          }
        />
        {renderCategoryCard("원료", 0)}
        {renderCategoryCard("완제품", 2)}
      </section>

      {/* 좌: 품목 리스트 / 우: 선택 품목 추이 */}
      <div className="inpiSplit">
        <div className="inpiSplit__pane">
          <Panel
            title={
              <div className="inpiTitleRow">
                <span>품목별 현재 재고</span>
              </div>
            }
          >
            <div className="seedStatusPanel inpiList">
              <div className="seedCaption">총 {items.length}개 품목 · 선택하면 추이가 바뀝니다</div>

              {items.length > 0 ? (
                <div className="seedItemGroups">
                  {itemGroups.map((group) => {
                    const cls = CATEGORY_CLASS_MAP[group.label];
                    const Icon = CATEGORY_ICON_MAP[group.label];

                    return (
                      <section key={group.label} className="seedItemGroup" aria-label={`${group.label} 품목`}>
                        <header className="seedItemGroup__head">
                          <span className={`seedItemGroup__dot ${cls}`} aria-hidden="true" />
                          <h3 className="seedItemGroup__title">{group.label}</h3>
                          <span className="seedItemGroup__count">{group.items.length}</span>
                        </header>

                        <div className="seedItemList">
                          {group.items.map((item) => {
                            const isSelected = selectedItem?.itemCode === item.itemCode;
                            const isEmpty = item.currentStock === 0;

                            return (
                              <div
                                key={item.itemCode}
                                role="button"
                                tabIndex={0}
                                aria-pressed={isSelected}
                                className={`seedItemRow${isSelected ? " selected" : ""}${isEmpty ? " is-empty" : ""}`}
                                onClick={() => setSelectedCode(item.itemCode)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setSelectedCode(item.itemCode);
                                  }
                                }}
                              >
                                <div className="seedItemRow__top">
                                  <div className="seedItemRow__identity">
                                    <div className={`seedItemRow__avatar ${cls}`}>
                                      <Icon width={14} height={14} />
                                    </div>
                                    <div className="seedItemRow__text">
                                      <div className="seedItemRow__name">{item.itemName}</div>
                                      <div className="seedItemRow__code">{item.itemCode}</div>
                                    </div>
                                  </div>
                                </div>

                                <div className="seedItemRow__bottom">
                                  <span className="seedItemRow__stock">
                                    <span className="seedItemRow__stockValue">{formatQty(item.currentStock)}</span>
                                    {item.unit && <span className="seedItemRow__stockUnit">{item.unit}</span>}
                                  </span>
                                  <span className="seedItemRow__time">{item.updateTime}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <div className="fstk-emptyBox">{loading ? "불러오는 중입니다." : "등록된 품목이 없습니다."}</div>
              )}
            </div>
          </Panel>
        </div>

        <div className="inpiSplit__pane inpiSplit__pane--detail">
          <Panel
            title={
              <div className="inpiTitleRow">
                <span>품목별 재고 추이</span>
              </div>
            }
          >
            <div className={`inpiDetail ${selectedClass}`}>
              <div className="inpiDetail__head">
                <div className="inpiDetail__summary">
                  <div className="inpiDetail__name">{selectedItem?.itemName ?? "품목 없음"}</div>
                  <div className="inpiDetail__code">{selectedItem?.itemCode}</div>
                </div>
                <div className="inpiDetail__stock">
                  <span className="inpiDetail__stockValue">{formatQty(selectedItem?.currentStock)}</span>
                  <span className="inpiDetail__stockUnit">{unitLabel}</span>
                </div>
              </div>

              <div className="inpiDetail__toolbar">
                <div className="seedCaption">각 구간 마지막 시점의 재고량 ({unitLabel})</div>
                <div className="toggleGroup">
                  {TREND_TABS.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`toggleButton${trendTab === tab ? " isActive" : ""}`}
                      aria-pressed={trendTab === tab}
                      onClick={() => setTrendTab(tab)}
                      disabled={loading}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`seedChartWrapper${trendLoading ? " fstk-chart--loading" : ""}`}
                role="img"
                aria-label={
                  selectedItem
                    ? `${selectedItem.itemName} 재고 추이: ` +
                      currentTrendData.map((d) => `${d.label} ${formatQty(d.value)}${unitLabel}`).join(", ")
                    : "재고 추이 없음"
                }
              >
                <div className="seedChartYAxis" aria-hidden="true">
                  {yAxisLabels.map((lbl, i) => (
                    <span key={`${lbl}-${i}`}>{lbl}</span>
                  ))}
                </div>

                <div className="seedChartArea" aria-hidden="true">
                  {gridlineValues.map((val, i) => (
                    <div
                      key={`${val}-${i}`}
                      className="seedChartGridline"
                      style={{ bottom: `${(val / trendMax) * 100}%` }}
                    />
                  ))}

                  {currentTrendData.length > 0 ? (
                    currentTrendData.map((data, index) => {
                      const heightPercent = Math.min((data.value / trendMax) * 100, 100);
                      const isHovered = hoveredBar === index;

                      return (
                        <div
                          key={`${data.label}-${index}`}
                          className="seedChartBarCol"
                          onMouseEnter={() => setHoveredBar(index)}
                          onMouseLeave={() => setHoveredBar(null)}
                        >
                          {isHovered && (
                            <div className="seedChartTooltip" style={{ bottom: `calc(${heightPercent}% + 12px)` }}>
                              <div className="seedChartTooltip__title">{data.label}</div>
                              <div className="seedChartTooltip__content">
                                <span className="seedChartTooltip__colorBox" />
                                <span className="seedChartTooltip__value">{formatQty(data.value)}</span>
                                <span className="seedChartTooltip__unit">{unitLabel}</span>
                              </div>
                            </div>
                          )}

                          <div className="seedChartBar" style={{ height: `${heightPercent}%` }} />
                          <span className="seedChartBarLabel">{data.label}</span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="seedChartEmpty">
                      {trendLoading ? "불러오는 중입니다." : "표시할 추이 데이터가 없습니다."}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </section>
  );
}