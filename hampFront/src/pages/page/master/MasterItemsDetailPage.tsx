import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { ChevronUpIcon, ChevronDownIcon } from "@heroicons/react/24/outline";
import { Badge } from "@components/common/Badge";
import { formatDateTime } from "@/utils/common";
import axios from "axios";
import {
  PRODUCT_TYPE_LABEL,
  CATEGORY_LABEL,
  SOLE_PRODUCTION_LABEL,
  ItemApi,
  type ItemDetailResponse,
  type ItemUpdateRequest,
  type ProductType,
  type ItemCategory,
  type SoleProductionYn,
} from "@/api/master/Item";
import { OperationApi, OPER_TYPE_LABEL, type OperType } from "@/api/master/Operation";
import Spinner from "@/components/common/Spinner";
import { OperationSelectModal } from "@/components/modal/OperationSelectModal";
import { useItemRoutings, type RoutingStep } from "@/hooks/useItemRoutings";
import { DetailLayout, type DetailSection } from "@/pages/layout/DetailLayout";
import { RoutingMaterialSection, toMaterialRequests } from "@/components/common/RoutingMatarialSection";
import "./MasterItem.css";
import { PACKAGE_UNIT_QTY_ERROR, STANDARD_ERROR, parsePackageUnitQty, parseStandard, toIntFieldText } from "./itemSpec";
import { SelectBox, type SelectBoxOption } from "@components/common/SelectBox";

interface OperationOption {
  operCode: string;
  operNm: string;
  operType: OperType;
}

// 단계별 자재 한 건의 타입 (RoutingStep 에서 추출)
type StepMaterial = RoutingStep["materials"][number];

/* 라우팅 단계 공정구분 라벨 */
const getRoutingTypeLabel = (finalYn: string | undefined, matchedOp?: OperationOption | null): string => {
  if (finalYn === "Y") return "최종공정";
  if (matchedOp && OPER_TYPE_LABEL[matchedOp.operType]) {
    return `${OPER_TYPE_LABEL[matchedOp.operType]}공정`;
  }
  return "";
};

const PRODUCT_TYPE_OPTIONS: SelectBoxOption[] = [
  { value: "0", label: PRODUCT_TYPE_LABEL[0] },
  { value: "1", label: PRODUCT_TYPE_LABEL[1] },
];

const CATEGORY_OPTIONS: SelectBoxOption[] = [
  { value: "0", label: CATEGORY_LABEL[0] },
  { value: "1", label: CATEGORY_LABEL[1] },
  { value: "2", label: CATEGORY_LABEL[2] },
];

const SOLE_PRODUCTION_OPTIONS: SelectBoxOption[] = [
  { value: "0", label: SOLE_PRODUCTION_LABEL[0] },
  { value: "1", label: SOLE_PRODUCTION_LABEL[1], description: "수주 산출라인에서 다른 품목과 조합 불가" },
];

