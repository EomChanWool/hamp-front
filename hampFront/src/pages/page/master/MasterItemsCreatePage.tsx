import { useState, useEffect, useRef, type SyntheticEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronUpIcon, ChevronDownIcon } from "@heroicons/react/24/outline";
import { FoodIcon, PlantIcon } from "@/components/icons/CustomIcons";
import axios from "axios";
import {
  PRODUCT_TYPE_LABEL,
  CATEGORY_LABEL,
  SOLE_PRODUCTION_LABEL,
  type ItemCreateRequest,
  type ProductType,
  type ItemCategory,
  type SoleProductionYn,
  ItemApi,
} from "@/api/master/Item";
import { OperationApi, OPER_TYPE_LABEL, type OperType } from "@/api/master/Operation";
import { OperationSelectModal } from "@/components/modal/OperationSelectModal";
import { useItemRoutings, type RoutingStep } from "@/hooks/useItemRoutings";
import { SelectBox, type SelectBoxOption } from "@/components/common/SelectBox";
import { Badge } from "@/components/common/Badge";
import { RoutingMaterialSection, toMaterialRequests } from "@/components/common/RoutingMatarialSection";
import "@/pages/layout/Layout.css";
import "./MasterItem.css";
import { PACKAGE_UNIT_QTY_ERROR, STANDARD_ERROR, parsePackageUnitQty, parseStandard } from "./itemSpec";

interface OperationOption {
  operCode: string;
  operNm: string;
  operType: OperType;
}

type SummaryRow = {
  label: string;
  value: string;
};

// 단계별 자재 한 건의 타입 (RoutingStep 에서 추출)
type StepMaterial = RoutingStep["materials"][number];

const SOLE_PRODUCTION_OPTIONS: SelectBoxOption[] = [
  { value: "0", label: SOLE_PRODUCTION_LABEL[0] },
  { value: "1", label: SOLE_PRODUCTION_LABEL[1] },
];

const CATEGORY_SUB_DESC: Record<string, string> = {
  "0": "입고 소재",
  "1": "공정 중간산출",
  "2": "출하 대상",
};

/** 라벨 맵에서 키(문자열)로 라벨 조회 — 미선택/미존재 시 빈 문자열 */
const labelOf = (map: object, key: string): string => (map as Record<string, string>)[key] ?? "";

/* 라우팅 단계 공정구분 라벨 */
const getRoutingTypeLabel = (finalYn: string | undefined, matchedOp?: OperationOption | null): string => {
  if (finalYn === "Y") return "최종공정";
  if (matchedOp && OPER_TYPE_LABEL[matchedOp.operType]) {
    return `${OPER_TYPE_LABEL[matchedOp.operType]}공정`;
  }
  return "";
};

