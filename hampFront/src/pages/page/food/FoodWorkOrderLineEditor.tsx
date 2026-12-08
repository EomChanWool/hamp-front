/**
 * 식품 작업지시 상세 - 수정 모드 라인 편집기
 *
 * 등록 페이지(FoodWorkOrderCreatePage)의 "작업지시 라인 = STEP 박스" 구조를 그대로 가져와
 * 수주의 배분 그룹(RAW / PARK) 단위로 투입량(= 지시수량)을 고친다.
 *
 * - 수주 하나 = 작업지시 하나 → 라인 추가/삭제는 모달 대신 수주 라인의 "포함 / 제외" 토글
 * - 그룹 풀(RAW=탈피씨드 가능량, PARK=건조헴프박 공급량)을 넘으면 저장 불가
 * - "남은 수량 자동 배정"이 켜져 있으면 등록 ③ 직접입력과 같은 규칙으로 나머지 라인을 맞춘다
 * - 공정이 이미 시작/완료된 라인은 제외할 수 없다
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import {
  SalesOrderApi,
  type InstructQtyPreviewLineResponse,
  type InstructQtyPreviewResponse,
  type SalesOrderDetailResponse,
} from "@/api/sales/SalesOrder";
import {
  EPS,
  calcDirectOutput,
  calcParkFromOil,
  isFullyUsed,
  isOverPool,
  round1,
  round3,
  sanitizeDecimal,
  serverParkInfo,
  splitByRatio,
  toNum,
  unitText,
  type ParkInfo,
} from "@/utils/workOrderCalc";
import "./Food.css";

/* ───────────── 상수 / 유틸 (등록 페이지와 동일 규칙) ───────────── */

/** PARK 그룹 투입량 단위 (건조헴프박 기준, 항상 kg) */
export const PARK_UNIT = "KG";

/** 수주 배분 정보가 없는 기존 라인용 그룹 키 */
const ETC_GROUP = "ETC";

const GROUP_LABEL: Record<string, string> = {
  RAW: "탈각씨드(RAW)",
  PARK: "헴프박(PARK)",
  [ETC_GROUP]: "배분 정보 없음",
};

/** 그룹 표시 순서 (나머지는 뒤에 등장 순서대로) */
const GROUP_ORDER = ["RAW", "PARK"];

const groupRank = (g: string) => {
  const i = GROUP_ORDER.indexOf(g);
  return i < 0 ? 99 : i;
};

/**
 * 수량 표시 (소수 1자리 고정)
 * - 서버가 수량을 null 로 내려주는 경우가 있어 null/undefined/NaN 은 0 으로 표시한다 (화면이 깨지지 않게)
 */