export function MasterItemsDetailPage() {
  const { itemCode } = useParams<{ itemCode: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const [item, setItem] = useState<ItemDetailResponse | null>(null);
  const [operations, setOperations] = useState<OperationOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});

  // 커스텀 훅 연동
  const {
    routings,
    loadRoutings,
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

  // 라우팅 UI(드래그/선택/상세패널) 상태
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(0);
  const routingItemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalSearchKeyword, setModalSearchKeyword] = useState("");
  // [중복 공정 지원] 중복을 허용하는 공정코드 배열 (같은 공정 = 여러 번 포함)
  const [tempSelectedCodes, setTempSelectedCodes] = useState<string[]>([]);

  const isBusy = isUpdating || isDeleting;

  const syncSelfMaterials = (key: "itemNm" | "unit", value: string) => {
    if (!item) return;
    const selfCode = item.itemCode;
    const nextValue = value.trim();

    let changed = false;

    const mapMaterial = (m: StepMaterial): StepMaterial => {
      if (m.itemCode !== selfCode) return m; // 자기 품목이 아니면 그대로
      const next: StepMaterial = {
        ...m,
        // 품목명을 비운 경우엔 자재 표시명이 공백이 되지 않도록 기존 값 유지
        itemNm: key === "itemNm" ? nextValue || m.itemNm : m.itemNm,
        unit: key === "unit" ? nextValue : m.unit,
      };
      if (next.itemNm !== m.itemNm || next.unit !== m.unit) changed = true;
      return next;
    };

    const mapSteps = (steps: RoutingStep[]): RoutingStep[] =>
      steps.map((step) => ({ ...step, materials: step.materials.map(mapMaterial) }));

    // 1) 현재 화면의 라우팅 (변경이 있을 때만 한 번에 교체)
    if (routings.length > 0) {
      const nextRoutings = mapSteps(routings);
      if (changed) restoreRoutings(nextRoutings);
    }

    // 2) 원료로 바꿔서 임시 보관 중인 라우팅도 동일하게 갱신 (복원 시 이전 이름/단위가 되살아나는 것 방지)
    if (removedRoutingsRef.current) {
      removedRoutingsRef.current = mapSteps(removedRoutingsRef.current);
    }
  };

  const handleFieldChange = (key: string, value: string) => {
    // 품목명/단위 변경 시 자기 품목 자재 동기화
    if (key === "itemNm" || key === "unit") {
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
              "(다시 반제품/완제품으로 변경하면 복원되며, 저장 전에는 서버 데이터에 영향이 없습니다)\n\n계속하시겠습니까?",
          );
          // 취소 → 품목구분 변경 자체를 막아 기존 라우팅 유지
          if (!ok) return;

          // 초기화 전에 현재 라우팅(단계 + 단계별 자재)을 보관
          removedRoutingsRef.current = routings;
        }
        // 원료(0)는 공정 라우팅(+ 자재)을 사용하지 않음
        clearRoutings(); // 단계와 자재가 한 객체라 한 번에 초기화됨
        setSelectedIndex(null);
      } else if (prevCategory === "0" && removedRoutingsRef.current && routings.length === 0) {
        // 원료 → 반제품/완제품: 보관해 둔 라우팅 복원 (rowKey/자재/수율 그대로, 선택 인덱스는 아래 보정 effect 가 0으로 맞춤)
        // 보관 중에도 syncSelfMaterials 가 ref 를 갱신하므로 복원된 자기 품목 자재는 최신 이름/단위
        restoreRoutings(removedRoutingsRef.current);
        removedRoutingsRef.current = null;
      }
    }

    setForm((prev) => ({ ...prev, [key]: value }));
  };

  // 섹션 정의: 기본 정보 / 분류 정보로 그룹핑
  const sections: DetailSection<ItemDetailResponse>[] = [
    {
      title: "기본 정보",
      fields: [
        { label: "품목명", key: "itemNm", editable: true },
        { label: "단위", key: "unit", editable: true },
        { label: "규격", key: "standard", editable: true },
        { label: "포장단위수량", key: "packageUnitQty", editable: true },
      ],
    },
    {
      title: "분류 정보",
      fields: [
        {
          label: "종류",
          key: "productType",
          editable: true,
          renderEditor: (value, _onChange, disabled) => (
            <SelectBox
              ariaLabel="종류"
              value={value}
              options={PRODUCT_TYPE_OPTIONS}
              disabled={disabled}
              onChange={(v) => handleFieldChange("productType", v)}
            />
          ),
          renderValue: () => (item ? (PRODUCT_TYPE_LABEL[item.productType as ProductType] ?? "-") : "-"),
        },
        {
          label: "품목구분",
          key: "category",
          editable: true,
          renderEditor: (value, _onChange, disabled) => (
            <SelectBox
              ariaLabel="품목구분"
              value={value}
              options={CATEGORY_OPTIONS}
              disabled={disabled}
              onChange={(v) => handleFieldChange("category", v)}
            />
          ),
          renderValue: () => (item ? (CATEGORY_LABEL[item.category as ItemCategory] ?? "-") : "-"),
        },
        // 단독생산 전용 여부 (1이면 수주 산출라인에서 다른 품목과 조합 불가)
        {
          label: "단독생산 전용",
          key: "soleProductionYn",
          editable: true,
          renderEditor: (value, _onChange, disabled) => (
            <SelectBox
              ariaLabel="단독생산 전용"
              value={value}
              options={SOLE_PRODUCTION_OPTIONS}
              disabled={disabled}
              onChange={(v) => handleFieldChange("soleProductionYn", v)}
            />
          ),
          renderValue: () => (item ? (SOLE_PRODUCTION_LABEL[item.soleProductionYn as SoleProductionYn] ?? "-") : "-"),
        },
      ],
    },
  ];

  // 공정 옵션 목록 조회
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

  // 품목 상세 조회
  useEffect(() => {
    let isMounted = true;

    const fetchItemDetail = async () => {
      if (!itemCode) return;
      setIsLoading(true);

      try {
        const response = await ItemApi.getDetail(itemCode);
        const itemData = response.data;

        if (itemData && isMounted) {
          setItem(itemData);
          setForm({
            itemCode: itemData.itemCode,
            productType: itemData.productType?.toString() ?? "",
            category: itemData.category?.toString() ?? "",
            itemNm: itemData.itemNm || "",
            unit: itemData.unit || "",
            standard: toIntFieldText(itemData.standard),
            packageUnitQty: toIntFieldText(itemData.packageUnitQty),
            // 단독생산 전용 여부 (값이 없으면 0)
            soleProductionYn: itemData.soleProductionYn?.toString() ?? "0",
            useYn: itemData.useYn || "",
            createdAt: formatDateTime(itemData.createdAt),
          });

          loadRoutings(itemData.routings);
        }
      } catch (error) {
        console.error("품목 상세 조회 실패:", error);
        if (isMounted) {
          alert("상세 정보를 불러오는 중 오류가 발생했습니다.");
          navigate({ pathname: "/master/items", search: location.search });
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchItemDetail();

    return () => {
      isMounted = false;
    };
  }, [itemCode, navigate, location.search]);

  // 수정 취소 시(또는 저장 후) 서버 기준 값으로 폼/라우팅/자재 복원
  useEffect(() => {
    if (item && !isEditing) {
      setForm({
        itemCode: item.itemCode,
        productType: item.productType?.toString() ?? "",
        category: item.category?.toString() ?? "",
        itemNm: item.itemNm || "",
        unit: item.unit || "",
        standard: toIntFieldText(item.standard),
        packageUnitQty: toIntFieldText(item.packageUnitQty),
        // 단독생산 전용 여부 복원
        soleProductionYn: item.soleProductionYn?.toString() ?? "0",
        useYn: item.useYn || "",
        createdAt: formatDateTime(item.createdAt),
      });

      // [중복 공정 지원] 단계 + 단계별 자재를 서버 기준으로 한 번에 복원
      loadRoutings(item.routings);

      // 서버 기준으로 되돌렸으므로 임시 보관분은 폐기
      removedRoutingsRef.current = null;
    }
  }, [isEditing, item]);

  // 라우팅 목록이 바뀔 때 선택 인덱스 보정 (등록 페이지와 동일한 로직)
  useEffect(() => {
    if (routings.length === 0) {
      setSelectedIndex(null);
    } else if (selectedIndex === null || selectedIndex >= routings.length) {
      setSelectedIndex(0);
    }
  }, [routings.length, selectedIndex]);

  // 선택된 항목으로 스크롤 (수정 모드에서만 의미 있음)
  useEffect(() => {
    if (isEditing && selectedIndex !== null && routingItemRefs.current[selectedIndex]) {
      routingItemRefs.current[selectedIndex]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [selectedIndex, isEditing]);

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
    setTempSelectedCodes(routings.map((r) => r.operCode));
    setIsModalOpen(true);
  };

  const handleConfirmModal = () => {
    if (!syncRoutings(tempSelectedCodes)) return;
    setIsModalOpen(false);
  };

  const validateForm = (): boolean => {
    const selectedCategory = form.category !== "" ? (Number(form.category) as ItemCategory) : null;

    if (parseStandard(form.standard ?? "") === undefined) {
      alert(STANDARD_ERROR);
      return false;
    }

    if (parsePackageUnitQty(form.packageUnitQty ?? "") === undefined) {
      alert(PACKAGE_UNIT_QTY_ERROR);
      return false;
    }

    // 완제품(2)만 공정 라우팅 필수 / 반제품(1)은 선택 / 원료(0)는 사용 불가
    //    ※ 공정별 자재 IN/OUT 최소 건수 및 "라우팅 전체 투입자재 1건 이상" 검증은 백엔드에서 처리
    if (selectedCategory === 2 && routings.length === 0) {
      alert("완제품은 공정 라우팅을 최소 1개 이상 설정해야 합니다.");
      return false;
    }

    return true;
  };

  const handleSave = async () => {
    if (!item || isUpdating) return;
    if (!validateForm()) return;

    setIsUpdating(true);
    try {
      const selectedCategory = form.category !== "" ? (Number(form.category) as ItemCategory) : null;

      // 반제품(1)·완제품(2)만 라우팅 전송 가능 (원료(0)는 null)
      const isRoutingAllowedOnSave = selectedCategory === 1 || selectedCategory === 2;

      const updatePayload: ItemUpdateRequest = {
        productType:
          form.productType !== "" && form.productType != null ? (Number(form.productType) as ProductType) : null,
        category: selectedCategory,
        itemNm: form.itemNm?.trim() ? form.itemNm.trim() : null,
        unit: form.unit?.trim() ? form.unit.trim() : null,
        standard: parseStandard(form.standard ?? "") ?? null,
        packageUnitQty: parsePackageUnitQty(form.packageUnitQty ?? "") ?? null,
        // 단독생산 전용 여부 (0/1)
        soleProductionYn: (Number(form.soleProductionYn) === 1 ? 1 : 0) as SoleProductionYn,
        // 완제품만 → 반제품·완제품. 반제품은 공정이 0건이면 빈 배열 전송
        routings: isRoutingAllowedOnSave
          ? routings.map((r) => ({
              operCode: r.operCode?.trim() || null,
              operSeq: r.operSeq ?? 1,
              finalYn: r.finalYn || "N",
              // [중복 공정 지원] operCode 로 맵을 조회하지 않고 "그 단계 자신의" 자재를 전송
              materials: toMaterialRequests(r.materials),
            }))
          : null,
      };

      const response = await ItemApi.update(item.itemCode, updatePayload);

      alert(response.message || "수정되었습니다.");

      const updated = response.data;
      setItem((prev) =>
        prev
          ? {
              ...prev,
              productType: updated?.productType ?? updatePayload.productType ?? prev.productType,
              category: updated?.category ?? updatePayload.category ?? prev.category,
              itemNm: updated && "itemNm" in updated ? (updated.itemNm ?? "") : (updatePayload.itemNm ?? ""),
              unit: updated && "unit" in updated ? (updated.unit ?? "") : (updatePayload.unit ?? ""),
              standard: updated && "standard" in updated ? (updated.standard ?? null) : (updatePayload.standard ?? null),
              packageUnitQty:
                updated && "packageUnitQty" in updated
                  ? (updated.packageUnitQty ?? null)
                  : (updatePayload.packageUnitQty ?? null),
              // 단독생산 전용 여부 반영
              soleProductionYn: updated?.soleProductionYn ?? updatePayload.soleProductionYn ?? prev.soleProductionYn,
              routings: updatePayload.routings
                ? routings.map((r) => ({
                    routingId: 0,
                    itemCode: prev.itemCode,
                    operCode: r.operCode,
                    operSeq: r.operSeq,
                    finalYn: r.finalYn,
                    // [중복 공정 지원] 저장한 "단계별" 자재를 상세 데이터에도 반영 (취소/읽기 모드 복원 시 사용)
                    materials: r.materials.map((m) => ({
                      routingMtrlId: 0,
                      itemCode: m.itemCode,
                      itemNm: m.itemNm,
                      unit: m.unit,
                      ioType: m.ioType,
                      // 계획 수율(%) - OUT 자재만 값이 있을 수 있음, 미확정이면 null
                      yieldRate: m.yieldRate ?? null,
                    })),
                  }))
                : [],
            }
          : null,
      );

      setIsEditing(false);
    } catch (err) {
      console.error("품목 수정 실패:", err);
      const errorMessage = axios.isAxiosError(err) ? err.response?.data?.message : null;
      alert(errorMessage || "수정에 실패했습니다.");
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDelete = async () => {
    if (!item || isDeleting) return;

    const confirmed = window.confirm(`${item.itemNm ?? item.itemCode} 품목을 삭제하시겠습니까?`);
    if (!confirmed) return;

    setIsDeleting(true);
    try {
      await ItemApi.delete(item.itemCode);
      alert("품목이 삭제되었습니다.");
      navigate({ pathname: "/master/items", search: location.search });
    } catch (error) {
      console.error("품목 삭제 실패:", error);
      const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
      alert(message || "품목 삭제에 실패했습니다.");
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <section className="screenStack">
        <div className="detailCard">
          <div className="flex justify-center p-10">
            <Spinner />
          </div>
        </div>
      </section>
    );
  }

  if (!item) return null;

  const currentCategory = isEditing ? form.category : item.category?.toString();
  // 완제품(2): 라우팅 필수
  const isRoutingRequired = currentCategory === "2";
  // 반제품(1)·완제품(2): 라우팅 사용 가능 / 원료(0): 사용 불가
  const isRoutingAllowed = currentCategory === "1" || currentCategory === "2";
  const selectedRouting = selectedIndex !== null && routings[selectedIndex] ? routings[selectedIndex] : null;
  const selectedMatchedOp = selectedRouting ? operations.find((op) => op.operCode === selectedRouting.operCode) : null;
  // G(수율 확정 지점)도 최종 계열로 강조 표시
  const isSelectedFinal = selectedRouting ? selectedRouting.finalYn === "Y" || selectedRouting.finalYn === "G" : false;

  return (
    <section className="screenStack">
      <DetailLayout
        title={item.itemNm}
        subtitle={
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span>{form.itemCode}</span>
            <Badge tone={form.useYn === "Y" ? "good" : "muted"}>{form.useYn === "Y" ? "사용" : "미사용"}</Badge>
          </div>
        }
        meta={`등록일자 ${form.createdAt}`}
        sections={sections}
        form={form}
        isEditing={isEditing}
        isBusy={isBusy}
        onChangeField={handleFieldChange}
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
        footerLeft={
          isEditing &&
          item.useYn === "Y" && (
            <button type="button" className="btnDanger" onClick={handleDelete} disabled={isBusy}>
              {isDeleting ? "삭제 처리 중..." : "품목 삭제"}
            </button>
          )
        }
        footerRight={
          isEditing ? (
            <>
              <button type="button" className="ghostButton" onClick={() => setIsEditing(false)} disabled={isBusy}>
                취소
              </button>
              <button type="button" className="primaryButton" onClick={handleSave} disabled={isBusy}>
                {isUpdating ? "저장 중..." : "저장"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="ghostButton"
                onClick={() => navigate({ pathname: "/master/items", search: location.search })}
                disabled={isBusy}
              >
                목록
              </button>
              <button type="button" className="primaryButton" onClick={() => setIsEditing(true)} disabled={isBusy}>
                수정
              </button>
            </>
          )
        }
      >
        {/* 공정 라우팅 영역 */}
        {/* 원료는 숨김 / 완제품은 항상 표시 / 반제품은 수정 모드이거나 등록된 공정이 있을 때 표시 */}
        {isRoutingAllowed && (isRoutingRequired || isEditing || (routings && routings.length > 0)) && (
          <div className="routingSection">
            <div className="routing-header-wrapper">
              <label className="requiredLabel routing-header-label">
                공정 라우팅 설정 {isRoutingRequired && isEditing && <span className="required">*</span>}
                {/* 반제품은 선택 입력 */}
                {!isRoutingRequired && isEditing && (
                  <span style={{ marginLeft: 4, fontWeight: 400, opacity: 0.6 }}>(선택)</span>
                )}
              </label>
              <div className="routing-header-right">
                <span className="routing-count-text">총 {routings.length}단계</span>
                {isEditing && (
                  <button type="button" className="miniButton primary" disabled={isBusy} onClick={handleOpenModal}>
                    + 공정 선택 / 추가
                  </button>
                )}
              </div>
            </div>

            {isEditing && (
              <div className="routing-guide-text">
                <ul>
                  <li>드래그 또는 화살표로 순서를 바꾸고, 항목을 선택하면 우측에서 상세 편집합니다.</li>
                  <li>마지막 공정이 최종공정이며, 최종공정이 바뀌면 해당 공정의 투입/산출 자재는 초기화됩니다.</li>
                  <li>같은 공정을 여러 단계로 추가할 수 있고, 자재는 단계별로 따로 관리됩니다.</li>
                  <li>
                    마지막이 아닌 공정에서 최종 산출물의 수율이 확정되면 <strong>수율 확정 지점</strong>으로
                    지정하세요.
                  </li>
                </ul>
              </div>
            )}

            {routings.length === 0 ? (
              <div className="routingEmptyBox">
                {isEditing
                  ? "선택된 공정이 없습니다. [+ 공정 선택 / 추가] 버튼을 눌러주세요."
                  : "등록된 공정 라우팅이 없습니다."}
              </div>
            ) : isEditing ? (
              /* ===== 수정 모드: 좌측 공정 리스트 + 우측 상세 패널 ===== */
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
                        tabIndex={0}
                        aria-current={isSelected ? "true" : undefined}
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
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedIndex(index);
                          }
                        }}
                        className={`routing-list-item ${isSelected ? "is-selected" : ""} ${
                          isDragOver ? "is-drag-over" : ""
                        } ${isDragged ? "is-dragged" : ""}`}
                      >
                        <div className="routing-item-left">
                          <span
                            className={`routing-drag-handle ${isDragged ? "is-dragging" : ""}`}
                            title="드래그하여 순서 변경"
                          >
                            ⠿
                          </span>
                          <span className="routing-seq">{String(route.operSeq ?? index + 1).padStart(2, "0")}</span>
                          <span className="routing-code-wrap">
                            <Badge tone="info">{route.operCode}</Badge>
                          </span>
                          <span className="routing-oper-nm" title={matchedOp ? matchedOp.operNm : ""}>
                            {matchedOp ? matchedOp.operNm : ""}
                          </span>
                        </div>

                        <div className="routing-item-right">
                          <span className={`routing-type-badge ${isFinal ? "is-final" : ""}`}>
                            {getRoutingTypeLabel(route.finalYn, matchedOp)}
                          </span>

                          <div className="routing-arrow-group">
                            <button
                              type="button"
                              className="routing-arrow-btn"
                              disabled={index === 0 || isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (handleMoveRouting(index, index - 1)) {
                                  setSelectedIndex(index - 1);
                                }
                              }}
                              title="위로 이동"
                              aria-label={`${matchedOp ? matchedOp.operNm : route.operCode} 위로 이동`}
                            >
                              <ChevronUpIcon className="routing-arrow-icon" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="routing-arrow-btn"
                              disabled={index === routings.length - 1 || isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (handleMoveRouting(index, index + 1)) {
                                  setSelectedIndex(index + 1);
                                }
                              }}
                              title="아래로 이동"
                              aria-label={`${matchedOp ? matchedOp.operNm : route.operCode} 아래로 이동`}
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
                      {/* STEP 카드 (앞으로/뒤로 이동 버튼 포함) */}
                      <div className="routing-step-card">
                        <div className="routing-step-badge">
                          <div className="routing-step-badge-title">STEP</div>
                          <div className="routing-step-badge-num">{String(selectedIndex + 1).padStart(2, "0")}</div>
                        </div>
                        <div className="routing-step-info">
                          <div className="routing-step-info-nm">
                            {selectedMatchedOp ? selectedMatchedOp.operNm : selectedRouting.operCode}
                          </div>
                          <div className="routing-step-info-code">{selectedRouting.operCode}</div>
                        </div>
                        <div className="routing-step-move">
                          <button
                            type="button"
                            className="routing-icon-btn"
                            title="앞으로 이동"
                            aria-label="이 공정을 앞으로 이동"
                            disabled={selectedIndex === 0 || isBusy}
                            onClick={() => {
                              if (handleMoveRouting(selectedIndex, selectedIndex - 1)) {
                                setSelectedIndex(selectedIndex - 1);
                              }
                            }}
                          >
                            <ChevronUpIcon className="routing-arrow-icon" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="routing-icon-btn"
                            title="뒤로 이동"
                            aria-label="이 공정을 뒤로 이동"
                            disabled={selectedIndex === routings.length - 1 || isBusy}
                            onClick={() => {
                              if (handleMoveRouting(selectedIndex, selectedIndex + 1)) {
                                setSelectedIndex(selectedIndex + 1);
                              }
                            }}
                          >
                            <ChevronDownIcon className="routing-arrow-icon" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/*
                          공정구분은 읽기 전용 표시 (Y 는 마지막 공정으로 자동 지정)
                          마지막 공정(Y)은 자동 지정 안내만, 그 외 공정은 "수율 확정 지점(G)" 체크박스 제공
                          - 체크하면 해당 공정에서도 최종 산출물(완제품/자기 자신)을 산출 자재로 추가하고 수율 입력 가능
                      */}
                      <div className="routing-step-meta">
                        <div className="routing-step-meta-item">
                          <span className="routing-meta-label">공정구분</span>
                          <span
                            className={`routing-type-badge ${isSelectedFinal ? "is-final" : ""}`}
                            title="마지막 공정이 자동으로 최종공정이 됩니다"
                          >
                            {getRoutingTypeLabel(selectedRouting.finalYn, selectedMatchedOp) || "-"}
                          </span>
                        </div>

                        {selectedRouting.finalYn === "Y" ? (
                          <span className="routing-step-note">마지막 공정이 자동으로 최종공정입니다</span>
                        ) : (
                          <label className="routing-check">
                            <input
                              type="checkbox"
                              checked={selectedRouting.finalYn === "G"}
                              disabled={isBusy}
                              onChange={(e) => setYieldPoint(selectedRouting.rowKey, e.target.checked)}
                            />
                            수율 확정 지점 (일반공정 최종)
                          </label>
                        )}
                      </div>

                      {/* 이 "단계"의 투입(IN) / 산출(OUT) 자재 (+ 산출 자재 수율) */}
                      {/* [중복 공정 지원] resetKey / materials / onChange 모두 operCode 가 아닌 단계(rowKey) 기준 */}
                      <RoutingMaterialSection
                        resetKey={selectedRouting.rowKey}
                        materials={selectedRouting.materials}
                        onChange={(next) => setStepMaterials(selectedRouting.rowKey, next)}
                        excludeItemCode={item.itemCode}
                        productType={item.productType}
                        finalYn={selectedRouting?.finalYn ?? "N"}
                        currentItem={{
                          itemCode: item.itemCode,
                          itemNm: form.itemNm?.trim() || item.itemNm || "",
                          unit: form.unit?.trim() || item.unit || "",
                        }}
                        disabled={isBusy}
                      />

                      <button
                        type="button"
                        className="routing-delete-btn"
                        disabled={isBusy}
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
            ) : (
              /* ===== 읽기 모드: 좌측 리스트만 전체 폭으로 표시 ===== */
              <div className="routing-list-container">
                {routings.map((route, index) => {
                  const matchedOp = operations.find((op) => op.operCode === route.operCode);
                  // G(수율 확정 지점)도 최종 계열로 강조 표시
                  const isFinal = route.finalYn === "Y" || route.finalYn === "G";
                  // 읽기 모드에서도 공정별 투입/산출 자재를 요약 표시
                  // [중복 공정 지원] operCode 맵 조회 대신 "이 단계"의 자재를 표시 (이송 단계마다 다르게 보임)
                  const mats = route.materials;
                  const inMats = mats.filter((m) => m.ioType === "IN");
                  const outMats = mats.filter((m) => m.ioType === "OUT");

                  return (
                    <div key={route.rowKey} className="routing-list-item is-readonly">
                      <div className="routing-item-left">
                        <span className="routing-seq">{String(route.operSeq ?? index + 1).padStart(2, "0")}</span>
                        <span className="routing-code-wrap">
                          <Badge tone="info">{route.operCode}</Badge>
                        </span>
                        <span className="routing-oper-nm" title={matchedOp ? matchedOp.operNm : ""}>
                          {matchedOp ? matchedOp.operNm : ""}
                        </span>
                      </div>

                      {mats.length > 0 && (
                        <div className="routing-mtrl-summary">
                          {inMats.length > 0 && (
                            <div className="routing-mtrl-summary-group">
                              <span className="routing-mtrl-summary-tag is-in">IN</span>
                              {inMats.map((m) => (
                                <span key={`IN-${m.itemCode}`} className="routing-mtrl-chip is-in" title={m.itemCode}>
                                  {m.itemNm}
                                  {m.unit && <small>{m.unit}</small>}
                                </span>
                              ))}
                            </div>
                          )}
                          {outMats.length > 0 && (
                            <div className="routing-mtrl-summary-group">
                              <span className="routing-mtrl-summary-tag is-out">OUT</span>
                              {outMats.map((m) => (
                                <span key={`OUT-${m.itemCode}`} className="routing-mtrl-chip is-out" title={m.itemCode}>
                                  {m.itemNm}
                                  {m.unit && <small>{m.unit}</small>}
                                  {/* 산출 자재의 계획 수율(%) 표시 (미확정이면 숨김) */}
                                  {m.yieldRate != null && <small>{m.yieldRate}%</small>}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="routing-item-right">
                        <span className={`routing-type-badge ${isFinal ? "is-final" : ""}`}>
                          {getRoutingTypeLabel(route.finalYn, matchedOp)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </DetailLayout>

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