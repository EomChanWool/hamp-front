/** 작업지시 등록 - 투입량/헴프박 계산 유틸 (순수 함수 모음) */
import type {
  InstructQtyPreviewLineResponse,
  InstructQtyPreviewResponse,
} from "@/api/sales/SalesOrder";

/* ───────────── 반올림 / 비교 ───────────── */

/**
 * 서버 미리보기 값 보정용 허용 오차
 * - 서버가 라인별로 소수 1자리 반올림하므로 미리보기 라인 합계가 풀과 0.1 어긋날 수 있다.
 * - 이 값은 "빠른 채우기"로 서버 값을 풀에 맞춰 다시 나눌 때만 쓴다.
 * - 초과 판정(isOverPool)에는 쓰지 않는다. 서버 저장 검증은 오차 없이 비교하기 때문.
 */
export const EPS = 0.1;

/** 소수점 부동소수점 오차 방지용 반올림 (수량 계산용 - 소수 3자리) */
export const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * 소수 1자리 반올림 - 서버(미리보기)가 단계마다 소수 1자리로 반올림하므로 프론트도 똑같이 맞춘다
 * EPSILON 보정: 282.75 같은 값이 부동소수점 때문에 282.7 로 내려가는 것을 막는다
 */
export const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;

/** 직접입력 문자열 → 숫자 (빈 값/음수/NaN 은 0) */
export const toNum = (s?: string) => {
  const n = parseFloat(s ?? "");
  return Number.isNaN(n) || n < 0 ? 0 : n;
};

/**
 * 그룹 합계가 풀을 초과했는지
 * - 서버 저장 검증은 "합계 > 배분 가능량" 을 오차 없이 비교한다.
 * - 예전에는 EPS(0.1)까지 허용해서, 화면은 "268.7 / 268.6 · 전량 배정"으로 정상인데
 *   저장하면 서버가 초과로 거부하는 문제가 있었다. → 0.1 이라도 넘으면 초과로 본다.
 */
export const isOverPool = (total: number, pool: number) => round3(total - pool) > 0;

/** 그룹 합계가 풀을 (오차 범위 안에서) 전부 사용했는지 (초과 여부는 isOverPool 로 먼저 판단) */
export const isFullyUsed = (total: number, pool: number) => round3(pool - total) <= EPS;

/**
 * 소수 입력 정제
 * - 기존 정규식은 "1.2.3" 처럼 점이 두 번 들어간 입력을 걸러내지 못했다.
 * - 숫자/점만 남기고, 첫 번째 점만 인정하며, 소수는 1자리까지만 허용한다.
 * - "12." 처럼 입력 중인 값은 그대로 둔다 (타이핑 중 커서가 튀지 않도록)
 */
export const sanitizeDecimal = (text: string) => {
  const cleaned = text.replace(/[^\d.]/g, "");
  const [intPart, ...rest] = cleaned.split(".");
  if (rest.length === 0) return intPart;
  return `${intPart}.${rest.join("").slice(0, 1)}`;
};

/* ───────────── 단위 표시 ───────────── */

/**
 * 단위 표시 통일 - 리터(L)만 대문자, 나머지는 소문자 (KG / kg → kg)
 * 상세 읽기 모드 / 수정 모드 / 등록 화면이 같은 표기를 쓰도록 한 곳에서 관리한다.
 */
export const unitText = (u?: string | null) => {
  const s = (u ?? "").trim();
  return s.toUpperCase() === "L" ? "L" : s.toLowerCase();
};

/* ───────────── 서버 값 재사용 (② → ③ 소수점 불일치 해결의 핵심) ───────────── */

/** 투입량이 ①/② 서버 미리보기 값과 같으면 어느 쪽인지 알려준다. */
export const matchServerQty = (p: InstructQtyPreviewLineResponse, qty: number): "A" | "B" | null => {
  const v = round1(qty);
  if (round1(p.targetYieldKeptQty) === v) return "B";
  if (round1(p.ratioKeptQty) === v) return "A";
  return null;
};

/** 헴프박 발생량(건조 전) / 건조 후 공급량 */
export interface ParkInfo {
  byproduct: number;
  dry: number;
}

type ParkPreview = NonNullable<InstructQtyPreviewResponse["park"]>;

