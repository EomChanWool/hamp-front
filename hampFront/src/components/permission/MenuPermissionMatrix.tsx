import type { ReactNode } from "react";
import { CheckIcon, MinusIcon } from "@heroicons/react/16/solid";
import type { MenuResponse } from "@/api/Menu";
import { MENU_PERM_ACTIONS, flattenMenuTree } from "@/hooks/usePermission";
import type { BulkState, MenuPerm, MenuPermKey } from "@/hooks/usePermission";

/* ================================
    대메뉴 × 3액션 권한 목록 (권한관리 조회·수정·등록 / 사용자 상세 공용)
    - 대메뉴를 업무 그룹(공통 관리 / 씨드·식품 / 섬유)으로 묶어 표시
    - 권한 이름은 머리글에 한 번만 표시하고, 칸에는 체크만 표시
    - view : 부여 여부만 표시
    - edit : 칸 클릭으로 변경, 전체·액션별·그룹별·메뉴별 일괄 변경
================================ */

type MenuGroup = { key: string; label: string; menus: MenuResponse[] };

/**
 * 업무 그룹 정의 (표시 순서 = 배열 순서)
 * - 대메뉴명이 prefixes 중 하나로 시작하면 해당 그룹에 속한다
 * - 어디에도 속하지 않는 대메뉴는 '공통 관리'로 표시된다 (새 메뉴가 추가돼도 누락되지 않음)
 */
const COMMON_GROUP_KEY = "common";
const MENU_GROUPS: readonly { key: string; label: string; prefixes: readonly string[] }[] = [
    { key: COMMON_GROUP_KEY, label: "공통 관리", prefixes: [] },
    { key: "food", label: "씨드·식품", prefixes: ["씨드", "식품"] },
    { key: "fiber", label: "섬유", prefixes: ["인피", "섬유"] },
];

const getGroupKey = (menu: MenuResponse): string => {
    const name = menu.menuNm.trim();
    return MENU_GROUPS.find((g) => g.prefixes.some((p) => name.startsWith(p)))?.key ?? COMMON_GROUP_KEY;
};

/** 대메뉴를 업무 그룹별로 분류 (그룹 안에서는 prefixes 순 → 원래 메뉴 순, 빈 그룹은 제외) */
export const groupTopMenus = (menus: MenuResponse[]): MenuGroup[] =>
    MENU_GROUPS.map(({ key, label, prefixes }) => {
        const rank = (m: MenuResponse) => prefixes.findIndex((p) => m.menuNm.trim().startsWith(p));
        return {
            key,
            label,
            menus: menus.filter((m) => getGroupKey(m) === key).sort((a, b) => rank(a) - rank(b)),
        };
    }).filter((g) => g.menus.length > 0);

/** 그룹의 조회 권한 상태 문구 (전체 개수를 모르면 허용된 개수만 표시) */
export const toReadText = (granted: number, total?: number): string => {
    if (total === undefined) return `${granted}개 조회 가능`;
    if (granted === 0) return "조회 권한 없음";
    if (granted === total) return "전체 조회 가능";
    return `${total}개 중 ${granted}개 조회 가능`;
};

const ALL_PERM_KEYS: readonly MenuPermKey[] = MENU_PERM_ACTIONS.map(({ key }) => key);

/** 대메뉴 아래 실제 화면(최하위 메뉴) 목록 */
const collectPages = (menu: MenuResponse): MenuResponse[] =>
    flattenMenuTree(menu.children ?? []).filter((m) => !m.children || m.children.length === 0);

/** 대메뉴명 또는 소속 화면명으로 대메뉴 검색 */
export const searchTopMenus = (menus: MenuResponse[], query: string): MenuResponse[] => {
    const q = query.trim().toLowerCase();
    if (!q) return menus;
    return menus.filter((menu) => flattenMenuTree([menu]).some((m) => m.menuNm.toLowerCase().includes(q)));
};

/** 검색어 하이라이트 */
function Highlight({ text, query }: { text: string; query: string }) {
    const q = query.trim().toLowerCase();
    const i = q ? text.toLowerCase().indexOf(q) : -1;
    if (i < 0) return <>{text}</>;
    return (
        <>
            {text.slice(0, i)}
            <mark className="permMark">{text.slice(i, i + q.length)}</mark>
            {text.slice(i + q.length)}
        </>
    );
}

