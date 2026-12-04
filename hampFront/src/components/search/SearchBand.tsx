import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { AdjustmentsHorizontalIcon, MagnifyingGlassIcon } from "@heroicons/react/20/solid";
import { ArrowPathIcon, CheckIcon, ChevronDownIcon, PlusIcon } from "@heroicons/react/16/solid";
import "./SearchBand.css";

/* =========================================================
   타입 정의
   ========================================================= */

// 모든 필드 공통 속성
type BaseField = {
  isPrimary?: boolean;
};

// 텍스트 입력 필드 (모두 상단 통합 검색으로 합쳐진다)
type SearchInputField = BaseField & {
  type: "input";
  label: string;
  ref: RefObject<HTMLInputElement | null>;
  placeholder?: string;
  name: string;
  // URL 쿼리 등 외부 값을 SearchBand에 전달하기 위한 값.
  value?: string;
};

// 단일 날짜 필드
type SearchSingleDateField = BaseField & {
  type: "single-date";
  label: string;
  ref: RefObject<HTMLInputElement | null>;
  name?: string;
  value?: string;
};

// 기간(시작 ~ 종료) 필드 — 빠른 선택 버튼(오늘/1주/...)이 함께 렌더링된다.
type SearchDateField = BaseField & {
  type: "date";
  label: string;
  startRef: RefObject<HTMLInputElement | null>;
  endRef: RefObject<HTMLInputElement | null>;
  name?: string;
  startValue?: string;
  endValue?: string;
};

// 셀렉트 필드 (커스텀 SearchSelect로 렌더링)
type SearchSelectField = BaseField & {
  type: "select";
  label: string;
  ref: RefObject<HTMLSelectElement | null>;
  options: { value: string; label: string }[];
  name?: string;
  value?: string;
  // 사용자가 항목을 직접 선택했을 때 부모에게 알리는 콜백
  onChange?: (value: string) => void;
};

export type SearchField = SearchInputField | SearchSingleDateField | SearchDateField | SearchSelectField;

type Props = {
  fields: SearchField[];
  onSearch: () => void;
  onReset?: () => void;
  initialExpanded?: boolean;
  onRegister?: () => void;
  registerLabel?: string;
  // 서치밴드 오른쪽 끝에 놓이는 페이지 단위 액션 (예: 등록 버튼)
  actions?: ReactNode;
};

type SearchSelectProps = {
  label: string;
  selectRef: RefObject<HTMLSelectElement | null>;
  options: { value: string; label: string }[];
  resetKey: number;
  // 위치별로 폭 등을 다르게 줄 때 쓰는 추가 클래스 (예: "topSelectField")
  className?: string;
  onChange?: (value: string) => void;
};

// select의 기본(초기) 값: 빈 값("") 옵션이 있으면 그것, 없으면 첫 번째 옵션
const getSelectDefault = (options: { value: string; label: string }[]) =>
  options.some((option) => option.value === "") ? "" : (options[0]?.value ?? "");

