import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { ExclamationTriangleIcon, XMarkIcon } from "@heroicons/react/20/solid";
import { Badge } from "@components/common/Badge";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import { CusTable } from "@components/table/CusTable";
import { CusPagination } from "@components/table/CusPagination";
import Spinner from "@/components/common/Spinner";
import { LabelPrintModal, type LabelItem } from "@/components/modal/LabelPrintModal";
import { useTableSorting } from "@/hooks/useTableSorting";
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
  FiberWorkOrderApi,
  type FiberWorkOrderProductResponse,
  type FiberWorkOrderResponse,
  type FiberWorkOrderStatus,
} from "@/api/inpi/FiberWorkOrder";
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from "@/api/sales/BusinessPartner";
import { FIBER_WO_STATUS_LABEL, FIBER_WO_STATUS_TONE, getErrorMessage } from "@/utils/fiberWorkOrder";
import "@components/table/Custable.css";
import "@/pages/page/ioInpi/ioInpi.css";
import "@/pages/page/inpi/Inpi.css";
import "@/pages/page/inpi/InpiLot.css";

// ── 상수 ─────────────────────────────────────────────────────────────────────

const PAGE_SIZE = 10;
const DEFAULT_SORT = ["createdAt,desc"];

/** 검색 조건의 제품 셀렉트 범위 (종류 작물(1) + 완제품(2) = 인피 생산품) */
const PRODUCT_OPTION_TYPE: ProductType = 1;
const PRODUCT_OPTION_CATEGORIES: ItemCategory[] = [2];

/** 수동 등록에 고를 수 있는 작업지시 상태 (작업 중 / 완료) */
const MANUAL_WO_STATUSES: FiberWorkOrderStatus[] = ["IN_PROGRESS", "COMPLETED"];
/** 작업지시 옵션 전용 API 가 없어 목록 API 로 상태별 최대 이만큼 가져온다 */
const WO_OPTION_SIZE = 200;

const CREATE_FORM_ID = "flot-create-form";

/** 포장 칸 막대를 칸으로 나눠 그리는 최대 포장 수 (넘으면 비율 막대) */
const MAX_PKG_SEGMENTS = 20;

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

/** 출고 현황 탭 (취소는 status=CANCELLED 로 조회) */
const TABS = [
  { value: "", label: "전체" },
  { value: "UNSHIPPED", label: "미출고" },
  { value: "PARTIAL", label: "일부 출고" },
  { value: "SHIPPED", label: "출고 완료" },
  { value: "CANCELLED", label: "취소" },
];

const tabFilter = (tab: string): FiberLotListParams =>
  tab === "CANCELLED" ? { status: "CANCELLED" } : tab ? { shipStatus: tab } : {};

type FlowStep = { name: string; desc: string; tone: "done" | "now" | "off" };

/** 상단 LOT 흐름 (고정) - 원료 투입 · 생산 · 포장은 완료 표시, 출고만 남은 단계로 보여준다 */
const FLOW_STEPS: FlowStep[] = [
  { name: "원료 투입", desc: "입고 LOT 을 실적에 투입", tone: "done" },
  { name: "생산", desc: "실적 저장 시 LOT 자동 등록", tone: "done" },
  { name: "포장", desc: "포장(포대/베일)마다 바코드 발급", tone: "done" },
  { name: "출고", desc: "수주 출고지시서로 포장 단위 출고", tone: "now" },
];

// ── 유틸 ─────────────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");

const fmtKg = (v: number | null | undefined) =>
  `${Number(v ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 })} kg`;