const isNum = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

/** 서버가 내려준 PARK 라인 투입량 합계 (①=ratioKept / ②=targetYieldKept). 값이 하나라도 없으면 null */
const serverParkLineSum = (park: ParkPreview, m: "A" | "B"): number | null => {
  const ls = park.lines;
  if (!ls || ls.length === 0) return null;
  let sum = 0;
  for (const l of ls) {
    const v = m === "A" ? l.ratioKeptQty : l.targetYieldKeptQty;
    if (!isNum(v)) return null;
    sum += v;
  }
  return round1(sum);
};

/**
 * ①/② 방식의 서버 헴프박 발생량 / 건조 후 공급량(PARK 풀)
 * - 서버 미리보기의 건조헴프박(ratioKeptDryQty 등)과 작업지시 저장 시 서버 검증 풀이
 *   반올림 차이로 0.1 어긋나는 경우가 있다 (예: 미리보기 204.2 / 저장 검증 204.1).
 *   서버가 같이 내려준 PARK 라인 투입량 합계(132.7 + 71.4 = 204.1)는 저장 검증을 통과하는 값이므로
 *   풀은 둘 중 작은 값으로 잡는다. → 프론트가 풀을 204.2 로 보고 라인 값을 키워 보내는 일을 막는다.
 */
export function serverParkInfo(park: ParkPreview | null | undefined, m: "A" | "B"): ParkInfo | null {
  if (!park) return null;
  const byproduct = m === "A" ? park.ratioKeptByproductQty : park.targetYieldKeptByproductQty;
  const dry = m === "A" ? park.ratioKeptDryQty : park.targetYieldKeptDryQty;
  if (!isNum(byproduct) || !isNum(dry)) return null;
  const lineSum = serverParkLineSum(park, m);
  return { byproduct, dry: lineSum != null ? Math.min(dry, lineSum) : dry };
}

/** 오일 투입량(탈피씨드) → 헴프박 발생량 / 건조 후 공급량 */
export function calcParkFromOil(
  oilQty: number,
  oilPreview: InstructQtyPreviewLineResponse | null | undefined,
  park: InstructQtyPreviewResponse["park"] | null | undefined,
): ParkInfo | null {
  const bp = oilPreview?.byproductYieldPercent;
  const dryRate = park?.dryYieldPercent;
  if (!oilPreview || !park || bp == null || dryRate == null) return null;

  // 오일 투입량이 ①/② 서버 값과 같으면 서버 풀(저장 검증과 맞춘 값)을 그대로 쓴다
  const matched = matchServerQty(oilPreview, oilQty);
  if (matched) return serverParkInfo(park, matched);

  const byproduct = round1((oilQty * bp) / 100); // 건조 전 헴프박 발생량
  return { byproduct, dry: round1((byproduct * dryRate) / 100) }; // 건조 후 = PARK 그룹 투입 가능 풀
}

/**
 * ③ 직접입력 라인의 예상 산출량
 * - 서버 값(①/②)과 같은 투입량이면 서버 산출량을 그대로 쓴다
 * - 수율 미확정이면 null
 */
export function calcDirectOutput(p: InstructQtyPreviewLineResponse, qty: number): number | null {
  if (p.outputYieldPercent == null) return null;
  const matched = matchServerQty(p, qty);
  if (matched === "A") return p.ratioKeptOutputQty;
  if (matched === "B") return p.targetYieldKeptOutputQty;
  return round1((qty * p.outputYieldPercent) / 100);
}

/**
 * 총량(total)을 비율대로 나눈다 (전부 소수 1자리, 마지막 항목이 나머지를 가져가서 합계가 정확히 total)
 * - 비율 합이 0 이면 균등 분배
 */
export function splitByRatio(total: number, ratios: number[]): number[] {
  if (ratios.length === 0) return [];
  const sum = ratios.reduce((s, r) => s + r, 0);
  const weights = sum > 0 ? ratios.map((r) => r / sum) : ratios.map(() => 1 / ratios.length);

  let assigned = 0;
  return weights.map((w, i) => {
    const v = i === weights.length - 1 ? round1(total - assigned) : round1(total * w);
    assigned = round1(assigned + v);
    return Math.max(0, v);
  });
}
