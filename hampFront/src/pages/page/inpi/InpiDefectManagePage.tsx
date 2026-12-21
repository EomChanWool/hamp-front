import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ArchiveBoxIcon,
  ClipboardDocumentListIcon,
  ExclamationTriangleIcon,
  PencilSquareIcon,
} from "@heroicons/react/24/outline";
import { LockClosedIcon, XMarkIcon } from "@heroicons/react/20/solid";
import { Badge } from "@components/common/Badge";
import { Panel } from "@components/card/Panel";
import { SearchBand, type SearchField } from "@components/search/SearchBand";
import { CusTable } from "@components/table/CusTable";
import { CusPagination } from "@components/table/CusPagination";
import Spinner from "@/components/common/Spinner";
import { useTableSorting } from "@/hooks/useTableSorting";
import {
  FiberDefectApi,
  type FiberDefectListParams,
  type FiberDefectLotOptionResponse,
  type FiberDefectResponse,
} from "@/api/inpi/FiberDefect";
import { FiberLotApi, type FiberLotDetailPackage } from "@/api/inpi/FiberLot";
import { FiberStockApi } from "@/api/inpi/FiberStock";
import { DefectApi, type DefectOptionResponse } from "@/api/master/Defect";
import { ItemApi, type ItemCategory, type ItemOptionResponse, type ProductType } from "@/api/master/Item";
import { BP_DIVISION, BusinessPartnerApi, type BusinessPartnerOptionResponse } from "@/api/sales/BusinessPartner";
import { getErrorMessage } from "@/utils/fiberWorkOrder";
import "@components/table/Custable.css";
import "@/pages/page/ioInpi/ioInpi.css";
import "@/pages/page/inpi/Inpi.css";
import "@/pages/page/inpi/InpiDefect.css";
import { SelectBox, type SelectBoxOption } from "@/components/common/SelectBox";

// ── 상수 ─────────────────────────────────────────────────────────────────────

const PAGE_SIZE = 10;
const NOTE_MAX = 255;

/**
 * 목록 API 에 editable 조건과 집계가 없어서, 조건에 맞는 기록을 모두 받아 화면에서 탭/페이지를 나눈다.
 * 한 번에 FETCH_SIZE 건씩, 최대 FETCH_MAX_PAGES 번까지만 받는다.
 * TODO: 백엔드에 editable 파라미터와 요약 API 가 생기면 서버 페이징으로 교체
 */
const FETCH_SIZE = 200;
const FETCH_MAX_PAGES = 25;

/** 검색 조건의 제품 셀렉트 범위 (종류 작물(1) + 완제품(2) = 인피 생산품) */
const PRODUCT_OPTION_TYPE: ProductType = 1;
const PRODUCT_OPTION_CATEGORIES: ItemCategory[] = [2];

const CREATE_FORM_ID = "fdef-create-form";
const EDIT_FORM_ID = "fdef-edit-form";

/** 수정 가능 여부 탭 (응답의 editable 기준) */
const TABS = [
  { value: "", label: "전체" },
  { value: "Y", label: "수정 가능" },
  { value: "N", label: "잠김" },
] as const;

/** 포장 현재 상태. UNSHIPPED = 재고 조회에 실패해 재고/조정을 구분하지 못한 출고 전 포장 */
type PackageState = "STOCK" | "ADJUSTED" | "UNSHIPPED" | "IN_SHIPMENT" | "SHIPPED";
type LotPackage = FiberLotDetailPackage & { state: PackageState };

interface LotPackages {
  packages: LotPackage[];
  /** 조정으로 뺐지만 포장 목록에는 없는 중량(kg) */
  hiddenAdjustedQty: number;
  /** 재고 조회 실패 여부 */
  stockFailed: boolean;
}

const PACKAGE_STATE: Record<PackageState, { label: string; className?: string }> = {
  STOCK: { label: "재고" },
  ADJUSTED: { label: "조정으로 뺌", className: "is-crit" },
  UNSHIPPED: { label: "출고 전" },
  IN_SHIPMENT: { label: "지시서 대기", className: "is-warn" },
  SHIPPED: { label: "출고완료", className: "is-good" },
};

/** 출고지시서에 실렸지만 아직 출고 전인 상태 */
const SHIPMENT_STATUS_LABEL: Record<string, string> = {
  WAITING: "지시서 대기",
  CHECKING: "검수 중",
  SCANNED: "스캔됨",
};

// ── 유틸 ─────────────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");
const round2 = (n: number) => Math.round(n * 100) / 100;

const fmtNum = (v: number | null | undefined) =>
  Number(v ?? 0).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const fmtKg = (v: number | null | undefined) => `${fmtNum(v)} kg`;