function CheckMark({ state }: { state: BulkState }) {
    return (
        <span className={`permCkBox ${state}`} aria-hidden="true">
            {state === "checked" ? <CheckIcon /> : state === "mixed" ? <MinusIcon /> : null}
        </span>
    );
}

const toAriaChecked = (state: BulkState) => (state === "mixed" ? "mixed" : state === "checked");

/** 여러 칸을 한 번에 바꾸는 체크박스 (전체 / 액션별 / 그룹별 / 메뉴별 공용) */
function BulkCheck({
    state,
    label,
    className = "",
    disabled,
    onToggle,
    children,
}: {
    state: BulkState;
    /** 스크린리더용 이름 */
    label: string;
    className?: string;
    disabled?: boolean;
    onToggle: (value: boolean) => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={toAriaChecked(state)}
            aria-label={label}
            className={`permCheck ${className}`}
            disabled={disabled}
            onClick={() => onToggle(state !== "checked")}
        >
            <CheckMark state={state} />
            <span>{children}</span>
        </button>
    );
}

type MenuPermissionMatrixProps = {
    mode: "view" | "edit";
    /** 화면에 표시할 대메뉴 (검색·필터 적용 후) */
    menus: MenuResponse[];
    /** 필터 적용 전 전체 대메뉴. 그룹별 "n개 중 m개" 집계 기준 (모르면 생략) */
    allMenus?: MenuResponse[];
    getPerm: (menuId: number) => MenuPerm;
    /** 일괄 선택 상태 (조회 모드에서는 생략) */
    getBulkState?: (menuIds: number[], keys: readonly MenuPermKey[]) => BulkState;
    onChange?: (menuIds: number[], keys: readonly MenuPermKey[], value: boolean) => void;
    /** 마지막 저장 상태 대비 변경 여부 (등록 화면에서는 생략) */
    isCellDirty?: (menuId: number, key: MenuPermKey) => boolean;
    query?: string;
    disabled?: boolean;
    emptyText: ReactNode;
    /** 포함 화면이 없을 때 문구 */
    emptyPagesText?: string;
};