function SearchSelect({ label, selectRef, options, resetKey, className, onChange }: SearchSelectProps) {
  const uid = useId();
  const labelId = `${uid}-label`;
  const listId = `${uid}-list`;

  const initialValue = getSelectDefault(options);

  const [value, setValue] = useState(initialValue); // 화면에 표시되는 선택 값
  const [open, setOpen] = useState(false); // 드롭다운 열림 여부
  const [activeIndex, setActiveIndex] = useState(0); // 키보드로 하이라이트된 항목
  const wrapRef = useRef<HTMLDivElement>(null);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const selectedLabel = options[selectedIndex]?.label ?? "";

  // resetKey가 바뀔 때마다 native select의 값을 읽어 화면 상태에 반영
  // (초기화 / URL 값 복원 시 사용)
  useEffect(() => {
    if (resetKey === 0) return;
    setValue(selectRef.current?.value ?? initialValue);
  }, [resetKey, selectRef, initialValue]);

  // 옵션 목록이 바뀌어(예: 구분 변경으로 품목명 옵션 교체) 현재 선택값이 새 목록에 없으면 기본값("전체")으로 되돌린다.
  const optionsKey = options.map((option) => option.value).join(",");
  useEffect(() => {
    if (options.some((option) => option.value === value)) return;

    const fallback = getSelectDefault(options);
    setValue(fallback);
    if (selectRef.current) {
      selectRef.current.value = fallback;
    }
    // options 배열은 매 렌더마다 새로 만들어지므로 내용 기반 키(optionsKey)로만 감지
  }, [optionsKey, value, selectRef]);

  // 드롭다운 바깥을 클릭하면 닫기
  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  // 키보드로 이동한 항목이 목록 스크롤 영역 밖이면 보이도록 스크롤
  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, listId]);

  // 목록 열기 (현재 선택된 항목을 하이라이트)
  const openList = () => {
    setActiveIndex(selectedIndex);
    setOpen(true);
  };

  // 항목 선택: 화면 상태 + native select 값 동시 갱신
  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;

    setValue(option.value);
    if (selectRef.current) {
      selectRef.current.value = option.value;
    }
    setOpen(false);

    // 값이 실제로 바뀐 경우에만 부모에게 알림
    if (option.value !== value) {
      onChange?.(option.value);
    }
  };

  // 키보드 조작 (↑ ↓ Home End Enter Space Esc Tab)
  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (open) {
          setActiveIndex((i) => Math.min(i + 1, options.length - 1));
        } else {
          openList();
        }
        break;
      case "ArrowUp":
        e.preventDefault();
        if (open) {
          setActiveIndex((i) => Math.max(i - 1, 0));
        } else {
          openList();
        }
        break;
      case "Home":
        if (open) {
          e.preventDefault();
          setActiveIndex(0);
        }
        break;
      case "End":
        if (open) {
          e.preventDefault();
          setActiveIndex(options.length - 1);
        }
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) {
          choose(activeIndex);
        } else {
          openList();
        }
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          setOpen(false);
        }
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  };

  return (
    <div className={["searchSelectField", className].filter(Boolean).join(" ")} ref={wrapRef}>
      <p id={labelId}>{label}</p>

      {/* 실제 값을 가지는 숨겨진 native select (ref로 부모가 값을 읽는다) */}
      <select ref={selectRef} className="selectNative" defaultValue={initialValue} tabIndex={-1} aria-hidden="true">
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      {/* 화면에 보이는 트리거 버튼 */}
      <button
        type="button"
        role="combobox"
        className="selectTrigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={labelId}
        aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={handleKeyDown}
        onKeyUp={(e) => {
          // Space 키 up 시 버튼 클릭이 다시 발생하는 것을 방지
          if (e.key === " ") e.preventDefault();
        }}
      >
        <span className="selectValue">{selectedLabel}</span>
        <ChevronDownIcon />
      </button>

      {/* 드롭다운 목록 */}
      {open && (
        <div id={listId} role="listbox" aria-labelledby={labelId} className="selectList">
          {options.map((option, index) => {
            const isSelected = option.value === value;

            return (
              <div
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={isSelected}
                className={["selectOption", index === activeIndex ? "active" : "", isSelected ? "selected" : ""]
                  .filter(Boolean)
                  .join(" ")}
                // mousedown 시 트리거 버튼의 포커스가 빠지지 않도록 방지
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(index)}
              >
                <span>{option.label}</span>
                {isSelected && <CheckIcon />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* =========================================================
   상수 / 유틸
   ========================================================= */

// 날짜 빠른 선택 버튼 목록
const QUICK_RANGES = [
  { key: "today", label: "오늘" },
  { key: "1w", label: "1주" },
  { key: "1m", label: "1개월" },
  { key: "3m", label: "3개월" },
  { key: "6m", label: "6개월" },
] as const;

type QuickRangeKey = (typeof QUICK_RANGES)[number]["key"];

// Date → "YYYY-MM-DD" (input[type=date] 값 형식)
const formatDate = (date: Date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

// 대상 월에 같은 날이 없으면 그 달 말일로 맞춤 (예: 3/31의 1개월 전 → 2/28)
const subtractMonths = (date: Date, months: number) => {
  const year = date.getFullYear();
  const month = date.getMonth() - months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(date.getDate(), lastDay));
};

// 빠른 선택 키에 해당하는 시작일 계산 (종료일은 항상 오늘)
const getQuickRangeStart = (key: QuickRangeKey, today: Date) => {
  if (key === "1w") {
    const start = new Date(today);
    start.setDate(start.getDate() - 7);
    return start;
  }
  if (key === "1m") return subtractMonths(today, 1);
  if (key === "3m") return subtractMonths(today, 3);
  if (key === "6m") return subtractMonths(today, 6);
  return new Date(today);
};

// 통합 검색에 쓰이는 input 필드: 모든 input 필드가 대상이다. (개수 제한 없음)
const getScopeFields = (fields: SearchField[]) =>
  fields.filter((field): field is SearchInputField => field.type === "input");

// input이 하나도 없을 때, 상단 행의 빈 자리를 채울 select (개수 제한 없음)
// → 이 select들은 필터 패널이 아니라 상단 행에 노출된다.
const getTopSelects = (fields: SearchField[]) => {
  const hasInput = fields.some((field) => field.type === "input");
  if (hasInput) return [];
  return fields.filter((field): field is SearchSelectField => field.type === "select");
};

// 필드 종류와 상관없이 "외부에서 내려준 값"을 배열로 꺼내는 헬퍼
// (date 필드는 시작/종료 2개, 나머지는 1개)
const getFieldValues = (field: SearchField): (string | undefined)[] => {
  switch (field.type) {
    case "date":
      return [field.startValue, field.endValue];
    default:
      return [field.value];
  }
};

/* =========================================================
   SearchBand 본체
   ========================================================= */

export function SearchBand({
  fields,
  onSearch,
  onReset,
  initialExpanded = false,
  onRegister,
  registerLabel = "등록",
  actions,
}: Props) {
  const panelId = useId();
  const [resetKey, setResetKey] = useState(0);
  const keywordRef = useRef<HTMLInputElement>(null); // 통합 모드의 검색어 input
  const scopeRef = useRef<HTMLSelectElement>(null); // 통합 모드의 검색 조건 select
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null); // 툴바 + 패널 래퍼
  const panelRef = useRef<HTMLDivElement>(null); // 필터 패널

  // effect 안에서 항상 최신 fields를 참조하기 위한 ref (stale closure 방지)
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  /* ---------- 레이아웃 분류 ---------- */

  const scopeFields = getScopeFields(fields); // 모든 input → 통합 검색
  const topSelects = getTopSelects(fields); // input이 없을 때 상단 행에 올라가는 select
  const unified = scopeFields.length > 1; // input 2개 이상 → 통합 검색(검색 조건 select는 검색 input 왼쪽)
  const single = scopeFields.length === 1 ? scopeFields[0] : null; // input 1개 → 단일 검색어
  // 상단 키워드 행 표시 여부 (input 또는 상단 select가 있을 때)
  const hasKeywordRow = scopeFields.length > 0 || topSelects.length > 0;

  // 필터 패널에 들어가는 필드: 상단으로 올라가지 않은 select(카테고리)
  const panelFields = fields.filter((field) => field.type === "select" && !topSelects.includes(field));
  // 날짜(기간 / 단일 날짜)도 필터 패널에 둔다.
  const dateFields = fields.filter((field) => field.type === "date" || field.type === "single-date");
  // 필터 패널은 카테고리 select / 날짜가 있을 때만 필요하다.
  // (통합 검색의 "검색 조건" select는 툴바에 있으므로 패널과 무관)
  const hasFilters = panelFields.length + dateFields.length > 0;

  // 상단 행에 올릴 게 전혀 없고 패널 필드만 있는 경우 → 패널을 항상 펼침
  const filterOnly = !hasKeywordRow && hasFilters;

  // 필터 패널 안(select / 날짜)에 값이 채워져 있는지 여부
  // → 목록으로 돌아왔을 때 접힌 패널 속에 조건이 숨지 않도록 자동으로 펼친다.
  const hasActiveDetailFilter = [...panelFields, ...dateFields].some((field) => getFieldValues(field).some((v) => !!v));

  const [expanded, setExpanded] = useState(initialExpanded || hasActiveDetailFilter);

  // 날짜 빠른 선택 칩의 활성 상태 (필드 라벨별)
  const [activeQuick, setActiveQuick] = useState<Record<string, QuickRangeKey | null>>({});

  const clearQuick = (label: string) => setActiveQuick((prev) => (prev[label] ? { ...prev, [label]: null } : prev));

  // 실제 패널 노출 여부: filterOnly면 항상 true, 아니면 사용자가 토글한 상태
  const isExpanded = filterOnly || expanded;

  // 통합 검색의 "검색 조건" select 옵션
  const scopeOptions = scopeFields.map((field, index) => ({
    value: String(index),
    label: field.label,
  }));

  /* ---------- 외부 값(URL 쿼리 등) 복원 ---------- */

  // 외부(URL 쿼리 등)에서 내려준 값이 하나라도 있는지
  const hasControlledValue = fields.some((field) => getFieldValues(field).some((v) => v !== undefined));
  // 외부 값 또는 select 옵션이 바뀌었는지 감지하기 위한 직렬화 키
  // (옵션이 비동기로 늦게 로드돼도 값을 다시 복원하기 위함)
  const controlledKey = JSON.stringify(
    fields.map((field) => [
      getFieldValues(field),
      field.type === "select" ? field.options.map((o) => o.value).join(",") : "",
    ]),
  );

  // 외부 값(URL 쿼리 등)이 바뀔 때마다 모든 입력 UI를 복원한다.
  // - 최초 진입(상세 → 목록 복귀 포함) 시에도 한 번 실행된다.
  // - page 처럼 검색조건이 아닌 값이 바뀌어도 controlledKey는 그대로라 입력 중인 값이 지워지지 않는다.
  useEffect(() => {
    if (!hasControlledValue) return;

    const currentFields = fieldsRef.current;
    const currentScopeFields = getScopeFields(currentFields);
    const currentTopSelects = getTopSelects(currentFields);
    const isUnified = currentScopeFields.length > 1;

    // 1) 필드 종류별로 native 요소(ref)에 값 반영
    currentFields.forEach((field) => {
      switch (field.type) {
        case "input":
        case "single-date":
          // 통합 모드의 scope input은 hidden input에 값이 들어간다.
          if (field.value !== undefined && field.ref.current) {
            field.ref.current.value = field.value;
          }
          break;

        case "select":
          if (field.value !== undefined && field.ref.current) {
            // 빈 값이면 해당 select의 기본 옵션으로 되돌림
            field.ref.current.value = field.value === "" ? getSelectDefault(field.options) : field.value;
          }
          break;

        case "date":
          if (field.startValue !== undefined && field.startRef.current) {
            field.startRef.current.value = field.startValue;
          }
          if (field.endValue !== undefined && field.endRef.current) {
            field.endRef.current.value = field.endValue;
          }
          break;
      }
    });

    // 2) 통합 모드일 때만 보이는 검색어 + 검색조건(scope) 복원
    if (isUnified) {
      const filledIndex = currentScopeFields.findIndex((field) => (field.value ?? "") !== "");
      // 값이 있는 필드가 없으면(초기화 상태) 첫 번째 조건으로 되돌림
      const scopeIndex = filledIndex >= 0 ? filledIndex : 0;

      if (scopeRef.current) scopeRef.current.value = String(scopeIndex);
      if (keywordRef.current) {
        keywordRef.current.value = currentScopeFields[scopeIndex]?.value ?? "";
      }
    }

    // 3) SearchSelect(커스텀 select)가 native select 값을 다시 읽어 표시 라벨을 갱신하도록 신호
    setResetKey((prev) => prev + 1);

    // 4) 필터 패널 안에 값이 있으면 펼친다. (접는 동작은 사용자가 직접)
    //    상단 행에 노출된 필드(검색어 / 상단 select)는 패널과 무관하므로 제외
    //    filterOnly 모드에서는 isExpanded가 항상 true라 영향 없음
    const hasDetailValue = currentFields.some(
      (field) =>
        !currentScopeFields.includes(field as SearchInputField) &&
        !currentTopSelects.includes(field as SearchSelectField) &&
        getFieldValues(field).some((v) => !!v),
    );
    if (hasDetailValue) setExpanded(true);
  }, [controlledKey, hasControlledValue]);

  /* ---------- 이벤트 핸들러 ---------- */

  // 조회: 통합 모드면 선택된 조건의 input에만 검색어를 넣고 나머지는 비운 뒤 부모에 알린다.
  const handleSearch = () => {
    if (unified) {
      const keyword = keywordRef.current?.value ?? "";
      const scope = scopeRef.current?.value ?? "0";

      scopeFields.forEach((field, index) => {
        if (field.ref.current) {
          field.ref.current.value = String(index) === scope ? keyword : "";
        }
      });
    }
    onSearch();
  };

  // 초기화: 모든 입력 UI를 비우고 부모(onReset)에 알린다.
  const handleReset = () => {
    // 모든 종류의 입력 UI를 직접 비운다. (페이지에서는 URL 쿼리만 초기화하면 됨)
    fields.forEach((field) => {
      switch (field.type) {
        case "input":
        case "single-date":
          if (field.ref.current) field.ref.current.value = "";
          break;
        case "select":
          if (field.ref.current) {
            field.ref.current.value = getSelectDefault(field.options);
          }
          break;
        case "date":
          if (field.startRef.current) field.startRef.current.value = "";
          if (field.endRef.current) field.endRef.current.value = "";
          break;
      }
    });

    if (keywordRef.current) keywordRef.current.value = "";
    if (scopeRef.current) scopeRef.current.value = "0";

    setActiveQuick({});
    onReset?.();
    // SearchSelect 표시 라벨 갱신
    setResetKey((prev) => prev + 1);
  };

  // 텍스트/단일날짜 input에서 Enter → 조회
  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearch();
    }
  };

  // 필터 버튼: 열릴 때 패널로 포커스를 옮겨 바로 Enter/Esc를 쓸 수 있게 한다
  const handleFilterToggle = () => {
    const next = !expanded;
    setExpanded(next);
    if (next) requestAnimationFrame(() => panelRef.current?.focus());
  };

  // 단축키: 패널이 열려 있는 동안 Esc → 닫기, Enter → 조회
  // 포커스가 패널 밖(필터 버튼, 빈 영역)에 있어도 동작하도록 document에서 받는다.
  const handleSearchRef = useRef(handleSearch);
  handleSearchRef.current = handleSearch;

  useEffect(() => {
    if (!isExpanded) return;

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented) return; // select 목록 닫기, 검색 input Enter는 각자 처리됨

      const target = e.target as HTMLElement | null;
      const onBody = target === document.body;
      const inside = !!target && !!wrapRef.current?.contains(target);
      if (!inside && !onBody) return; // 모달 등 다른 영역의 키 입력은 건드리지 않는다

      if (e.key === "Escape" && !filterOnly) {
        setExpanded(false);
        filterButtonRef.current?.focus();
        return;
      }

      if (e.key === "Enter") {
        if (target?.closest("button, a, textarea")) return; // 버튼류는 기본 동작 유지
        if (onBody && filterOnly) return; // 항상 열려 있는 패널은 body Enter로 조회하지 않음
        e.preventDefault();
        handleSearchRef.current();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isExpanded, filterOnly]);

  // 날짜 빠른 선택 (오늘 / 1주 / 1개월 ...)
  const applyQuickRange = (field: SearchDateField, key: QuickRangeKey) => {
    const today = new Date();
    if (field.startRef.current) {
      field.startRef.current.value = formatDate(getQuickRangeStart(key, today));
    }
    if (field.endRef.current) {
      field.endRef.current.value = formatDate(today);
    }
    setActiveQuick((prev) => ({ ...prev, [field.label]: key }));
  };

  /* ---------- 필드 렌더링 ---------- */

  // selectClassName: select 필드에만 적용되는 추가 클래스
  // (상단 행에 올라간 select는 "topSelectField"를 받아 패널 필드와 같은 폭이 된다)
  const renderField = (field: SearchField, index: number, selectClassName?: string) => {
    // select는 커스텀 SearchSelect로 렌더링
    if (field.type === "select") {
      return (
        <SearchSelect
          key={`${field.label}-${index}`}
          label={field.label}
          selectRef={field.ref}
          options={field.options}
          resetKey={resetKey}
          className={selectClassName}
          onChange={field.onChange}
        />
      );
    }

    // input 필드는 모두 상단 통합 검색에서 처리하므로 여기서는 렌더링하지 않는다.
    if (field.type === "input") return null;

    // single-date / date 공통 라벨 래퍼
    const fieldLabel = (
      <label
        key={`${field.label}-${index}`}
        className={["searchField", field.type === "date" ? "dateRangeField" : ""].filter(Boolean).join(" ")}
      >
        <p>{field.label}</p>

        {field.type === "single-date" && (
          <input ref={field.ref} type="date" defaultValue="" name={field.name} onKeyDown={handleInputKeyDown} />
        )}

        {field.type === "date" && (
          <div className="dateRangeGroup">
            <input
              ref={field.startRef}
              type="date"
              defaultValue=""
              name={field.name ? `${field.name}Start` : undefined}
              onChange={() => clearQuick(field.label)}
            />
            <span aria-hidden="true">~</span>
            <input
              ref={field.endRef}
              type="date"
              defaultValue=""
              name={field.name ? `${field.name}End` : undefined}
              onChange={() => clearQuick(field.label)}
            />
          </div>
        )}
      </label>
    );

    if (field.type !== "date") return fieldLabel;

    // 기간 필드는 라벨 옆에 빠른 선택 칩 그룹을 함께 렌더링
    return (
      <Fragment key={`${field.label}-${index}`}>
        {fieldLabel}
        <div className="dateQuickRange" role="group" aria-label={`${field.label} 빠른 기간 선택`}>
          {QUICK_RANGES.map((range) => (
            <button
              key={range.key}
              type="button"
              className={activeQuick[field.label] === range.key ? "active" : undefined}
              aria-pressed={activeQuick[field.label] === range.key}
              onClick={() => applyQuickRange(field, range.key)}
            >
              {range.label}
            </button>
          ))}
        </div>
      </Fragment>
    );
  };

  /* ---------- 액션 영역 (필터 버튼 / 조회) ---------- */

  // 초기화는 기본적으로 필터 패널 안에 둔다.
  // 필터 패널이 없거나(필터 없음) 패널이 항상 열려 있는(filterOnly) 경우에는 이 영역에 함께 둔다.
  const resetInActions = !!onReset && (!hasFilters || filterOnly);

  // 일반 모드: 키워드 행 오른쪽에 배치 / filterOnly 모드: 필터 패널 맨 끝에 배치
  const renderActions = () => (
    <div className="searchHeaderActions">
      {resetInActions && (
        <button type="button" className="textButton resetButton" onClick={handleReset}>
          <ArrowPathIcon />
          <span>초기화</span>
        </button>
      )}

      {/* filterOnly에서는 항상 펼쳐져 있으므로 필터 버튼을 숨긴다 */}
      {hasFilters && !filterOnly && (
        <button
          ref={filterButtonRef}
          type="button"
          className="filterButton"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={handleFilterToggle}
        >
          <AdjustmentsHorizontalIcon />
          <span>필터</span>
        </button>
      )}

      <button type="button" className="primaryButton" onClick={handleSearch}>
        <span>조회</span>
      </button>
    </div>
  );

  /* ---------- 최종 렌더링 ---------- */

  return (
    <section className="searchBand">
      <div className="searchToolbarWrap" ref={wrapRef}>
        {hasKeywordRow && (
          <div className={["searchKeywordRow", topSelects.length > 0 ? "selectsOnly" : ""].filter(Boolean).join(" ")}>
            {/* 통합 검색: 검색어를 어느 항목에 적용할지 고르는 카테고리 */}
            {unified && (
              <SearchSelect
                className="scopeField"
                label="검색 조건"
                selectRef={scopeRef}
                options={scopeOptions}
                resetKey={resetKey}
              />
            )}

            {/* input 없이 select만 있는 경우: 라벨이 보이는 일반 필드 */}
            {topSelects.map((field, index) => renderField(field, index, "topSelectField"))}

            {/* 돋보기 */}
            {scopeFields.length > 0 && <MagnifyingGlassIcon className="searchLeadIcon" aria-hidden="true" />}

            {/* 통합 검색어 input: 단일 모드면 해당 필드의 ref를 그대로 사용 */}
            {scopeFields.length > 0 && (
              <label className="searchField keywordField">
                <p>{single ? single.label : "검색어"}</p>
                <input
                  ref={single ? single.ref : keywordRef}
                  type="text"
                  defaultValue=""
                  name={single?.name}
                  placeholder={single ? (single.placeholder ?? `${single.label} 입력`) : "검색어 입력"}
                  onKeyDown={handleInputKeyDown}
                />
              </label>
            )}

            {/* 통합 모드: 실제 값을 담는 hidden input (조회 시 선택된 조건에만 값이 들어감) */}
            {unified &&
              scopeFields.map((field, index) => (
                <input
                  key={`${field.name}-${index}`}
                  ref={field.ref}
                  type="text"
                  name={field.name}
                  defaultValue=""
                  hidden
                />
              ))}

            {/* 필터 버튼 / 조회 */}
            {renderActions()}
          </div>
        )}

        {/* 필터 패널 (카테고리 select / 날짜): 필터 버튼으로 펼침 */}
        {hasFilters && (
          <div
            ref={panelRef}
            id={panelId}
            className={["searchFilterPanel", filterOnly ? "filterOnly" : ""].filter(Boolean).join(" ")}
            role="group"
            aria-label="상세 검색 조건"
            tabIndex={-1}
            hidden={!isExpanded}
          >
            {panelFields.length > 0 && (
              <div className="filterSection">
                <h3 className="filterSectionTitle">상세 조건</h3>
                <div className="filterSectionBody">{panelFields.map((field, index) => renderField(field, index))}</div>
              </div>
            )}

            {dateFields.length > 0 && (
              <div className="filterSection">
                <h3 className="filterSectionTitle">기간</h3>
                <div className="filterSectionBody">{dateFields.map((field, index) => renderField(field, index))}</div>
              </div>
            )}

            <div className="filterFooter">
              {filterOnly ? (
                renderActions()
              ) : (
                <>
                  {onReset && (
                    <button type="button" className="textButton resetButton" onClick={handleReset}>
                      <ArrowPathIcon />
                      <span>초기화</span>
                    </button>
                  )}
                  <div className="filterHints" aria-hidden="true">
                    <span>
                      <kbd>Enter</kbd>조회
                    </span>
                    <span>
                      <kbd>Esc</kbd>닫기
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 페이지 단위 액션 (등록 등): 서치밴드 오른쪽 끝 */}
      {(onRegister || actions) && (
        <div className="searchBandActions">
          {actions}
          {onRegister && (
            <button type="button" className="registerButton" onClick={onRegister}>
              <PlusIcon aria-hidden="true" />
              <span>{registerLabel}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
