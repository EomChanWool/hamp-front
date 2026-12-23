import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import axios from "axios";
import {
  SalesOrderApi,
  type SalesOrderCreateRequest
} from "@/api/sales/SalesOrder";
import { BP_DIVISION, BusinessPartnerApi } from "@/api/sales/BusinessPartner";
import { ItemApi, type ItemOptionResponse } from "@/api/master/Item";
import { NumberInput } from "@/components/common/NumberInput";
import { focusField } from "@/utils/common";
import { SelectBox, type SelectBoxOption } from "@/components/common/SelectBox";
import { SalesOrderAllocationSection } from "@/components/common/SalesOrderAllocationSection";
import {
  DEFAULT_OIL_PERCENT,
  DEFAULT_POWDER_PERCENT,
  RAW_ITEM_CODE,
  buildAllocationLines,
  type AllocationPercents,
} from "@/utils/salesOrderAllocation";
import "@/pages/layout/Layout.css";

type SalesOrderCreateForm = Omit<SalesOrderCreateRequest, "lines">;

// 거래처 · 투입수량 · 가공비 (투입원료는 헴프 원물 고정)
const REQUIRED_TOTAL = 3;

// 오늘 날짜(YYYY-MM-DD, 사용자 PC 로컬 기준) - toISOString()은 UTC라 한국 오전 9시 전에는 어제로 나온다
const getToday = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
};

