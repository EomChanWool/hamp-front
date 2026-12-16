import type { ReactNode } from "react";
import { CheckIcon, MinusIcon } from "@heroicons/react/16/solid";
import type { MenuResponse } from "@/api/Menu";
import { MENU_PERM_ACTIONS, flattenMenuTree } from "@/hooks/usePermission";
import type { BulkState, MenuPerm, MenuPermKey } from "@/hooks/usePermission";

/* ================================
    대메뉴 × 3액션 권한 표 (조회 / 수정 / 등록 공용)
    - view : 부여 여부만 표시
    - edit : 칸 클릭으로 변경, 열 머리글/행 끝 버튼으로 일괄 변경
================================ */

const ALL_KEYS = MENU_PERM_ACTIONS.map((a) => a.key);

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

type MenuPermissionMatrixProps = {
    mode: "view" | "edit";
    menus: MenuResponse[];
    getPerm: (menuId: number) => MenuPerm;
    isAvailable: (menuId: number, key: MenuPermKey) => boolean;
    getBulkState: (menuIds: number[], keys: readonly MenuPermKey[]) => BulkState;
    onChange?: (menuIds: number[], keys: readonly MenuPermKey[], value: boolean) => void;
    /** 마지막 저장 상태 대비 변경 여부 (등록 화면에서는 생략) */
    isCellDirty?: (menuId: number, key: MenuPermKey) => boolean;
    query?: string;
    disabled?: boolean;
    emptyText: ReactNode;
};

export function MenuPermissionMatrix({
    mode,
    menus,
    getPerm,
    isAvailable,
    getBulkState,
    onChange,
    isCellDirty,
    query = "",
    disabled,
    emptyText,
}: MenuPermissionMatrixProps) {
    if (menus.length === 0) return <div className="permEmptyResult">{emptyText}</div>;

    const isEdit = mode === "edit";
    const menuIds = menus.map((m) => m.menuId);
    const bulkScope = query.trim() ? "검색된 메뉴" : "모든 메뉴";

    return (
        <div className="permMatrix">
            <table className={`permMatrixTable ${isEdit ? "isEdit" : "isView"}`}>
                <thead>
                    <tr>
                        <th scope="col" className="permMatrixMenuHead">
                            <span className="permMatrixMenuCell">
                                <span>대메뉴</span>
                                <span className="permMatrixPagesHead">포함 화면</span>
                            </span>
                        </th>
                        {MENU_PERM_ACTIONS.map(({ key, label }) => {
                            const state = getBulkState(menuIds, [key]);
                            const hasCell = menuIds.some((id) => isAvailable(id, key));
                            return (
                                <th key={key} scope="col" className="permMatrixActionCol">
                                    {isEdit && hasCell ? (
                                        <button
                                            type="button"
                                            role="checkbox"
                                            aria-checked={toAriaChecked(state)}
                                            aria-label={`${bulkScope} ${label} 일괄 선택`}
                                            title={`${bulkScope} ${label} 일괄 선택`}
                                            className="permMatrixCheck"
                                            disabled={disabled}
                                            onClick={() => onChange?.(menuIds, [key], state !== "checked")}
                                        >
                                            <CheckMark state={state} />
                                            <span>{label}</span>
                                        </button>
                                    ) : (
                                        label
                                    )}
                                </th>
                            );
                        })}
                        {isEdit && (
                            <th scope="col" className="permMatrixRowCol">
                                <span className="permSrOnly">행 일괄 선택</span>
                            </th>
                        )}
                    </tr>
                </thead>
                <tbody>
                    {menus.map((menu) => {
                        const perm = getPerm(menu.menuId);
                        const rowState = getBulkState([menu.menuId], ALL_KEYS);
                        const pages = collectPages(menu);

                        return (
                            <tr key={menu.menuId} className={perm.read ? "isOn" : "isOff"}>
                                <th scope="row">
                                    <span className="permMatrixMenuCell">
                                        <span className="permMatrixMenuName">
                                            <Highlight text={menu.menuNm} query={query} />
                                        </span>
                                        <span className="permMatrixPages">
                                            {pages.length === 0
                                                ? "하위 화면 없음"
                                                : pages.map((page, i) => (
                                                      <span key={page.menuId}>
                                                          {i > 0 && " · "}
                                                          <span className="permMatrixPage">
                                                              <Highlight text={page.menuNm} query={query} />
                                                          </span>
                                                      </span>
                                                  ))}
                                        </span>
                                    </span>
                                </th>

                                {MENU_PERM_ACTIONS.map(({ key, label }) => {
                                    if (!isAvailable(menu.menuId, key)) {
                                        return (
                                            <td key={key} className="permMatrixActionCol">
                                                <span className="permMatrixNa" title={`이 메뉴에는 ${label} 기능이 없습니다.`}>
                                                    해당 없음
                                                </span>
                                            </td>
                                        );
                                    }

                                    const on = perm[key];
                                    if (!isEdit) {
                                        return (
                                            <td key={key} className="permMatrixActionCol">
                                                <span className={`permMatrixStatus ${on ? "on" : ""}`} aria-hidden="true">
                                                    {on ? <CheckIcon /> : <MinusIcon />}
                                                </span>
                                                <span className="permSrOnly">{on ? "부여됨" : "미부여"}</span>
                                            </td>
                                        );
                                    }

                                    const dirty = isCellDirty?.(menu.menuId, key) ?? false;
                                    return (
                                        <td key={key} className={`permMatrixActionCol ${dirty ? "isDirty" : ""}`}>
                                            <button
                                                type="button"
                                                role="checkbox"
                                                aria-checked={on}
                                                aria-label={`${menu.menuNm} ${label}${dirty ? " (변경됨)" : ""}`}
                                                className="permMatrixCheck"
                                                disabled={disabled}
                                                onClick={() => onChange?.([menu.menuId], [key], !on)}
                                            >
                                                <CheckMark state={on ? "checked" : "unchecked"} />
                                            </button>
                                        </td>
                                    );
                                })}

                                {isEdit && (
                                    <td className="permMatrixRowCol">
                                        <button
                                            type="button"
                                            className="permMatrixRowBtn"
                                            aria-label={`${menu.menuNm} ${rowState === "checked" ? "모두 해제" : "모두 선택"}`}
                                            disabled={disabled}
                                            onClick={() => onChange?.([menu.menuId], ALL_KEYS, rowState !== "checked")}
                                        >
                                            {rowState === "checked" ? "모두 해제" : "모두 선택"}
                                        </button>
                                    </td>
                                )}
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