const toDateStr = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const fmtDateTime = (v: string | null | undefined) => {
  if (!v) return "-";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return `${toDateStr(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const sumQty = (rows: FiberDefectResponse[]) => round2(rows.reduce((sum, r) => sum + Number(r.defectQty), 0));

/** 조건에 맞는 불량 기록을 모두 조회 (최신 등록 순) */
async function fetchAllDefects(params: FiberDefectListParams) {
  const load = (page: number) =>
    FiberDefectApi.getList({ ...params, page, size: FETCH_SIZE, sort: ["createdAt,desc"] });

  const first = await load(0);
  const totalPages = first.data?.totalPages ?? 0;
  const lastPage = Math.min(totalPages, FETCH_MAX_PAGES);
  const rest = await Promise.all(Array.from({ length: Math.max(0, lastPage - 1) }, (_, i) => load(i + 1)));

  return {
    rows: [first, ...rest].flatMap((res) => res.data?.content ?? []),
    truncated: totalPages > FETCH_MAX_PAGES,
  };
}

/** 불량 기록 조회 훅. params 가 null 이면 조회하지 않는다 */
function useDefectRows(params: FiberDefectListParams | null, refreshKey: number) {
  const [rows, setRows] = useState<FiberDefectResponse[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params) return;
    let ignore = false;
    setLoading(true);
    setError(null);
    fetchAllDefects(params)
      .then((res) => {
        if (ignore) return;
        setRows(res.rows);
        setTruncated(res.truncated);
      })
      .catch((err) => {
        if (ignore) return;
        console.error("섬유 불량 목록 조회 실패:", err);
        setRows([]);
        setTruncated(false);
        setError(getErrorMessage(err, "불량 목록을 불러오지 못했습니다."));
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [params, refreshKey]);

  return { rows, truncated, loading, error };
}

const sumPackages = (packages: LotPackage[], state: PackageState) =>
  round2(packages.filter((p) => p.state === state).reduce((sum, p) => sum + Number(p.packageQty), 0));

/**
 * LOT 포장 목록 + 포장별 현재 상태
 * LOT 상세에는 조정으로 뺀 포장의 구분값이 없어서 재고 포장 목록과 비교한다.
 * - 출고지시서에 실리지 않았는데 재고 포장에도 없으면 조정으로 뺀 포장
 * - 상세 목록에 아예 없는 조정 포장은 LOT 의 조정 감소량 합계로 중량만 보여준다
 */
async function fetchLotPackages(lotCode: string): Promise<LotPackages> {
  const [detailRes, stockRes] = await Promise.allSettled([
    FiberLotApi.getDetail(lotCode),
    FiberStockApi.getLots({ lotCode }),
  ]);
  if (detailRes.status === "rejected") throw detailRes.reason;

  const stockFailed = stockRes.status === "rejected";
  if (stockFailed) console.error("LOT 재고 포장 조회 실패:", stockRes.reason);
  // 재고 포장이 하나도 없는 LOT 은 목록에 나오지 않는다
  const stockLot = stockFailed ? undefined : (stockRes.value.data ?? []).find((l) => l.lotCode === lotCode);
  const stockIds = new Set((stockLot?.packages ?? []).map((p) => p.packageId));

  const getState = (p: FiberLotDetailPackage): PackageState => {
    if (p.shipmentStatus) return p.shipmentStatus === "SHIPPED" ? "SHIPPED" : "IN_SHIPMENT";
    if (stockFailed) return "UNSHIPPED";
    return stockIds.has(p.packageId) ? "STOCK" : "ADJUSTED";
  };

  const packages = (detailRes.value.data?.packages ?? [])
    .map((p) => ({ ...p, state: getState(p) }))
    .sort((a, b) => a.packageSeq - b.packageSeq);

  return {
    packages,
    hiddenAdjustedQty: Math.max(0, round2((stockLot?.adjustedOutQty ?? 0) - sumPackages(packages, "ADJUSTED"))),
    stockFailed,
  };
}

/** LOT 의 포장 목록 조회 훅. lotCode 가 null 이면 조회하지 않는다 */
function useLotPackages(lotCode: string | null) {
  const [state, setState] = useState<{ lotCode: string; result: LotPackages | null } | null>(null);

  useEffect(() => {
    setState(null);
    if (!lotCode) return;
    let ignore = false;
    fetchLotPackages(lotCode)
      .then((result) => {
        if (!ignore) setState({ lotCode, result });
      })
      .catch((err) => {
        if (ignore) return;
        console.error("LOT 포장 목록 조회 실패:", err);
        setState({ lotCode, result: null });
      });
    return () => {
      ignore = true;
    };
  }, [lotCode]);

  const loaded = state !== null && state.lotCode === lotCode;
  const result = loaded ? state.result : null;
  return { result, loading: !loaded, shippedQty: result ? sumPackages(result.packages, "SHIPPED") : 0 };
}

// ── 작은 표시 컴포넌트 ────────────────────────────────────────────────────────

const EditableBadge = ({ editable }: { editable: boolean }) =>
  editable ? <Badge tone="good">수정 가능</Badge> : <Badge tone="muted">잠김</Badge>;

function StatCard({
  Icon,
  tone = "default",
  label,
  value,
  unit,
  sub,
}: {
  Icon: typeof ClipboardDocumentListIcon;
  tone?: "default" | "alert" | "done";
  label: string;
  value: string;
  unit?: string;
  sub: string;
}) {
  return (
    <div className={`fdef-kpi is-${tone}`}>
      <div className="fdef-kpi__top">
        <span className="fdef-kpi__icon" aria-hidden="true">
          <Icon />
        </span>
        <span className="fdef-kpi__label">{label}</span>
      </div>
      <div className="fdef-kpi__value">
        <span title={value}>{value}</span>
        {unit && <small>{unit}</small>}
      </div>
      <div className="fdef-kpi__sub">{sub}</div>
    </div>
  );
}

/** LOT 중량 안에서 출고완료 / 기존 불량 / 이번 입력 / 남는 중량을 보여주는 막대 (total = 출고 전 중량) */
function CapacityGauge({
  total,
  shipped,
  registered,
  input,
}: {
  total: number;
  shipped: number;
  registered: number;
  input: number;
}) {
  const max = Math.max(0, round2(total - registered));
  const isOver = input > max;
  const shownInput = Math.min(input, max);
  const remain = round2(max - shownInput);
  const whole = total + shipped;
  const pct = (v: number) => `${whole > 0 ? Math.min(100, (v / whole) * 100) : 0}%`;

  return (
    <div className={`fdef-gauge${isOver ? " is-over" : ""}`}>
      <div className="fdef-gauge__head">
        <span>등록 가능 중량</span>
        <b>
          {fmtNum(max)} <small>/ 출고 전 {fmtKg(total)}</small>
        </b>
      </div>
      <div className="fdef-gauge__bar" aria-hidden="true">
        <i className="is-shipped" style={{ width: pct(shipped) }} />
        <i className="is-registered" style={{ width: pct(registered) }} />
        <i className="is-input" style={{ width: pct(shownInput) }} />
      </div>
      <ul className="fdef-gauge__legend">
        {shipped > 0 && <li className="is-shipped">출고완료 {fmtKg(shipped)} (제외)</li>}
        <li className="is-registered">기존 불량 {fmtKg(registered)}</li>
        <li className="is-input">이번 입력 {fmtKg(input)}</li>
        <li className="is-remain">{isOver ? `${fmtKg(round2(input - max))} 초과` : `남는 중량 ${fmtKg(remain)}`}</li>
      </ul>
    </div>
  );
}

/** LOT 에 묶인 포장 목록 (포장 번호 · 무게 · 상태) */
function PackageList({ result, loading }: { result: LotPackages | null; loading: boolean }) {
  return (
    <div className="fdef-pkgs">
      <p className="fdef-pkgs__head">포장 {result && <b>{result.packages.length}개</b>}</p>
      {loading ? (
        <p className="fdef-hint">불러오는 중…</p>
      ) : !result ? (
        <p className="fdef-hint">포장 목록을 불러오지 못했습니다. 불량 기록에는 영향이 없습니다.</p>
      ) : (
        <>
          {result.packages.length === 0 ? (
            <p className="fdef-hint">포장이 없습니다.</p>
          ) : (
            <ul>
              {result.packages.map((p) => {
                const meta = PACKAGE_STATE[p.state];
                const label =
                  p.state === "IN_SHIPMENT" ? (SHIPMENT_STATUS_LABEL[p.shipmentStatus ?? ""] ?? meta.label) : meta.label;
                return (
                  <li key={p.packageId} className={p.state === "SHIPPED" ? "is-shipped" : undefined}>
                    <span className="fdef-code">{p.packageCode}</span>
                    <span className="fdef-pkgs__info">
                      {fmtKg(p.packageQty)}
                      <em className={meta.className}>{label}</em>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {result.hiddenAdjustedQty > 0 && (
            <p className="fdef-hint">이 밖에 재고조정으로 뺀 포장 {fmtKg(result.hiddenAdjustedQty)}이 있습니다.</p>
          )}
          {result.stockFailed && <p className="fdef-hint">재고조정으로 뺀 포장인지는 확인하지 못했습니다.</p>}
        </>
      )}
    </div>
  );
}

// ── 모달 ─────────────────────────────────────────────────────────────────────

interface DefectModalProps {
  open: boolean;
  title: ReactNode;
  meta?: ReactNode;
  onClose: () => void;
  /** true 면 Esc / 바깥 클릭 / 닫기 버튼으로 닫히지 않음 (저장 중) */
  busy?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

function DefectModal({ open, title, meta, onClose, busy = false, footer, children }: DefectModalProps) {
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
    const frame = requestAnimationFrame(() => dialogRef.current?.focus());

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      // Tab 포커스를 모달 안에 가둔다
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="fdef-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="fdef-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="fdef-modal__head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {meta && <p>{meta}</p>}
          </div>
          <button type="button" className="fdef-modal__close" aria-label="닫기" onClick={onClose} disabled={busy}>
            <XMarkIcon aria-hidden="true" />
          </button>
        </header>
        <div className="fdef-modal__body">{children}</div>
        {footer && <footer className="fdef-modal__foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

/** 모달 상단 LOT 요약 (등록 / 상세 공용) */
function LotSummary({
  lot,
  showLotCode = false,
}: {
  lot: FiberDefectLotOptionResponse | FiberDefectResponse;
  showLotCode?: boolean;
}) {
  return (
    <dl className="fdef-summary">
      {showLotCode && (
        <div>
          <dt>LOT번호</dt>
          <dd className="fdef-code">{lot.lotCode}</dd>
        </div>
      )}
      <div>
        <dt>제품</dt>
        <dd>{lot.productItemNm || lot.productItemCode}</dd>
      </div>
      <div>
        <dt>수주 · 거래처</dt>
        <dd>{[lot.orderCode, lot.bpNm].filter(Boolean).join(" · ") || "수주 미지정"}</dd>
      </div>
      <div>
        <dt>작업지시</dt>
        <dd>{lot.workId ?? "-"}</dd>
      </div>
      <div>
        <dt>생산일</dt>
        <dd>{lot.productionDate}</dd>
      </div>
    </dl>
  );
}

// ── 입력 폼 (등록 / 수정 공용) ────────────────────────────────────────────────

interface DefectForm {
  defCode: string;
  qty: string;
  note: string;
}

const EMPTY_FORM: DefectForm = { defCode: "", qty: "", note: "" };

/** max 가 null 이면 최대 중량을 모르는 상태 (서버 검증에 맡김) */
function validateDefect(form: DefectForm, max: number | null): string | null {
  if (!form.defCode) return "불량코드를 선택해 주세요.";
  const qty = Number(form.qty);
  if (form.qty.trim() === "" || !(qty >= 0.01)) return "불량 중량은 0.01 kg 이상으로 입력해 주세요.";
  if (!/^\d*(\.\d{1,2})?$/.test(form.qty.trim())) return "불량 중량은 소수 둘째 자리까지 입력할 수 있습니다.";
  if (max !== null && qty > max) return `불량 중량(${fmtKg(qty)})이 등록 가능 중량(${fmtKg(max)})을 넘습니다.`;
  if (form.note.length > NOTE_MAX) return `비고는 ${NOTE_MAX}자까지 입력할 수 있습니다.`;
  return null;
}

function DefectFields({
  form,
  onChange,
  options,
  optionsError,
  max,
  qtyDisabled = false,
}: {
  form: DefectForm;
  onChange: (patch: Partial<DefectForm>) => void;
  options: DefectOptionResponse[];
  optionsError: string | null;
  max: number | null;
  qtyDisabled?: boolean;
}) {
  const qtyId = useId();
  return (
    <>
      <div className="fdef-grid">
        {/* SelectBox 를 label 로 감싸면 옵션 클릭이 여는 버튼으로 다시 전달돼 선택창이 닫히지 않으므로 div 를 쓴다 */}
        <div className="fdef-field">
          <span>
            불량코드 <em>*</em>
          </span>
          <SelectBox
            ariaLabel="불량코드"
            value={form.defCode}
            placeholder="불량코드를 선택해주세요"
            options={options.map((d) => ({
              value: d.defCode,
              label: `${d.defNm} (${d.defCode})`,
            }))}
            onChange={(v) => onChange({ defCode: v })}
          />
          {optionsError && <small className="is-error">{optionsError}</small>}
        </div>

        <div className="fdef-field">
          <div className="fdef-field__label">
            <label htmlFor={qtyId}>
              불량 중량 <em>*</em>
            </label>
            {max !== null && max > 0 && !qtyDisabled && (
              <button type="button" onClick={() => onChange({ qty: String(max) })}>
                최대 {fmtKg(max)} 입력
              </button>
            )}
          </div>
          <div className="fdef-suffix">
            <input
              id={qtyId}
              type="number"
              inputMode="decimal"
              min={0.01}
              step={0.01}
              value={form.qty}
              placeholder={qtyDisabled ? "LOT을 먼저 선택" : "0.00"}
              disabled={qtyDisabled}
              onChange={(e) => onChange({ qty: e.target.value })}
            />
            <span>kg</span>
          </div>
        </div>
      </div>

      <label className="fdef-field">
        <span className="fdef-field__label">
          비고
          <i>
            {form.note.length} / {NOTE_MAX}
          </i>
        </span>
        <textarea
          value={form.note}
          maxLength={NOTE_MAX}
          placeholder="예: -02 포장 젖음 확인, 재고조정으로 제외함"
          onChange={(e) => onChange({ note: e.target.value })}
        />
      </label>
    </>
  );
}

// ── 페이지 ────────────────────────────────────────────────────────────────────

export function InpiDefectManagePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isReady, setIsReady] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  // 옵션
  const [itemOptions, setItemOptions] = useState<ItemOptionResponse[]>([]);
  const [bpOptions, setBpOptions] = useState<BusinessPartnerOptionResponse[]>([]);
  const [defectOptions, setDefectOptions] = useState<DefectOptionResponse[]>([]);
  const [defectOptionsError, setDefectOptionsError] = useState<string | null>(null);

  // 등록 가능 LOT (KPI · 등록 모달 공용)
  const [lotOptions, setLotOptions] = useState<FiberDefectLotOptionResponse[] | null>(null);
  const [lotLoading, setLotLoading] = useState(false);
  const [lotError, setLotError] = useState<string | null>(null);
  const lotReqSeq = useRef(0);

  // 등록
  const [createOpen, setCreateOpen] = useState(false);
  const [createLot, setCreateLot] = useState("");
  const [createForm, setCreateForm] = useState<DefectForm>(EMPTY_FORM);
  const [createError, setCreateError] = useState<string | null>(null);

  // 상세 · 수정
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<FiberDefectResponse | null>(null);
  /** 수정 중인 기록의 LOT 중량. undefined = 조회 실패, null = 남은 중량이 없어 목록에 없는 LOT */
  const [detailLot, setDetailLot] = useState<FiberDefectLotOptionResponse | null | undefined>(undefined);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<DefectForm>(EMPTY_FORM);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detailReqSeq = useRef(0);

  const [saving, setSaving] = useState(false);

  const { sorting, handleSortingChange } = useTableSorting();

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
  }, []);

  // 저장 결과 안내는 잠시 뒤 사라진다
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // ── URL 검색조건 ──
  const queryPage = Number(searchParams.get("page") || "0");
  const queryTab = searchParams.get("tab") || "";
  const queryFrom = searchParams.get("registeredFrom") || "";
  const queryTo = searchParams.get("registeredTo") || "";
  const queryDefectNo = searchParams.get("defectNo") || "";
  const queryLotCode = searchParams.get("lotCode") || "";
  const queryItem = searchParams.get("itemCode") || "";
  const queryDefCode = searchParams.get("defCode") || "";
  const queryOrderCode = searchParams.get("orderCode") || "";
  const queryBpCode = searchParams.get("bpCode") || "";

  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const defectNoRef = useRef<HTMLInputElement>(null);
  const lotCodeRef = useRef<HTMLInputElement>(null);
  const itemRef = useRef<HTMLSelectElement>(null);
  const defCodeRef = useRef<HTMLSelectElement>(null);
  const orderCodeRef = useRef<HTMLInputElement>(null);
  const bpCodeRef = useRef<HTMLSelectElement>(null);

  // 검색 · 입력 옵션
  useEffect(() => {
    let ignore = false;
    Promise.allSettled([
      ItemApi.getOptions({ productType: PRODUCT_OPTION_TYPE, category: PRODUCT_OPTION_CATEGORIES }),
      BusinessPartnerApi.getOptions(BP_DIVISION.FIBER),
      DefectApi.getOptions(), // operCode 없이 전체 불량코드
    ]).then(([itemRes, bpRes, defRes]) => {
      if (ignore) return;
      if (itemRes.status === "fulfilled") setItemOptions(itemRes.value.data ?? []);
      else console.error("제품 옵션 조회 실패:", itemRes.reason);
      if (bpRes.status === "fulfilled") setBpOptions(bpRes.value.data ?? []);
      else console.error("거래처 옵션 조회 실패:", bpRes.reason);
      if (defRes.status === "fulfilled") setDefectOptions(defRes.value.data ?? []);
      else {
        console.error("불량코드 옵션 조회 실패:", defRes.reason);
        setDefectOptionsError(getErrorMessage(defRes.reason, "불량코드를 불러오지 못했습니다."));
      }
    });
    return () => {
      ignore = true;
    };
  }, []);

  const loadLotOptions = async () => {
    const seq = ++lotReqSeq.current;
    setLotLoading(true);
    setLotError(null);
    try {
      const res = await FiberDefectApi.getLotOptions();
      if (seq === lotReqSeq.current) setLotOptions(res.data ?? []);
    } catch (err) {
      if (seq !== lotReqSeq.current) return;
      console.error("불량 등록 가능 LOT 조회 실패:", err);
      setLotOptions(null);
      setLotError(getErrorMessage(err, "등록 가능한 LOT을 불러오지 못했습니다."));
    } finally {
      if (seq === lotReqSeq.current) setLotLoading(false);
    }
  };

  useEffect(() => {
    loadLotOptions();
  }, [refreshKey]);

  const searchFields: SearchField[] = useMemo(
    () => [
      {
        type: "date",
        label: "등록일",
        startRef: fromRef,
        endRef: toRef,
        startValue: queryFrom,
        endValue: queryTo,
      },
      { type: "input", label: "불량번호", ref: defectNoRef, name: "defectNo", placeholder: "FD-", value: queryDefectNo },
      { type: "input", label: "LOT번호", ref: lotCodeRef, name: "lotCode", placeholder: "FP-", value: queryLotCode },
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
        label: "불량코드",
        ref: defCodeRef,
        value: queryDefCode,
        options: [
          { label: "전체", value: "" },
          ...defectOptions.map((d) => ({ label: `${d.defNm} (${d.defCode})`, value: d.defCode })),
        ],
      },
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
    ],
    [
      itemOptions,
      defectOptions,
      bpOptions,
      queryFrom,
      queryTo,
      queryDefectNo,
      queryLotCode,
      queryItem,
      queryDefCode,
      queryOrderCode,
      queryBpCode,
    ],
  );

  // ── 목록 조회 ──
  // 전체 기록은 KPI 에 쓰고, 검색 조건이 없으면 목록에도 그대로 쓴다
  const allParams = useMemo<FiberDefectListParams | null>(() => (isReady ? {} : null), [isReady]);

  const filterParams = useMemo<FiberDefectListParams | null>(() => {
    if (!isReady) return null;
    const p: FiberDefectListParams = {};
    if (queryFrom) p.registeredFrom = queryFrom;
    if (queryTo) p.registeredTo = queryTo;
    if (queryDefectNo) p.defectNo = queryDefectNo;
    if (queryLotCode) p.lotCode = queryLotCode;
    if (queryItem) p.itemCode = queryItem;
    if (queryDefCode) p.defCode = queryDefCode;
    if (queryOrderCode) p.orderCode = queryOrderCode;
    if (queryBpCode) p.bpCode = queryBpCode;
    return Object.keys(p).length > 0 ? p : null;
  }, [
    isReady,
    queryFrom,
    queryTo,
    queryDefectNo,
    queryLotCode,
    queryItem,
    queryDefCode,
    queryOrderCode,
    queryBpCode,
  ]);

  const all = useDefectRows(allParams, refreshKey);
  const searched = useDefectRows(filterParams, refreshKey);
  const list = filterParams ? searched : all;

  const tabCounts: Record<string, number> = useMemo(() => {
    const editableCount = list.rows.filter((r) => r.editable).length;
    return { "": list.rows.length, Y: editableCount, N: list.rows.length - editableCount };
  }, [list.rows]);

  const visibleRows = useMemo(() => {
    const rows = queryTab ? list.rows.filter((r) => r.editable === (queryTab === "Y")) : list.rows;
    const sort = sorting[0];
    if (!sort) return rows; // 서버 기본 정렬 (최신 등록 순)
    const key = sort.id as keyof FiberDefectResponse;
    const dir = sort.desc ? -1 : 1;
    return [...rows].sort((a, b) => {
      const x = a[key];
      const y = b[key];
      if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
      return String(x ?? "").localeCompare(String(y ?? "")) * dir;
    });
  }, [list.rows, queryTab, sorting]);

  const totalPages = Math.ceil(visibleRows.length / PAGE_SIZE);
  // 삭제 등으로 페이지가 줄면 마지막 페이지를 보여준다
  const currentPage = Math.min(Math.max(0, queryPage), Math.max(0, totalPages - 1));
  const pageRows = useMemo(
    () => visibleRows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE),
    [visibleRows, currentPage],
  );

  // ── KPI (검색 조건과 무관하게 전체 기록 기준) ──
  const kpi = useMemo(() => {
    const monthKey = toDateStr(new Date()).slice(0, 7);
    const month = all.rows.filter((r) => fmtDateTime(r.createdAt).startsWith(monthKey));
    const byCode = new Map<string, { name: string; qty: number }>();
    month.forEach((r) => {
      const prev = byCode.get(r.defCode);
      byCode.set(r.defCode, { name: r.defNm || r.defCode, qty: (prev?.qty ?? 0) + Number(r.defectQty) });
    });
    const top = [...byCode.entries()].sort((a, b) => b[1].qty - a[1].qty)[0];
    const editableCount = all.rows.filter((r) => r.editable).length;
    return {
      monthCount: month.length,
      monthQty: sumQty(month),
      top: top ? { code: top[0], name: top[1].name, qty: round2(top[1].qty) } : null,
      editableCount,
      lockedCount: all.rows.length - editableCount,
    };
  }, [all.rows]);

  const kpiPending = all.error !== null || (all.loading && all.rows.length === 0);
  const kpiSub = (text: string) => (all.error ? "불러오지 못함" : kpiPending ? "불러오는 중" : text);

  // ── 검색 / 탭 / 페이지 ──
  const updateParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    setSearchParams(next);
  };

  const handleSearch = () =>
    updateParams({
      page: "0",
      registeredFrom: fromRef.current?.value || "",
      registeredTo: toRef.current?.value || "",
      defectNo: defectNoRef.current?.value.trim() || "",
      lotCode: lotCodeRef.current?.value.trim() || "",
      itemCode: itemRef.current?.value || "",
      defCode: defCodeRef.current?.value || "",
      orderCode: orderCodeRef.current?.value.trim() || "",
      bpCode: bpCodeRef.current?.value || "",
    });

  const handleReset = () => setSearchParams({ page: "0" }, { replace: true });

  // ── 등록 ──
  const selectedLot = lotOptions?.find((l) => l.lotCode === createLot) ?? null;

  const createPkgs = useLotPackages(createOpen && selectedLot ? selectedLot.lotCode : null);
  const detailPkgs = useLotPackages(detailOpen && detail ? detail.lotCode : null);

  /** 등록 가능 LOT 을 제품별로 묶는다 */
  const lotGroups = useMemo(() => {
    const groups = new Map<string, FiberDefectLotOptionResponse[]>();
    (lotOptions ?? []).forEach((l) => {
      const name = l.productItemNm || l.productItemCode;
      groups.set(name, [...(groups.get(name) ?? []), l]);
    });
    return [...groups.entries()];
  }, [lotOptions]);

  const openCreate = () => {
    setCreateLot("");
    setCreateForm(EMPTY_FORM);
    setCreateError(null);
    setCreateOpen(true);
    loadLotOptions(); // 출고 상태가 수시로 바뀌므로 열 때마다 다시 조회
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const msg = selectedLot ? validateDefect(createForm, selectedLot.availableQty) : "LOT을 선택해 주세요.";
    if (msg || !selectedLot) {
      setCreateError(msg);
      return;
    }
    setSaving(true);
    setCreateError(null);
    try {
      const res = await FiberDefectApi.create({
        lotCode: selectedLot.lotCode,
        defCode: createForm.defCode,
        defectQty: Number(createForm.qty),
        note: createForm.note.trim() || null,
      });
      setCreateOpen(false);
      setNotice(`${res.data?.defectNo ?? "불량"} 등록했습니다.`);
      updateParams({ page: "0" });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setCreateError(getErrorMessage(err, "불량 등록에 실패했습니다."));
    } finally {
      setSaving(false);
    }
  };

  // ── 상세 · 수정 · 삭제 ──
  const openDetail = async (defectId: number) => {
    const seq = ++detailReqSeq.current;
    setDetail(null);
    setDetailLot(undefined);
    setDetailError(null);
    setEditError(null);
    setConfirmDelete(false);
    setDetailLoading(true);
    setDetailOpen(true);
    try {
      const d = (await FiberDefectApi.getDetail(defectId)).data;
      let lot: FiberDefectLotOptionResponse | null | undefined;
      if (d.editable) {
        try {
          const res = await FiberDefectApi.getLotOptions({ lotCode: d.lotCode });
          lot = (res.data ?? []).find((l) => l.lotCode === d.lotCode) ?? null;
        } catch (err) {
          console.error("LOT 등록 가능 중량 조회 실패:", err); // 최대 중량은 서버 검증에 맡긴다
        }
      }
      if (seq !== detailReqSeq.current) return;
      setDetail(d);
      setDetailLot(lot);
      setEditForm({ defCode: d.defCode, qty: String(d.defectQty), note: d.note ?? "" });
    } catch (err) {
      if (seq !== detailReqSeq.current) return;
      setDetailError(getErrorMessage(err, "불량 상세를 불러오지 못했습니다."));
    } finally {
      if (seq === detailReqSeq.current) setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    detailReqSeq.current++;
    setDetailOpen(false);
  };

  // 이 기록의 중량은 다시 쓸 수 있으므로 남은 중량에 더한다
  const editMax =
    !detail || detailLot === undefined ? null : round2((detailLot?.availableQty ?? 0) + Number(detail.defectQty));

  const isDirty =
    !!detail &&
    (editForm.defCode !== detail.defCode ||
      Number(editForm.qty) !== Number(detail.defectQty) ||
      editForm.note.trim() !== (detail.note ?? "").trim());

  // 사용 중지된 코드로 등록된 기록도 기존 값을 유지할 수 있게 한다
  const editDefectOptions = useMemo(() => {
    if (!detail || defectOptions.some((d) => d.defCode === detail.defCode)) return defectOptions;
    return [{ defCode: detail.defCode, defNm: detail.defNm }, ...defectOptions];
  }, [defectOptions, detail]);

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !detail || !isDirty || confirmDelete) return;
    const msg = validateDefect(editForm, editMax);
    if (msg) {
      setEditError(msg);
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      await FiberDefectApi.update(detail.defectId, {
        defCode: editForm.defCode,
        defectQty: Number(editForm.qty),
        note: editForm.note.trim() || null,
      });
      closeDetail();
      setNotice(`${detail.defectNo} 수정했습니다.`);
    } catch (err) {
      setEditError(getErrorMessage(err, "불량 수정에 실패했습니다."));
    } finally {
      setSaving(false);
      setRefreshKey((k) => k + 1); // 실패해도 그사이 출고됐을 수 있어 다시 조회
    }
  };

  const handleDelete = async () => {
    if (saving || !detail) return;
    setSaving(true);
    setEditError(null);
    try {
      await FiberDefectApi.delete(detail.defectId);
      closeDetail();
      setNotice(`${detail.defectNo} 삭제했습니다.`);
    } catch (err) {
      setConfirmDelete(false);
      setEditError(getErrorMessage(err, "불량 삭제에 실패했습니다."));
    } finally {
      setSaving(false);
      setRefreshKey((k) => k + 1);
    }
  };

  // ── 목록 컬럼 ──
  const columns: ColumnDef<FiberDefectResponse>[] = useMemo(
    () => [
      {
        accessorKey: "defectNo",
        header: "불량번호",
        cell: ({ row }) => <span className="fdef-code">{row.original.defectNo}</span>,
      },
      {
        accessorKey: "lotCode",
        header: "LOT번호",
        cell: ({ row }) => <span className="fdef-code">{row.original.lotCode}</span>,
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
      {
        accessorKey: "defCode",
        header: "불량",
        enableSorting: false,
        cell: ({ row }) => (
          <>
            {row.original.defNm}
            <span className="fwo-sub">{[row.original.defCode, row.original.defType].filter(Boolean).join(" · ")}</span>
          </>
        ),
      },
      {
        accessorKey: "defectQty",
        header: "불량 중량",
        cell: ({ row }) => <b className="fdef-qty">{fmtKg(row.original.defectQty)}</b>,
      },
      {
        accessorKey: "orderCode",
        header: "수주 · 거래처",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.orderCode ? (
            <>
              <span className="fdef-code">{row.original.orderCode}</span>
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
        cell: ({ row }) => <span className="fdef-code">{row.original.workId ?? "-"}</span>,
      },
      {
        accessorKey: "note",
        header: "비고",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.note ? (
            <span className="fdef-note" title={row.original.note}>
              {row.original.note}
            </span>
          ) : (
            "-"
          ),
      },
      {
        accessorKey: "editable",
        header: "상태",
        enableSorting: false,
        cell: ({ row }) => <EditableBadge editable={row.original.editable} />,
      },
      {
        accessorKey: "createdAt",
        header: "등록",
        cell: ({ row }) => (
          <>
            <span className="fdef-time">{fmtDateTime(row.original.createdAt)}</span>
            <span className="fwo-sub">{row.original.registeredByNm || row.original.registeredBy}</span>
          </>
        ),
      },
    ],
    [],
  );

  const canEdit = !!detail?.editable && !detailLoading;

  const lotSelectOptions: SelectBoxOption[] = lotGroups.flatMap(([name, lots]) =>
  lots.map((l) => ({
    value: l.lotCode,
    label: [l.lotCode, l.orderCode, l.bpNm, `등록 가능 ${fmtKg(l.availableQty)}`]
      .filter(Boolean)
      .join(" · "),
    description: name,
  }))
);

  return (
    <section className="screenStack fdef-page">
      {/* ── KPI ── */}
      <div className="fdef-kpis" role="group" aria-label="불량 요약">
        <StatCard
          Icon={ClipboardDocumentListIcon}
          label="이번 달 불량 등록"
          value={kpiPending ? "-" : kpi.monthCount.toLocaleString()}
          unit="건"
          sub={kpiSub(`불량 중량 ${fmtKg(kpi.monthQty)}`)}
        />
        <StatCard
          Icon={ExclamationTriangleIcon}
          tone={kpi.top && !kpiPending ? "alert" : "default"}
          label="이번 달 가장 많은 불량"
          value={kpiPending ? "-" : (kpi.top?.name ?? "없음")}
          sub={kpiSub(kpi.top ? `${kpi.top.code} · ${fmtKg(kpi.top.qty)}` : "이번 달 등록 없음")}
        />
        <StatCard
          Icon={ArchiveBoxIcon}
          label="지금 등록 가능한 LOT"
          value={lotOptions ? lotOptions.length.toLocaleString() : "-"}
          unit="개"
          sub={lotOptions ? "출고 전 포장이 남은 LOT" : lotError ? "불러오지 못함" : "불러오는 중"}
        />
        <StatCard
          Icon={PencilSquareIcon}
          tone="done"
          label="수정 가능한 기록"
          value={kpiPending ? "-" : kpi.editableCount.toLocaleString()}
          unit="건"
          sub={kpiSub(`잠김 ${kpi.lockedCount.toLocaleString()}건 (출고 끝난 LOT)`)}
        />
      </div>

      {/* ── 목록 ── */}
      <Panel
        title="인피 불량관리 목록"
        toolbar={
          <SearchBand
            fields={searchFields}
            onSearch={handleSearch}
            onReset={handleReset}
            onRegister={openCreate}
            registerLabel="불량 등록"
            
          />
        }
      >
        <div className="inpiListBar">
          <div className="toggleGroup fdef-tabs" role="group" aria-label="수정 가능 여부 필터">
                {TABS.map((tab) => (
                  <button
                    key={tab.value || "all"}
                    type="button"
                    className={`toggleButton${queryTab === tab.value ? " isActive" : ""}`}
                    aria-pressed={queryTab === tab.value}
                    onClick={() => updateParams({ page: "0", tab: tab.value })}
                  >
                    {tab.label}
                    <b className="toggleCount">
                      {" "}
                      {list.loading || list.error ? "-" : tabCounts[tab.value].toLocaleString()}
                    </b>
                  </button>
                ))}
              </div>
        </div>
       {notice ? (
          <p className="fdef-notice" role="status">
            {notice}
          </p>
        ) : null}
        

        {list.error && <p className="fwo-fieldError">{list.error}</p>}
        {list.truncated && !list.loading && (
          <p className="fdef-truncated">
            기록이 많아 최근 {list.rows.length.toLocaleString()}건만 표시합니다. 등록일로 범위를 좁혀 주세요.
          </p>
        )}

        <div className="relative min-h-[300px]">
          {list.loading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <>
              <CusTable
                data={pageRows}
                columns={columns}
                sorting={sorting}
                onSortingChange={handleSortingChange}
                onRowClick={(row: FiberDefectResponse) => openDetail(row.defectId)}
                noDataMessage="조건에 맞는 불량 기록이 없습니다."
              />
              <CusPagination
                page={currentPage}
                totalPages={totalPages}
                totalCount={visibleRows.length}
                onPageChange={(page: number) => updateParams({ page: String(page) })}
              />
            </>
          )}
        </div>
      </Panel>

      {/* ── 등록 모달 ── */}
      <DefectModal
        open={createOpen}
        title="불량 등록"
        meta="기록만 남고 재고와 포장은 바뀌지 않습니다."
        onClose={() => setCreateOpen(false)}
        busy={saving}
        footer={
          <>
            <button type="button" className="fdef-btn" onClick={() => setCreateOpen(false)} disabled={saving}>
              취소
            </button>
            <button
              type="submit"
              form={CREATE_FORM_ID}
              className="fdef-btn is-primary"
              disabled={saving || lotLoading}
            >
              {saving ? "등록 중…" : "등록"}
            </button>
          </>
        }
      >
        <form id={CREATE_FORM_ID} className="fdef-form" onSubmit={handleCreate} noValidate>
          <div className="fdef-field">
            <span>
              LOT <em>*</em>
            </span>
            <SelectBox
              ariaLabel="LOT"
              options={lotSelectOptions}
              value={selectedLot ? createLot : ""}
              placeholder={
                lotLoading ? "불러오는 중…" : lotSelectOptions.length === 0 ? "등록 가능한 LOT 없음" : "LOT 선택"
              }
              disabled={lotLoading || lotSelectOptions.length === 0}
              searchable
              onChange={(val) => {
                setCreateLot(val);
                setCreateForm((f) => ({ ...f, qty: "" }));
                setCreateError(null);
              }}
            />
            {!lotError && <small>출고 전 포장이 남아 있는 LOT만 표시됩니다.</small>}
          </div>

          {lotError && (
            <div className="fdef-alert is-error" role="alert">
              <span>{lotError}</span>
              <button type="button" className="miniButton" onClick={loadLotOptions}>
                다시 불러오기
              </button>
            </div>
          )}

          {selectedLot && (
            <div className="fdef-lotCard">
              <LotSummary lot={selectedLot} />
              <CapacityGauge
                total={selectedLot.unshippedQty}
                shipped={createPkgs.shippedQty}
                registered={selectedLot.defectQty}
                input={Number(createForm.qty) || 0}
              />
              <PackageList result={createPkgs.result} loading={createPkgs.loading} />
            </div>
          )}

          <DefectFields
            form={createForm}
            onChange={(patch) => {
              setCreateForm((f) => ({ ...f, ...patch }));
              setCreateError(null);
            }}
            options={defectOptions}
            optionsError={defectOptionsError}
            max={selectedLot ? selectedLot.availableQty : null}
            qtyDisabled={!selectedLot}
          />

          {createError && (
            <div className="fdef-alert is-error" role="alert">
              {createError}
            </div>
          )}
        </form>
      </DefectModal>

      {/* ── 상세 · 수정 모달 ── */}
      <DefectModal
        open={detailOpen}
        title={
          detail ? (
            <>
              <span className="fdef-code">{detail.defectNo}</span>
              <EditableBadge editable={detail.editable} />
            </>
          ) : (
            "불량 상세"
          )
        }
        meta={
          detail ? `${fmtDateTime(detail.createdAt)} · ${detail.registeredByNm || detail.registeredBy} 등록` : undefined
        }
        onClose={closeDetail}
        busy={saving}
        footer={
          confirmDelete ? (
            <>
              <p className="fdef-modal__ask" role="alert">
                <b>이 기록을 삭제할까요?</b> 재고는 그대로입니다.
              </p>
              <button type="button" className="fdef-btn" onClick={() => setConfirmDelete(false)} disabled={saving}>
                취소
              </button>
              <button type="button" className="fdef-btn is-danger" onClick={handleDelete} disabled={saving}>
                {saving ? "삭제 중…" : "삭제"}
              </button>
            </>
          ) : (
            <>
              {canEdit && (
                <button
                  type="button"
                  className="fdef-btn is-dangerText"
                  onClick={() => setConfirmDelete(true)}
                  disabled={saving}
                >
                  삭제
                </button>
              )}
              <button type="button" className="fdef-btn" onClick={closeDetail} disabled={saving}>
                닫기
              </button>
              {canEdit && (
                <button
                  type="submit"
                  form={EDIT_FORM_ID}
                  className="fdef-btn is-primary"
                  disabled={saving || !isDirty}
                >
                  {saving ? "저장 중…" : "저장"}
                </button>
              )}
            </>
          )
        }
      >
        {detailLoading && (
          <div className="fdef-loading">
            <Spinner />
          </div>
        )}
        {detailError && (
          <div className="fdef-alert is-error" role="alert">
            {detailError}
          </div>
        )}

        {detail && !detail.editable && (
          <div className="fdef-form">
            <div className="fdef-alert">
              <LockClosedIcon aria-hidden="true" />
              <span>출고가 끝났거나 취소된 LOT이라 수정하거나 삭제할 수 없습니다.</span>
            </div>
            <div className="fdef-result">
              <div>
                <span>불량</span>
                <b>{detail.defNm}</b>
                <small>{[detail.defCode, detail.defType].filter(Boolean).join(" · ")}</small>
              </div>
              <div>
                <span>불량 중량</span>
                <b>{fmtKg(detail.defectQty)}</b>
              </div>
            </div>
            <div className="fdef-lotCard">
              <LotSummary lot={detail} showLotCode />
              <PackageList result={detailPkgs.result} loading={detailPkgs.loading} />
            </div>
            <div className="fdef-readNote">
              <span>비고</span>
              <p>{detail.note || "-"}</p>
            </div>
          </div>
        )}

        {detail?.editable && (
          <form id={EDIT_FORM_ID} className="fdef-form" onSubmit={handleUpdate} noValidate>
            <div className="fdef-lotCard">
              <LotSummary lot={detail} showLotCode />
              {detailLot && (
                <CapacityGauge
                  total={detailLot.unshippedQty}
                  shipped={detailPkgs.shippedQty}
                  registered={Math.max(0, round2(detailLot.defectQty - Number(detail.defectQty)))}
                  input={Number(editForm.qty) || 0}
                />
              )}
              <PackageList result={detailPkgs.result} loading={detailPkgs.loading} />
            </div>
            <DefectFields
              form={editForm}
              onChange={(patch) => {
                setEditForm((f) => ({ ...f, ...patch }));
                setEditError(null);
              }}
              options={editDefectOptions}
              optionsError={defectOptionsError}
              max={editMax}
            />
            <p className="fdef-hint">LOT은 바꿀 수 없습니다. 다른 LOT이면 삭제한 뒤 새로 등록하세요.</p>
            {editError && (
              <div className="fdef-alert is-error" role="alert">
                {editError}
              </div>
            )}
          </form>
        )}
      </DefectModal>
    </section>
  );
}
