import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import axios from "axios";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import { Badge } from "@/components/common/Badge";
import { NumberInput } from "@/components/common/NumberInput";
import Spinner from "@/components/common/Spinner";
import { QrLabelPrintModal, type QrLabelItem } from "@/components/modal/QrLabelPrintModal";
import { formatDateTime } from "@/utils/common";
import {
  SeedGoodsReceiptApi,
  type SeedGoodsReceiptOrderSummaryResponse,
  type SeedGoodsReceiptResponse,
} from "@/api/ioSeed/SeedGoodsReceipt";
import type { StatusTone } from "@/types";
import "@components/table/Custable.css";
import "@/pages/page/ioSeed/ioSeed.css";

// 백엔드 status 값: 입고대기 / 미만입고 / 입고 / 초과입고 / 수주종료
const STATUS_OPTIONS = ["입고대기", "미만입고", "입고", "초과입고", "수주종료"];

const STATUS_TONE: Record<string, StatusTone> = {
  입고대기: "muted",
  미만입고: "info",
  입고: "good",
  초과입고: "danger",
  수주종료: "good",
};

const CLOSED_STATUS = "수주종료";

/** 수주 상세 펼침 시 입고 내역을 한 번에 받아오는 최대 건수 */
const RECEIPT_FETCH_SIZE = 1000;

type InlineForm = {
  receivedAt: string;
  receiptQty: string;
  note: string;
  boxQty: string;
};

type InlineEditing =
  | { mode: "create"; orderCode: string }
  | { mode: "edit"; orderCode: string; receiptId: number };

const EMPTY_FORM: InlineForm = { receivedAt: "", receiptQty: "", note: "", boxQty: "1" };