const fmt = (n: number | null | undefined) =>
  (n != null && Number.isFinite(n) ? n : 0).toLocaleString(undefined, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
const fmtSigned = (n: number | null | undefined) => `${(n ?? 0) > 0 ? "+" : ""}${fmt(n)}`;
const fmtQty = (n: number | null | undefined, u?: string | null) => `${fmt(n)} ${unitText(u)}`;

/** 서버 수량이 null 일 수 있어, 숫자가 아니면 대체값을 쓴다 */
const numOr = (v: number | null | undefined, fallback: number): number =>
  v != null && Number.isFinite(v) ? v : fallback;

/** 헴프박 발생량/공급량 중 하나라도 없으면 null (부산물 수율 미설정 등) */
const toParkInfo = (byproduct: number | null | undefined, dry: number | null | undefined): ParkInfo | null =>
  byproduct == null || dry == null || !Number.isFinite(byproduct) || !Number.isFinite(dry) ? null : { byproduct, dry };

/**
 * 작업지시 라인의 투입량(= 지시수량) 단위
 * - 상세 읽기 모드와 수정 모드가 같은 규칙을 쓰도록 여기 한 곳에서 계산한다.
 * - 수주 배분 라인: PARK → 건조헴프박 kg / RAW → 수주(원료) 단위
 * - 배분 정보 없는 수주 라인: 백엔드 inputUnit → 수주 단위
 * - 수주 조회에 없는 라인(또는 수주 조회 실패): 백엔드 inputUnit → 산출 품목 단위
 */
export function resolveInputUnit(
  detail: SalesOrderDetailResponse | null | undefined,
  line: { salesOrderLineId: number; unit: string; inputUnit?: string | null },
): string {
  const soLine = detail?.lines?.find((l) => l.salesOrderLineId === line.salesOrderLineId);
  if (!detail || !soLine) return line.inputUnit || line.unit;

  const rawUnit = detail.unit ?? "KG";
  const allocated = soLine.allocationGroup != null && soLine.allocatedInputQty != null;
  if (allocated) return soLine.allocationGroup === "PARK" ? PARK_UNIT : rawUnit;
  return line.inputUnit || rawUnit;
}

/* ───────────── 타입 ───────────── */

/** 상세 페이지가 넘겨주는 현재 저장된 라인 */
export interface EditorInitialLine {
  salesOrderLineId: number;
  instructQty: number;
  itemCode: string;
  itemNm: string;
  unit: string;
  inputUnit?: string | null;
  /** 공정이 시작/완료된 라인 - 제외 불가 */
  locked?: boolean;
}

export interface EditorLinePayload {
  salesOrderLineId: number;
  instructQty: number;
}

/** 부모(상세 페이지)로 올려보내는 편집 결과 */
export interface EditorResult {
  /** 수주 정보를 다 불러왔는지 */
  ready: boolean;
  /** 저장된 값과 달라졌는지 */
  dirty: boolean;
  /** 저장을 막는 사유 (없으면 "") */
  error: string;
  lines: EditorLinePayload[];
  activeCount: number;
  /** 단위별 투입량 합계 텍스트 (예: 268.7 kg) */
  qtyText: string;
}

interface Props {
  orderCode: string;
  initialLines: EditorInitialLine[];
  disabled?: boolean;
  /** 저장 시도 후에만 오류 문구를 보여준다 */
  showErrors?: boolean;
  onChange: (result: EditorResult) => void;
}

interface Row {
  id: number; // salesOrderLineId
  itemCode: string;
  itemNm: string;
  unit: string; // 산출 품목 단위
  planQty: number | null;
  group: string;
  allocationPercent: number | null;
  contractInputQty: number | null;
  inputUnit: string;
  preview: InstructQtyPreviewLineResponse | null;
  savedQty: number | null; // 현재 작업지시에 저장된 지시수량 (없으면 새로 포함 가능한 라인)
  locked: boolean;
  inOrder: boolean; // 수주 단건 조회에 있는 라인인지
}

type Preset = "A" | "B" | "SAVED";

/* ───────────── 순수 함수 ───────────── */

const defaultQtyOf = (r: Row): number => numOr(r.preview?.ratioKeptQty ?? r.contractInputQty ?? r.savedQty, 0);

/** 수주 단건 + 미리보기 + 현재 라인 → 편집용 행 */
function buildRows(
  detail: SalesOrderDetailResponse,
  pv: InstructQtyPreviewResponse | null,
  initial: EditorInitialLine[],
): Row[] {
  const pvMap = new Map<number, InstructQtyPreviewLineResponse>();
  // park / lines 가 null 로 오는 수주도 있어 옵셔널 체이닝으로 막는다
  pv?.raw?.lines?.forEach((l) => pvMap.set(l.salesOrderLineId, l));
  pv?.park?.lines?.forEach((l) => pvMap.set(l.salesOrderLineId, l));

  const saved = new Map(initial.map((l) => [l.salesOrderLineId, l]));
  const rows: Row[] = [];

  detail.lines.forEach((line) => {
    const s = saved.get(line.salesOrderLineId);
    const allocated = line.allocationGroup != null && line.allocatedInputQty != null;
    // 배분이 없는 "미사용 라인"은 이미 작업지시에 들어가 있지 않으면 보여주지 않는다
    if (!allocated && !s) return;

    const group = allocated ? (line.allocationGroup as string) : ETC_GROUP;
    rows.push({
      id: line.salesOrderLineId,
      itemCode: line.itemCode,
      itemNm: line.itemNm,
      unit: line.unit,
      planQty: line.planQty ?? null,
      group,
      allocationPercent: line.allocationPercent ?? null,
      contractInputQty: line.allocatedInputQty ?? null,
      inputUnit: resolveInputUnit(detail, {
        salesOrderLineId: line.salesOrderLineId,
        unit: line.unit,
        inputUnit: s?.inputUnit,
      }),
      preview: allocated ? pvMap.get(line.salesOrderLineId) ?? null : null,
      savedQty: s ? s.instructQty : null,
      locked: !!s?.locked,
      inOrder: true,
    });
    saved.delete(line.salesOrderLineId);
  });

  // 수주 조회 결과에 없는 기존 라인 (예전 모달로 다른 수주 라인을 붙인 경우 등) - 그대로 유지
  saved.forEach((s) => {
    rows.push({
      id: s.salesOrderLineId,
      itemCode: s.itemCode,
      itemNm: s.itemNm,
      unit: s.unit,
      planQty: null,
      group: ETC_GROUP,
      allocationPercent: null,
      contractInputQty: null,
      inputUnit: resolveInputUnit(detail, s),
      preview: null,
      savedQty: s.instructQty,
      locked: !!s.locked,
      inOrder: false,
    });
  });

  return rows;
}

/** 포함된 PARK 라인들의 현재 비율 (오일 투입량이 바뀔 때 이 비율로 새 풀을 나눈다) */
function computeParkRatio(rows: Row[], vals: Record<number, string>, inc: Record<number, boolean>) {
  const parkRows = rows.filter((r) => r.group === "PARK" && inc[r.id]);
  const total = parkRows.reduce((s, r) => s + toNum(vals[r.id]), 0);
  const ratio: Record<number, number> = {};
  parkRows.forEach((r) => {
    ratio[r.id] =
      total > 0 ? toNum(vals[r.id]) / total : (r.allocationPercent ?? 100 / parkRows.length) / 100;
  });
  return ratio;
}

/* ───────────── 그룹 STEP 박스 헤더 (등록 페이지와 동일 마크업) ───────────── */

interface BannerStat {
  label: string;
  qty: number | null;
  unit: string;
  highlight?: boolean;
  arrow?: boolean;
}

const GroupBanner = ({
  id,
  badge,
  title,
  stats = [],
  park,
}: {
  id: string;
  badge: string;
  title: string;
  stats?: BannerStat[];
  park?: boolean;
}) => (
  <div className={`woc-groupBanner${park ? " is-park" : ""}`}>
    <div className="woc-bannerHead">
      <span className="woc-bannerStep">{badge}</span>
      <h3 id={id} className="woc-groupBanner__title">
        {title}
      </h3>
    </div>
    {stats.length > 0 && (
      <div className="woc-groupBanner__stats">
        {stats.map((s) => (
          <Fragment key={s.label}>
            {s.arrow && (
              <span className="woc-groupBanner__arrow" aria-hidden="true">
                →
              </span>
            )}
            <div className={`woc-groupBanner__stat${s.highlight ? " is-highlight" : ""}`}>
              <span className="woc-groupBanner__label">{s.label}</span>
              <strong className="woc-groupBanner__value">
                {fmt(s.qty)}
                <em>{unitText(s.unit)}</em>
              </strong>
            </div>
          </Fragment>
        ))}
      </div>
    )}
  </div>
);

/* ───────────── 편집기 ───────────── */

export function FoodWorkOrderLineEditor({ orderCode, initialLines, disabled = false, showErrors = false, onChange }: Props) {
  // 편집 시작 시점의 값만 쓴다 (부모가 리렌더돼도 초기값이 바뀌지 않게) - 다시 시작하려면 key 로 리마운트
  const initialRef = useRef(initialLines);
  const parkRatioRef = useRef<Record<number, number>>({});
  const savedValuesRef = useRef<Record<number, string>>({});
  const savedIncludedRef = useRef<Record<number, boolean>>({});

  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [orderDetail, setOrderDetail] = useState<SalesOrderDetailResponse | null>(null);
  const [preview, setPreview] = useState<InstructQtyPreviewResponse | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  /** salesOrderLineId → 입력 문자열 (타이핑 중 커서가 튀지 않게 문자열로 보관) */
  const [values, setValues] = useState<Record<number, string>>({});
  /** salesOrderLineId → 작업지시에 포함 여부 */
  const [included, setIncluded] = useState<Record<number, boolean>>({});
  const [autoFill, setAutoFill] = useState(true);

  /* ───── 수주 단건 + 지시수량 미리보기 조회 ───── */
  useEffect(() => {
    if (!orderCode) return;
    let alive = true;
    setIsLoading(true);
    setLoadError("");

    (async () => {
      try {
        const [detailRes, previewRes] = await Promise.all([
          SalesOrderApi.getDetail(orderCode),
          SalesOrderApi.getInstructQtyPreview(orderCode).catch((error) => {
            console.error("지시수량 미리보기 조회 실패:", error);
            return null;
          }),
        ]);
        if (!alive) return;

        const detail = detailRes.data;
        const pv = previewRes?.data ?? null;
        const built = buildRows(detail, pv, initialRef.current);

        const vals: Record<number, string> = {};
        const inc: Record<number, boolean> = {};
        built.forEach((r) => {
          if (r.savedQty != null) {
            vals[r.id] = String(r.savedQty); // 저장값은 반올림하지 않는다 (안 고치면 그대로 다시 저장)
            inc[r.id] = true;
          } else {
            vals[r.id] = String(round1(defaultQtyOf(r)));
            inc[r.id] = false;
          }
        });

        savedValuesRef.current = vals;
        savedIncludedRef.current = inc;
        parkRatioRef.current = computeParkRatio(built, vals, inc);

        setOrderDetail(detail);
        setPreview(pv);
        setPreviewFailed(pv == null);
        setRows(built);
        setValues(vals);
        setIncluded(inc);
      } catch (error) {
        if (!alive) return;
        console.error("수주 단건 조회 실패:", error);
        const msg = axios.isAxiosError(error) ? error.response?.data?.message : null;
        setLoadError(msg || "수주 정보를 불러오지 못했습니다.");
      } finally {
        if (alive) setIsLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [orderCode, reloadKey]);

  /* ───── 파생값: 풀 / 헴프박 ───── */

  const rawPool = preview?.raw?.receivedSemiSeedQty != null ? round1(preview.raw.receivedSemiSeedQty) : null;

  /** 헴프박 부산물이 나오는 라인 (= 헴프오일) */
  const oilRow = useMemo(
    () => rows.find((r) => r.group === "RAW" && r.preview?.byproductYieldPercent != null) ?? null,
    [rows],
  );

  const calcPark = useCallback(
    (oilQty: number): ParkInfo | null => {
      if (!preview?.park) return null;
      if (!oilRow) {
        // 오일 라인을 못 찾으면 서버의 ① 기준 공급량을 쓴다 (저장 검증과 맞춘 값 → 없으면 미리보기 원값)
        if (!preview.park.lines?.length) return null;
        return (
          serverParkInfo(preview.park, "A") ??
          toParkInfo(preview.park.ratioKeptByproductQty, preview.park.ratioKeptDryQty)
        );
      }
      const pk = calcParkFromOil(oilQty, oilRow.preview, preview.park);
      return pk ? toParkInfo(pk.byproduct, pk.dry) : null;
    },
    [preview, oilRow],
  );

  /** 오일 라인이 제외돼 있으면 헴프박이 안 나오므로 0 기준 */
  const parkFor = (vals: Record<number, string>, inc: Record<number, boolean>) =>
    calcPark(oilRow && inc[oilRow.id] ? toNum(vals[oilRow.id]) : 0);

  const parkInfo = parkFor(values, included);

  const poolOf = (group: string, pk: ParkInfo | null = parkInfo): number | null => {
    if (group === "RAW") return rawPool;
    if (group === "PARK") return pk?.dry != null ? round1(pk.dry) : null;
    return null;
  };

  const qtyOf = (r: Row) => toNum(values[r.id]);

  /** 예상 산출량 - 미리보기가 있으면 수율로, 없으면 계약 비율로 환산 (모르면 null) */
  const outputOf = (r: Row): number | null => {
    const qty = qtyOf(r);
    if (r.preview) return calcDirectOutput(r.preview, qty);
    if (r.planQty != null && r.contractInputQty) return round3((r.planQty * qty) / r.contractInputQty);
    return null;
  };

  /* ───── 그룹 묶음 / 사용량 ───── */

  const lineGroups = useMemo(() => {
    const map = new Map<string, Row[]>();
    rows.forEach((r) => map.set(r.group, [...(map.get(r.group) ?? []), r]));
    return Array.from(map.entries()).sort(([a], [b]) => groupRank(a) - groupRank(b));
  }, [rows]);

  const activeRows = rows.filter((r) => included[r.id]);

  const usageOf = (group: string) => {
    const gRows = activeRows.filter((r) => r.group === group);
    const total = round3(gRows.reduce((s, r) => s + qtyOf(r), 0));
    const pool = poolOf(group);
    const over = pool != null && isOverPool(total, pool);
    return {
      total,
      pool,
      count: gRows.length,
      over,
      full: pool != null && !over && isFullyUsed(total, pool),
      unit: gRows[0]?.inputUnit ?? rows.find((r) => r.group === group)?.inputUnit ?? "",
    };
  };

  const overGroups = new Set(lineGroups.map(([g]) => g).filter((g) => usageOf(g).over));

  /* ───── 핸들러 ───── */

  /** 오일 투입량이 바뀌면 PARK 라인을 고정 비율로 새 풀에 다시 나눈다 (자동 배정 ON 일 때만) */
  const redistributePark = (next: Record<number, string>, inc: Record<number, boolean>) => {
    if (!oilRow) return;
    const pk = parkFor(next, inc);
    const parkActive = rows.filter((r) => r.group === "PARK" && inc[r.id]);
    if (!pk || parkActive.length === 0) return;

    let shares = parkActive.map((r) => parkRatioRef.current[r.id] ?? 0);
    if (shares.every((s) => s <= 0)) shares = parkActive.map(() => 1);
    const split = splitByRatio(round1(pk.dry), shares);
    parkActive.forEach((r, i) => {
      next[r.id] = String(split[i]);
    });
  };

  const handleQtyChange = (id: number, text: string) => {
    const target = rows.find((r) => r.id === id);
    if (!target) return;

    const clean = sanitizeDecimal(text); // 점 중복 / 음수 / e 표기 제거 + 소수 1자리
    const next = { ...values };
    const pool = poolOf(target.group);
    const value = round1(toNum(clean));

    // 타이핑 중인 칸은 문자열 그대로, 풀을 넘긴 경우만 풀 값으로 자른다
    next[id] = pool != null && toNum(clean) > pool ? String(pool) : clean;
    const applied = pool != null && value > pool ? pool : value;

    if (autoFill) {
      // 그룹에 포함된 라인이 정확히 2개면 남은 수량을 다른 쪽에 넣는다 (등록 ③ 과 동일)
      const groupActive = rows.filter((r) => r.group === target.group && included[r.id]);
      if (pool != null && groupActive.length === 2) {
        const other = groupActive.find((r) => r.id !== id)!;
        next[other.id] = String(Math.max(0, round1(pool - applied)));
      }
      if (target.group === "RAW") redistributePark(next, included);
    }

    if (target.group === "PARK") parkRatioRef.current = computeParkRatio(rows, next, included);
    setValues(next);
  };

  /** "" / "12." 같은 중간 상태 정규화 */
  const handleBlur = (id: number) => {
    setValues((prev) => {
      const v = prev[id];
      if (v === savedValuesRef.current[id]) return prev; // 저장값 그대로면 건드리지 않는다
      return { ...prev, [id]: String(round1(toNum(v))) };
    });
  };

  const toggleInclude = (id: number) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    if (row.locked && included[id]) return; // 공정 시작된 라인은 제외 불가

    const nextInc = { ...included, [id]: !included[id] };
    const next = { ...values };
    if (nextInc[id] && !(toNum(next[id]) > 0)) next[id] = String(round1(defaultQtyOf(row)));

    if (autoFill && oilRow?.id === id) redistributePark(next, nextInc); // 오일을 빼거나 넣으면 헴프박 풀이 바뀐다
    if (row.group === "PARK") parkRatioRef.current = computeParkRatio(rows, next, nextInc);

    setIncluded(nextInc);
    setValues(next);
  };

  /** 빠른 채우기: ① / ② 서버 계산값, 또는 저장된 값으로 되돌리기 */
  const applyPreset = (p: Preset) => {
    if (p === "SAVED") {
      setValues({ ...savedValuesRef.current });
      setIncluded({ ...savedIncludedRef.current });
      parkRatioRef.current = computeParkRatio(rows, savedValuesRef.current, savedIncludedRef.current);
      return;
    }
    if (!preview) return;

    const next = { ...values };
    const inc = { ...included };
    // 서버 값이 null 이면 계약 배분량 → 0 순으로 대체
    const pick = (r: Row): number =>
      numOr(p === "A" ? r.preview!.ratioKeptQty : r.preview!.targetYieldKeptQty, numOr(r.contractInputQty, 0));

    const groups = new Map<string, Row[]>();
    rows
      .filter((r) => r.preview)
      .forEach((r) => {
        inc[r.id] = true; // 방식 값은 전체 라인 기준이라 수주 라인을 모두 포함시킨다
        groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
      });

    // RAW 를 먼저 채워야 오일 투입량이 정해지고, 그 값으로 PARK 풀을 계산할 수 있다
    const orderedKeys = Array.from(groups.keys()).sort((a, b) => groupRank(a) - groupRank(b));

    orderedKeys.forEach((key) => {
      const gRows = groups.get(key)!;
      const server = gRows.map(pick);

      // 풀은 화면(배정 n / 풀)·저장 검증과 같은 계산으로 잡는다.
      // 예전에는 PARK 풀로 미리보기 원값(ratioKeptDryQty, 예: 268.7)을 그대로 써서
      // 화면 풀(268.6, 저장 검증 기준)과 달라졌고, 라인 값을 268.7 로 키워 저장이 거부됐다.
      let pool: number | null = null;
      if (key === "RAW") {
        pool = rawPool;
      } else if (key === "PARK") {
        const pk = parkFor(next, inc) ?? serverParkInfo(preview.park, p);
        pool = pk?.dry != null && Number.isFinite(pk.dry) ? round1(pk.dry) : null; // 모르면 서버 값 그대로
      }

      // 서버 반올림 때문에 라인 합계가 풀을 0.1 "넘을 때만" 풀에 맞춰 줄인다 (등록 페이지 alignedQtyMap 과 동일)
      // - 합계가 풀보다 작을 때 키워서 맞추면(204.1 → 204.2) 서버 저장 검증에서 초과로 거절된다
      // - 차이가 크면 서버가 의도한 값이므로 건드리지 않는다 (초과면 화면에서 저장 차단)
      let out = server;
      if (pool != null) {
        const gap = round3(pool - round3(server.reduce((s, v) => s + v, 0)));
        if (gap < 0 && Math.abs(gap) <= EPS) out = splitByRatio(pool, server);
      }
      gRows.forEach((r, i) => {
        next[r.id] = String(round1(out[i]));
      });
    });

    parkRatioRef.current = computeParkRatio(rows, next, inc);
    setValues(next);
    setIncluded(inc);
  };

  /* ───── 결과 (부모로 전달) ───── */

  const ready = !isLoading && !loadError;

  let error = "";
  if (isLoading) error = "수주 정보를 불러오는 중입니다.";
  else if (loadError) error = "수주 정보를 불러오지 못해 라인을 수정할 수 없습니다.";
  else if (activeRows.length === 0) error = "작업지시 라인을 1개 이상 포함해 주세요.";
  else {
    const zero = activeRows.find((r) => !(qtyOf(r) > 0));
    if (zero) {
      error = `${zero.itemNm}: 투입량(지시수량)을 0보다 크게 입력하거나 라인을 제외해 주세요.`;
    } else {
      const overKey = lineGroups.map(([g]) => g).find((g) => overGroups.has(g));
      if (overKey) {
        const u = usageOf(overKey);
        error = `${GROUP_LABEL[overKey] ?? overKey} 투입량 합계(${fmt(u.total)})가 사용 가능량(${fmt(u.pool!)})을 초과했습니다.`;
      }
    }
  }

  const dirty = rows.some((r) => {
    const savedInc = !!savedIncludedRef.current[r.id];
    if (!!included[r.id] !== savedInc) return true;
    return savedInc && toNum(values[r.id]) !== toNum(savedValuesRef.current[r.id]);
  });

  const payloadLines: EditorLinePayload[] = activeRows.map((r) => ({
    salesOrderLineId: r.id,
    instructQty: round3(qtyOf(r)),
  }));

  const qtyText = (() => {
    const map = new Map<string, number>();
    activeRows.forEach((r) => {
      const u = unitText(r.inputUnit);
      map.set(u, round3((map.get(u) ?? 0) + qtyOf(r)));
    });
    return Array.from(map.entries())
      .map(([u, q]) => `${fmt(q)}${u ? ` ${u}` : ""}`)
      .join(" · ");
  })();

  const linesKey = JSON.stringify(payloadLines);
  const activeCount = activeRows.length;

  useEffect(() => {
    onChange({ ready, dirty, error, lines: JSON.parse(linesKey), activeCount, qtyText });
  }, [ready, dirty, error, linesKey, activeCount, qtyText, onChange]);

  /* ───── 렌더 ───── */

  if (isLoading) {
    return (
      <div className="woc woc--embedded">
        <div className="woc-skeleton" role="status" aria-live="polite">
          <span className="woc-sr">수주 정보를 불러오는 중입니다</span>
          <span className="woc-skeleton__bar" aria-hidden="true" />
          <span className="woc-skeleton__bar is-line" aria-hidden="true" />
          <span className="woc-skeleton__bar is-line" aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="woc woc--embedded">
        <p className="woc-chain__state error wocx-notice">{loadError}</p>
        <button type="button" className="wocx-chipBtn" onClick={() => setReloadKey((k) => k + 1)}>
          다시 불러오기
        </button>
      </div>
    );
  }

  const receivedQty = orderDetail?.receivedQty ?? preview?.raw?.receivedQty ?? null;
  const contractQty = orderDetail?.orderQty ?? null;
  const receivedDiff = receivedQty != null && contractQty != null ? round3(receivedQty - contractQty) : 0;
  const receivedOk = preview?.raw ? preview.raw.withinTolerance : receivedDiff === 0;

  const bannerOf = (key: string): { title: string; stats: BannerStat[]; park?: boolean } => {
    if (key === "RAW") {
      return {
        title: "투입 현황 (원물 → 탈피씨드)",
        stats:
          preview && rawPool != null
            ? [
                { label: "실제 누적 입고수량", qty: preview.raw.receivedQty, unit: "kg" },
                { label: "전처리(탈각) 후 탈피씨드", qty: rawPool, unit: "kg", highlight: true, arrow: true },
              ]
            : [],
      };
    }
    if (key === "PARK") {
      return {
        title: "투입 현황 (헴프박 → 건조헴프박)",
        park: true,
        stats: parkInfo
          ? [
              { label: "예상 헴프박 수량(오일 부산물)", qty: parkInfo.byproduct, unit: "kg" },
              { label: "건조 후 수량", qty: parkInfo.dry, unit: "kg", highlight: true, arrow: true },
            ]
          : [],
      };
    }
    return { title: "수주 배분 정보가 없는 라인 (사용 가능량 검사 없음)", stats: [] };
  };

  const renderRow = (r: Row) => {
    const inc = !!included[r.id];
    const qty = qtyOf(r);
    const out = outputOf(r);
    const groupTagCls = r.group === "RAW" ? "raw" : r.group === "PARK" ? "park" : "";
    const usage = usageOf(r.group);
    const percent = usage.total > 0 ? round3((qty / usage.total) * 100) : 0;
    const isOil = oilRow?.id === r.id;
    const diff = r.savedQty != null ? round3(qty - r.savedQty) : 0;
    const invalid = inc && (overGroups.has(r.group) || (showErrors && !(qty > 0)));

    return (
      <li key={r.id} className={`woc-line${inc ? "" : " is-excluded"}`}>
        <div className="woc-line__head">
          <strong className="woc-line__name">{r.itemNm}</strong>
          <span className="woc-line__code">{r.itemCode}</span>
          <span className={`woc-tag ${groupTagCls}`}>{GROUP_LABEL[r.group] ?? r.group}</span>
          {inc && r.savedQty == null && <span className="woc-tag direct">새로 추가</span>}
          {!inc && r.savedQty != null && <span className="woc-tag direct">저장 시 삭제</span>}
          {r.locked && <span className="woc-tag fixed">공정 진행 · 제외 불가</span>}
          <button
            type="button"
            className={`wocx-toggle ${inc ? "is-remove" : "is-add"}`}
            aria-pressed={inc}
            disabled={disabled || (r.locked && inc)}
            title={r.locked && inc ? "공정이 이미 시작된 라인은 제외할 수 없습니다" : undefined}
            onClick={() => toggleInclude(r.id)}
          >
            {inc ? "이 라인 제외" : "+ 작업지시에 포함"}
          </button>
        </div>

        {!inc ? (
          <p className="wocx-excludedNote">
            작업지시에 포함되지 않은 라인입니다
            {r.savedQty != null ? ` (저장값 ${fmtQty(r.savedQty, r.inputUnit)} → 저장하면 삭제됩니다)` : ""}. 포함하면{" "}
            {fmtQty(toNum(values[r.id]) || round1(defaultQtyOf(r)), r.inputUnit)}으로 시작합니다.
          </p>
        ) : (
          <div className="woc-line__fields">
            <div className="woc-field">
              <label htmlFor={`wocxQty-${r.id}`}>투입량 (= 지시수량)</label>
              <div className="woc-unitInput">
                <input
                  id={`wocxQty-${r.id}`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  className="woc-input"
                  value={values[r.id] ?? ""}
                  disabled={disabled}
                  aria-invalid={invalid}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => handleQtyChange(r.id, e.target.value)}
                  onBlur={() => handleBlur(r.id)}
                />
                <span>{unitText(r.inputUnit)}</span>
              </div>
              <p className="woc-field__hint">
                {r.group === "PARK" ? "건조헴프박" : r.group === "RAW" ? "탈피씨드" : "투입"} 기준 (그룹 내 비율{" "}
                {fmt(percent)}%)
                {r.savedQty != null
                  ? ` · 저장값 ${fmtQty(r.savedQty, r.inputUnit)}${Math.abs(diff) >= 0.05 ? ` (${fmtSigned(diff)})` : ""}`
                  : " · 새로 추가되는 라인"}
              </p>
            </div>

            <div className="woc-field">
              <span className="woc-field__label">예상 산출량</span>
              <div className={`woc-readonly${out == null ? " is-unknown" : ""}`}>
                <span>{out != null ? fmtQty(out, r.unit) : "미정"}</span>
                <span className="woc-readonly__tag">{out != null ? "참고용" : "수율 미확정"}</span>
              </div>
              {isOil && parkInfo && (
                <div>
                  <span className="woc-tag park">
                    부산물 헴프박 <strong>{fmt(parkInfo.byproduct)}</strong>kg 발생
                  </span>
                </div>
              )}
              <p className="woc-field__hint">
                {out != null ? "수율 기준 예정 산출수량 (참고용 추정치)" : "수율이 확정되지 않아 계산하지 않음 - 생산 후 실적으로 확정"}
              </p>
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="woc woc--embedded" data-method="c">
      {/* 연결 수주 요약 */}
      <dl className="wocx-orderBar">
        <div>
          <dt>연결 수주</dt>
          <dd>{orderCode}</dd>
        </div>
        <div>
          <dt>거래처</dt>
          <dd>{orderDetail?.bpNm || "-"}</dd>
        </div>
        <div>
          <dt>납기일</dt>
          <dd>{orderDetail?.dueDate || "-"}</dd>
        </div>
        <div>
          <dt>계약 투입원료</dt>
          <dd>{contractQty != null ? `${contractQty.toLocaleString()} ${unitText(orderDetail?.unit)}` : "-"}</dd>
        </div>
        {receivedQty != null && (
          <div>
            <dt>실제 누적 입고</dt>
            <dd>
              {receivedQty.toLocaleString()} {unitText(orderDetail?.unit)}
              {receivedDiff !== 0 && (
                <small className={receivedOk ? "is-ok" : undefined}>
                  {receivedDiff < 0 ? "미만" : "초과"} {fmtSigned(receivedDiff).replace(/\.0$/, "")}
                  {receivedOk ? " · 오차범위 이내" : ""}
                </small>
              )}
            </dd>
          </div>
        )}
      </dl>

      {/* 빠른 채우기 / 자동 배정 */}
      <div className="wocx-toolbar">
        <div className="wocx-presets" role="group" aria-label="지시수량 빠르게 채우기">
          <span className="wocx-toolbar__label">빠른 채우기</span>
          {preview && (
            <>
              <button type="button" className="wocx-chipBtn" disabled={disabled} onClick={() => applyPreset("A")}>
                ① 원료 비율 유지
              </button>
              <button type="button" className="wocx-chipBtn" disabled={disabled} onClick={() => applyPreset("B")}>
                ② 오일 목표 산출량 유지
              </button>
            </>
          )}
          <button type="button" className="wocx-chipBtn" disabled={disabled || !dirty} onClick={() => applyPreset("SAVED")}>
            저장된 값으로 되돌리기
          </button>
        </div>
        <label className="wocx-switch">
          <input type="checkbox" checked={autoFill} disabled={disabled} onChange={(e) => setAutoFill(e.target.checked)} />
          남은 수량 자동 배정
        </label>
      </div>

      {previewFailed && (
        <p className="woc-chain__state error wocx-notice">
          지시수량 미리보기를 불러오지 못해 사용 가능량(풀) 검사 없이 수정합니다.
        </p>
      )}
      {preview?.raw?.withinTolerance && (
        <p className="woc-chain__state wocx-notice">
          실제 입고량이 계약 오차범위{preview?.raw?.toleranceRate != null ? `(±${preview.raw.toleranceRate}%)` : ""} 이내입니다.
        </p>
      )}

      {/* 그룹별 STEP 박스 */}
      <div className="woc-steps">
        {lineGroups.map(([groupKey, gRows]) => {
          const banner = bannerOf(groupKey);
          const usage = usageOf(groupKey);
          const titleId = `wocxStep-${groupKey}-title`;
          const pct = usage.pool ? (usage.full ? 100 : Math.min(100, (usage.total / usage.pool) * 100)) : 0;

          return (
            <section key={groupKey} className="woc-step" aria-labelledby={titleId}>
              <GroupBanner
                id={titleId}
                badge={groupKey === ETC_GROUP ? "기타" : `${groupKey} 그룹`}
                title={banner.title}
                stats={banner.stats}
                park={banner.park}
              />
              <ul className="woc-lines woc-stepBody">{gRows.map(renderRow)}</ul>

              {usage.pool != null && (
                <div className={`wocx-stepFoot${usage.over ? " is-over" : usage.full ? " is-full" : ""}`}>
                  <div className="wocx-stepFoot__row">
                    <span>
                      배정 <strong>{fmt(usage.total)}</strong> / {fmtQty(usage.pool, usage.unit)} · 라인 {usage.count}개
                    </span>
                    <span>
                      {usage.over
                        ? `사용 가능량을 ${fmtQty(round3(usage.total - usage.pool), usage.unit)} 초과했습니다`
                        : usage.full
                          ? "전량이 라인에 배정됐습니다"
                          : `${fmtQty(round3(usage.pool - usage.total), usage.unit)} 남음`}
                    </span>
                  </div>
                  <div className="woc-meter">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {showErrors && error && (
        <p className="woc-field__error wocx-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