export function MasterItemsCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [operations, setOperations] = useState<OperationOption[]>([]);

  const [form, setForm] = useState<{
    itemCode: string;
    productType: ProductType | "";
    category: string;
    itemNm: string;
    unit: string;
    standard: string;
    packageUnitQty: string;
    soleProductionYn: string;
  }>({
    itemCode: "",
    productType: "",
    category: "",
    itemNm: "",
    unit: "",
    standard: "",
    packageUnitQty: "",
    soleProductionYn: "0",
  });

  // [중복 공정 지원]
  const {
    routings,
    restoreRoutings,
    clearRoutings,
    syncRoutings,
    removeRouting,
    moveRouting,
    setStepMaterials,
    setYieldPoint,
  } = useItemRoutings();

  // 원료로 변경하면서 초기화된 라우팅을 임시 보관 (반제품/완제품으로 돌아오면 복원)
  const removedRoutingsRef = useRef<RoutingStep[] | null>(null);

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalSearchKeyword, setModalSearchKeyword] = useState("");
  // 중복을 허용하는 공정코드 배열 (같은 공정 = 여러 번 포함)
  const [tempSelectedCodes, setTempSelectedCodes] = useState<string[]>([]);

  const routingItemRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (selectedIndex !== null && routingItemRefs.current[selectedIndex]) {
      routingItemRefs.current[selectedIndex]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [selectedIndex]);

  useEffect(() => {
    const fetchOperations = async () => {
      try {
        const operTypes: OperType[] = [0, 1, 2];
        const [response, ...typedResponses] = await Promise.all([
          OperationApi.getOptions(),
          ...operTypes.map((operType) => OperationApi.getOptions({ operType })),
        ]);
        const operTypeByCode = new Map<string, OperType>();
        typedResponses.forEach((typed, i) => {
          (typed.data || []).forEach((op) => operTypeByCode.set(op.operCode, operTypes[i]));
        });
        const data = (response.data || []).map((op) => ({
          ...op,
          operType: operTypeByCode.get(op.operCode) as OperType,
        }));
        setOperations(data);
      } catch (error) {
        console.error("공정 옵션 목록 조회 실패:", error);
      }
    };
    fetchOperations();
  }, []);

  useEffect(() => {
    if (routings.length === 0) {
      setSelectedIndex(null);
    } else if (selectedIndex === null || selectedIndex >= routings.length) {
      setSelectedIndex(0);
    }
  }, [routings.length, selectedIndex]);

  const syncSelfMaterials = (key: "itemCode" | "itemNm" | "unit", value: string) => {
    const fromCode = form.itemCode.trim();
    const nextValue = value.trim();

    let changed = false;

    const mapMaterial = (m: StepMaterial): StepMaterial => {
      if (m.itemCode !== fromCode) return m; // 자기 품목이 아니면 그대로
      const next: StepMaterial = {
        ...m,
        itemCode: key === "itemCode" ? nextValue : m.itemCode,
        // 품목명을 비운 경우엔 자재 표시명이 공백이 되지 않도록 기존 값 유지
        itemNm: key === "itemNm" ? nextValue || m.itemNm : m.itemNm,
        unit: key === "unit" ? nextValue : m.unit,
      };
      if (next.itemCode !== m.itemCode || next.itemNm !== m.itemNm || next.unit !== m.unit) {
        changed = true;
      }
      return next;
    };

    const mapSteps = (steps: RoutingStep[]): RoutingStep[] =>
      steps.map((step) => ({ ...step, materials: step.materials.map(mapMaterial) }));

    // 1) 현재 화면의 라우팅 (변경이 있을 때만 한 번에 교체)
    if (routings.length > 0) {
      const nextRoutings = mapSteps(routings);
      if (changed) restoreRoutings(nextRoutings);
    }

    // 2) 원료로 바꿔서 임시 보관 중인 라우팅도 동일하게 갱신 (복원 시 이전 코드가 되살아나는 것 방지)
    if (removedRoutingsRef.current) {
      removedRoutingsRef.current = mapSteps(removedRoutingsRef.current);
    }
  };

  const handleChange = (key: string, value: string) => {
    // 품목코드/품목명/단위 변경 시 자기 품목 자재 동기화
    if (key === "itemCode" || key === "itemNm" || key === "unit") {
      syncSelfMaterials(key, value);
    }

    // 품목구분 변경 시 라우팅 처리
    if (key === "category") {
      const prevCategory = form.category;

      if (value === "0") {
        // 반제품/완제품 → 원료: 공정이 이미 있으면 사용자 확인 후 초기화
        if (prevCategory !== "0" && routings.length > 0) {
          const ok = window.confirm(
            "원료는 공정 라우팅을 사용하지 않아 설정한 공정과 자재 정보가 초기화됩니다.\n" +
              "(다시 반제품/완제품으로 변경하면 복원됩니다)\n\n계속하시겠습니까?"
          );
          // 취소 → 품목구분 변경 자체를 막아 기존 라우팅 유지
          if (!ok) return;

          // 초기화 전에 현재 라우팅(단계 + 단계별 자재)을 보관
          removedRoutingsRef.current = routings;
        }
        clearRoutings(); // 단계와 자재가 한 객체라 한 번에 초기화됨
      } else if (prevCategory === "0" && removedRoutingsRef.current && routings.length === 0) {
        // 원료 → 반제품/완제품: 보관해 둔 라우팅 복원 (rowKey/자재/수율 그대로)
        // 보관 중에도 syncSelfMaterials 가 ref 를 갱신하므로 복원된 자기 품목 자재는 최신 코드/이름/단위
        restoreRoutings(removedRoutingsRef.current);
        removedRoutingsRef.current = null;
      }
    }

    setForm((prev) => ({ ...prev, [key]: value }));
  };

  /**
   * 공정 순서 이동 (드래그 / 화살표 / 앞으로·뒤로 버튼 공통). 실제로 이동했으면 true
   */
  const handleMoveRouting = (from: number, to: number): boolean => moveRouting(from, to);

  /** "이 공정 제외" : 해당 "단계"만 제거 (같은 공정의 다른 단계는 유지). 확인창 취소 시 아무 변화 없음 */
  const handleRemoveSelectedRouting = (index: number) => {
    if (!removeRouting(index)) return;
    setSelectedIndex(null);
  };

  const handleOpenModal = () => {
    setModalSearchKeyword("");
    // [중복 공정 지원] 중복 제거 없이 현재 단계 순서 그대로 전달 (이송 3단계 → "이송" 3개)
    setTempSelectedCodes(routings.map((r) => r.operCode));
    setIsModalOpen(true);
  };

  const handleConfirmModal = () => {
    if (!syncRoutings(tempSelectedCodes)) return;
    setIsModalOpen(false);
  };

  const validateForm = (): boolean => {
    if (!form.itemCode.trim()) {
      alert("품목 코드를 입력해주세요.");
      return false;
    }

    if (parseStandard(form.standard) === undefined) {
      alert(STANDARD_ERROR);
      return false;
    }

    if (parsePackageUnitQty(form.packageUnitQty) === undefined) {
      alert(PACKAGE_UNIT_QTY_ERROR);
      return false;
    }

    // 완제품(2)만 공정 라우팅 필수 / 반제품(1)은 선택 / 원료(0)는 사용 불가
    //   ※ 공정별 자재 IN/OUT 최소 건수 및 "라우팅 전체 투입자재 1건 이상" 검증은 백엔드에서 처리
    if (form.category === "2" && routings.length === 0) {
      alert("완제품 등록 시 공정 라우팅을 최소 1개 이상 추가해야 합니다.");
      return false;
    }

    return true;
  };

  const handleCancel = () => {
    const queryString = searchParams.toString();
    navigate(queryString ? `/master/items?${queryString}` : "/master/items");
  };

  const handleSubmit = async (e: SyntheticEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const selectedCategory = form.category !== "" ? (Number(form.category) as ItemCategory) : null;
    // 반제품(1)·완제품(2)만 라우팅 전송 가능 (원료(0)는 null)
    const isRoutingAllowedOnSubmit = selectedCategory === 1 || selectedCategory === 2;

    const payload: ItemCreateRequest = {
      itemCode: form.itemCode.trim(),
      productType: form.productType !== "" ? (Number(form.productType) as ProductType) : null,
      category: selectedCategory,
      itemNm: form.itemNm.trim() || null,
      unit: form.unit.trim() || null,
      standard: parseStandard(form.standard) ?? null,
      packageUnitQty: parsePackageUnitQty(form.packageUnitQty) ?? null,
      // 단독생산 전용 여부 (0/1)
      soleProductionYn: (Number(form.soleProductionYn) === 1 ? 1 : 0) as SoleProductionYn,
      // 완제품만 → 반제품·완제품. 반제품은 공정을 안 넣으면 빈 배열 전송
      routings: isRoutingAllowedOnSubmit
        ? routings.map((r) => ({
            operCode: r.operCode?.trim() || null,
            operSeq: r.operSeq,
            finalYn: r.finalYn || "N",
            materials: toMaterialRequests(r.materials),
          }))
        : null,
    };

    setIsSubmitting(true);
    try {
      await ItemApi.create(payload);
      alert("성공적으로 등록되었습니다.");
      navigate("/master/items", { replace: true });
    } catch (error) {
      console.error("품목 등록 실패:", error);
      const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
      alert(message || "품목 등록 중 오류가 발생했습니다.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // 완제품(2): 라우팅 필수
  const isRoutingRequired = form.category === "2";
  // 반제품(1)·완제품(2): 라우팅 사용 가능 / 원료(0): 사용 불가
  const isRoutingAllowed = form.category === "1" || form.category === "2";
  const selectedRouting = selectedIndex !== null && routings[selectedIndex] ? routings[selectedIndex] : null;
  const selectedMatchedOp = selectedRouting ? operations.find((op) => op.operCode === selectedRouting.operCode) : null;

  // ---- 요약 패널용 파생 값 ----
  const routingSummary = form.category === "" ? "" : isRoutingAllowed ? `${routings.length}단계` : "사용 안 함";

  const summaryRows: SummaryRow[] = [
    { label: "품목코드", value: form.itemCode.trim() },
    { label: "품목명", value: form.itemNm.trim() },
    { label: "종류", value: labelOf(PRODUCT_TYPE_LABEL, String(form.productType)) },
    { label: "품목구분", value: labelOf(CATEGORY_LABEL, form.category) },
    { label: "단위", value: form.unit.trim() },
    { label: "규격", value: form.standard.trim() },
    { label: "포장단위수량", value: form.packageUnitQty.trim() },
    { label: "단독생산", value: labelOf(SOLE_PRODUCTION_LABEL, form.soleProductionYn) },
    { label: "공정", value: routingSummary },
  ];

  return (
    <section className="screenStack">
      <form className="formPage" onSubmit={handleSubmit}>
        <div className="formPageHead">
          <h1 className="formPageTitle">신규 품목 등록</h1>
          <span className="formPageMeta">
            <span className="required" aria-hidden="true">
              *
            </span>{" "}
            표시는 필수 입력 항목입니다
          </span>
        </div>

        <div className="formLayout">
          {/* ===== 좌측: 입력 섹션 카드 ===== */}
          <div className="formMain">
            {/* 1. 기본정보 */}
            <section className="formCard" aria-labelledby="item-sec-basic">
              <div className="formCardHead">
                <div>
                  <h2 className="formCardTitle" id="item-sec-basic">
                    기본정보
                  </h2>
                  <p className="formCardDesc">품목을 구분하는 코드와 이름, 단위, 규격을 입력합니다.</p>
                </div>
              </div>

              <div className="formGrid">
                <div className="formField col3">
                  <label className="formLabel" htmlFor="item-code">
                    품목코드{" "}
                    <span className="required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="item-code"
                    className="formInput"
                    value={form.itemCode}
                    disabled={isSubmitting}
                    aria-required="true"
                    autoComplete="off"
                    onChange={(e) => handleChange("itemCode", e.target.value)}
                    placeholder="예: ITM001"
                  />
                </div>

                <div className="formField col3">
                  <label className="formLabel" htmlFor="item-name">
                    품목명{" "}
                    <span className="required" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id="item-name"
                    className="formInput"
                    value={form.itemNm}
                    disabled={isSubmitting}
                    aria-required="true"
                    autoComplete="off"
                    onChange={(e) => handleChange("itemNm", e.target.value)}
                    placeholder="예: 헴프 파우더"
                  />
                </div>

                <div className="formField col3">
                  <label className="formLabel" htmlFor="item-unit">
                    단위
                  </label>
                  <input
                    id="item-unit"
                    className="formInput"
                    value={form.unit}
                    disabled={isSubmitting}
                    autoComplete="off"
                    onChange={(e) => handleChange("unit", e.target.value)}
                    placeholder="예: EA, BOX, KG"
                  />
                </div>

                <div className="formField col3">
                  <label className="formLabel" htmlFor="item-standard">
                    규격
                  </label>
                  <input
                    id="item-standard"
                    className="formInput"
                    value={form.standard}
                    disabled={isSubmitting}
                    autoComplete="off"
                    inputMode="numeric"
                    onChange={(e) => handleChange("standard", e.target.value)}
                    placeholder="예: 500 (단위 기준 수량)"
                  />
                </div>

                <div className="formField col3">
                  <label className="formLabel" htmlFor="item-package-unit-qty">
                    포장단위수량
                  </label>
                  <input
                    id="item-package-unit-qty"
                    className="formInput"
                    value={form.packageUnitQty}
                    disabled={isSubmitting}
                    autoComplete="off"
                    inputMode="numeric"
                    onChange={(e) => handleChange("packageUnitQty", e.target.value)}
                    placeholder="예: 20 (박스 1개당 수량)"
                  />
                </div>
              </div>
            </section>

            {/* 2. 분류정보 */}
            <section className="formCard" aria-labelledby="item-sec-class">
              <div className="formCardHead">
                <div>
                  <h2 className="formCardTitle" id="item-sec-class">
                    분류정보
                  </h2>
                  <p className="formCardDesc">품목의 종류와 구분, 생산 방식을 선택합니다.</p>
                </div>
              </div>

              <div className="formGrid">
                <div className="formField col3">
                  <span className="formLabel" id="item-product-type-label">
                    종류{" "}
                    <span className="required" aria-hidden="true">
                      *
                    </span>
                  </span>
                  <div className="cardButtonGroup routing-w-100" role="group" aria-labelledby="item-product-type-label">
                    {Object.entries(PRODUCT_TYPE_LABEL).map(([key, label]) => {
                      const isSelected = form.productType === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`inlineTypeButton ${isSelected ? "active" : ""}`}
                          aria-pressed={isSelected}
                          disabled={isSubmitting}
                          onClick={() => handleChange("productType", key)}
                        >
                          <span className="inlineButtonInner">
                            <span className="cardIcon" aria-hidden="true">
                              {key === "0" ? <FoodIcon /> : <PlantIcon />}
                            </span>
                            <span className="cardText">{label}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="formField col3">
                  <span className="formLabel" id="item-category-label">
                    품목구분{" "}
                    <span className="required" aria-hidden="true">
                      *
                    </span>
                  </span>
                  <div className="cardButtonGroup routing-w-100" role="group" aria-labelledby="item-category-label">
                    {Object.entries(CATEGORY_LABEL).map(([key, label]) => {
                      const isSelected = form.category === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`typeCardButton ${isSelected ? "active" : ""}`}
                          aria-pressed={isSelected}
                          disabled={isSubmitting}
                          onClick={() => handleChange("category", key)}
                        >
                          <span className="cardText main">{label}</span>
                          {CATEGORY_SUB_DESC[key] && <span className="cardText sub">{CATEGORY_SUB_DESC[key]}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 단독생산 전용 여부 (1이면 수주 산출라인에서 다른 품목과 조합 불가) */}
                <div className="formField col3">
                  <label className="formLabel" htmlFor="item-sole-production">
                    단독생산 전용
                  </label>
                  <SelectBox
                    id="item-sole-production"
                    value={form.soleProductionYn}
                    options={SOLE_PRODUCTION_OPTIONS}
                    disabled={isSubmitting}
                    onChange={(v) => handleChange("soleProductionYn", v)}
                  />
                  <p className="formCardDesc">'예' 선택 시 수주 산출라인에서 다른 품목과 조합할 수 없습니다.</p>
                </div>
              </div>
            </section>

            {/* 3. 공정 라우팅 설정 */}
            {isRoutingAllowed && (
              <section className="formCard" aria-labelledby="item-sec-routing">
                <div className="formCardHead">
                  <div>
                    <h2 className="formCardTitle" id="item-sec-routing">
                      공정 라우팅 설정{" "}
                      {/* 완제품은 필수(*), 반제품은 선택 */}
                      {isRoutingRequired ? (
                        <span className="required" aria-hidden="true">
                          *
                        </span>
                      ) : (
                        <span className="formOptionalTag">(선택)</span>
                      )}
                    </h2>
                    <p className="formCardDesc">드래그로 순서를 바꾸고, 항목을 선택하면 우측에서 상세 편집할 수 있습니다.</p>
                  </div>
                  <div className="routing-header-right">
                    <span className="formCardMeta">총 {routings.length}단계</span>
                    <button
                      type="button"
                      className="miniButton primary"
                      disabled={isSubmitting}
                      onClick={handleOpenModal}
                    >
                      + 공정 선택 / 추가
                    </button>
                  </div>
                </div>

                <p className="routing-guide-text">
                  마지막 공정이 최종공정이며, 최종공정이 바뀌면 해당 공정의 투입/산출 자재는 초기화됩니다. 같은 공정을
                  여러 단계로 추가할 수 있으며 자재는 단계별로 따로 관리됩니다. 마지막이 아닌 공정에서 최종 산출물의
                  수율이 확정되는 경우(예: 포장)에는 해당 공정을 "수율 확정 지점"으로 지정하세요.
                </p>

                {routings.length === 0 ? (
                  <div className="formEmpty">
                    <div className="formEmptyTitle">선택된 공정이 없습니다</div>
                    <p className="formEmptyDesc">
                      {isRoutingRequired
                        ? "완제품은 공정을 최소 1개 이상 추가해야 합니다."
                        : "반제품은 공정 라우팅을 선택적으로 등록할 수 있습니다."}
                    </p>
                    <button
                      type="button"
                      className="miniButton primary"
                      disabled={isSubmitting}
                      onClick={handleOpenModal}
                    >
                      + 공정 선택 / 추가
                    </button>
                  </div>
                ) : (
                  <div className="routing-layout-grid">
                    {/* [좌측 영역] 공정 리스트 */}
                    <div className="routing-list-container">
                      {routings.map((route, index) => {
                        const matchedOp = operations.find((op) => op.operCode === route.operCode);
                        // G(수율 확정 지점)도 최종 계열로 강조 표시
                        const isFinal = route.finalYn === "Y" || route.finalYn === "G";
                        const isSelected = selectedIndex === index;
                        const isDragOver = dragOverIndex === index;
                        const isDragged = draggedIndex === index;

                        return (
                          <div
                            // [중복 공정 지원] 같은 공정이 반복돼도 유일한 단계 고유키 사용
                            key={route.rowKey}
                            ref={(el) => {
                              routingItemRefs.current[index] = el;
                            }}
                            draggable
                            onDragStart={() => setDraggedIndex(index)}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragOverIndex(index);
                            }}
                            onDragLeave={() => {
                              if (dragOverIndex === index) setDragOverIndex(null);
                            }}
                            onDragEnd={() => {
                              setDraggedIndex(null);
                              setDragOverIndex(null);
                            }}
                            onDrop={() => {
                              // 확인창에서 취소하면 이동/선택 변경 없음
                              if (draggedIndex !== null && handleMoveRouting(draggedIndex, index)) {
                                setSelectedIndex(index);
                              }
                              setDraggedIndex(null);
                              setDragOverIndex(null);
                            }}
                            onClick={() => setSelectedIndex(index)}
                            className={`routing-list-item ${isSelected ? "is-selected" : ""} ${isDragOver ? "is-drag-over" : ""} ${isDragged ? "is-dragged" : ""}`}
                          >
                            <div className="routing-item-left">
                              <span
                                className={`routing-drag-handle ${isDragged ? "is-dragging" : ""}`}
                                title="드래그하여 순서 변경"
                              >
                                ⠿
                              </span>
                              <span className="routing-seq">{String(route.operSeq ?? index + 1).padStart(2, "0")}</span>
                              <Badge tone="info">{route.operCode}</Badge>
                              <span className="routing-oper-nm">{matchedOp ? matchedOp.operNm : ""}</span>
                            </div>

                            <div className="routing-item-right">
                              <span className={`routing-type-badge ${isFinal ? "is-final" : ""}`}>
                                {getRoutingTypeLabel(route.finalYn, matchedOp)}
                              </span>

                              <div className="routing-arrow-group">
                                <button
                                  type="button"
                                  className="routing-arrow-btn"
                                  disabled={index === 0 || isSubmitting}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (handleMoveRouting(index, index - 1)) {
                                      setSelectedIndex(index - 1);
                                    }
                                  }}
                                  title="위로 이동"
                                >
                                  <ChevronUpIcon className="routing-arrow-icon" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="routing-arrow-btn"
                                  disabled={index === routings.length - 1 || isSubmitting}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (handleMoveRouting(index, index + 1)) {
                                      setSelectedIndex(index + 1);
                                    }
                                  }}
                                  title="아래로 이동"
                                >
                                  <ChevronDownIcon className="routing-arrow-icon" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* [우측 영역] 선택된 공정 상세 편집 패널 */}
                    <div className="routing-detail-panel">
                      {selectedRouting && selectedIndex !== null ? (
                        <div>
                          {/* STEP 카드 */}
                          <div className="routing-step-card">
                            <div className="routing-step-badge">
                              <div className="routing-step-badge-title">STEP</div>
                              <div className="routing-step-badge-num">{String(selectedIndex + 1).padStart(2, "0")}</div>
                            </div>
                            <div>
                              <div className="routing-step-info-nm">
                                {selectedMatchedOp ? selectedMatchedOp.operNm : selectedRouting.operCode}
                              </div>
                              <div className="routing-step-info-code">{selectedRouting.operCode}</div>
                            </div>
                          </div>

                          {/* 앞으로 / 뒤로 빠른 이동 */}
                          <div className="routing-move-grid">
                            <button
                              type="button"
                              className="routing-move-btn"
                              disabled={selectedIndex === 0 || isSubmitting}
                              onClick={() => {
                                if (handleMoveRouting(selectedIndex, selectedIndex - 1)) {
                                  setSelectedIndex(selectedIndex - 1);
                                }
                              }}
                            >
                              <ChevronUpIcon className="routing-arrow-icon" aria-hidden="true" />
                              앞으로
                            </button>
                            <button
                              type="button"
                              className="routing-move-btn"
                              disabled={selectedIndex === routings.length - 1 || isSubmitting}
                              onClick={() => {
                                if (handleMoveRouting(selectedIndex, selectedIndex + 1)) {
                                  setSelectedIndex(selectedIndex + 1);
                                }
                              }}
                            >
                              <ChevronDownIcon className="routing-arrow-icon" aria-hidden="true" />
                              뒤로
                            </button>
                          </div>

                          <div className="routing-form-row">
                            <div className="routing-form-group">
                              <label className="routing-label" htmlFor="routing-oper-nm">
                                공정명
                              </label>
                              <input
                                id="routing-oper-nm"
                                type="text"
                                className="formInput"
                                value={selectedMatchedOp ? selectedMatchedOp.operNm : ""}
                                disabled
                              />
                            </div>

                            <div className="routing-form-group">
                              <label className="routing-label" htmlFor="routing-oper-final">
                                공정구분
                              </label>
                              {/* 공정구분 라벨은 읽기 전용 표시 (Y 는 마지막 공정으로 자동 지정) */}
                              <input
                                id="routing-oper-final"
                                type="text"
                                className="formInput"
                                value={getRoutingTypeLabel(selectedRouting.finalYn, selectedMatchedOp)}
                                disabled
                                title="마지막 공정이 자동으로 최종공정이 됩니다"
                              />
                              {/*
                                  마지막 공정(Y)은 자동 지정 안내만, 그 외 공정은 "수율 확정 지점(G)" 체크박스 제공
                                  - 체크하면 해당 공정에서도 최종 산출물(완제품/자기 자신)을 산출 자재로 추가하고 수율 입력 가능
                              */}
                              {selectedRouting.finalYn === "Y" ? (
                                <div className="routing-guide-text">마지막 공정이 자동으로 최종공정입니다</div>
                              ) : (
                                <label className="routing-guide-text" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <input
                                    type="checkbox"
                                    checked={selectedRouting.finalYn === "G"}
                                    disabled={isSubmitting}
                                    onChange={(e) => setYieldPoint(selectedRouting.rowKey, e.target.checked)}
                                  />
                                  수율 확정 지점 (일반공정 최종)
                                </label>
                              )}
                            </div>
                          </div>

                          {/* 이 "단계"의 투입(IN) / 산출(OUT) 자재 (+ 산출 자재 수율) */}
                          {/* [중복 공정 지원] resetKey / materials / onChange 모두 operCode 가 아닌 단계(rowKey) 기준 */}
                          <RoutingMaterialSection
                            resetKey={selectedRouting.rowKey}
                            materials={selectedRouting.materials}
                            onChange={(next) => setStepMaterials(selectedRouting.rowKey, next)}
                            excludeItemCode={form.itemCode.trim()}
                            productType={form.productType === "" ? undefined : form.productType}
                            finalYn={selectedRouting.finalYn ?? "N"}
                            currentItem={
                              form.itemCode.trim() && form.itemNm.trim()
                                ? {
                                    itemCode: form.itemCode.trim(),
                                    itemNm: form.itemNm.trim(),
                                    unit: form.unit.trim(),
                                  }
                                : undefined
                            }
                            disabled={isSubmitting}
                          />

                          <button
                            type="button"
                            className="routing-delete-btn"
                            disabled={isSubmitting}
                            onClick={() => handleRemoveSelectedRouting(selectedIndex)}
                          >
                            이 공정 제외
                          </button>
                        </div>
                      ) : (
                        <div className="routing-empty-panel">좌측에서 공정을 선택해주세요.</div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* ===== 우측: 요약 + 액션 ===== */}
          <aside className="formCard formAside" aria-label="품목 요약">
            <section className="formAsideSection" aria-labelledby="item-summary-title">
              <h2 className="formCardTitle" id="item-summary-title">
                품목 요약
              </h2>
              <dl className="formSummaryList">
                {summaryRows.map((row) => (
                  <div className="formSummaryRow" key={row.label}>
                    <dt>{row.label}</dt>
                    <dd className={row.value ? undefined : "isEmpty"}>{row.value || "미입력"}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <div className="formActions">
              <button type="submit" className="primaryButton" disabled={isSubmitting}>
                {isSubmitting ? "등록 중..." : "등록"}
              </button>
              <button type="button" className="ghostButton" onClick={handleCancel} disabled={isSubmitting}>
                취소
              </button>
            </div>
          </aside>
        </div>
      </form>

      <OperationSelectModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        operations={operations}
        modalSearchKeyword={modalSearchKeyword}
        setModalSearchKeyword={setModalSearchKeyword}
        tempSelectedCodes={tempSelectedCodes}
        setTempSelectedCodes={setTempSelectedCodes}
        onConfirm={handleConfirmModal}
      />
    </section>
  );
}