function nowDateTimeLocal(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

type ValidatedField = "receivedAt" | "receiptQty" | "boxQty";
type FormErrors = Partial<Record<ValidatedField, string>>;
const VALIDATED_FIELDS: ValidatedField[] = ["receivedAt", "receiptQty", "boxQty"];

function validateField(key: ValidatedField, state: InlineForm): string | undefined {
  if (key === "receivedAt") {
    return state.receivedAt ? undefined : "입고일시를 입력해주세요.";
  }
  if (key === "receiptQty") {
    if (state.receiptQty.trim() === "") return "입고수량을 입력해주세요.";
    const qty = Number(state.receiptQty);
    if (!Number.isFinite(qty) || qty <= 0) return "입고수량은 0보다 커야 합니다.";
    return undefined;
  }
  if (key === "boxQty") {
    if (state.boxQty.trim() === "") return "박스수를 입력해주세요.";
    const box = Number(state.boxQty);
    if (!Number.isInteger(box) || box < 1) return "박스수는 1 이상의 정수로 입력해주세요.";
    return undefined;
  }
}

function formatQty(value: number | null | undefined, unit: string | null | undefined) {
  const qty = (value ?? 0).toLocaleString();
  return unit ? `${qty} ${unit}` : qty;
}

// 폼은 문자열로 들고 있어 숫자 입력칸에 넘길 때만 바꾼다 (빈 값이면 null)
const toNumberOrNull = (value: string) => (value === "" ? null : Number(value));

function getErrorMessage(error: unknown, fallback: string) {
  const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
  return message || fallback;
}

/** 입고 1건의 박스 수 (라벨 매수). 값이 없으면 1장 */
function getBoxCount(receipt: SeedGoodsReceiptResponse) {
  return receipt.boxQty && receipt.boxQty > 0 ? receipt.boxQty : 1;
}

function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 입고 내역 행: 열고 닫을 때 슬라이드 (닫힘 애니메이션이 끝난 뒤 언마운트) */
const COLLAPSE_MS = 240;

function CollapsibleRow({
  open,
  colSpan,
  className,
  children,
}: {
  open: boolean;
  colSpan: number;
  className?: string;
  children: () => ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // 닫힌 상태(0fr)가 한 번 그려진 뒤에 펼쳐야 전환이 걸린다
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setExpanded(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setExpanded(false);
    const timer = window.setTimeout(() => setMounted(false), COLLAPSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!mounted) return null;

  return (
    <tr className={className}>
      <td colSpan={colSpan}>
        <div className={`seedInboundCollapse${expanded ? " is-expanded" : ""}`}>
          <div className="seedInboundCollapse__inner">{children()}</div>
        </div>
      </td>
    </tr>
  );
}

function EditIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M10.5 2.5L13.5 5.5M2.5 13.5L3 10.8L11.2 2.6C11.6 2.2 12.2 2.2 12.6 2.6L13.4 3.4C13.8 3.8 13.8 4.4 13.4 4.8L5.2 13L2.5 13.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M2.5 4.5H13.5M6 4.5V3C6 2.7 6.2 2.5 6.5 2.5H9.5C9.8 2.5 10 2.7 10 3V4.5M4 4.5L4.6 12.9C4.6 13.3 5 13.5 5.3 13.5H10.7C11 13.5 11.4 13.3 11.4 12.9L12 4.5M6.5 7V11M9.5 7V11"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SeedInboundManagePage() {
  const [summaries, setSummaries] = useState<SeedGoodsReceiptOrderSummaryResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchFilters, setSearchFilters] = useState({ orderCode: "", status: "" });
  const [refreshKey, setRefreshKey] = useState(0);

  const [expandedOrderCodes, setExpandedOrderCodes] = useState<string[]>([]);
  const [receiptsByOrder, setReceiptsByOrder] = useState<Record<string, SeedGoodsReceiptResponse[]>>({});
  const [loadingOrderCodes, setLoadingOrderCodes] = useState<string[]>([]);

  const [editing, setEditing] = useState<InlineEditing | null>(null);
  const [form, setForm] = useState<InlineForm>(EMPTY_FORM);
  const initialFormRef = useRef<InlineForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const receivedAtInputRef = useRef<HTMLInputElement>(null);
  const receiptQtyInputRef = useRef<HTMLInputElement>(null);
  const boxQtyInputRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);

  const [selectedReceiptIds, setSelectedReceiptIds] = useState<number[]>([]);
  const [isLabelModalOpen, setIsLabelModalOpen] = useState(false);
  const [isMarkingPrinted, setIsMarkingPrinted] = useState(false);

  // 언마운트 이후 상태 변경/알림 방지용
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const orderCodeRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLSelectElement>(null);

  const searchFields: SearchField[] = useMemo(
    () => [
      {
        type: "input",
        label: "수주코드",
        ref: orderCodeRef,
        name: "orderCode",
      },
      {
        type: "select",
        label: "상태",
        ref: statusRef,
        name: "status",
        options: [{ label: "전체", value: "" }, ...STATUS_OPTIONS.map((s) => ({ label: s, value: s }))],
      },
    ],
    [],
  );

  // refreshKey: 등록·수정·삭제·인쇄 후 재조회 트리거
  useEffect(() => {
    let ignore = false;
    const params: { orderCode?: string; status?: string } = {};
    if (searchFilters.orderCode) params.orderCode = searchFilters.orderCode;
    if (searchFilters.status) params.status = searchFilters.status;

    SeedGoodsReceiptApi.getOrderSummary(params)
      .then((response) => {
        if (!ignore) setSummaries(response.data ?? []);
      })
      .catch((error) => {
        if (ignore) return;
        console.error("수주별 원료 입고 현황 조회 실패:", error);
        window.alert(getErrorMessage(error, "데이터를 불러오는 중 오류가 발생했습니다."));
      })
      .finally(() => {
        if (!ignore) setIsLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [searchFilters, refreshKey]);

  const loadOrderReceipts = useCallback(async (orderCode: string) => {
    setLoadingOrderCodes((prev) => (prev.includes(orderCode) ? prev : [...prev, orderCode]));
    try {
      const response = await SeedGoodsReceiptApi.getList({ orderCode, page: 0, size: RECEIPT_FETCH_SIZE });
      // 서버 orderCode 검색이 부분 일치일 수 있어 해당 수주 건만 남긴다
      const content = (response.data?.content ?? []).filter((r) => r.orderCode === orderCode);
      setReceiptsByOrder((prev) => ({ ...prev, [orderCode]: content }));
    } catch (error) {
      console.error("입고 내역 조회 실패:", error);
      window.alert(getErrorMessage(error, "입고 내역을 불러오는 중 오류가 발생했습니다."));
    } finally {
      setLoadingOrderCodes((prev) => prev.filter((code) => code !== orderCode));
    }
  }, []);

  /** 저장·삭제·인쇄 후: 집계와 해당 수주 입고 내역을 다시 조회 */
  const refreshOrders = (orderCodes: string[]) => {
    setRefreshKey((prev) => prev + 1);
    Array.from(new Set(orderCodes)).forEach((code) => {
      void loadOrderReceipts(code);
    });
  };

  useEffect(() => {
    if (!editing) return;
    if (editing.mode === "create") receiptQtyInputRef.current?.focus();
    else receivedAtInputRef.current?.focus();
  }, [editing]);

  const isFormDirty = () => {
    if (!editing) return false;
    const initial = initialFormRef.current;
    return (
      form.receivedAt !== initial.receivedAt ||
      form.receiptQty !== initial.receiptQty ||
      form.boxQty !== initial.boxQty ||
      form.note !== initial.note
    );
  };

  const confirmDiscardEditing = () => {
    if (!isFormDirty()) return true;
    return window.confirm("입력 중인 내용이 있습니다. 계속하면 입력한 내용이 사라집니다.\n계속하시겠습니까?");
  };

  const resetViewState = () => {
    setIsLoading(true);
    setExpandedOrderCodes([]);
    setReceiptsByOrder({});
    setEditing(null);
    setForm(EMPTY_FORM);
    initialFormRef.current = EMPTY_FORM;
    setErrors({});
    setSelectedReceiptIds([]);
  };

  const handleSearch = () => {
    if (editing && isSaving) return;
    if (!confirmDiscardEditing()) return;
    setSearchFilters({
      orderCode: orderCodeRef.current?.value.trim() || "",
      status: statusRef.current?.value || "",
    });
    resetViewState();
  };

  const handleReset = () => {
    if (editing && isSaving) return;
    if (!confirmDiscardEditing()) return;
    if (orderCodeRef.current) orderCodeRef.current.value = "";
    if (statusRef.current) statusRef.current.value = "";
    setSearchFilters({ orderCode: "", status: "" });
    resetViewState();
  };

  const handleToggleOrder = (orderCode: string) => {
    if (expandedOrderCodes.includes(orderCode)) {
      const isEditingHere = editing?.orderCode === orderCode;
      // 저장 중에는 입력 행이 사라지지 않도록 접지 않는다
      if (isEditingHere && isSaving) return;
      // 접힌 수주 안에 입력 행이 숨어 다른 수주 버튼이 잠긴 채 남지 않도록 편집을 취소
      if (isEditingHere) {
        if (!confirmDiscardEditing()) return;
        setEditing(null);
        setForm(EMPTY_FORM);
        initialFormRef.current = EMPTY_FORM;
        setErrors({});
      }
      setExpandedOrderCodes((prev) => prev.filter((code) => code !== orderCode));
      return;
    }
    // 저장 중에는 편집 중인 수주가 닫히지 않도록 다른 수주를 열지 않는다
    if (editing && isSaving) return;
    // 한 번에 하나만 펼친다: 열려 있던 수주가 닫히며 입력 행이 숨지 않도록 편집을 취소
    if (editing) {
      if (!confirmDiscardEditing()) return;
      setEditing(null);
      setForm(EMPTY_FORM);
      initialFormRef.current = EMPTY_FORM;
      setErrors({});
    }
    setExpandedOrderCodes([orderCode]);
    if (!receiptsByOrder[orderCode]) void loadOrderReceipts(orderCode);
  };

  const handleStartCreate = (orderCode: string) => {
    if (editing || isSaving) return;
    const initial: InlineForm = { ...EMPTY_FORM, receivedAt: nowDateTimeLocal() };
    setForm(initial);
    initialFormRef.current = initial;
    setErrors({});
    setEditing({ mode: "create", orderCode });
  };

  const handleStartEdit = (receipt: SeedGoodsReceiptResponse) => {
    if (editing || isSaving || !receipt.orderCode) return;
    const initial: InlineForm = {
      receivedAt: receipt.receivedAt ? receipt.receivedAt.slice(0, 16) : "",
      receiptQty: String(receipt.receiptQty ?? ""),
      note: receipt.note ?? "",
      boxQty: String(receipt.boxQty ?? 1),
    };
    setForm(initial);
    initialFormRef.current = initial;
    setErrors({});
    setEditing({ mode: "edit", orderCode: receipt.orderCode, receiptId: receipt.receiptId });
  };

  const handleCancelEditing = () => {
    if (isSaving) return;
    setEditing(null);
    setForm(EMPTY_FORM);
    initialFormRef.current = EMPTY_FORM;
    setErrors({});
  };

  const updateForm = <K extends keyof InlineForm>(key: K, value: InlineForm[K]) => {
    const nextForm = { ...form, [key]: value };
    setForm(nextForm);
    if (key in errors) {
      const field = key as ValidatedField;
      const nextMessage = validateField(field, nextForm);
      setErrors((prev) => {
        if (prev[field] === nextMessage) return prev;
        const next = { ...prev };
        if (nextMessage) next[field] = nextMessage;
        else delete next[field];
        return next;
      });
    }
  };

  /** 저장 후 누적 입고수량이 계약 원료수량을 넘으면 확인. false 면 저장 중단 */
  const confirmOverReceipt = (summary: SeedGoodsReceiptOrderSummaryResponse, receiptQty: number) => {
    if (summary.orderQty == null || !editing) return true;

    const previousQty =
      editing.mode === "edit"
        ? (receiptsByOrder[editing.orderCode] ?? []).find((r) => r.receiptId === editing.receiptId)?.receiptQty ?? 0
        : 0;
    const nextReceivedQty = (summary.receivedQty ?? 0) - previousQty + receiptQty;
    const overQty = nextReceivedQty - summary.orderQty;
    if (overQty <= 0) return true;

    const overText = formatQty(overQty, summary.unit);
    if (form.note.trim()) {
      return window.confirm(
        `저장하면 누적 입고수량이 계약 원료수량보다 ${overText} 많아집니다.\n그대로 저장하시겠습니까?`,
      );
    }

    const proceed = window.confirm(
      `저장하면 누적 입고수량이 계약 원료수량보다 ${overText} 많아집니다.\n` +
        "비고에 초과 사유를 입력하지 않았습니다. 비고 없이 저장하시겠습니까?\n\n" +
        "[취소]를 누르면 비고 입력칸으로 이동합니다.",
    );
    if (!proceed) noteInputRef.current?.focus();
    return proceed;
  };

  const handleSaveInline = async (summary: SeedGoodsReceiptOrderSummaryResponse) => {
    if (!editing || isSaving) return;

    const nextErrors: FormErrors = {};
    for (const key of VALIDATED_FIELDS) {
      const message = validateField(key, form);
      if (message) nextErrors[key] = message;
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      const fieldRefs: Record<ValidatedField, RefObject<HTMLInputElement | null>> = {
        receivedAt: receivedAtInputRef,
        receiptQty: receiptQtyInputRef,
        boxQty: boxQtyInputRef,
      };
      const firstInvalid = VALIDATED_FIELDS.find((key) => nextErrors[key]);
      if (firstInvalid) fieldRefs[firstInvalid].current?.focus();
      return;
    }
    setErrors({});

    const receiptQty = Number(form.receiptQty);
    const boxQty = Number(form.boxQty);
    if (!confirmOverReceipt(summary, receiptQty)) return;

    const payload = {
      orderCode: editing.orderCode,
      receiptQty,
      boxQty,
      receivedAt: form.receivedAt,
      note: form.note.trim(),
    };

    setIsSaving(true);
    try {
      const response =
        editing.mode === "create"
          ? await SeedGoodsReceiptApi.create(payload)
          : await SeedGoodsReceiptApi.update(editing.receiptId, payload);
      window.alert(response.message || (editing.mode === "create" ? "등록되었습니다." : "수정되었습니다."));
      setEditing(null);
      setForm(EMPTY_FORM);
      initialFormRef.current = EMPTY_FORM;
      setErrors({});
      refreshOrders([editing.orderCode]);
    } catch (error) {
      console.error(editing.mode === "create" ? "등록 실패:" : "수정 실패:", error);
      window.alert(getErrorMessage(error, editing.mode === "create" ? "등록에 실패했습니다." : "수정에 실패했습니다."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (receipt: SeedGoodsReceiptResponse) => {
    if (deletingId !== null || editing || !receipt.orderCode) return;

    const confirmed = window.confirm(
      `[${receipt.orderCode}] ${receipt.receivedAt ? formatDateTime(receipt.receivedAt) : "-"} · ` +
        `${formatQty(receipt.receiptQty, receipt.unit)} 입고를 삭제하시겠습니까?`,
    );
    if (!confirmed) return;

    setDeletingId(receipt.receiptId);
    try {
      const response = await SeedGoodsReceiptApi.delete(receipt.receiptId);
      window.alert(response.message || "삭제되었습니다.");
      setSelectedReceiptIds((prev) => prev.filter((id) => id !== receipt.receiptId));
      refreshOrders([receipt.orderCode]);
    } catch (error) {
      console.error("삭제 실패:", error);
      window.alert(getErrorMessage(error, "삭제에 실패했습니다."));
    } finally {
      setDeletingId(null);
    }
  };

  const toggleReceiptSelection = (receiptId: number) => {
    setSelectedReceiptIds((prev) =>
      prev.includes(receiptId) ? prev.filter((id) => id !== receiptId) : [...prev, receiptId],
    );
  };

  const toggleOrderSelection = (orderCode: string, checked: boolean) => {
    const ids = (receiptsByOrder[orderCode] ?? []).map((r) => r.receiptId);
    setSelectedReceiptIds((prev) =>
      checked ? Array.from(new Set([...prev, ...ids])) : prev.filter((id) => !ids.includes(id)),
    );
  };

  const allReceipts = useMemo(() => Object.values(receiptsByOrder).flat(), [receiptsByOrder]);

  const selectedReceipts = useMemo(
    () => allReceipts.filter((r) => selectedReceiptIds.includes(r.receiptId)),
    [allReceipts, selectedReceiptIds],
  );

  const selectedLabelCount = selectedReceipts.reduce((sum, r) => sum + getBoxCount(r), 0);

  // 박스 수만큼 같은 바코드 라벨을 n/N 표기로 나눠 만든다
  const labelItems: QrLabelItem[] = useMemo(
    () =>
      selectedReceipts.flatMap((r) => {
        const boxCount = getBoxCount(r);
        const receivedAtText = r.receivedAt ? formatDateTime(r.receivedAt) : "-";
        return Array.from({ length: boxCount }, (_, i) => ({
          id: `${r.receiptId}-${i + 1}`,
          qrValue: r.barcode || String(r.receiptId),
          title: `${r.orderCode ?? "-"} · ${i + 1}/${boxCount} · ${receivedAtText}`,
          name: r.itemNm || "",
          code: r.itemCode,
          qty: r.receiptQty,
          qtyLabel: "입고수량",
          unit: r.unit || "",
        }));
      }),
    [selectedReceipts],
  );

  // 인쇄창이 닫힌 뒤 → 정상 출력 여부를 재확인하고, 확인한 경우에만 인쇄완료로 표시
  const handlePrinted = async () => {
    // 재확인 창이 떠 있는 동안 선택이 바뀌어도 처음 대상이 유지되도록 먼저 복사해 둔다
    const targets = selectedReceipts;
    if (targets.length === 0) return;

    const confirmed = window.confirm(
      `라벨이 정상 출력됐나요?\n[확인]을 누르면 선택한 ${targets.length}건(라벨 ${labelItems.length}장)이 인쇄완료로 바뀝니다.`,
    );
    if (!confirmed) return;

    setIsMarkingPrinted(true);
    try {
      await SeedGoodsReceiptApi.markPrinted(targets.map((r) => r.receiptId));
      // 응답을 기다리는 사이 화면을 벗어났다면 이후 알림/상태 변경 생략
      if (!mountedRef.current) return;

      window.alert("라벨 인쇄 완료로 표시했습니다.");
      setIsLabelModalOpen(false);
      setSelectedReceiptIds([]);
      refreshOrders(targets.map((r) => r.orderCode).filter((code): code is string => !!code));
    } catch (error) {
      if (!mountedRef.current) return;
      console.error("라벨 인쇄 완료 표시 실패:", error);
      window.alert(getErrorMessage(error, "라벨 인쇄 완료 표시에 실패했습니다."));
    } finally {
      if (mountedRef.current) setIsMarkingPrinted(false);
    }
  };

  /** 입력 행: 입고일시 · 입고수량 · 박스수 · 비고 · 라벨 · 관리 (읽기 행과 같은 순서) */
  const renderInlineInputs = (summary: SeedGoodsReceiptOrderSummaryResponse, labelCell: ReactNode) => (
    <>
      <div className="seedInboundField">
        <span className="seedInboundField__label">입고일시</span>
        <input
          ref={receivedAtInputRef}
          className="tableInput"
          type="datetime-local"
          aria-label="입고일시"
          aria-invalid={errors.receivedAt ? true : undefined}
          aria-describedby={errors.receivedAt ? "seed-inline-error-receivedAt" : undefined}
          value={form.receivedAt}
          onChange={(e) => updateForm("receivedAt", e.target.value)}
        />
        {errors.receivedAt && (
          <span id="seed-inline-error-receivedAt" className="seedInboundFieldError" role="alert">
            {errors.receivedAt}
          </span>
        )}
      </div>
      <div className="seedInboundField">
        <span className="seedInboundField__label">입고수량</span>
        <NumberInput
          ref={receiptQtyInputRef}
          className="tableInput seedInboundQtyInput"
          aria-label="입고수량"
          aria-invalid={errors.receiptQty ? true : undefined}
          aria-describedby={errors.receiptQty ? "seed-inline-error-receiptQty" : undefined}
          placeholder={summary.unit ?? "수량"}
          // DB decimal(12,2)
          decimalScale={2}
          value={toNumberOrNull(form.receiptQty)}
          onValueChange={(value) => updateForm("receiptQty", value == null ? "" : String(value))}
        />
        {errors.receiptQty && (
          <span id="seed-inline-error-receiptQty" className="seedInboundFieldError" role="alert">
            {errors.receiptQty}
          </span>
        )}
      </div>
      <div className="seedInboundField">
        <span className="seedInboundField__label">박스수</span>
        <NumberInput
          ref={boxQtyInputRef}
          className="tableInput seedInboundBoxInput"
          aria-label="박스수"
          aria-invalid={errors.boxQty ? true : undefined}
          aria-describedby={errors.boxQty ? "seed-inline-error-boxQty" : undefined}
          value={toNumberOrNull(form.boxQty)}
          onValueChange={(value) => updateForm("boxQty", value == null ? "" : String(value))}
        />
        {errors.boxQty && (
          <span id="seed-inline-error-boxQty" className="seedInboundFieldError" role="alert">
            {errors.boxQty}
          </span>
        )}
      </div>
      <div className="seedInboundField">
        <span className="seedInboundField__label">비고</span>
        <input
          ref={noteInputRef}
          className="tableInput"
          type="text"
          maxLength={255}
          aria-label="비고"
          placeholder="비고 입력"
          value={form.note}
          onChange={(e) => updateForm("note", e.target.value)}
        />
      </div>
      <div className="seedInboundField">
        <span className="seedInboundField__label">라벨</span>
        {labelCell}
      </div>
      <div className="rowActions">
        <button
          type="button"
          className="miniButton primary compact"
          disabled={isSaving}
          onClick={() => handleSaveInline(summary)}
        >
          {isSaving ? "저장 중" : "저장"}
        </button>
        <button type="button" className="miniButton danger" disabled={isSaving} onClick={handleCancelEditing}>
          취소
        </button>
      </div>
    </>
  );

  const renderLabelBadge = (printed: boolean) => (
    <Badge tone={printed ? "good" : "muted"}>{printed ? "인쇄완료" : "미인쇄"}</Badge>
  );

  const renderOrderDetail = (summary: SeedGoodsReceiptOrderSummaryResponse) => {
    const { orderCode } = summary;
    const receipts = receiptsByOrder[orderCode] ?? [];
    const isOrderLoading = loadingOrderCodes.includes(orderCode);
    const isCreatingHere = editing?.mode === "create" && editing.orderCode === orderCode;
    const allSelected = receipts.length > 0 && receipts.every((r) => selectedReceiptIds.includes(r.receiptId));
    const isClosed = summary.status === CLOSED_STATUS;

    return (
      <div className="seedInboundDetail" id={`seed-detail-${orderCode}`}>
        <div className="seedInboundDetail__head">
          <span className="seedInboundDetail__selectAll">
            <input
              type="checkbox"
              className="checkbox"
              aria-label={`${orderCode} 입고 전체 선택`}
              checked={allSelected}
              disabled={receipts.length === 0}
              onChange={(e) => toggleOrderSelection(orderCode, e.target.checked)}
            />
          </span>
          <span className="seedInboundDetail__title">
            입고 내역<span className="seedInboundDetail__count">총 {receipts.length}건</span>
          </span>
          <button
            type="button"
            className="miniButton primary"
            disabled={editing !== null || isSaving || isClosed}
            title={isClosed ? "수주종료 건은 입고를 추가할 수 없습니다." : undefined}
            onClick={() => handleStartCreate(orderCode)}
          >
            + 입고 추가
          </button>
        </div>

        {isOrderLoading && receipts.length === 0 ? (
          <p className="seedInboundDetail__empty">불러오는 중...</p>
        ) : (
          <ul className="seedInboundReceiptList">
            {receipts.length === 0 && !isCreatingHere && (
              <li className="seedInboundDetail__empty">
                등록된 입고가 없습니다.
              </li>
            )}
            {receipts.map((r) => {
              const isEditingRow = editing?.mode === "edit" && editing.receiptId === r.receiptId;
              if (isEditingRow) {
                return (
                  <li key={r.receiptId} className="seedInboundReceipt seedInboundReceipt--editing">
                    <span className="seedInboundCheckSpacer" />
                    {renderInlineInputs(summary, renderLabelBadge(r.labelPrinted))}
                  </li>
                );
              }
              const isDeleting = deletingId === r.receiptId;
              const disableRow = editing !== null || deletingId !== null;
              return (
                <li key={r.receiptId} className="seedInboundReceipt">
                  <span className="seedInboundCheck">
                    <input
                      type="checkbox"
                      className="checkbox"
                      aria-label={`입고 ${r.receiptId} 선택`}
                      checked={selectedReceiptIds.includes(r.receiptId)}
                      onChange={() => toggleReceiptSelection(r.receiptId)}
                    />
                  </span>
                  <div className="seedInboundField">
                    <span className="seedInboundField__label">입고일시</span>
                    <span className="seedInboundField__value">
                      {r.receivedAt ? formatDateTime(r.receivedAt) : "-"}
                    </span>
                  </div>
                  <div className="seedInboundField">
                    <span className="seedInboundField__label">입고수량</span>
                    <span className="seedInboundField__value">{formatQty(r.receiptQty, r.unit)}</span>
                  </div>
                  <div className="seedInboundField">
                    <span className="seedInboundField__label">박스</span>
                    <span className="seedInboundField__value">{getBoxCount(r)}박스</span>
                  </div>
                  <div className="seedInboundField">
                    <span className="seedInboundField__label">비고</span>
                    <span className="seedInboundField__value seedInboundField__value--note" title={r.note || undefined}>
                      {r.note || "-"}
                    </span>
                  </div>
                  {renderLabelBadge(r.labelPrinted)}
                  <div className="rowActions">
                    <button
                      type="button"
                      className="seedInboundIconBtn"
                      aria-label={`${r.receiptId}번 입고 수정`}
                      title="수정"
                      disabled={disableRow}
                      onClick={() => handleStartEdit(r)}
                    >
                      <EditIcon />
                    </button>
                    <button
                      type="button"
                      className="seedInboundIconBtn seedInboundIconBtn--danger"
                      aria-label={isDeleting ? "삭제 중" : `${r.receiptId}번 입고 삭제`}
                      aria-busy={isDeleting || undefined}
                      title="삭제"
                      disabled={disableRow}
                      onClick={() => handleDelete(r)}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </li>
              );
            })}
            {isCreatingHere && (
              <li className="seedInboundReceipt seedInboundReceipt--editing">
                <span className="seedInboundCheckSpacer" />
                {renderInlineInputs(summary, renderLabelBadge(false))}
              </li>
            )}
          </ul>
        )}
      </div>
    );
  };

  const renderProgress = (summary: SeedGoodsReceiptOrderSummaryResponse) => {
    const orderQty = summary.orderQty ?? 0;
    const receivedQty = summary.receivedQty ?? 0;
    const percent = orderQty > 0 ? (receivedQty / orderQty) * 100 : 0;
    const isOver = orderQty > 0 && receivedQty > orderQty;
    const remainingQty = Math.max(orderQty - receivedQty, 0);

    return (
      <div className="seedInboundProgress">
        <div
          className="seedInboundProgress__track"
          role="progressbar"
          aria-label={`${summary.orderCode} 입고 진행률`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(percent, 100))}
        >
          <div
            className={`seedInboundProgress__fill${isOver ? " seedInboundProgress__fill--over" : ""}`}
            style={{ width: `${Math.min(percent, 100)}%` }}
          />
        </div>
        <span className="seedInboundProgress__text">
          {Math.round(percent)}%{isOver ? "" : ` · 잔여 ${formatQty(remainingQty, summary.unit)}`}
        </span>
      </div>
    );
  };

  const renderStatusBadge = (summary: SeedGoodsReceiptOrderSummaryResponse) => {
    const diff = (summary.receivedQty ?? 0) - (summary.orderQty ?? 0);
    let text = summary.status;
    if (summary.status === "미만입고") text = `미만입고 -${formatQty(Math.abs(diff), summary.unit)}`;
    if (summary.status === "초과입고") text = `초과입고 +${formatQty(Math.abs(diff), summary.unit)}`;
    return <Badge tone={STATUS_TONE[summary.status] ?? "muted"}>{text}</Badge>;
  };

  return (
    <section className="screenStack">
      <Panel
        title="수주별 원료 입고 현황"
        action={
          <div className="seedInboundPanelActions">
            <button
              type="button"
              className="ghostButton"
              disabled={selectedReceipts.length === 0}
              onClick={() => setIsLabelModalOpen(true)}
            >
              선택 라벨 인쇄 ({selectedReceipts.length}건 · 라벨 {selectedLabelCount}장)
            </button>
            {selectedReceipts.length > 0 && (
              <button type="button" className="seedInboundPlainButton" onClick={() => setSelectedReceiptIds([])}>
                선택 해제
              </button>
            )}
          </div>
        }
        toolbar={
          <SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} />
        }
      >
        <div className="relative min-h-[300px]">
          {isLoading && summaries.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <div className="tableWrap">
              <table className="seedInboundOrderTable">
                <thead>
                  <tr>
                    <th className="seedInboundChevronCol" aria-label="펼침" />
                    <th>수주코드</th>
                    <th>원료 품목</th>
                    <th>계약 원료수량</th>
                    <th>누적 입고수량</th>
                    <th>진행률</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {summaries.length === 0 ? (
                    <tr>
                      <td colSpan={7}>조회된 데이터가 없습니다.</td>
                    </tr>
                  ) : (
                    summaries.map((summary) => {
                      const isOpen = expandedOrderCodes.includes(summary.orderCode);
                      const isClosed = summary.status === CLOSED_STATUS;
                      const isOver = summary.status === "초과입고";
                      return (
                        <Fragment key={summary.orderCode}>
                          <tr
                            className={`seedInboundOrderRow${isOpen ? " is-open" : ""}${isClosed ? " is-closed" : ""}`}
                            onClick={() => handleToggleOrder(summary.orderCode)}
                          >
                            <td className="seedInboundChevronCol">
                              <button
                                type="button"
                                className="seedInboundChevronBtn"
                                aria-expanded={isOpen}
                                aria-controls={`seed-detail-${summary.orderCode}`}
                                aria-label={`${summary.orderCode} 입고 내역 ${isOpen ? "접기" : "펼치기"}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleOrder(summary.orderCode);
                                }}
                              >
                                <ChevronIcon />
                              </button>
                            </td>
                            <td>
                              <div className="itemCell">
                                <span className="itemCell__name">{summary.orderCode}</span>
                                <span className="itemCell__code">{summary.bpNm || "-"}</span>
                              </div>
                            </td>
                            <td>
                              <div className="itemCell">
                                <span className="itemCell__name">{summary.itemNm || "-"}</span>
                                {summary.itemCode && <span className="itemCell__code">{summary.itemCode}</span>}
                              </div>
                            </td>
                            <td>{summary.orderQty == null ? "-" : formatQty(summary.orderQty, summary.unit)}</td>
                            <td className={isOver ? "seedInboundOverText" : undefined}>
                              {formatQty(summary.receivedQty, summary.unit)}
                            </td>
                            <td>{renderProgress(summary)}</td>
                            <td>{renderStatusBadge(summary)}</td>
                          </tr>
                          <CollapsibleRow
                            open={isOpen}
                            colSpan={7}
                            className={`seedInboundDetailRow${isClosed ? " is-closed" : ""}`}
                          >
                            {() => renderOrderDetail(summary)}
                          </CollapsibleRow>
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Panel>

      <QrLabelPrintModal
        isOpen={isLabelModalOpen}
        onClose={() => setIsLabelModalOpen(false)}
        items={labelItems}
        modalTitle={`라벨 인쇄 미리보기 (${selectedReceipts.length}건 · 라벨 ${labelItems.length}장)`}
        onPrinted={handlePrinted}
        isBusy={isMarkingPrinted}
      />
    </section>
  );
}