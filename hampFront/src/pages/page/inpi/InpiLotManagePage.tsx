import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { XMarkIcon } from "@heroicons/react/20/solid";
import { Badge } from "@components/common/Badge";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import { CusTable } from "@components/table/CusTable";
import { CusPagination } from "@components/table/CusPagination";
import type { StatusTone } from "@/types";
import {
  FiberLotApi,
  type FiberLotDetailResponse,
  type FiberLotListParams,
  type FiberLotManualCreateRequest,
  type FiberLotResponse,
} from "@/api/inpi/FiberLot";
import { ItemApi, type ItemCategory, type ItemOptionResponse, type ProductType } from "@/api/master/Item";
import {
  FiberSalesOrderApi,
  type FiberSalesOrderLineResponse,
  type FiberSalesOrderOptionResponse,
} from "@/api/sales/FiberSalesOrder";
import "@/pages/page/inpi/Inpi.css";
import "@/pages/page/inpi/InpiLot.css";

// ── 코드값 표시 ───────────────────────────────────────────────────────────────

const SOURCE_LABEL: Record<string, string> = {
  AUTO: "실적",
  MANUAL: "수동",
};

const SHIP_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  UNSHIPPED: { label: "미출고", tone: "muted" },
  PARTIAL: { label: "일부 출고", tone: "warn" },
  SHIPPED: { label: "출고 완료", tone: "good" },
};

const SHIPMENT_STATUS_LABEL: Record<string, string> = {
  WAITING: "대기",
  CHECKING: "검수 중",
  SCANNED: "스캔됨",
  SHIPPED: "출고 완료",
};

const PAGE_SIZE = 10;
const LIST_SORT = "createdAt,desc";

/**
 * 수주 없이 등록할 때 고를 수 있는 제품 품목 (인피 생산품)
 * - 종류 작물(1) + 완제품(2)만 불러와 식품 품목은 빼낸다. 범위가 다르면 여기만 바꾼다.
 * - 최종 판단(인피 생산품 여부)은 서버가 한다.
 */
const PRODUCT_OPTION_TYPE: ProductType = 1;
const PRODUCT_OPTION_CATEGORIES: ItemCategory[] = [2];

/** 수동 LOT 을 붙일 수 없는 닫힌 수주 상태 */
const CLOSED_ORDER_STATUS = new Set(["COMPLETED", "CANCELLED"]);

const CREATE_FORM_ID = "flot-create-form";

type ProductOption = { itemCode: string; itemNm: string; sub?: string };

// ── 유틸 ─────────────────────────────────────────────────────────────────────

const fmtKg = (v: number | null | undefined) =>
  `${Number(v ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 })} kg`;

