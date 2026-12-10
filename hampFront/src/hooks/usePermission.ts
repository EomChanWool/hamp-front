// hooks/usePermission.ts
import { useCallback, useMemo, useState } from "react";
import type { MenuPermissionRequest, MenuResponse } from "@/api/Menu";

/* ================================
    메뉴 단위 권한 관리 훅 (권한 상수·타입·트리 유틸 포함)

    [핵심 아이디어]
    - 화면에서는 메뉴 체크 하나로 "접근 가능/불가"만 정한다.
      접근 가능 = 메뉴 + 하위 모든 페이지의 조회·등록·수정·삭제·승인 전부 true
    - API(MenuPermissionRequest[])는 메뉴ID별 권한을 받으므로,
      저장할 때 대메뉴 값을 "메뉴 자신 + 모든 하위 메뉴"에 그대로 펼쳐서 보낸다.
      → 백엔드/API 변경 없이 동작한다.
    - 5개 권한을 항상 같이 켜고 끄므로 서버 규칙(조회 없이 등록·수정·삭제·승인 불가)도 자동으로 지켜진다.

    [기존 데이터 호환]
    - 예전에 하위 메뉴별로 다르게 저장된 값은 그대로 유지되고, 화면에는 mixed(일부)로 표시된다.
    - 사용자가 해당 대메뉴를 건드리는 순간 하위 메뉴 전체가 같은 값으로 맞춰진다.
================================ */

/* ── 권한 상수 · 타입 ── */

export const PERMISSIONS = [
    { label: "조회", key: "read" },
    { label: "등록", key: "create" },
    { label: "수정", key: "update" },
    { label: "삭제", key: "delete" },
    { label: "승인", key: "approve" },
] as const;

export type PermKey = (typeof PERMISSIONS)[number]["key"];
export type PermRecord = Record<PermKey, boolean>;
export type PermState = Record<number, PermRecord>;
export type CheckState = "checked" | "unchecked" | "mixed";

export const PERM_KEYS: readonly PermKey[] = PERMISSIONS.map((p) => p.key);

const emptyPerm = (): PermRecord => ({
    read: false,
    create: false,
    update: false,
    delete: false,
    approve: false,
});

/* ── 트리 유틸 ── */

/** 트리 전체를 (자기 자신 포함) 평탄화 */
export const flattenMenus = (list: MenuResponse[]): MenuResponse[] =>
    list.flatMap((menu) => [menu, ...(menu.children?.length ? flattenMenus(menu.children) : [])]);

/** 대메뉴 자신 + 모든 하위 메뉴 ID */
export const collectSubtreeIds = (menu: MenuResponse): number[] => flattenMenus([menu]).map((m) => m.menuId);

/** 메뉴 트리 + 저장된 권한 목록 → 메뉴ID별 권한 상태 (저장값이 없으면 전부 false) */
export const buildPermState = (menus: MenuResponse[], saved: MenuPermissionRequest[] = []): PermState => {
    const savedById = new Map(saved.map((p) => [p.menuId, p]));
    const result: PermState = {};
    flattenMenus(menus).forEach((menu) => {
        const found = savedById.get(menu.menuId);
        const record = emptyPerm();
        PERM_KEYS.forEach((key) => {
            record[key] = found?.[key] ?? false;
        });
        result[menu.menuId] = record;
    });
    return result;
};

/* ── 훅 ── */

export function usePermission(menus: MenuResponse[]) {
    const [permState, setPermState] = useState<PermState>({});
    // 마지막으로 불러온/저장한 상태 (변경 여부 비교 기준)
    const [basePerm, setBasePerm] = useState<PermState>({});

    // 대메뉴ID → (자신 + 하위 전체) 메뉴ID 목록
    const subtreeIdsByTop = useMemo(
        () => new Map(menus.map((top) => [top.menuId, collectSubtreeIds(top)])),
        [menus]
    );

    /** 상태 초기화 (인자 없으면 비움) */
    const initializePerms = useCallback((next: PermState = {}) => {
        setPermState(next);
        setBasePerm(next);
    }, []);

    /** 여러 대메뉴 × 여러 권한 키의 켜짐 상태 (checked / mixed / unchecked) */
    const getBulkState = useCallback(
        (topIds: number[], keys: readonly PermKey[]): CheckState => {
            let total = 0;
            let on = 0;
            topIds.forEach((topId) => {
                (subtreeIdsByTop.get(topId) ?? []).forEach((id) => {
                    keys.forEach((key) => {
                        total += 1;
                        if (permState[id]?.[key]) on += 1;
                    });
                });
            });
            if (total === 0 || on === 0) return "unchecked";
            return on === total ? "checked" : "mixed";
        },
        [subtreeIdsByTop, permState]
    );

    /** 대메뉴 한 칸(권한 키 하나)의 상태 */
    const getTopState = useCallback(
        (topId: number, key: PermKey): CheckState => getBulkState([topId], [key]),
        [getBulkState]
    );

    /** 대메뉴들 × 권한 키들을 value로 맞춤 (하위 메뉴까지 전부) */
    const setTopPerms = useCallback(
        (topIds: number[], keys: readonly PermKey[], value: boolean) => {
            setPermState((prev) => {
                const next = { ...prev };
                topIds.forEach((topId) => {
                    (subtreeIdsByTop.get(topId) ?? []).forEach((id) => {
                        const record = { ...(next[id] ?? emptyPerm()) };
                        keys.forEach((key) => {
                            record[key] = value;
                        });
                        next[id] = record;
                    });
                });
                return next;
            });
        },
        [subtreeIdsByTop]
    );

    /** 대메뉴 접근 상태: checked(전부 부여) / mixed(일부만 부여, 예전 데이터) / unchecked */
    const getTopAccess = useCallback((topId: number): CheckState => getBulkState([topId], PERM_KEYS), [getBulkState]);

    /** 대메뉴 접근 켜기/끄기 (하위 페이지 5개 권한 전부) */
    const setTopAccess = useCallback(
        (topIds: number[], value: boolean) => setTopPerms(topIds, PERM_KEYS, value),
        [setTopPerms]
    );

    /** 대메뉴가 마지막 저장 상태와 달라졌는지 */
    const isTopDirty = useCallback(
        (topId: number) =>
            (subtreeIdsByTop.get(topId) ?? []).some((id) =>
                PERM_KEYS.some((key) => !!permState[id]?.[key] !== !!basePerm[id]?.[key])
            ),
        [subtreeIdsByTop, permState, basePerm]
    );

    const dirtyTopCount = useMemo(() => menus.filter((top) => isTopDirty(top.menuId)).length, [menus, isTopDirty]);

    const resetPerms = useCallback(() => setPermState(basePerm), [basePerm]);
    const commitPerms = useCallback(() => setBasePerm(permState), [permState]);

    /** API 전송용: 트리의 모든 메뉴ID를 빠짐없이 포함 */
    const toPayload = useCallback(
        (): MenuPermissionRequest[] =>
            flattenMenus(menus).map((menu) => {
                const perm = permState[menu.menuId] ?? emptyPerm();
                return {
                    menuId: menu.menuId,
                    read: !!perm.read,
                    create: !!perm.create,
                    update: !!perm.update,
                    delete: !!perm.delete,
                    approve: !!perm.approve,
                };
            }),
        [menus, permState]
    );

    return {
        permState,
        basePerm,
        initializePerms,
        getTopState,
        getBulkState,
        setTopPerms,
        getTopAccess,
        setTopAccess,
        isTopDirty,
        dirtyTopCount,
        isDirty: dirtyTopCount > 0,
        resetPerms,
        commitPerms,
        toPayload,
    };
}
