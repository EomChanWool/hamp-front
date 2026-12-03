import { useState, useEffect, useMemo, useRef, useId, type KeyboardEvent } from "react";
import {
  CubeIcon,
  ArchiveBoxIcon,
  Squares2X2Icon,
  ArrowUpIcon,
  ArrowDownIcon,
  ChevronDownIcon,
  CheckIcon,
} from "@heroicons/react/24/solid";
import { KpiGrid, type KpiItem } from "@components/kpi/KpiGrid";
import { Panel } from "@components/card/Panel";
import { formatDateTime } from "@/utils/common";
import {
  FiberStockApi,
  type FiberStockResponse,
  type FiberStockTrendResponse,
  type FiberStockSummaryResponse,
  type FiberStockTrendPeriod,
} from "@/api/inpi/FiberStock";
// 카드/드롭다운/차트 스타일은 씨드 재고현황과 같은 클래스를 재사용
import "@pages/page/seed/Seed.css";
import "@pages/page/inpi/InpiStock.css";
import "@/App.css";

type FiberCategory = "원물" | "생산품";
type CategoryTab = "전체" | FiberCategory;
type TrendTab = "월별" | "분기별" | "연도별";

interface FiberStockRow {
  itemCode: string;
  itemName: string;
  category: FiberCategory;
  currentStock: number;
  unit: string;
  updateTime: string;
}

// 백엔드 category 코드 → 화면 구분 (인피는 0: 원물, 2: 생산품만 내려옴)
const CATEGORY_CODE_MAP: Record<number, FiberCategory | undefined> = {
  0: "원물",
  2: "생산품",
};

const CATEGORY_ORDER: FiberCategory[] = ["원물", "생산품"];

// 구분 → CSS modifier 클래스 (Seed.css 의 raw / finished 색 재사용)
const CATEGORY_CLASS_MAP: Record<FiberCategory, "raw" | "finished"> = {
  원물: "raw",
  생산품: "finished",
};

const CATEGORY_ICON_MAP: Record<FiberCategory, typeof CubeIcon> = {
  원물: CubeIcon,
  생산품: ArchiveBoxIcon,
};

const TREND_PERIOD_MAP: Record<TrendTab, FiberStockTrendPeriod> = {
  월별: "month",
  분기별: "quarter",
  연도별: "year",
};

const TOTAL_KPI_LABEL = "전체 재고";

// 인피 수량은 소수 둘째 자리까지 사용
const formatQty = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 });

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

// periodStart(yyyy-MM-dd) → 축 라벨
function formatPeriodLabel(periodStart: string, period: FiberStockTrendPeriod) {
  const [year = "", month = ""] = periodStart.split("-");
  const m = parseInt(month, 10);

  if (period === "year" || Number.isNaN(m)) return year || periodStart;
  if (period === "quarter") return `${year.slice(-2)} Q${Math.ceil(m / 3)}`;
  return `${year.slice(-2)}.${month}`;
}

/* =========================================================================
   품목 선택 드롭다운 (씨드 재고현황과 동일한 동작)
   - 키보드: ↑ ↓ Home End Enter Space Esc Tab
   ========================================================================= */
interface ItemSelectGroup {
  label: FiberCategory;
  items: FiberStockRow[];
}

interface ItemSelectProps {
  groups: ItemSelectGroup[];
  value: string;
  onChange: (itemCode: string) => void;
  disabled?: boolean;
}