export function MenuPermissionMatrix({
    mode,
    menus,
    allMenus,
    getPerm,
    getBulkState = () => "unchecked",
    onChange,
    isCellDirty,
    query = "",
    disabled,
    emptyText,
    emptyPagesText = "하위 화면 없음",
}: MenuPermissionMatrixProps) {
    if (menus.length === 0) return <div className="permEmptyResult">{emptyText}</div>;

    const isEdit = mode === "edit";
    const menuIds = menus.map((m) => m.menuId);
    const isSearching = query.trim() !== "";
    const bulkScope = isSearching ? "검색된 메뉴" : "모든 메뉴";

    return (
        <div className="permMatrix">
            <div className={`permMatrixBody ${isEdit ? "isEdit" : "isView"}`}>
                {/* 머리글: 조회 모드는 열 이름, 수정 모드는 전체 선택 */}
                <div className="permHead">
                    <span className="permHeadSide">구분</span>
                    <div className="permHeadMain">
                        {isEdit ? (
                            <BulkCheck
                                state={getBulkState(menuIds, ALL_PERM_KEYS)}
                                label={`${bulkScope} 모든 권한 전체 선택`}
                                disabled={disabled}
                                onToggle={(value) => onChange?.(menuIds, ALL_PERM_KEYS, value)}
                            >
                                {isSearching ? "검색 결과 전체" : "메뉴 전체 선택"}
                            </BulkCheck>
                        ) : (
                            <span>메뉴</span>
                        )}
                        <span className="permHeadPages">포함 화면</span>
                        <div className="permSegs">
                            {MENU_PERM_ACTIONS.map(({ key, label }) =>
                                isEdit ? (
                                    <BulkCheck
                                        key={key}
                                        state={getBulkState(menuIds, [key])}
                                        label={`${bulkScope} ${label} 전체 선택`}
                                        className="permCheckAction"
                                        disabled={disabled}
                                        onToggle={(value) => onChange?.(menuIds, [key], value)}
                                    >
                                        {label}
                                    </BulkCheck>
                                ) : (
                                    <span key={key} className="permHeadAction">
                                        {label}
                                    </span>
                                )
                            )}
                        </div>
                    </div>
                </div>

                {groupTopMenus(menus).map((group) => {
                    const groupIds = group.menus.map((m) => m.menuId);
                    const groupAll = (allMenus ?? menus).filter((m) => getGroupKey(m) === group.key);
                    const grantedCount = groupAll.filter((m) => getPerm(m.menuId).read).length;

                    return (
                        <section key={group.key} className="permGroup" aria-label={group.label}>
                            <div className="permGroupSide">
                                <div>
                                    <p className="permGroupName">{group.label}</p>
                                    <p className="permGroupCount">{toReadText(grantedCount, allMenus && groupAll.length)}</p>
                                </div>
                                {isEdit && (
                                    <BulkCheck
                                        state={getBulkState(groupIds, ALL_PERM_KEYS)}
                                        label={`${group.label} ${isSearching ? "검색된 메뉴 " : ""}전체 선택`}
                                        className="permCheckGroup"
                                        disabled={disabled}
                                        onToggle={(value) => onChange?.(groupIds, ALL_PERM_KEYS, value)}
                                    >
                                        {isSearching ? "검색된 메뉴 선택" : "그룹 전체 선택"}
                                    </BulkCheck>
                                )}
                            </div>

                            <ul className="permRows">
                                {group.menus.map((menu) => {
                                    const perm = getPerm(menu.menuId);
                                    const pages = collectPages(menu);

                                    return (
                                        <li key={menu.menuId} className={`permRow ${perm.read ? "isOn" : "isOff"}`}>
                                            {isEdit ? (
                                                <BulkCheck
                                                    state={getBulkState([menu.menuId], ALL_PERM_KEYS)}
                                                    label={`${menu.menuNm} 모든 권한 선택`}
                                                    className="permRowName"
                                                    disabled={disabled}
                                                    onToggle={(value) => onChange?.([menu.menuId], ALL_PERM_KEYS, value)}
                                                >
                                                    <Highlight text={menu.menuNm} query={query} />
                                                </BulkCheck>
                                            ) : (
                                                <span className="permRowName">
                                                    <Highlight text={menu.menuNm} query={query} />
                                                </span>
                                            )}
                                            <span className="permRowPages">
                                                {pages.length === 0
                                                    ? emptyPagesText
                                                    : pages.map((page, i) => (
                                                          <span key={page.menuId}>
                                                              {i > 0 && " "}
                                                              <span className="permRowPage">
                                                                  <Highlight text={page.menuNm} query={query} />
                                                                  {i < pages.length - 1 && ","}
                                                              </span>
                                                          </span>
                                                      ))}
                                            </span>

                                            <div className="permSegs" role="group" aria-label={`${menu.menuNm} 권한`}>
                                                {MENU_PERM_ACTIONS.map(({ key, label }) => {
                                                    const on = perm[key];
                                                    const className = `permSeg ${on ? "on" : ""}`;

                                                    if (!isEdit) {
                                                        return (
                                                            <span key={key} className={className}>
                                                                <span className="permSegIcon" aria-hidden="true">
                                                                    {on ? <CheckIcon /> : <MinusIcon />}
                                                                </span>
                                                                <span className="permSegLabel">{label}</span>
                                                                <span className="permSrOnly">{on ? "부여됨" : "미부여"}</span>
                                                            </span>
                                                        );
                                                    }

                                                    const dirty = isCellDirty?.(menu.menuId, key) ?? false;
                                                    return (
                                                        <button
                                                            key={key}
                                                            type="button"
                                                            role="checkbox"
                                                            aria-checked={on}
                                                            aria-label={`${menu.menuNm} ${label}${dirty ? " (변경됨)" : ""}`}
                                                            className={`${className} ${dirty ? "isDirty" : ""}`}
                                                            disabled={disabled}
                                                            onClick={() => onChange?.([menu.menuId], [key], !on)}
                                                        >
                                                            <CheckMark state={on ? "checked" : "unchecked"} />
                                                            <span className="permSegLabel">{label}</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    );
                })}
            </div>
        </div>
    );
}