const fmtDateTime = (v: string | null | undefined) => {
  if (!v) return "-";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const todayStr = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const getErrorMessage = (err: unknown, fallback: string) => {
  const e = err as { response?: { data?: { message?: string } }; message?: string };
  return e?.response?.data?.message || e?.message || fallback;
};

const ShipBadge = ({ lot }: { lot: Pick<FiberLotResponse, "status" | "shipStatus"> }) => {
  if (lot.status === "CANCELLED") return <Badge tone="muted">취소</Badge>;
  const s = lot.shipStatus ? SHIP_STATUS[lot.shipStatus] : null;
  return s ? <Badge tone={s.tone}>{s.label}</Badge> : <span>-</span>;
};

// ── 모달 ─────────────────────────────────────────────────────────────────────

interface FlotModalProps {
  open: boolean;
  title: ReactNode;
  /** 제목 아래 보조 영역 (배지 등) */
  meta?: ReactNode;
  onClose: () => void;
  /** true 면 Esc / 바깥 클릭 / 닫기 버튼으로 닫히지 않음 (저장 중 등) */
  busy?: boolean;
  footer?: ReactNode;
  size?: "md" | "lg";
  children: ReactNode;
}

function FlotModal({ open, title, meta, onClose, busy = false, footer, size = "md", children }: FlotModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  // effect 안에서 최신 값 참조 (열릴 때 한 번만 포커스/스크롤 잠금을 걸기 위함)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;

    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => dialogRef.current?.focus());

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busyRef.current) return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="flot-modalBackdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`flot-modal is-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="flot-modal__head">
          <div className="flot-modal__titles">
            <h2 id={titleId}>{title}</h2>
            {meta && <div className="flot-modal__meta">{meta}</div>}
          </div>
          <button type="button" className="flot-modal__close" aria-label="닫기" onClick={onClose} disabled={busy}>
            <XMarkIcon aria-hidden="true" />
          </button>
        </header>
        <div className="flot-modal__body">{children}</div>
        {footer && <footer className="flot-modal__foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ── 수동 등록 폼 ──────────────────────────────────────────────────────────────

type PackageDraft = { key: number; qty: string };

interface ManualForm {
  productItemCode: string;
  productionDate: string;
  orderCode: string;
  note: string;
  packages: PackageDraft[];
}

let packageKeySeq = 1;
const newPackage = (): PackageDraft => ({ key: packageKeySeq++, qty: "" });

const emptyForm = (): ManualForm => ({
  productItemCode: "",
  productionDate: todayStr(),
  orderCode: "",
  note: "",
  packages: [newPackage()],
});

// ── LOT 흐름 ─────────────────────────────────────────────────────────────────

type FlowStep = { name: string; desc: string; tone: "done" | "now" | "off" };

/** LOT 을 고르기 전 상단에 보이는 기본 흐름 */
const DEFAULT_FLOW_STEPS: FlowStep[] = [
  { name: "원료 투입", desc: "입고 LOT 을 실적에 투입", tone: "off" },
  { name: "생산", desc: "실적 저장 시 LOT 자동 등록", tone: "off" },
  { name: "포장", desc: "포장(포대/베일)마다 바코드 발급", tone: "off" },
  { name: "출고", desc: "수주 출고지시서로 포장 단위 출고", tone: "off" },
];

// ── 페이지 ────────────────────────────────────────────────────────────────────

export function InpiLotManagePage() {
  // 목록
  const [lots, setLots] = useState<FiberLotResponse[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState<FiberLotListParams>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  // 검색
  const producedStartRef = useRef<HTMLInputElement>(null);
  const producedEndRef = useRef<HTMLInputElement>(null);
  const lotCodeRef = useRef<HTMLInputElement>(null);
  const productItemCodeRef = useRef<HTMLInputElement>(null);
  const orderCodeRef = useRef<HTMLInputElement>(null);
  const sourceTypeRef = useRef<HTMLSelectElement>(null);
  const statusRef = useRef<HTMLSelectElement>(null);
  const shipStatusRef = useRef<HTMLSelectElement>(null);

  // 상세 (모달을 닫아도 detail 은 남겨 상단 LOT 흐름에 표시)
  const [detail, setDetail] = useState<FiberLotDetailResponse | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailReqSeq = useRef(0);

  // 수동 등록
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ManualForm>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // 수동 등록 - 셀렉트 옵션
  const [itemOptions, setItemOptions] = useState<ItemOptionResponse[]>([]);
  const [orderOptions, setOrderOptions] = useState<FiberSalesOrderOptionResponse[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [orderLines, setOrderLines] = useState<FiberSalesOrderLineResponse[]>([]);
  const [orderLinesLoading, setOrderLinesLoading] = useState(false);
  const orderReqSeq = useRef(0);

  const searchFields: SearchField[] = [
    { type: "date", label: "생산일", startRef: producedStartRef, endRef: producedEndRef },
    { type: "input", label: "LOT번호", ref: lotCodeRef, name: "lotCode" },
    { type: "input", label: "제품코드", ref: productItemCodeRef, name: "productItemCode" },
    { type: "input", label: "수주번호", ref: orderCodeRef, name: "orderCode" },
    {
      type: "select",
      label: "등록 방식",
      ref: sourceTypeRef,
      name: "sourceType",
      options: [
        { value: "", label: "전체" },
        { value: "AUTO", label: "실적" },
        { value: "MANUAL", label: "수동" },
      ],
    },
    {
      type: "select",
      label: "상태",
      ref: statusRef,
      name: "status",
      options: [
        { value: "", label: "전체" },
        { value: "NORMAL", label: "정상" },
        { value: "CANCELLED", label: "취소" },
      ],
    },
    {
      type: "select",
      label: "출고 현황",
      ref: shipStatusRef,
      name: "shipStatus",
      options: [
        { value: "", label: "전체" },
        { value: "UNSHIPPED", label: "미출고" },
        { value: "PARTIAL", label: "일부 출고" },
        { value: "SHIPPED", label: "출고 완료" },
      ],
    },
  ];

  // ── 목록 조회 ──
  const fetchList = useCallback(async (params: FiberLotListParams, pageNo: number) => {
    setListLoading(true);
    setListError(null);
    try {
      const res = await FiberLotApi.getList({ ...params, page: pageNo, size: PAGE_SIZE, sort: LIST_SORT });
      const data = res.data;
      setLots(data?.content ?? []);
      setTotalCount(data?.totalElements ?? 0);
      setTotalPages(Math.max(1, data?.totalPages ?? 1));
    } catch (err) {
      setLots([]);
      setTotalCount(0);
      setTotalPages(1);
      setListError(getErrorMessage(err, "LOT 목록을 불러오지 못했습니다."));
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchList(query, page);
  }, [fetchList, query, page, reloadKey]);

  const handleSearch = () => {
    const v = (ref: RefObject<HTMLInputElement | HTMLSelectElement | null>) =>
      ref.current?.value.trim() || undefined;
    setQuery({
      productionDateFrom: v(producedStartRef),
      productionDateTo: v(producedEndRef),
      lotCode: v(lotCodeRef),
      productItemCode: v(productItemCodeRef),
      orderCode: v(orderCodeRef),
      sourceType: v(sourceTypeRef),
      status: v(statusRef),
      shipStatus: v(shipStatusRef),
    });
    setPage(0);
  };

  // 입력 UI 는 SearchBand 가 비우므로 조회 조건만 초기화
  const handleReset = () => {
    setQuery({});
    setPage(0);
  };

  // ── 상세 ──
  const openDetail = useCallback(async (lotCode: string) => {
    const seq = ++detailReqSeq.current;
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await FiberLotApi.getDetail(lotCode);
      if (seq !== detailReqSeq.current) return;
      setDetail(res.data);
    } catch (err) {
      if (seq !== detailReqSeq.current) return;
      setDetail(null);
      setDetailError(getErrorMessage(err, "LOT 상세를 불러오지 못했습니다."));
    } finally {
      if (seq === detailReqSeq.current) setDetailLoading(false);
    }
  }, []);

  const closeDetail = () => setDetailOpen(false);

  /** 상단 LOT 흐름을 기본 안내로 되돌림 */
  const clearSelection = () => {
    detailReqSeq.current++;
    setDetail(null);
    setDetailOpen(false);
    setDetailError(null);
  };

  // ── 수동 등록 ──
  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    setOptionsError(null);
    try {
      const [itemRes, orderRes] = await Promise.all([
        ItemApi.getOptions({ productType: PRODUCT_OPTION_TYPE, category: PRODUCT_OPTION_CATEGORIES }),
        FiberSalesOrderApi.getOptions(),
      ]);
      setItemOptions(itemRes.data ?? []);
      setOrderOptions((orderRes.data ?? []).filter((o) => !CLOSED_ORDER_STATUS.has(o.status)));
      setOptionsLoaded(true);
    } catch (err) {
      setOptionsError(getErrorMessage(err, "제품/수주 목록을 불러오지 못했습니다."));
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  const openForm = () => {
    orderReqSeq.current++;
    setForm(emptyForm());
    setFormError(null);
    setOrderLines([]);
    setOrderLinesLoading(false);
    setFormOpen(true);
    if (!optionsLoaded) loadOptions();
  };

  const closeForm = () => {
    if (saving) return;
    setFormOpen(false);
    setFormError(null);
  };

  /** 수주를 고르면 그 수주에 배분된 제품만 고를 수 있게 한다 */
  const handleOrderChange = async (orderCode: string) => {
    setForm((f) => ({ ...f, orderCode }));
    setFormError(null);
    const seq = ++orderReqSeq.current;

    if (!orderCode) {
      setOrderLines([]);
      setOrderLinesLoading(false);
      return;
    }

    setOrderLinesLoading(true);
    try {
      const res = await FiberSalesOrderApi.getDetail(orderCode);
      if (seq !== orderReqSeq.current) return;
      const lines = res.data?.lines ?? [];
      setOrderLines(lines);
      setForm((f) => {
        const stillValid = lines.some((l) => l.productItemCode === f.productItemCode);
        if (stillValid) return f;
        return { ...f, productItemCode: lines.length === 1 ? lines[0].productItemCode : "" };
      });
    } catch (err) {
      if (seq !== orderReqSeq.current) return;
      setOrderLines([]);
      setFormError(getErrorMessage(err, "수주의 제품 배분을 불러오지 못했습니다."));
    } finally {
      if (seq === orderReqSeq.current) setOrderLinesLoading(false);
    }
  };

  const productOptions: ProductOption[] = form.orderCode
    ? orderLines.map((l) => ({
        itemCode: l.productItemCode,
        itemNm: l.productItemNm,
        sub: `배분 ${fmtKg(l.allocatedInputQty)}`,
      }))
    : itemOptions.map((o) => ({ itemCode: o.itemCode, itemNm: o.itemNm }));

  const selectedOrder = orderOptions.find((o) => o.orderCode === form.orderCode);

  const setPackageQty = (key: number, qty: string) =>
    setForm((f) => ({ ...f, packages: f.packages.map((p) => (p.key === key ? { ...p, qty } : p)) }));

  const addPackage = () => setForm((f) => ({ ...f, packages: [...f.packages, newPackage()] }));

  const removePackage = (key: number) =>
    setForm((f) => (f.packages.length <= 1 ? f : { ...f, packages: f.packages.filter((p) => p.key !== key) }));

  const formTotalQty = form.packages.reduce((sum, p) => sum + (Number(p.qty) || 0), 0);

  const validateForm = (): string | null => {
    if (form.orderCode && orderLinesLoading) return "수주의 제품 배분을 불러오는 중입니다.";
    if (!form.productItemCode.trim()) return "제품을 선택하세요.";
    if (form.orderCode && !orderLines.some((l) => l.productItemCode === form.productItemCode))
      return "선택한 수주에 배분된 제품이 아닙니다.";
    if (!form.productionDate) return "생산일을 입력하세요.";
    if (form.productionDate > todayStr()) return "생산일은 미래로 지정할 수 없습니다.";
    if (form.packages.length < 1) return "포장을 1개 이상 입력하세요.";
    const badIdx = form.packages.findIndex((p) => p.qty.trim() === "" || !(Number(p.qty) > 0));
    if (badIdx >= 0) return `${badIdx + 1}번 포장 무게를 0보다 큰 값으로 입력하세요.`;
    if (form.note.length > 255) return "비고는 255자까지 입력할 수 있습니다.";
    return null;
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const msg = validateForm();
    if (msg) {
      setFormError(msg);
      return;
    }

    const body: FiberLotManualCreateRequest = {
      productItemCode: form.productItemCode.trim(),
      productionDate: form.productionDate,
      orderCode: form.orderCode.trim() || null,
      packages: form.packages.map((p) => ({ packageQty: Number(p.qty) })),
      note: form.note.trim() || null,
    };

    setSaving(true);
    setFormError(null);
    try {
      const res = await FiberLotApi.create(body);
      const created = res.data;
      setFormOpen(false);
      setPage(0);
      setReloadKey((k) => k + 1);
      // 등록 결과(발급된 포장 바코드)를 바로 상세 모달로 보여준다
      if (created) {
        detailReqSeq.current++;
        setDetail(created);
        setDetailError(null);
        setDetailLoading(false);
        setDetailOpen(true);
      }
    } catch (err) {
      setFormError(getErrorMessage(err, "LOT 등록에 실패했습니다."));
    } finally {
      setSaving(false);
    }
  };

  // ── 목록 컬럼 ──
  const columns: ColumnDef<FiberLotResponse>[] = useMemo(
    () => [
      {
        accessorKey: "lotCode",
        header: "LOT번호",
        cell: ({ row }) => <span className="flot-code">{row.original.lotCode}</span>,
      },
      {
        accessorKey: "sourceType",
        header: "등록",
        cell: ({ getValue }) => SOURCE_LABEL[getValue() as string] ?? (getValue() as string),
      },
      {
        accessorKey: "productItemNm",
        header: "제품",
        cell: ({ row }) => (
          <>
            {row.original.productItemNm}
            <span className="fwo-sub">{row.original.productItemCode}</span>
          </>
        ),
      },
      { accessorKey: "productionDate", header: "생산일" },
      {
        accessorKey: "lotQty",
        header: "LOT 수량",
        cell: ({ getValue }) => <span className="fwo-time">{fmtKg(getValue() as number)}</span>,
      },
      {
        id: "packages",
        header: "포장(출고/전체)",
        cell: ({ row }) => (
          <span className="fwo-time">
            {row.original.shippedPackageCount} / {row.original.packageCount}
          </span>
        ),
      },
      {
        accessorKey: "orderCode",
        header: "수주 / 거래처",
        cell: ({ row }) =>
          row.original.orderCode ? (
            <>
              {row.original.orderCode}
              <span className="fwo-sub">{row.original.bpNm ?? "-"}</span>
            </>
          ) : (
            <span className="fwo-sub">수주 미지정</span>
          ),
      },
      {
        accessorKey: "shipStatus",
        header: "출고 현황",
        cell: ({ row }) => <ShipBadge lot={row.original} />,
      },
      { accessorKey: "registeredByNm", header: "등록자" },
      {
        id: "actions",
        header: "관리",
        meta: { width: "100px" },
        cell: ({ row }) => (
          <div className="rowActions">
            <button
              type="button"
              className="miniButton"
              onClick={(e) => {
                e.stopPropagation();
                openDetail(row.original.lotCode);
              }}
            >
              상세
            </button>
          </div>
        ),
      },
    ],
    [openDetail],
  );

  // ── LOT 흐름 (상단) ──
  // 선택한 LOT 이 없으면 기본 흐름 안내, 있으면 그 LOT 의 진행 상태
  const flowSteps: FlowStep[] = useMemo(() => {
    if (!detail) return DEFAULT_FLOW_STEPS;
    const { lot, inputs } = detail;
    const cancelled = lot.status === "CANCELLED";

    let inputStep: FlowStep;
    if (lot.sourceType === "MANUAL") {
      inputStep = { name: "원료 투입", desc: "수동 등록 · 투입 기록 없음", tone: "off" };
    } else if (cancelled || inputs.length === 0) {
      inputStep = { name: "원료 투입", desc: "투입 기록 없음", tone: "off" };
    } else {
      const inputQty = inputs.reduce((sum, i) => sum + (i.inputQty ?? 0), 0);
      inputStep = { name: "원료 투입", desc: `입고 LOT ${inputs.length}건 · ${fmtKg(inputQty)}`, tone: "done" };
    }

    let shipStep: FlowStep;
    if (cancelled) {
      shipStep = { name: "출고", desc: "취소된 LOT", tone: "off" };
    } else if (lot.shipStatus === "SHIPPED") {
      shipStep = { name: "출고", desc: `완료 · ${fmtKg(lot.shippedQty)}`, tone: "done" };
    } else if (!lot.orderCode) {
      shipStep = { name: "출고", desc: "수주 미지정 · 출고 불가", tone: "off" };
    } else if (lot.shipStatus === "PARTIAL") {
      shipStep = {
        name: "출고",
        desc: `일부 · ${lot.shippedPackageCount}/${lot.packageCount}포장`,
        tone: "now",
      };
    } else {
      shipStep = { name: "출고", desc: "대기", tone: "now" };
    }

    return [
      inputStep,
      {
        name: "생산",
        desc: cancelled
          ? "원본 실적 삭제로 취소"
          : `${SOURCE_LABEL[lot.sourceType] ?? lot.sourceType} · ${lot.productionDate}`,
        tone: cancelled ? "off" : "done",
      },
      {
        name: "포장",
        desc: `${lot.packageCount}포장 · ${fmtKg(lot.lotQty)}`,
        tone: cancelled ? "off" : lot.packageCount > 0 ? "done" : "now",
      },
      shipStep,
    ];
  }, [detail]);

  const lot = detail?.lot;

  return (
    <section className="screenStack">
      {/* ── LOT 흐름 ── */}
      <Panel
        title={lot ? `LOT 흐름 · ${lot.lotCode}` : "LOT 흐름"}
        className="lotFlowPanel"
        toolbar={
          lot ? (
            <button type="button" className="ghostButton" onClick={clearSelection}>
              기본 흐름 보기
            </button>
          ) : undefined
        }
      >
        <ol
          className="fshStepper"
          aria-label="LOT 흐름"
          style={{ "--steps": flowSteps.length, margin: 0 } as CSSProperties}
        >
          {flowSteps.map((step, i) => (
            <li
              key={step.name}
              className={`fshStep is-${step.tone}`}
              aria-current={step.tone === "now" ? "step" : undefined}
            >
              <span className="fshStep__dot" aria-hidden="true">
                {step.tone === "done" ? (
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path
                      d="M3 7.5l2.5 2.5L11 4.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <div className="fshStep__body">
                <b>{step.name}</b>
                <span>{step.desc}</span>
              </div>
            </li>
          ))}
        </ol>
      </Panel>

      {/* ── 목록 ── */}
      <Panel
        title="인피 LOT관리 목록"
        toolbar={<SearchBand fields={searchFields} onSearch={handleSearch} onReset={handleReset} onRegister={openForm} />}
      >
        {listError && <p className="fwo-fieldError">{listError}</p>}
        <div className={listLoading ? "flot-loading" : undefined}>
          <CusTable data={lots} columns={columns} onRowClick={(row: FiberLotResponse) => openDetail(row.lotCode)} />
        </div>
        <CusPagination page={page} totalPages={totalPages} totalCount={totalCount} onPageChange={setPage} />
      </Panel>

      {/* ── 상세 모달 ── */}
      <FlotModal
        open={detailOpen}
        size="lg"
        title={lot && !detailLoading ? `LOT 상세 · ${lot.lotCode}` : "LOT 상세"}
        meta={
          lot && !detailLoading ? (
            <>
              <Badge tone="muted">{SOURCE_LABEL[lot.sourceType] ?? lot.sourceType}</Badge>
              <ShipBadge lot={lot} />
              <span className="flot-modal__metaText">
                {lot.productItemNm} · {fmtKg(lot.lotQty)} · {lot.packageCount}포장
              </span>
            </>
          ) : undefined
        }
        onClose={closeDetail}
        footer={
          <button type="button" className="ghostButton" onClick={closeDetail}>
            닫기
          </button>
        }
      >
        {detailLoading && <p className="fwo-empty">불러오는 중…</p>}
        {!detailLoading && detailError && <p className="fwo-fieldError">{detailError}</p>}

        {!detailLoading && !detailError && detail && lot && (
          <div className="flot-detail">
            {lot.status === "CANCELLED" && (
              <div className="fshCancelBar">
                <b>취소된 LOT</b>
                <span>원본 실적이 삭제되어 취소되었습니다. 라벨이 인쇄됐을 수 있어 같은 번호는 재발급되지 않습니다.</span>
              </div>
            )}

            {lot.status !== "CANCELLED" && !lot.orderCode && (
              <p className="fwo-lockNote">수주가 지정되지 않은 LOT입니다. 재고에만 잡히며 출고지시서에 실을 수 없습니다.</p>
            )}

            <section className="flot-section">
              <h3>기본 정보</h3>
              <dl className="fwo-readGrid">
                <div>
                  <dt>제품</dt>
                  <dd>
                    {lot.productItemNm}
                    <span className="fwo-sub">{lot.productItemCode}</span>
                  </dd>
                </div>
                <div>
                  <dt>생산일</dt>
                  <dd>{lot.productionDate}</dd>
                </div>
                <div>
                  <dt>LOT 수량 / 출고</dt>
                  <dd>
                    {fmtKg(lot.lotQty)}
                    <span className="fwo-sub">
                      출고 {fmtKg(lot.shippedQty)} · {lot.shippedPackageCount}/{lot.packageCount}포장
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>수주번호</dt>
                  <dd>{lot.orderCode ?? "-"}</dd>
                </div>
                <div>
                  <dt>거래처</dt>
                  <dd>
                    {lot.bpNm ?? "-"}
                    {lot.bpCode && <span className="fwo-sub">{lot.bpCode}</span>}
                  </dd>
                </div>
                <div>
                  <dt>작업지시 / 실적</dt>
                  <dd>
                    {lot.workId ?? "-"}
                    {lot.perfId != null && <span className="fwo-sub">실적 ID {lot.perfId}</span>}
                  </dd>
                </div>
                <div>
                  <dt>등록자</dt>
                  <dd>{lot.registeredByNm || lot.registeredBy}</dd>
                </div>
                <div>
                  <dt>등록일시</dt>
                  <dd>{fmtDateTime(lot.createdAt)}</dd>
                </div>
                <div>
                  <dt>수정일시</dt>
                  <dd>{fmtDateTime(lot.updatedAt)}</dd>
                </div>
                <div className="is-wide">
                  <dt>비고</dt>
                  <dd>{lot.note || "-"}</dd>
                </div>
              </dl>
            </section>

            <section className="flot-section">
              <h3>
                포장 목록 <small>{detail.packages.length}포장</small>
              </h3>
              <div className="fwo-tableWrap">
                <table className="fwo-table">
                  <thead>
                    <tr>
                      <th>순번</th>
                      <th>포장 바코드</th>
                      <th className="is-num">무게</th>
                      <th>출고지시서</th>
                      <th>출고 상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.packages.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="fwo-empty">
                          포장이 없습니다.
                        </td>
                      </tr>
                    ) : (
                      detail.packages.map((p) => (
                        <tr key={p.packageId}>
                          <td>{p.packageSeq}</td>
                          <td className="flot-code">{p.packageCode}</td>
                          <td className="is-num">{fmtKg(p.packageQty)}</td>
                          <td>{p.shipId ?? "-"}</td>
                          <td>
                            {p.shipmentStatus ? (
                              <Badge tone={p.shipmentStatus === "SHIPPED" ? "good" : "warn"}>
                                {SHIPMENT_STATUS_LABEL[p.shipmentStatus] ?? p.shipmentStatus}
                              </Badge>
                            ) : (
                              <Badge tone="muted">미배정</Badge>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {lot.sourceType === "AUTO" && (
              <section className="flot-section">
                <h3>
                  투입 원료 <small>{detail.inputs.length}건</small>
                </h3>
                <div className="fwo-tableWrap">
                  <table className="fwo-table">
                    <thead>
                      <tr>
                        <th>입고 LOT</th>
                        <th>원물</th>
                        <th className="is-num">투입 중량</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.inputs.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="fwo-empty">
                            {lot.status === "CANCELLED" ? "취소된 LOT은 투입 원료가 없습니다." : "투입 원료가 없습니다."}
                          </td>
                        </tr>
                      ) : (
                        detail.inputs.map((input) => (
                          <tr key={input.receiptId}>
                            <td className="flot-code">{input.receiptLotCode}</td>
                            <td>
                              {input.rawItemNm}
                              <span className="fwo-sub">{input.rawItemCode}</span>
                            </td>
                            <td className="is-num">{fmtKg(input.inputQty)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </FlotModal>

      {/* ── 수동 등록 모달 ── */}
      <FlotModal
        open={formOpen}
        size="lg"
        title="LOT 수동 등록"
        onClose={closeForm}
        busy={saving}
        footer={
          <>
            <span className="flot-modal__footInfo">
              {form.packages.length}포장 · 합계 <b>{fmtKg(formTotalQty)}</b>
            </span>
            <button type="button" className="ghostButton" onClick={closeForm} disabled={saving}>
              취소
            </button>
            <button
              type="submit"
              form={CREATE_FORM_ID}
              className="flot-submit"
              disabled={saving || optionsLoading || orderLinesLoading}
            >
              {saving ? "등록 중…" : "등록"}
            </button>
          </>
        }
      >
        <form id={CREATE_FORM_ID} className="flot-form" onSubmit={handleCreate} noValidate>
          <p className="fwo-info">
            실적 없이 만든 제품을 등록합니다. 등록하면 포장 바코드가 발급되고 제품 재고가 늘어납니다. 등록한 LOT은
            삭제할 수 없습니다.
          </p>

          {optionsError && (
            <p className="fwo-fieldError">
              {optionsError}{" "}
              <button type="button" className="miniButton" onClick={loadOptions}>
                다시 불러오기
              </button>
            </p>
          )}

          <div className="flot-grid">
            <label className="flot-field">
              <span>수주 (선택)</span>
              <select value={form.orderCode} disabled={optionsLoading} onChange={(e) => handleOrderChange(e.target.value)}>
                <option value="">{optionsLoading ? "불러오는 중…" : "수주 없음 (재고만)"}</option>
                {orderOptions.map((o) => (
                  <option key={o.orderCode} value={o.orderCode}>
                    {o.orderCode} · {o.bpNm}
                  </option>
                ))}
              </select>
              <small>
                {selectedOrder
                  ? `${selectedOrder.bpNm} · 원물 ${selectedOrder.rawItemNm}`
                  : "비우면 재고에만 잡히고 출고할 수 없습니다."}
              </small>
            </label>
            <label className="flot-field">
              <span>
                제품 <em>*</em>
              </span>
              <select
                value={form.productItemCode}
                disabled={optionsLoading || orderLinesLoading}
                onChange={(e) => setForm((f) => ({ ...f, productItemCode: e.target.value }))}
              >
                <option value="">
                  {orderLinesLoading
                    ? "배분 제품 불러오는 중…"
                    : form.orderCode && productOptions.length === 0
                      ? "배분된 제품 없음"
                      : "제품 선택"}
                </option>
                {productOptions.map((p) => (
                  <option key={p.itemCode} value={p.itemCode}>
                    {p.itemNm} ({p.itemCode}){p.sub ? ` · ${p.sub}` : ""}
                  </option>
                ))}
              </select>
              <small>{form.orderCode ? "이 수주에 배분된 제품만 보입니다." : "인피 생산품만 등록할 수 있습니다."}</small>
            </label>
            <label className="flot-field">
              <span>
                생산일 <em>*</em>
              </span>
              <input
                type="date"
                value={form.productionDate}
                max={todayStr()}
                onChange={(e) => setForm((f) => ({ ...f, productionDate: e.target.value }))}
              />
              <small>미래 날짜는 고를 수 없습니다.</small>
            </label>
            <label className="flot-field is-wide">
              <span>비고</span>
              <input
                type="text"
                value={form.note}
                maxLength={255}
                placeholder="수동 등록 사유 등"
                onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              />
            </label>
          </div>

          <div className="flot-packs">
            <div className="flot-packs__head">
              <b>포장(포대/베일) 무게</b>
              <span>입력한 순서대로 순번과 바코드(LOT번호-01, -02 …)가 붙습니다.</span>
            </div>
            <ol className="flot-packs__list">
              {form.packages.map((p, idx) => (
                <li key={p.key} className="flot-pack">
                  <span className="flot-pack__seq">-{String(idx + 1).padStart(2, "0")}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.1"
                    value={p.qty}
                    placeholder="무게"
                    aria-label={`${idx + 1}번 포장 무게(kg)`}
                    onChange={(e) => setPackageQty(p.key, e.target.value)}
                  />
                  <span className="flot-pack__unit">kg</span>
                  <button
                    type="button"
                    className="miniButton danger"
                    onClick={() => removePackage(p.key)}
                    disabled={form.packages.length <= 1}
                  >
                    빼기
                  </button>
                </li>
              ))}
            </ol>
            <button type="button" className="ghostButton" onClick={addPackage}>
              + 포장 추가
            </button>
          </div>

          {formError && <p className="fwo-fieldError">{formError}</p>}
        </form>
      </FlotModal>
    </section>
  );
}