function ItemSelect({ groups, value, onChange, disabled = false }: ItemSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const selected = flatItems.find((item) => item.itemCode === value);

  const groupOffsets = useMemo(() => {
    let offset = 0;
    return groups.map((g) => {
      const start = offset;
      offset += g.items.length;
      return start;
    });
  }, [groups]);

  const optionId = (index: number) => `${listId}-option-${index}`;

  const openList = () => {
    if (disabled || flatItems.length === 0) return;
    setActiveIndex(Math.max(flatItems.findIndex((item) => item.itemCode === value), 0));
    setOpen(true);
  };

  const selectIndex = (index: number) => {
    const item = flatItems[index];
    if (item) onChange(item.itemCode);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const lastIndex = flatItems.length - 1;

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) openList();
        else setActiveIndex((prev) => Math.min(prev + 1, lastIndex));
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!open) openList();
        else setActiveIndex((prev) => Math.max(prev - 1, 0));
        break;
      case "Home":
        if (open) {
          e.preventDefault();
          setActiveIndex(0);
        }
        break;
      case "End":
        if (open) {
          e.preventDefault();
          setActiveIndex(lastIndex);
        }
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) selectIndex(activeIndex);
        else openList();
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          setOpen(false);
        }
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div className={`seedDropdown${open ? " is-open" : ""}`} ref={rootRef}>
      <button
        type="button"
        role="combobox"
        className="seedDropdown__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(activeIndex) : undefined}
        aria-label="재고 추이를 조회할 품목 선택"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={handleKeyDown}
      >
        <span className="seedDropdown__value">
          {selected ? `${selected.itemName} (${selected.itemCode})` : "품목 없음"}
        </span>
        <ChevronDownIcon className="seedDropdown__chevron" width={16} height={16} aria-hidden />
      </button>

      {open && (
        <div
          id={listId}
          ref={listRef}
          role="listbox"
          className="seedDropdown__menu"
          onMouseDown={(e) => e.preventDefault()}
        >
          {groups.map((group, groupIndex) => (
            <div key={group.label} role="group" aria-label={group.label} className="seedDropdown__group">
              <div className="seedDropdown__groupLabel" aria-hidden>
                {group.label}
              </div>
              {group.items.map((item, itemIndex) => {
                const flatIndex = groupOffsets[groupIndex] + itemIndex;
                const isSelected = item.itemCode === value;
                const isActive = flatIndex === activeIndex;

                return (
                  <div
                    key={item.itemCode}
                    id={optionId(flatIndex)}
                    role="option"
                    aria-selected={isSelected}
                    data-active={isActive}
                    className={`seedDropdown__option${isSelected ? " selected" : ""}${isActive ? " active" : ""}`}
                    onMouseEnter={() => setActiveIndex(flatIndex)}
                    onClick={() => selectIndex(flatIndex)}
                  >
                    <span className="seedDropdown__optionName">{item.itemName}</span>
                    <span className="seedDropdown__optionCode">{item.itemCode}</span>
                    {isSelected && <CheckIcon className="seedDropdown__check" width={14} height={14} aria-hidden />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* =========================================================================
   인피 재고현황 페이지
   ========================================================================= */
export function InpiInventoryStatusPage() {
  const [activeTab, setActiveTab] = useState<CategoryTab>("전체");
  const [selectedCode, setSelectedCode] = useState("");
  const [trendTab, setTrendTab] = useState<TrendTab>("월별");

  const [items, setItems] = useState<FiberStockRow[]>([]);
  const [summaryData, setSummaryData] = useState<FiberStockSummaryResponse | null>(null);
  const [trendData, setTrendData] = useState<FiberStockTrendResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [trendLoading, setTrendLoading] = useState(false);

  // 차트 툴팁: 마우스가 올라간 막대 index
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);

  // 1. 품목 목록(원물+생산품 전체)과 요약을 한 번에 조회 — 구분 탭은 화면에서 필터
  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      setLoading(true);
      try {
        const [listRes, summaryRes] = await Promise.all([FiberStockApi.getList(), FiberStockApi.getSummary()]);
        if (cancelled) return;

        const mapped: FiberStockRow[] = (listRes?.data ?? [])
          .filter((item: FiberStockResponse) => CATEGORY_CODE_MAP[item.category] !== undefined)
          .map((item: FiberStockResponse) => ({
            itemCode: item.itemCode,
            itemName: item.itemNm,
            category: CATEGORY_CODE_MAP[item.category] as FiberCategory,
            currentStock: item.currentQty ?? 0,
            unit: item.unit,
            updateTime: item.lastUpdatedAt ? formatDateTime(item.lastUpdatedAt) : "-",
          }))
          // 구분 순서(원물 → 생산품) 안에서 재고 많은 순
          .sort(
            (a, b) =>
              CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
              b.currentStock - a.currentStock,
          );

        setItems(mapped);
        setSummaryData(summaryRes?.data ?? null);
      } catch (error) {
        if (!cancelled) console.error("인피 재고 데이터 조회 실패:", error);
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
  }, [activeTab, selectedCode, trendTab]);

  const displayedItems = useMemo(
    () => (activeTab === "전체" ? items : items.filter((item) => item.category === activeTab)),
    [items, activeTab],
  );

  // 선택한 품목이 현재 탭에 없으면 첫 품목으로
  const selectedItem = useMemo(
    () => displayedItems.find((item) => item.itemCode === selectedCode) ?? displayedItems[0] ?? null,
    [displayedItems, selectedCode],
  );

  const itemSelectGroups = useMemo<ItemSelectGroup[]>(
    () =>
      CATEGORY_ORDER.map((label) => ({
        label,
        items: displayedItems.filter((item) => item.category === label),
      })).filter((group) => group.items.length > 0),
    [displayedItems],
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
        const res = await FiberStockApi.getTrend(selectedItemCode, { period: TREND_PERIOD_MAP[trendTab] });
        if (!cancelled) setTrendData(res?.data ?? null);
      } catch (error) {
        if (!cancelled) {
          console.error("인피 재고 추이 조회 실패:", error);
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

  const currentTrendData = useMemo(() => {
    const period = TREND_PERIOD_MAP[trendTab];
    return (trendData?.points ?? []).map((p) => ({
      label: formatPeriodLabel(p.periodStart, period),
      value: p.qty ?? 0,
    }));
  }, [trendData, trendTab]);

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

  // ── KPI ────────────────────────────────────────────────────────────────
  const categoryCount = (category: FiberCategory) => items.filter((item) => item.category === category).length;

  const getCategorySummary = (catCode: number) => {
    const found = summaryData?.categories?.find((c) => c.category === catCode);
    return {
      currentQty: formatQty(found?.currentQty),
      todayIncrease: `+${formatQty(found?.todayIncreaseQty)} kg`,
      todayDecrease: `−${formatQty(found?.todayDecreaseQty)} kg`,
    };
  };

  const renderTotalCard = () => (
    <div className="inventorySummaryCard">
      <div>
        <div className="inventorySummaryCard__badge">
          <div className="inventorySummaryCard__badgeIcon total">
            <Squares2X2Icon width={14} height={14} />
          </div>
          <span className="inventorySummaryCard__header">{TOTAL_KPI_LABEL} (원물 + 생산품)</span>
        </div>
        <div className="inventorySummaryCard__valueArea">
          <span>{formatQty(summaryData?.grandTotalQty)}</span>
          <span className="inventorySummaryCard__unit">kg</span>
        </div>
      </div>
      <div className="inventorySummaryCard__meta">
        <span>품목 {items.length}개</span>
        <span>
          원물 {categoryCount("원물")} · 생산품 {categoryCount("생산품")}
        </span>
      </div>
    </div>
  );

  const renderCategoryCard = (category: FiberCategory, catCode: number) => {
    const summary = getCategorySummary(catCode);
    const cls = CATEGORY_CLASS_MAP[category];
    const Icon = CATEGORY_ICON_MAP[category];

    return (
      <div className="inventorySummaryCard">
        <div>
          <div className="inventorySummaryCard__badge">
            <div className={`inventorySummaryCard__badgeIcon ${cls}`}>
              <Icon width={14} height={14} />
            </div>
            <span className="inventorySummaryCard__header">{category} 재고</span>
          </div>
          <div className="inventorySummaryCard__valueArea">
            <span>{summary.currentQty}</span>
            <span className="inventorySummaryCard__unit">kg</span>
          </div>
        </div>
        <div className="inventorySummaryCard__stats">
          <div className="inventorySummaryCard__statChip in">
            <div className="inventorySummaryCard__statIcon in">
              <ArrowUpIcon width={12} height={12} />
            </div>
            <div className="inventorySummaryCard__statText">
              <span className="inventorySummaryCard__statLabel">금일 증가</span>
              <span className="inventorySummaryCard__statValue in">{summary.todayIncrease}</span>
            </div>
          </div>
          <div className="inventorySummaryCard__statChip out">
            <div className="inventorySummaryCard__statIcon out">
              <ArrowDownIcon width={12} height={12} />
            </div>
            <div className="inventorySummaryCard__statText">
              <span className="inventorySummaryCard__statLabel">금일 감소</span>
              <span className="inventorySummaryCard__statValue out">{summary.todayDecrease}</span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const inpiInventoryKpis: KpiItem[] = [
    { label: TOTAL_KPI_LABEL, value: "", tone: "muted", render: renderTotalCard },
    { label: "원물 재고", value: "", tone: "muted", render: () => renderCategoryCard("원물", 0) },
    { label: "생산품 재고", value: "", tone: "muted", render: () => renderCategoryCard("생산품", 2) },
  ];

  const currentSelectedLabel = activeTab === "전체" ? TOTAL_KPI_LABEL : `${activeTab} 재고`;

  const unitLabel = selectedItem?.unit || "kg";

  return (
    <section className={`screenStack${loading ? " screenStack--loading" : ""}`}>
      {/* 전체 / 원물 / 생산품 KPI — 카드를 누르면 아래 목록 구분이 바뀜 */}
      <KpiGrid
        kpis={inpiInventoryKpis}
        selectedLabel={currentSelectedLabel}
        onCardClick={(kpi) => {
          if (loading) return;
          if (kpi.label === TOTAL_KPI_LABEL) setActiveTab("전체");
          else if (kpi.label.startsWith("원물")) setActiveTab("원물");
          else if (kpi.label.startsWith("생산품")) setActiveTab("생산품");
        }}
      />

      {/* 품목별 현재 재고 */}
      <Panel
        title={
          <div className="seedStatusPanel__titleRow">
            <span>품목별 현재 재고</span>
            <div className="toggleGroup">
              {(["전체", "원물", "생산품"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`toggleButton${activeTab === tab ? " isActive" : ""}`}
                  aria-pressed={activeTab === tab}
                  onClick={() => setActiveTab(tab)}
                  disabled={loading}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
        }
      >
        <div className="seedStatusPanel">
          <div className="seedCaption">
            구분별 재고 많은 순 · 총 {displayedItems.length}개 품목 · 품목을 누르면 아래 추이가 그 품목으로 바뀝니다
          </div>

          {displayedItems.length > 0 ? (
            <div className="seedItemGroups">
              {itemSelectGroups.map((group) => {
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
                              {isSelected && (
                                <span className="seedItemRow__check" aria-hidden="true">
                                  <CheckIcon width={12} height={12} />
                                </span>
                              )}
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
            <div className="fstk-emptyBox">{loading ? "불러오는 중입니다." : "해당 구분에 등록된 품목이 없습니다."}</div>
          )}
        </div>
      </Panel>

      {/* 품목별 재고 추이 */}
      <Panel title="품목별 재고 추이">
        <div className="seedTrendPanel">
          <div className="seedTrendPanel__header">
            <div className="seedCaption">
              각 구간 마지막 시점의 재고량 ({unitLabel}
              {selectedItem ? ` · 현재 ${formatQty(selectedItem.currentStock)} ${unitLabel}` : ""})
            </div>
            <div className="seedTrendControls">
              <ItemSelect
                groups={itemSelectGroups}
                value={selectedItem?.itemCode ?? ""}
                onChange={setSelectedCode}
                disabled={loading}
              />

              <div className="toggleGroup">
                {(["월별", "분기별", "연도별"] as const).map((tab) => (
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
                <div className="seedChartEmpty">{trendLoading ? "불러오는 중입니다." : "표시할 추이 데이터가 없습니다."}</div>
              )}
            </div>
          </div>
        </div>
      </Panel>
    </section>
  );
}
