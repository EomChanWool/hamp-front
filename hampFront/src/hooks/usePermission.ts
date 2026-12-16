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

/**
 * 대메뉴에서 실제로 쓰이는 권한 목록
 * - 대메뉴와 소속 화면의 allowedActions를 합쳐서 판단
 * - allowedActions가 전혀 없으면 숨기지 않고 3개 모두 사용
 */
export const getAvailableKeys = (topMenu: MenuResponse): MenuPermKey[] => {
    const actions = new Set(flattenMenuTree([topMenu]).flatMap((m) => m.allowedActions ?? []));
    if (actions.size === 0) return [...PERM_KEYS];

    const canWrite = actions.has("CREATE") || actions.has("UPDATE") || actions.has("DELETE");
    return PERM_KEYS.filter((key) => {
        if (key === "write") return canWrite;
        if (key === "approve") return actions.has("APPROVE");
        return true; // 조회는 메뉴 접근 자체를 뜻하므로 항상 사용
    });
};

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

    const availableById = useMemo(() => new Map(menus.map((m) => [m.menuId, getAvailableKeys(m)])), [menus]);

    const initializePerms = useCallback((next: MenuPermState = {}) => {
        setPermState(next);
        setBasePerm(next);
    }, []);

    const getPerm = useCallback((menuId: number): MenuPerm => permState[menuId] ?? EMPTY_PERM, [permState]);

    const isAvailable = useCallback(
        (menuId: number, key: MenuPermKey) => availableById.get(menuId)?.includes(key) ?? false,
        [availableById]
    );

    /** 여러 대메뉴의 여러 권한을 한 번에 변경 (사용하지 않는 권한 칸은 건너뜀) */
    const setPerms = useCallback(
        (menuIds: number[], keys: readonly MenuPermKey[], value: boolean) => {
            setPermState((prev) => {
                const next = { ...prev };
                menuIds.forEach((id) => {
                    next[id] = keys
                        .filter((key) => isAvailable(id, key))
                        .reduce((perm, key) => applyKey(perm, key, value), next[id] ?? EMPTY_PERM);
                });
                return next;
            });
        },
        [isAvailable]
    );

    /** 대상 칸들의 전체 선택 상태 */
    const getBulkState = useCallback(
        (menuIds: number[], keys: readonly MenuPermKey[]): BulkState => {
            const cells = menuIds.flatMap((id) =>
                keys.filter((key) => isAvailable(id, key)).map((key) => getPerm(id)[key])
            );
            const on = cells.filter(Boolean).length;
            if (on === 0) return "unchecked";
            return on === cells.length ? "checked" : "mixed";
        },
        [getPerm, isAvailable]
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
        isAvailable,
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
