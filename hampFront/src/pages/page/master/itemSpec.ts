export const STANDARD_ERROR = "규격은 0 이상의 정수로 입력해주세요.";
export const PACKAGE_UNIT_QTY_ERROR = "포장단위수량은 1 이상의 정수로 입력해주세요.";

/**
 * 품목 규격(0 이상)·포장단위수량(1 이상) 입력값 변환
 * - 빈 값 → null
 * - min 이상의 정수 → 숫자
 * - 그 외 → undefined (잘못된 입력)
 */
export function parseItemIntField(value: string, min: number): number | null | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  // 서버 컬럼이 int32
  return n >= min && n <= 2147483647 ? n : undefined;
}

export const parseStandard = (value: string) => parseItemIntField(value, 0);
export const parsePackageUnitQty = (value: string) => parseItemIntField(value, 1);

/** 화면 입력칸용 문자열 (값이 없으면 빈 문자열) */
export const toIntFieldText = (value: number | null | undefined) => (value == null ? "" : String(value));