const fmtDateTime = (v: string | null | undefined) => {
  if (!v) return "-";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/** 날짜/일시 문자열 → yyyy-MM-dd (로컬 기준) */
const toLocalDate = (v: string | null | undefined) => {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v.slice(0, 10);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/**
 * LOT 상세 → 포장 라벨 목록 (LabelPrintModal 용)
 * 실적 화면 buildPackageLabelItems 와 같은 배치. 작업일 대신 생산일을 찍는다.
 */
const buildLotLabelItems = (detail: FiberLotDetailResponse): LabelItem[] => {
  const { lot } = detail;
  const packages = [...detail.packages].sort((a, b) => a.packageSeq - b.packageSeq);
  // 중간 순번이 빠졌을 수 있어 마지막 순번과 개수 중 큰 값을 분모로
  const total = Math.max(packages.length, ...packages.map((p) => p.packageSeq));
  const productNm = lot.productItemNm || lot.productItemCode;
  const partner = [lot.bpNm, lot.orderCode].filter(Boolean).join(" · ");

  return packages.map((pkg) => ({
    id: pkg.packageCode,
    barcode: pkg.packageCode,
    title: productNm,
    badge: `${pad2(pkg.packageSeq)} / ${pad2(total)}`,
    subLeft: partner || undefined,
    subRight: lot.productionDate ? `생산일 ${lot.productionDate}` : undefined,
    name: `제품 LOT ${lot.lotCode}`,
    qtyLabel: "중량",
    qty: Number(pkg.packageQty),
    unit: "kg",
  }));
};

// ── 작은 표시 컴포넌트 ────────────────────────────────────────────────────────

const SourceTag = ({ sourceType }: { sourceType: string }) =>
  sourceType === "MANUAL" ? (
    <span className="flot-tag is-manual">수동</span>
  ) : (
    <span className="flot-tag is-auto">자동</span>
  );

const StatusTag = ({ status }: { status: string }) =>
  status === "CANCELLED" ? <span className="flot-tag is-cancel">취소</span> : <span className="flot-tag is-normal">정상</span>;

const ShipBadge = ({ lot }: { lot: Pick<FiberLotResponse, "status" | "shipStatus"> }) => {
  if (lot.status === "CANCELLED") return <span className="fwo-sub">–</span>;
  const s = lot.shipStatus ? SHIP_STATUS[lot.shipStatus] : null;
  return s ? <Badge tone={s.tone}>{s.label}</Badge> : <span>-</span>;
};

/** 포장 · 출고 막대 (출고 완료 칸은 초록) */
const PackageCell = ({ lot }: { lot: FiberLotResponse }) => {
  if (!lot.packageCount) return <span className="fwo-sub">포장 없음</span>;
  const shipped = Math.min(lot.shippedPackageCount ?? 0, lot.packageCount);
  return (
    <div className="flot-pkg">
      {lot.packageCount <= MAX_PKG_SEGMENTS ? (
        <div className="flot-pkg__bar" aria-hidden="true">
          {Array.from({ length: lot.packageCount }, (_, i) => (
            <i key={i} className={i < shipped ? "is-shipped" : undefined} />
          ))}
        </div>
      ) : (
        <div className="flot-pkg__bar is-ratio" aria-hidden="true">
          <i className="is-shipped" style={{ width: `${(shipped / lot.packageCount) * 100}%` }} />
        </div>
      )}
      <small>
        {shipped} / {lot.packageCount}개 출고
      </small>
    </div>
  );
};

// ── 모달 ─────────────────────────────────────────────────────────────────────

interface FlotModalProps {
  open: boolean;
  title: ReactNode;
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
  workId: string;
  productItemCode: string;
  productionDate: string;
  note: string;
  packages: PackageDraft[];
}

let packageKeySeq = 1;
const newPackage = (): PackageDraft => ({ key: packageKeySeq++, qty: "" });

const emptyForm = (): ManualForm => ({
  workId: "",
  productItemCode: "",
  productionDate: todayStr(),
  note: "",
  packages: [newPackage()],
});

// ── 페이지 ────────────────────────────────────────────────────────────────────

export function InpiLotManagePage() {
  const [searchParams, setSearchParams] = useSearchParams();

  // 목록
  const [lots, setLots] = useState<FiberLotResponse[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [tabCounts, setTabCounts] = useState<Record<string, number> | null>(null);

  // 검색 옵션
  const [itemOptions, setItemOptions] = useState<ItemOptionResponse[]>([]);
  const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);

  const { sorting, sortParams, handleSortingChange } = useTableSorting();

  // 상세
  const [detail, setDetail] = useState<FiberLotDetailResponse | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailReqSeq = useRef(0);

  // 포장 라벨 출력 (상세의 LOT 기준). 닫으면 상세로 돌아간다
  const [labelOpen, setLabelOpen] = useState(false);

  // 수동 등록
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ManualForm>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [woOptions, setWoOptions] = useState<FiberWorkOrderResponse[]>([]);
  const [woLoading, setWoLoading] = useState(false);
  const [woError, setWoError] = useState<string | null>(null);
  const [woProducts, setWoProducts] = useState<FiberWorkOrderProductResponse[]>([]);
  const [woProductsLoading, setWoProductsLoading] = useState(false);
  const woReqSeq = useRef(0);

  // 브라우저 새로고침(F5) 때만 검색 조건을 비운다 (기존 목록 화면과 동일)
  useEffect(() => {
    const handleBeforeUnload = () => sessionStorage.setItem("is_browser_reload", "true");
    window.addEventListener("beforeunload", handleBeforeUnload);
    if (sessionStorage.getItem("is_browser_reload") === "true") {
      sessionStorage.removeItem("is_browser_reload");
      if (searchParams.toString()) setSearchParams({}, { replace: true });
    }
    setIsReady(true);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // URL 검색조건
  const currentPage = Number(searchParams.get("page") || "0");
  const queryTab = searchParams.get("tab") || "";
  const queryLotCode = searchParams.get("lotCode") || "";
  const queryOrderCode = searchParams.get("orderCode") || "";
  const queryBpCode = searchParams.get("bpCode") || "";
  const queryItem = searchParams.get("productItemCode") || "";
  const querySource = searchParams.get("sourceType") || "";
  const queryFrom = searchParams.get("productionDateFrom") || "";
  const queryTo = searchParams.get("productionDateTo") || "";

  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const lotCodeRef = useRef<HTMLInputElement>(null);
  const orderCodeRef = useRef<HTMLInputElement>(null);
  const bpCodeRef = useRef<HTMLSelectElement>(null);
  const itemRef = useRef<HTMLSelectElement>(null);
  const sourceRef = useRef<HTMLSelectElement>(null);

  // 검색 옵션 (제품 / 거래처)
  useEffect(() => {
    let ignore = false;
    Promise.allSettled([
      ItemApi.getOptions({ productType: PRODUCT_OPTION_TYPE, category: PRODUCT_OPTION_CATEGORIES }),
      BusinessPartnerApi.getOptions(BP_DIVISION.FIBER),
    ]).then(([itemRes, bpRes]) => {
      if (ignore) return;
      if (itemRes.status === "fulfilled") setItemOptions(itemRes.value.data ?? []);
      if (bpRes.status === "fulfilled") setBpOptions(bpRes.value.data ?? []);
      if (itemRes.status === "rejected" || bpRes.status === "rejected") {
        console.error("LOT 검색 옵션 조회 실패:", itemRes, bpRes);
      }
    });
    return () => {
      ignore = true;
    };
  }, []);

  const searchFields: SearchField[] = useMemo(
    () => [
      {
        type: "date",
        label: "생산일",
        startRef: fromRef,
        endRef: toRef,
        startValue: queryFrom,
        endValue: queryTo,
      },
      { type: "input", label: "LOT번호", ref: lotCodeRef, name: "lotCode", placeholder: "FP-", value: queryLotCode },
      { type: "input", label: "수주번호", ref: orderCodeRef, name: "orderCode", placeholder: "FSO-", value: queryOrderCode },
      {
        type: "select",
        label: "거래처",
        ref: bpCodeRef,
        value: queryBpCode,
        options: [
          { label: "전체", value: "" },
          ...bpOptions.map((bp) => ({ label: `${bp.bpNm} (${bp.bpCode ?? "-"})`, value: bp.bpCode })),
        ],
      },
      {
        type: "select",
        label: "제품",
        ref: itemRef,
        value: queryItem,
        options: [
          { label: "전체", value: "" },
          ...itemOptions.map((it) => ({ label: `${it.itemNm} (${it.itemCode})`, value: it.itemCode })),
        ],
      },
      {
        type: "select",
        label: "등록 방식",
        ref: sourceRef,
        value: querySource,
        options: [
          { label: "전체", value: "" },
          { label: "자동(실적)", value: "AUTO" },
          { label: "수동", value: "MANUAL" },
        ],
      },
    ],
    [itemOptions, bpOptions, queryFrom, queryTo, queryLotCode, queryOrderCode, queryBpCode, queryItem, querySource],
  );

  // 탭(출고 현황)을 뺀 공통 검색 조건
  const baseParams = useMemo(() => {
    const p: FiberLotListParams = {};
    if (queryLotCode) p.lotCode = queryLotCode;
    if (queryOrderCode) p.orderCode = queryOrderCode;
    if (queryBpCode) p.bpCode = queryBpCode;
    if (queryItem) p.productItemCode = queryItem;
    if (querySource) p.sourceType = querySource;
    if (queryFrom) p.productionDateFrom = queryFrom;
    if (queryTo) p.productionDateTo = queryTo;
    return p;
  }, [queryLotCode, queryOrderCode, queryBpCode, queryItem, querySource, queryFrom, queryTo]);

  // 목록
  useEffect(() => {
    if (!isReady) return;
    let ignore = false;
    setIsLoading(true);
    setListError(null);

    FiberLotApi.getList({
      ...baseParams,
      ...tabFilter(queryTab),
      page: currentPage,
      size: PAGE_SIZE,
      sort: sortParams.length > 0 ? sortParams : DEFAULT_SORT,
    })
      .then((res) => {
        if (ignore) return;
        setLots(res.data?.content ?? []);
        setTotalElements(res.data?.totalElements ?? 0);
        setTotalPages(res.data?.totalPages ?? 0);
      })
      .catch((err) => {
        if (ignore) return;
        console.error("LOT 목록 조회 실패:", err);
        setLots([]);
        setTotalElements(0);
        setTotalPages(0);
        setListError(getErrorMessage(err, "LOT 목록을 불러오지 못했습니다."));
      })
      .finally(() => {
        if (!ignore) setIsLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [isReady, baseParams, queryTab, currentPage, sortParams, refreshKey]);

  // 탭 건수 (탭마다 size=1 로 조회해서 totalElements 사용)
  useEffect(() => {
    if (!isReady) return;
    let ignore = false;
    Promise.all(
      TABS.map((tab) =>
        FiberLotApi.getList({ ...baseParams, ...tabFilter(tab.value), page: 0, size: 1 }).then(
          (res) => res.data?.totalElements ?? 0,
        ),
      ),
    )
      .then((nums) => {
        if (ignore) return;
        const counts: Record<string, number> = {};
        TABS.forEach((tab, i) => {
          counts[tab.value] = nums[i];
        });
        setTabCounts(counts);
      })
      .catch((err) => {
        if (ignore) return;
        console.error("LOT 탭 건수 조회 실패:", err);
        setTabCounts(null);
      });
    return () => {
      ignore = true;
    };
  }, [isReady, baseParams, refreshKey]);

  const handleSearch = () => {
    const next = new URLSearchParams(searchParams);
    next.set("page", "0");
    const entries: [string, string][] = [
      ["productionDateFrom", fromRef.current?.value || ""],
      ["productionDateTo", toRef.current?.value || ""],
      ["lotCode", lotCodeRef.current?.value.trim() || ""],
      ["orderCode", orderCodeRef.current?.value.trim() || ""],
      ["bpCode", bpCodeRef.current?.value || ""],
      ["productItemCode", itemRef.current?.value || ""],
      ["sourceType", sourceRef.current?.value || ""],
    ];
    entries.forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    setSearchParams(next);
  };

  const handleReset = () => setSearchParams({ page: "0" }, { replace: true });

  const handleTabChange = (tab: string) => {
    if (tab === queryTab) return;
    const next = new URLSearchParams(searchParams);
    next.set("page", "0");
    if (tab) next.set("tab", tab);
    else next.delete("tab");
    setSearchParams(next);
  };

  const handlePageChange = (page: number) => {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(page));
    setSearchParams(next);
  };

  // ── 상세 ──
  const openDetail = async (lotCode: string) => {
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
  };

  const closeDetail = () => setDetailOpen(false);

  // ── 포장 라벨 ──
  // 모달이 겹치지 않게 상세를 닫고 라벨 창을 연다
  const openLabels = () => {
    setDetailOpen(false);
    setLabelOpen(true);
  };

  const closeLabels = () => {
    setLabelOpen(false);
    if (detail) setDetailOpen(true);
  };

  // ── 수동 등록 ──
  const loadWorkOrders = async () => {
    setWoLoading(true);
    setWoError(null);
    try {
      const results = await Promise.all(
        MANUAL_WO_STATUSES.map((status) =>
          FiberWorkOrderApi.getList({ status, page: 0, size: WO_OPTION_SIZE, sort: "workId,desc" }),
        ),
      );
      const list = results
        .flatMap((res) => res.data?.content ?? [])
        .sort((a, b) => b.workId.localeCompare(a.workId));
      setWoOptions(list);
    } catch (err) {
      setWoOptions([]);
      setWoError(getErrorMessage(err, "작업지시 목록을 불러오지 못했습니다."));
    } finally {
      setWoLoading(false);
    }
  };

  const openForm = () => {
    woReqSeq.current++;
    setForm(emptyForm());
    setFormError(null);
    setWoProducts([]);
    setWoProductsLoading(false);
    setFormOpen(true);
    // 작업지시 상태는 수시로 바뀌므로 열 때마다 다시 불러온다
    loadWorkOrders();
  };

  const closeForm = () => {
    if (saving) return;
    setFormOpen(false);
    setFormError(null);
  };

  const selectedWo = woOptions.find((w) => w.workId === form.workId);
  const woStartDate = toLocalDate(selectedWo?.startAt);
  const selectedProduct = woProducts.find((p) => p.productItemCode === form.productItemCode);

  /** 작업지시를 고르면 그 수주에 배분된 제품(작업지시 상세의 products)만 고를 수 있게 한다 */
  const handleWoChange = async (workId: string) => {
    setForm((f) => ({ ...f, workId, productItemCode: "" }));
    setFormError(null);
    const seq = ++woReqSeq.current;

    if (!workId) {
      setWoProducts([]);
      setWoProductsLoading(false);
      return;
    }

    setWoProductsLoading(true);
    try {
      const res = await FiberWorkOrderApi.getDetail(encodeURIComponent(workId));
      if (seq !== woReqSeq.current) return;
      const products = res.data?.products ?? [];
      setWoProducts(products);
      if (products.length === 1) setForm((f) => ({ ...f, productItemCode: products[0].productItemCode }));
    } catch (err) {
      if (seq !== woReqSeq.current) return;
      setWoProducts([]);
      setFormError(getErrorMessage(err, "작업지시의 제품 배분을 불러오지 못했습니다."));
    } finally {
      if (seq === woReqSeq.current) setWoProductsLoading(false);
    }
  };

  const setPackageQty = (key: number, qty: string) =>
    setForm((f) => ({ ...f, packages: f.packages.map((p) => (p.key === key ? { ...p, qty } : p)) }));

  const addPackage = () => setForm((f) => ({ ...f, packages: [...f.packages, newPackage()] }));

  const removePackage = (key: number) =>
    setForm((f) => (f.packages.length <= 1 ? f : { ...f, packages: f.packages.filter((p) => p.key !== key) }));

  const formTotalQty = form.packages.reduce((sum, p) => sum + (Number(p.qty) || 0), 0);

  const validateForm = (): string | null => {
    if (!form.workId) return "작업지시를 선택해 주세요.";
    if (woProductsLoading) return "작업지시의 제품 배분을 불러오는 중입니다.";
    if (!form.productItemCode) return "제품을 선택해 주세요.";
    if (!woProducts.some((p) => p.productItemCode === form.productItemCode))
      return "이 작업지시 수주에 배분된 제품이 아닙니다.";
    if (!form.productionDate) return "생산일을 입력해 주세요.";
    if (form.productionDate > todayStr()) return `생산일(${form.productionDate})은 미래일 수 없습니다.`;
    if (woStartDate && form.productionDate < woStartDate)
      return `생산일(${form.productionDate})은 작업 시작일(${woStartDate})보다 빠를 수 없습니다.`;
    if (form.packages.length < 1) return "포장을 1개 이상 입력해 주세요.";
    const badIdx = form.packages.findIndex((p) => p.qty.trim() === "" || !(Number(p.qty) > 0));
    if (badIdx >= 0) return `${badIdx + 1}번 포장 무게를 0보다 큰 값으로 입력해 주세요.`;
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
      workId: form.workId,
      productItemCode: form.productItemCode,
      productionDate: form.productionDate,
      packages: form.packages.map((p) => ({ packageQty: Number(p.qty) })),
      note: form.note.trim() || null,
    };

    setSaving(true);
    setFormError(null);
    try {
      const res = await FiberLotApi.create(body);
      const created = res.data;
      setFormOpen(false);
      const next = new URLSearchParams(searchParams);
      next.set("page", "0");
      setSearchParams(next);
      setRefreshKey((k) => k + 1);
      // 발급된 포장 바코드 라벨 출력 창을 바로 띄운다 (닫으면 등록된 LOT 상세)
      if (created) {
        detailReqSeq.current++;
        setDetail(created);
        setDetailError(null);
        setDetailLoading(false);
        if (created.packages.length > 0) setLabelOpen(true);
        else setDetailOpen(true);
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
        cell: ({ row }) => (
          <span className={`flot-code${row.original.status === "CANCELLED" ? " is-cancelled" : ""}`}>
            {row.original.lotCode}
          </span>
        ),
      },
      {
        accessorKey: "sourceType",
        header: "등록",
        enableSorting: false,
        cell: ({ row }) => <SourceTag sourceType={row.original.sourceType} />,
      },
      {
        accessorKey: "status",
        header: "상태",
        enableSorting: false,
        cell: ({ row }) => <StatusTag status={row.original.status} />,
      },
      {
        accessorKey: "productItemNm",
        header: "제품",
        enableSorting: false,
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
        header: "수량",
        cell: ({ getValue }) => <span className="fwo-time">{fmtKg(getValue<number>())}</span>,
      },
      {
        id: "packages",
        header: "포장 · 출고",
        enableSorting: false,
        cell: ({ row }) => <PackageCell lot={row.original} />,
      },
      {
        accessorKey: "shipStatus",
        header: "출고 현황",
        enableSorting: false,
        cell: ({ row }) => <ShipBadge lot={row.original} />,
      },
      {
        accessorKey: "orderCode",
        header: "수주 · 거래처",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.orderCode ? (
            <>
              <span className="flot-code">{row.original.orderCode}</span>
              <span className="fwo-sub">{row.original.bpNm ?? "-"}</span>
            </>
          ) : (
            <span className="fwo-sub">수주 미지정</span>
          ),
      },
      {
        accessorKey: "workId",
        header: "작업지시",
        enableSorting: false,
        cell: ({ row }) => (
          <>
            <span className="flot-code">{row.original.workId ?? "-"}</span>
            {row.original.sourceType === "MANUAL" && <span className="fwo-sub">실적 없음 (수동)</span>}
          </>
        ),
      },
      {
        id: "rawLotCodes",
        header: "원료 LOT",
        enableSorting: false,
        cell: ({ row }) => {
          const codes = row.original.rawLotCodes ?? [];
          if (codes.length === 0) return <span className="fwo-sub">–</span>;
          return (
            <>
              {codes.slice(0, 2).map((c) => (
                <span key={c} className="flot-code flot-block">
                  {c}
                </span>
              ))}
              {codes.length > 2 && <span className="fwo-sub">외 {codes.length - 2}건</span>}
            </>
          );
        },
      },
      {
        accessorKey: "registeredByNm",
        header: "등록자",
        enableSorting: false,
        cell: ({ row }) => row.original.registeredByNm || row.original.registeredBy || "-",
      },
    ],
    [],
  );

  const lot = detail?.lot;
  const labelItems = useMemo(() => (detail ? buildLotLabelItems(detail) : []), [detail]);
  const labelTotalQty = labelItems.reduce((sum, item) => sum + (item.qty ?? 0), 0);

  return (
    <section className="screenStack">
      {/* ── LOT 흐름 ── */}
      <Panel title="LOT 흐름" className="lotFlowPanel">
        <ol
          className="fshStepper"
          aria-label="LOT 흐름"
          style={{ "--steps": FLOW_STEPS.length, margin: 0 } as CSSProperties}
        >
          {FLOW_STEPS.map((step, i) => (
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
        <div className="inpiListBar">
          <div className="toggleGroup" role="group" aria-label="출고 현황 빠른 필터">
            {TABS.map((tab) => (
              <button
                key={tab.value || "all"}
                type="button"
                className={`toggleButton${queryTab === tab.value ? " isActive" : ""}`}
                aria-pressed={queryTab === tab.value}
                onClick={() => handleTabChange(tab.value)}
              >
                {tab.label}
                <b className="toggleCount"> {tabCounts ? (tabCounts[tab.value] ?? 0).toLocaleString() : "-"}</b>
              </button>
            ))}
          </div>
        </div>

        {listError && <p className="fwo-fieldError">{listError}</p>}

        <div className="relative min-h-[300px]">
          {isLoading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <>
              <CusTable
                data={lots}
                columns={columns}
                sorting={sorting}
                onSortingChange={handleSortingChange}
                onRowClick={(row: FiberLotResponse) => openDetail(row.lotCode)}
                noDataMessage="조건에 맞는 LOT이 없습니다."
              />
              <CusPagination
                page={currentPage}
                totalPages={totalPages}
                totalCount={totalElements}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </div>
      </Panel>

      {/* ── 상세 모달 ── */}
      <FlotModal
        open={detailOpen}
        size="lg"
        title={
          lot && !detailLoading ? (
            <span className="flot-code flot-titleCode">{lot.lotCode}</span>
          ) : (
            "LOT 상세"
          )
        }
        meta={
          lot && !detailLoading ? (
            <>
              <SourceTag sourceType={lot.sourceType} />
              {lot.status === "CANCELLED" ? <StatusTag status={lot.status} /> : <ShipBadge lot={lot} />}
              <span className="flot-modal__metaText">
                {lot.productItemNm} · 생산일 {lot.productionDate} · 등록 {lot.registeredByNm || lot.registeredBy}
              </span>
            </>
          ) : undefined
        }
        onClose={closeDetail}
        footer={
          <>
            <span className="flot-modal__footInfo">LOT 삭제 기능은 없습니다.</span>
            <button type="button" className="ghostButton" onClick={closeDetail}>
              닫기
            </button>
          </>
        }
      >
        {detailLoading && <p className="fwo-empty">불러오는 중…</p>}
        {!detailLoading && detailError && <p className="fwo-fieldError">{detailError}</p>}

        {!detailLoading && !detailError && detail && lot && (
          <div className="flot-detail">
            {lot.status === "CANCELLED" ? (
              <div className="fshCancelBar">
                <b>취소된 LOT</b>
                <span>
                  원본 실적이 삭제되어 취소되었습니다. 포장도 함께 지워졌고, 라벨이 이미 인쇄됐을 수 있어 이 번호는 다시
                  발급되지 않습니다.
                </span>
              </div>
            ) : lot.sourceType === "MANUAL" ? (
              <p className="fwo-info">
                실적 기록 없이 작업지시 <b>{lot.workId ?? "-"}</b> 아래 수동으로 올린 LOT입니다.
              </p>
            ) : null}

            {lot.status !== "CANCELLED" && !lot.orderCode && (
              <p className="fwo-lockNote">수주가 지정되지 않은 LOT입니다. 재고에만 잡히며 출고지시서에 실을 수 없습니다.</p>
            )}

            <dl className="flot-readGrid">
              <div>
                <dt>LOT 수량</dt>
                <dd>{fmtKg(lot.lotQty)}</dd>
              </div>
              <div>
                <dt>포장</dt>
                <dd>{lot.packageCount}개</dd>
              </div>
              <div>
                <dt>출고</dt>
                <dd>
                  {lot.shippedPackageCount}개 · {fmtKg(lot.shippedQty)}
                </dd>
              </div>
              <div>
                <dt>등록 방식</dt>
                <dd>{lot.sourceType === "MANUAL" ? "수동" : "자동 (실적 저장)"}</dd>
              </div>
              <div>
                <dt>수주</dt>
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
                <dt>작업지시 · 실적</dt>
                <dd>
                  {lot.workId ?? "-"}
                  <span className="fwo-sub">{lot.perfId != null ? `실적 #${lot.perfId}` : "실적 없음"}</span>
                </dd>
              </div>
              <div>
                <dt>생산일</dt>
                <dd>{lot.productionDate}</dd>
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
                <dd>{lot.note || "–"}</dd>
              </div>
            </dl>

            <section className="flot-section">
              <div className="flot-sectionHead">
                <h3>
                  포장 · 라벨 <small>라벨 바코드 · 실린 출고지시서 · {detail.packages.length}개</small>
                </h3>
                {/* 취소된 LOT은 포장이 지워져 라벨이 없다 */}
                {lot.status !== "CANCELLED" && (
                  <button
                    type="button"
                    className="miniButton"
                    disabled={detail.packages.length === 0}
                    title={detail.packages.length === 0 ? "포장이 없어 라벨을 출력할 수 없습니다." : undefined}
                    onClick={openLabels}
                  >
                    라벨 출력
                  </button>
                )}
              </div>
              <div className="fwo-tableWrap">
                <table className="fwo-table">
                  <thead>
                    <tr>
                      <th>순번</th>
                      <th>포장 바코드</th>
                      <th className="is-num">무게</th>
                      <th>출고지시서</th>
                      <th>상태</th>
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
                          <td className="flot-code">{p.shipId ?? "–"}</td>
                          <td>
                            {!p.shipmentStatus ? (
                              <Badge tone="muted">미출고</Badge>
                            ) : p.shipmentStatus === "SHIPPED" ? (
                              <Badge tone="good">출고 완료</Badge>
                            ) : (
                              <Badge tone="warn">
                                {SHIPMENT_STATUS_LABEL[p.shipmentStatus] ?? p.shipmentStatus} (출고 전)
                              </Badge>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="flot-section">
              <h3>
                투입 원료 <small>{detail.inputs.length}건</small>
              </h3>
              {detail.inputs.length === 0 ? (
                <p className="flot-hint">
                  {lot.status === "CANCELLED"
                    ? "원본 실적이 삭제되어 투입 기록이 없습니다."
                    : lot.sourceType === "MANUAL"
                      ? "수동 LOT은 실적이 없어서 투입 원료 기록이 없습니다."
                      : "투입 원료가 없습니다."}
                </p>
              ) : (
                <div className="fwo-tableWrap">
                  <table className="fwo-table">
                    <thead>
                      <tr>
                        <th>원료(입고) LOT</th>
                        <th>원물</th>
                        <th className="is-num">투입 중량</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.inputs.map((input) => (
                        <tr key={input.receiptId}>
                          <td className="flot-code">{input.receiptLotCode}</td>
                          <td>
                            {input.rawItemNm}
                            <span className="fwo-sub">{input.rawItemCode}</span>
                          </td>
                          <td className="is-num">{fmtKg(input.inputQty)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </FlotModal>

      {/* ── 포장 라벨 출력 (상세 · 수동 등록 직후) ── */}
      <LabelPrintModal
        key={lot?.lotCode ?? "none"}
        isOpen={labelOpen && !!detail}
        onClose={closeLabels}
        items={labelItems}
        selectable
        modalTitle={lot ? `포장 라벨 출력 · ${lot.lotCode}` : undefined}
        subtitle={
          lot
            ? `${lot.productItemNm || lot.productItemCode} · ${lot.bpNm || "-"} · 포장 ${labelItems.length}개 / ${fmtKg(
                Math.round(labelTotalQty * 100) / 100,
              )}`
            : undefined
        }
        footerNote="출고된 포장도 함께 표시됩니다. 다시 뽑을 라벨만 고르려면 '고른 라벨만'을 쓰세요."
      />

      {/* ── 수동 등록 모달 ── */}
      <FlotModal
        open={formOpen}
        title="LOT 수동 등록"
        meta={
          <span className="flot-modal__metaText">
            실적 기록이 빠진 포대를 작업지시 아래 LOT으로 올립니다.
          </span>
        }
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
              disabled={saving || woLoading || woProductsLoading}
            >
              {saving ? "등록 중…" : "등록"}
            </button>
          </>
        }
      >
        <form id={CREATE_FORM_ID} className="flot-form" onSubmit={handleCreate} noValidate>
          {woError && (
            <p className="fwo-fieldError">
              {woError}{" "}
              <button type="button" className="miniButton" onClick={loadWorkOrders}>
                다시 불러오기
              </button>
            </p>
          )}

          <div className="flot-grid">
            <label className="flot-field is-wide">
              <span>
                작업지시 <em>*</em>
              </span>
              <select value={form.workId} disabled={woLoading} onChange={(e) => handleWoChange(e.target.value)}>
                <option value="">
                  {woLoading ? "불러오는 중…" : woOptions.length === 0 ? "고를 수 있는 작업지시 없음" : "작업지시 선택"}
                </option>
                {woOptions.map((w) => (
                  <option key={w.workId} value={w.workId}>
                    {w.workId} · {w.orderCode} {w.bpNm ?? ""} · {FIBER_WO_STATUS_LABEL[w.status] ?? w.status}
                  </option>
                ))}
              </select>
              <small>작업 중이거나 완료된 작업지시만 등록됩니다. 수주는 작업지시의 수주로 정해집니다.</small>
            </label>

            {selectedWo && (
              <dl className="flot-readGrid is-wide">
                <div>
                  <dt>수주</dt>
                  <dd>{selectedWo.orderCode ?? "-"}</dd>
                </div>
                <div>
                  <dt>거래처</dt>
                  <dd>{selectedWo.bpNm ?? "-"}</dd>
                </div>
                <div>
                  <dt>작업 상태</dt>
                  <dd>
                    <Badge tone={FIBER_WO_STATUS_TONE[selectedWo.status] ?? "muted"}>
                      {FIBER_WO_STATUS_LABEL[selectedWo.status] ?? selectedWo.status}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt>작업 시작일</dt>
                  <dd>{woStartDate || "–"}</dd>
                </div>
              </dl>
            )}

            {selectedWo && (
              <p className="flot-warn" role="note">
                <ExclamationTriangleIcon aria-hidden="true" />
                <span>
                  등록하면 <b>{selectedWo.workId}</b> 작업지시는 더 이상 취소할 수 없습니다. (LOT 삭제 불가)
                </span>
              </p>
            )}

            <label className="flot-field">
              <span>
                제품 <em>*</em>
              </span>
              <select
                value={form.productItemCode}
                disabled={!form.workId || woProductsLoading}
                onChange={(e) => setForm((f) => ({ ...f, productItemCode: e.target.value }))}
              >
                <option value="">
                  {!form.workId
                    ? "작업지시를 먼저 고르세요"
                    : woProductsLoading
                      ? "배분 제품 불러오는 중…"
                      : woProducts.length === 0
                        ? "배분된 제품 없음"
                        : "제품 선택"}
                </option>
                {woProducts.map((p) => (
                  <option key={p.productItemCode} value={p.productItemCode}>
                    {p.productItemNm} ({p.productItemCode}) · 생산 {fmtKg(p.outputQty)}
                  </option>
                ))}
              </select>
              <small>
                {selectedProduct
                  ? `원물 배분 ${fmtKg(selectedProduct.allocatedQty)} · 투입 ${fmtKg(selectedProduct.inputQty)} · 생산 ${fmtKg(selectedProduct.outputQty)}`
                  : "작업지시 수주에 배분된 인피 생산품"}
              </small>
            </label>

            <label className="flot-field">
              <span>
                생산일 <em>*</em>
              </span>
              <input
                type="date"
                value={form.productionDate}
                min={woStartDate || undefined}
                max={todayStr()}
                onChange={(e) => setForm((f) => ({ ...f, productionDate: e.target.value }))}
              />
              <small>작업 시작일 이후 · 미래 불가 · LOT 번호의 날짜가 됩니다</small>
            </label>

            <div className="flot-field is-wide">
              <span>
                포장 무게 <em>*</em>
              </span>
              <ol className="flot-pkgRows">
                {form.packages.map((p, idx) => (
                  <li key={p.key} className="flot-pkgRow">
                    <span className="flot-code">
                      FP-{(form.productionDate || todayStr()).replaceAll("-", "")}-NN-{pad2(idx + 1)}
                    </span>
                    <div className="flot-suffix">
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={p.qty}
                        placeholder="무게"
                        aria-label={`${idx + 1}번 포장 무게(kg)`}
                        onChange={(e) => setPackageQty(p.key, e.target.value)}
                      />
                      <span>kg</span>
                    </div>
                    <button
                      type="button"
                      className="miniButton danger"
                      onClick={() => removePackage(p.key)}
                      disabled={form.packages.length <= 1}
                    >
                      삭제
                    </button>
                  </li>
                ))}
              </ol>
              <div>
                <button type="button" className="flot-dashedBtn" onClick={addPackage}>
                  + 포장 추가
                </button>
              </div>
              <div className="flot-sumLine">
                <span>LOT 수량 = 포장 무게 합계</span>
                <b>{fmtKg(formTotalQty)}</b>
              </div>
            </div>

            <label className="flot-field is-wide">
              <span>비고</span>
              <textarea
                value={form.note}
                maxLength={255}
                placeholder="예: 3번 포대 실적 기록 누락분"
                onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              />
              <small>수주와 상관없는 재고는 여기가 아니라 재고관리의 재고 조정으로 처리합니다.</small>
            </label>
          </div>

          {formError && (
            <div className="flot-errorBox" role="alert">
              {formError}
            </div>
          )}
        </form>
      </FlotModal>
    </section>
  );
}
