import { useCallback, useMemo, useState } from "react";
import type { MenuPermissionRequest, MenuPermissionResponse, MenuResponse } from "@/api/Menu";

/* ================================
    대메뉴 단위 권한 훅 (조회 / 등록·수정·삭제 / 승인)
    - 권한 값은 대메뉴(menus 최상위)만 가진다. 소메뉴는 화면 표시용.
    - 조회가 꺼지면 나머지도 꺼지고, 나머지를 켜면 조회도 같이 켜진다.
================================ */

export const MENU_PERM_ACTIONS = [
    { key: "read", label: "조회" },
    { key: "write", label: "등록·수정·삭제" },
    { key: "approve", label: "승인" },
] as const;

export type MenuPermKey = (typeof MENU_PERM_ACTIONS)[number]["key"];
export type MenuPerm = Record<MenuPermKey, boolean>;
export type MenuPermState = Record<number, MenuPerm>;
export type BulkState = "checked" | "unchecked" | "mixed";

const EMPTY_PERM: MenuPerm = { read: false, write: false, approve: false };
const PERM_KEYS = MENU_PERM_ACTIONS.map((a) => a.key);

/** 메뉴 트리 평탄화 (자기 자신 포함) */
export const flattenMenuTree = (list: MenuResponse[]): MenuResponse[] =>
    list.flatMap((menu) => [menu, ...flattenMenuTree(menu.children ?? [])]);

/** 서버 권한 목록 → 대메뉴별 권한 상태 */
export const buildMenuPermState = (
    menus: MenuResponse[],
    permissions: MenuPermissionResponse[] = []
): MenuPermState => {
    const byId = new Map(permissions.map((p) => [p.menuId, p]));
    return Object.fromEntries(
        menus.map((menu) => {
            const found = byId.get(menu.menuId);
            const read = found?.read ?? false;
            return [
                menu.menuId,
                { read, write: read && (found?.write ?? false), approve: read && (found?.approve ?? false) },
            ];
        })
    );
};

/** 조회 종속 규칙을 적용해 값 하나를 변경 */
const applyKey = (perm: MenuPerm, key: MenuPermKey, value: boolean): MenuPerm => {
    if (key === "read") return value ? { ...perm, read: true } : { ...EMPTY_PERM };
    return { ...perm, [key]: value, read: value || perm.read };
};

export function useMenuPermission(menus: MenuResponse[]) {
    const [permState, setPermState] = useState<MenuPermState>({});
    const [basePerm, setBasePerm] = useState<MenuPermState>({}); // 마지막 저장 상태

    const initializePerms = useCallback((next: MenuPermState = {}) => {
        setPermState(next);
        setBasePerm(next);
    }, []);

    const getPerm = useCallback((menuId: number): MenuPerm => permState[menuId] ?? EMPTY_PERM, [permState]);

    /** 여러 대메뉴의 여러 권한을 한 번에 변경 */
    const setPerms = useCallback((menuIds: number[], keys: readonly MenuPermKey[], value: boolean) => {
        setPermState((prev) => {
            const next = { ...prev };
            menuIds.forEach((id) => {
                next[id] = keys.reduce((perm, key) => applyKey(perm, key, value), next[id] ?? EMPTY_PERM);
            });
            return next;
        });
    }, []);

    /** 대상 칸들의 전체 선택 상태 */
    const getBulkState = useCallback(
        (menuIds: number[], keys: readonly MenuPermKey[]): BulkState => {
            const cells = menuIds.flatMap((id) => keys.map((key) => getPerm(id)[key]));
            const on = cells.filter(Boolean).length;
            if (on === 0) return "unchecked";
            return on === cells.length ? "checked" : "mixed";
        },
        [getPerm]
    );

    const isCellDirty = useCallback(
        (menuId: number, key: MenuPermKey) => getPerm(menuId)[key] !== (basePerm[menuId] ?? EMPTY_PERM)[key],
        [getPerm, basePerm]
    );

    const dirtyMenuCount = useMemo(
        () => menus.filter((m) => PERM_KEYS.some((key) => isCellDirty(m.menuId, key))).length,
        [menus, isCellDirty]
    );

    const resetPerms = useCallback(() => setPermState(basePerm), [basePerm]);
    const commitPerms = useCallback(() => setBasePerm(permState), [permState]);

    /** 저장/등록 요청용 목록 (대메뉴만 전송) */
    const toPayload = useCallback(
        (): MenuPermissionRequest[] => menus.map(({ menuId }) => ({ menuId, ...getPerm(menuId) })),
        [menus, getPerm]
    );

    return {
        permState,
        basePerm,
        initializePerms,
        getPerm,
        setPerms,
        getBulkState,
        isCellDirty,
        dirtyMenuCount,
        isDirty: dirtyMenuCount > 0,
        resetPerms,
        commitPerms,
        toPayload,
    };
}