export function SeedSalesOrderCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 폼 상태 관리
  const [form, setForm] = useState<SalesOrderCreateForm>({
    bpCode: "",
    dueDate: "",
    note: "",
    itemCode: RAW_ITEM_CODE,
    orderQty: null,
    orderAmount: null,
  });
  // 오차범위는 선택 입력 (비우면 저장할 때 0%로 보낸다)
  const [toleranceRate, setToleranceRate] = useState<number | null>(null);
  const [percents, setPercents] = useState<AllocationPercents>({
    oilPercent: DEFAULT_OIL_PERCENT,
    powderPercent: DEFAULT_POWDER_PERCENT,
  });
  // 투입수량 없이 생산 배분 비율 조작을 마치면 alert 후 투입수량 칸으로 포커스 - 투입수량을 넣기 전까지 한 번만
  // (같은 순간에 조작 종료가 겹쳐도 한 번만 뜨도록 렌더와 무관한 ref로 막는다)
  const qtyInputRef = useRef<HTMLInputElement>(null);
  const bpSelectRef = useRef<HTMLButtonElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const dueDateInputRef = useRef<HTMLInputElement>(null);
  const qtyAlertShownRef = useRef(false);
  // 등록을 한 번 눌러 필수값 검증에 걸린 뒤부터 비어 있는 필수 칸을 빨갛게 표시
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);

  const handleNeedRawWeight = () => {
    if (qtyAlertShownRef.current) return;
    qtyAlertShownRef.current = true;
    alert("생산 배분을 계산하려면 투입수량을 먼저 입력해주세요.");
    focusField(qtyInputRef.current);
  };

  const [businessPartnerOptions, setBusinessPartnerOptions] = useState<any[]>([]);
  const [rawItemOptions, setRawItemOptions] = useState<ItemOptionResponse[]>([]);

  // 옵션 목록 조회 함수
  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const [bpRes, rawItemRes] = await Promise.all([
          BusinessPartnerApi.getOptions(BP_DIVISION.FOOD),
          ItemApi.getOptions({ category: [0] }),
        ]);
        setBusinessPartnerOptions(bpRes.data ?? []);
        setRawItemOptions(rawItemRes.data ?? []);
      } catch (error) {
        console.error("옵션 목록 조회 실패:", error);
      }
    };
    fetchOptions();
  }, []);

  // SelectBox용 옵션 (이름 + 코드 2줄 표기)
  const bpSelectOptions = useMemo<SelectBoxOption[]>(
    () =>
      businessPartnerOptions.map((opt) => ({
        value: opt.bpCode,
        label: opt.bpNm ?? opt.bpCode,
        description: opt.bpCode,
      })),
    [businessPartnerOptions]
  );

  const handleChange = (key: keyof SalesOrderCreateForm, value: any) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const missingRequired = {
    bpCode: !form.bpCode,
    orderQty: form.orderQty == null,
    orderAmount: form.orderAmount == null,
  };
  const isInvalid = (key: keyof typeof missingRequired) => (showRequiredErrors && missingRequired[key]) || undefined;

  // 납기일자는 선택 입력 - 입력했다면 등록일(오늘) 이후여야 한다 (당일 허용)
  const today = getToday();
  const isDueDatePast = !!form.dueDate && form.dueDate < today;

  const handleCancel = () => {
    const queryString = searchParams.toString();
    navigate(queryString ? `/seed-sales/sales-order?${queryString}` : "/seed-sales/sales-order");
  };

  const handleSubmit = async (e: SyntheticEvent) => {
    e.preventDefault();

    // 비어 있거나 잘못 입력된 첫 칸을 안내하고 그 칸으로 이동
    const firstInvalid = (
      [
        { invalid: missingRequired.bpCode, ref: bpSelectRef, message: "거래처를 선택해주세요." },
        {
          // 연·월·일 중 일부만 입력한 상태 (값이 빈 문자열로 들어와 미입력으로 저장되는 것을 막는다)
          invalid: dueDateInputRef.current?.validity.badInput ?? false,
          ref: dueDateInputRef,
          message: "납기일자를 올바르게 입력해주세요.",
        },
        { invalid: isDueDatePast, ref: dueDateInputRef, message: "납기일자는 등록일(오늘) 이전으로 입력할 수 없습니다." },
        { invalid: missingRequired.orderQty, ref: qtyInputRef, message: "투입수량을 입력해주세요." },
        { invalid: missingRequired.orderAmount, ref: amountInputRef, message: "가공비를 입력해주세요." },
      ] as const
    ).find((field) => field.invalid);
    if (firstInvalid) {
      setShowRequiredErrors(true);
      alert(firstInvalid.message);
      focusField(firstInvalid.ref.current);
      return;
    }

    const payload: SalesOrderCreateRequest = {
      ...form,
      itemCode: form.itemCode || null,
      toleranceRate: toleranceRate ?? 0, // 미입력이면 0%로 저장
      // 시뮬레이션 응답을 기다리지 않고 현재 입력된 비율로 보낸다 (그룹별 합은 항상 100)
      lines: buildAllocationLines(percents),
    };

    setIsSubmitting(true);
    try {
      await SalesOrderApi.create(payload);
      alert("성공적으로 등록되었습니다.");
      navigate("/seed-sales/sales-order", { replace: true });
    } catch (error) {
      console.error("수주 등록 실패:", error);
      const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
      alert(message || "수주 등록 중 오류가 발생했습니다.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---- 요약 패널용 파생 값 ----
  const selectedBp = businessPartnerOptions.find((opt) => opt.bpCode === form.bpCode);
  const selectedRawItem = rawItemOptions.find((opt) => opt.itemCode === form.itemCode);
  const rawUnit = selectedRawItem?.unit ?? "";

  const rawItemLabel = selectedRawItem
    ? `${selectedRawItem.itemNm ?? selectedRawItem.itemCode} (${selectedRawItem.itemCode})`
    : RAW_ITEM_CODE;

  const requiredDone = [form.bpCode, form.orderQty, form.orderAmount].filter(
    (v) => v !== "" && v != null
  ).length;

  const summaryRows: { label: string; value: string }[] = [
    { label: "거래처", value: selectedBp ? (selectedBp.bpNm ?? selectedBp.bpCode) : "" },
    { label: "납기일자", value: form.dueDate ?? "" },
    {
      label: "투입원료",
      value: selectedRawItem?.itemNm ?? RAW_ITEM_CODE,
    },
    {
      label: "투입수량",
      value:
        form.orderQty != null
          ? `${form.orderQty.toLocaleString("ko-KR")}${rawUnit ? ` ${rawUnit}` : ""}`
          : "",
    },
    {
      label: "오차범위",
      value: `${toleranceRate ?? 0}%`,
    },
    {
      label: "가공비",
      value: form.orderAmount != null ? `${form.orderAmount.toLocaleString("ko-KR")}원` : "",
    },
    {
      label: "원물 배분",
      value: `오일 ${percents.oilPercent}% · 씨드 ${100 - percents.oilPercent}%`,
    },
    {
      label: "헴프박 배분",
      value: `분말 ${percents.powderPercent}% · 농축 ${100 - percents.powderPercent}%`,
    },
  ];

  return (
    <section className="screenStack">
      {/* 브라우저 기본 검증 말풍선 대신 handleSubmit의 안내를 사용 */}
      <form className="formPage" onSubmit={handleSubmit} noValidate>
        <div className="formPageHead">
          <h1 className="formPageTitle">신규 수주 등록</h1>
          <span className="formPageMeta">
            <span className="required" aria-hidden="true">*</span> 표시는 필수 입력 항목입니다
          </span>
        </div>

        <div className="formLayout">
          {/* ===== 좌측: 입력 섹션 카드 ===== */}
          <div className="formMain">
            {/* 1. 기본정보 */}
            <section className="formCard" aria-labelledby="order-sec-basic">
              <div className="formCardHead">
                <div>
                  <h2 className="formCardTitle" id="order-sec-basic">기본정보</h2>
                  <p className="formCardDesc">거래처와 납기 정보를 입력합니다.</p>
                </div>
              </div>

              <div className="formGrid">
                <div className="formField col4">
                  <label className="formLabel" htmlFor="order-bp">
                    거래처명 <span className="required" aria-hidden="true">*</span>
                  </label>
                  <SelectBox
                    ref={bpSelectRef}
                    id="order-bp"
                    value={form.bpCode}
                    options={bpSelectOptions}
                    placeholder="거래처를 선택해주세요"
                    searchPlaceholder="거래처명 또는 코드 검색"
                    searchable
                    disabled={isSubmitting}
                    invalid={isInvalid("bpCode")}
                    onChange={(v) => handleChange("bpCode", v)}
                  />
                </div>

                <div className="formField col2">
                  <label className="formLabel" htmlFor="order-due">납기일자</label>
                  <input
                    ref={dueDateInputRef}
                    id="order-due"
                    type="date"
                    className="formInput"
                    min={today}
                    aria-invalid={isDueDatePast || undefined}
                    value={form.dueDate ?? ""}
                    onChange={(e) => handleChange("dueDate", e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>

                <div className="formField col6">
                  <label className="formLabel" htmlFor="order-note">비고</label>
                  <input
                    id="order-note"
                    className="formInput"
                    placeholder="전달이 필요한 내용을 입력해주세요"
                    value={form.note ?? ""}
                    onChange={(e) => handleChange("note", e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>
              </div>
            </section>

            {/* 2. 투입원료 */}
            <section className="formCard" aria-labelledby="order-sec-input">
              <div className="formCardHead">
                <div>
                  <h2 className="formCardTitle" id="order-sec-input">투입원료</h2>
                  <p className="formCardDesc">가공에 투입할 원물의 수량과 가공비를 입력합니다.</p>
                </div>
              </div>

              <div className="formGrid">
                <div className="formField col3">
                  <label className="formLabel" htmlFor="order-item">투입원료</label>
                  {/* 생산 배분 시뮬레이션이 헴프 원물 기준으로 고정돼 있어 선택 없이 고정 표시 */}
                  <input
                    id="order-item"
                    className="formInput"
                    value={rawItemLabel}
                    readOnly
                    disabled
                  />
                </div>

                <div className="formField col3">
                  <label className="formLabel" htmlFor="order-qty">
                    투입수량 <span className="required" aria-hidden="true">*</span>
                  </label>
                  <NumberInput
                    ref={qtyInputRef}
                    id="order-qty"
                    className="formInput hasSuffix"
                    wrapClassName="formInputWrap"
                    suffix={rawUnit ? <span className="formInputSuffix">{rawUnit}</span> : undefined}
                    placeholder="0"
                    aria-invalid={isInvalid("orderQty")}
                    value={form.orderQty}
                    disabled={isSubmitting}
                    onValueChange={(qty) => {
                      handleChange("orderQty", qty);
                      if (qty != null && qty > 0) qtyAlertShownRef.current = false;
                    }}
                  />
                </div>

                <div className="formField col3">
                  <label className="formLabel" htmlFor="order-tolerance">오차범위</label>
                  <NumberInput
                    id="order-tolerance"
                    className="formInput hasSuffix"
                    wrapClassName="formInputWrap"
                    suffix={<span className="formInputSuffix">%</span>}
                    placeholder="0 ~ 100"
                    // 서버 허용 범위(0~100), DB decimal(12,2)
                    decimalScale={2}
                    max={100}
                    thousandSeparator={false}
                    value={toleranceRate}
                    disabled={isSubmitting}
                    onValueChange={setToleranceRate}
                  />
                </div>

                <div className="formField col3">
                  <label className="formLabel" htmlFor="order-amount">
                    가공비 <span className="required" aria-hidden="true">*</span>
                  </label>
                  <NumberInput
                    ref={amountInputRef}
                    id="order-amount"
                    className="formInput hasSuffix"
                    wrapClassName="formInputWrap"
                    suffix={<span className="formInputSuffix">원</span>}
                    aria-invalid={isInvalid("orderAmount")}
                    value={form.orderAmount}
                    disabled={isSubmitting}
                    onValueChange={(amount) => handleChange("orderAmount", amount)}
                  />
                </div>
              </div>
            </section>

            {/* 3·4. 생산 배분 (원물 RAW / 헴프박 PARK) */}
            <SalesOrderAllocationSection
              variant="form"
              rawWeight={form.orderQty ?? null}
              percents={percents}
              onChange={setPercents}
              disabled={isSubmitting}
              onNeedRawWeight={handleNeedRawWeight}
            />
          </div>

          {/* ===== 우측: 요약 + 액션 ===== */}
          <aside className="formCard formAside" aria-label="수주 요약">
            <h2 className="formCardTitle">수주 요약</h2>

            <div className="formProgress">
              <div className="formProgressText">
                <span>필수 입력</span>
                <strong>
                  {requiredDone}/{REQUIRED_TOTAL}
                </strong>
              </div>
              <div
                className="formProgressBar"
                role="progressbar"
                aria-label="필수 입력 진행률"
                aria-valuemin={0}
                aria-valuemax={REQUIRED_TOTAL}
                aria-valuenow={requiredDone}
              >
                <div
                  className="formProgressFill"
                  style={{ width: `${(requiredDone / REQUIRED_TOTAL) * 100}%` }}
                />
              </div>
            </div>

            <dl className="formSummaryList">
              {summaryRows.map((row) => (
                <div className="formSummaryRow" key={row.label}>
                  <dt>{row.label}</dt>
                  <dd className={row.value ? undefined : "isEmpty"}>{row.value || "미입력"}</dd>
                </div>
              ))}
            </dl>

            <div className="formActions">
              <button type="submit" className="primaryButton" disabled={isSubmitting}>
                {isSubmitting ? "등록 중..." : "등록"}
              </button>
              <button
                type="button"
                className="ghostButton"
                onClick={handleCancel}
                disabled={isSubmitting}
              >
                취소
              </button>
            </div>
          </aside>
        </div>
      </form>
    </section>
  );
}
