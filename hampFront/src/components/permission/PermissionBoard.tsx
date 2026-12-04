import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
    ChevronRightIcon,
    MagnifyingGlassIcon,
    XMarkIcon,
    ExclamationTriangleIcon,
    CheckIcon,
    PlusIcon,
} from "@heroicons/react/16/solid";
import { PenLineIcon } from "@/components/icons/CustomIcons";
import axios from "axios";
import type {
    AuthGroupResponse,
    AuthGroupDetailResponse,
    AuthGroupUpdateRequest,
} from "@/api/auth/Auth";
import { AuthGroupApi } from "@/api/auth/Auth";
import type { MenuPermissionRequest, MenuResponse } from "@/api/Menu";
import { MenuApi } from "@/api/Menu";
import { usePermission, PERMISSIONS } from "@/hooks/usePermission";
import type { CheckState, PermRecord } from "@/hooks/usePermission";
import "./PermissonBoard.css";

/* ================================
    권한 토글 스위치 (checked / unchecked / mixed)
================================ */
function PermToggle({
    state,
    disabled,
    onToggle,
    label,
    className = "",
}: {
    state: CheckState;
    disabled?: boolean;
    onToggle: () => void;
    label: string;
    className?: string;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={state === "checked"}
            aria-label={label}
            disabled={disabled}
            className={`permToggle ${state} ${className}`.trim()}
            onClick={(e) => {
                e.stopPropagation();
                onToggle();
            }}
        >
            <span className="permToggleKnob" />
        </button>
    );
}

/* ================================
    [일괄 선택 버튼]
    토글 대신 "dot + 글자" 형태의 가벼운 버튼으로 행/열 전체 선택을 처리함
    - 행: 메뉴명 앞 dot 자체가 버튼 (children 없음)
    - 열: 헤더의 "● 조회" 같은 글자 버튼 (children = 라벨)
================================ */
function PermBulkButton({
    state,
    disabled,
    onClick,
    label,
    className = "",
    children,
}: {
    state: CheckState;
    disabled?: boolean;
    onClick: () => void;
    label: string;
    className?: string;
    children?: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-pressed={state === "checked" ? true : state === "mixed" ? "mixed" : false}
            aria-label={label}
            title={label}
            disabled={disabled}
            className={`permBulkBtn ${className} ${state}`.trim()}
            onClick={(e) => {
                e.stopPropagation(); // 행 라벨의 펼침/접힘 클릭과 분리
                onClick();
            }}
        >
            <span className="permBulkMark" />
            {children}
        </button>
    );
}

/* ================================
    [일괄 선택용 유틸]
    - PermKey : 조회/등록/수정/삭제/승인 중 하나의 키
    - collectLeaves : 트리에서 "최하위(자식 없는) 메뉴"만 평탄화해서 모음
      (권한 값은 최하위 메뉴가 실제로 가지고 있으므로 일괄 처리는 이 단위로 함)
================================ */
type PermKey = (typeof PERMISSIONS)[number]["key"];

const collectLeaves = (list: MenuResponse[]): MenuResponse[] =>
    list.flatMap((menu) =>
        menu.children && menu.children.length > 0 ? collectLeaves(menu.children) : [menu]
    );

type PermissionBoardProps = {
    // 권한그룹 탭 줄 오른쪽 끝에 등록 버튼을 띄운다 (없으면 버튼 숨김)
    onRegister?: () => void;
    registerLabel?: string;
};

export function PermissionBoard({ onRegister, registerLabel = "등록" }: PermissionBoardProps = {}) {
    const [authGroups, setAuthGroups] = useState<AuthGroupResponse[]>([]);
    const [activeAuthId, setActiveAuthId] = useState<string | null>(null);
    const [groupDetail, setGroupDetail] = useState<AuthGroupDetailResponse | null>(null);

    const [menus, setMenus] = useState<MenuResponse[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isEditing, setIsEditing] = useState(false);

    // 수정 모드에서 편집 중인 권한그룹 설명
    const [editedDesc, setEditedDesc] = useState("");

    // 우측 상세 패널에 표시 중인 대메뉴 및 서브메뉴 펼침 상태
    const [activeTopMenuId, setActiveTopMenuId] = useState<number | null>(null);
    const [collapsedSub, setCollapsedSub] = useState<Record<number, boolean>>({});

    // usePermission 훅 연동
    const {
        permState,
        initializePerms,
        getCheckState,
        handleToggle,
        dirtyMenuCount,
        isDirty,
        resetPerms,
        commitPerms,
    } = usePermission(menus);

    const [query, setQuery] = useState("");
    const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showToast = useCallback((type: "success" | "error", message: string) => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast({ type, message });
        toastTimer.current = setTimeout(() => setToast(null), 2600);
    }, []);

    // 1. 초기 데이터(권한 그룹 목록, 전체 메뉴) 로드
    useEffect(() => {
        let isMounted = true;
        const fetchData = async () => {
            setIsLoading(true);
            try {
                const [authRes, menuRes] = await Promise.all([
                    AuthGroupApi.getList(),
                    MenuApi.getList(),
                ]);

                if (!isMounted) return;

                const groups = authRes.data ?? [];
                if (groups.length > 0) {
                    setAuthGroups(groups);
                    setActiveAuthId((prev) => (prev && groups.some((g) => g.authId === prev) ? prev : groups[0].authId));
                } else {
                    setAuthGroups([]);
                    setActiveAuthId(null);
                    setGroupDetail(null);
                }

                const menuData = menuRes.data ?? [];
                if (menuData.length > 0) {
                    setMenus(menuData);
                    setActiveTopMenuId(menuData[0].menuId);
                }
            } catch (error) {
                console.error("데이터 초기화 실패:", error);
                if (isMounted) {
                    showToast("error", "메뉴/권한 그룹 정보를 불러오지 못했습니다.");
                }
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        fetchData();
        return () => {
            isMounted = false;
        };
    }, [showToast]);

    // 2. 선택된 권한 그룹의 상세 정보 및 매트릭스 권한 상태 동기화
    useEffect(() => {
        if (!activeAuthId || menus.length === 0) return;

        let isMounted = true;
        const fetchGroupDetail = async () => {
            setIsLoading(true);
            setIsEditing(false);
            // 조회가 끝나거나 실패하기 전에 이전 그룹 정보로 수정·저장·삭제되지 않도록 비운다
            setGroupDetail(null);
            setEditedDesc("");
            initializePerms();
            try {
                const response = await AuthGroupApi.getDetail(activeAuthId);
                if (!isMounted) return;

                const detail = response.data;
                if (detail) {
                    setGroupDetail(detail);
                    setEditedDesc(detail.authDesc ?? "");

                    const initialPerms: Record<number, PermRecord> = {};
                    const flattenMenus = (menuList: MenuResponse[]): MenuResponse[] =>
                        menuList.reduce<MenuResponse[]>((acc, menu) => {
                            acc.push(menu);
                            if (menu.children && menu.children.length > 0) {
                                acc.push(...flattenMenus(menu.children));
                            }
                            return acc;
                        }, []);

                    const allMenus = flattenMenus(menus);

                    allMenus.forEach((menu) => {
                        const found = detail.menuPermissions?.find((p) => p.menuId === menu.menuId);
                        initialPerms[menu.menuId] = {
                            read: found?.read ?? false,
                            create: found?.create ?? false,
                            update: found?.update ?? false,
                            delete: found?.delete ?? false,
                            approve: found?.approve ?? false,
                        };
                    });

                    // 훅의 초기화 함수 호출
                    initializePerms(initialPerms);
                }
            } catch (error) {
                console.error("권한 그룹 상세 조회 실패:", error);
                if (isMounted) {
                    showToast("error", "권한 정보를 불러오지 못했습니다.");
                }
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        fetchGroupDetail();
        return () => {
            isMounted = false;
        };
    }, [activeAuthId, menus, showToast, initializePerms]);

    // 설명이 수정 모드에서 실제로 바뀌었는지 여부
    const isDescDirty = editedDesc !== (groupDetail?.authDesc ?? "");
    const hasAnyChange = isDirty || isDescDirty;
    const isGroupReady = !isLoading && !!groupDetail && groupDetail.authId === activeAuthId;

    const handleStartEdit = () => {
        if (!isGroupReady) return;
        setEditedDesc(groupDetail?.authDesc ?? "");
        setIsEditing(true);
    };

    const handleCancelEdit = () => {
        if (hasAnyChange && !window.confirm("변경사항이 저장되지 않았습니다. 취소하시겠습니까?")) return;
        resetPerms();
        setEditedDesc(groupDetail?.authDesc ?? "");
        setIsEditing(false);
    };

    // 권한 그룹 삭제 핸들러
    const handleDelete = async () => {
        if (!activeAuthId || !groupDetail || !isGroupReady || isDeleting) return;

        const confirmMsg = `"${groupDetail.authNm}" 권한 그룹을 삭제하시겠습니까?\n(이 권한 그룹을 사용 중인 회원이 없을 때만 삭제 가능합니다.)`;
        if (!window.confirm(confirmMsg)) return;

        setIsDeleting(true);
        try {
            await AuthGroupApi.delete(activeAuthId);
            showToast("success", "권한 그룹이 삭제되었습니다.");

            // 삭제된 그룹을 제외하고 목록 재설정 및 첫 번째 그룹 활성화
            const updatedGroups = authGroups.filter((g) => g.authId !== activeAuthId);
            setAuthGroups(updatedGroups);

            if (updatedGroups.length > 0) {
                setActiveAuthId(updatedGroups[0].authId);
            } else {
                setActiveAuthId(null);
                setGroupDetail(null);
            }
        } catch (error) {
            console.error("권한 그룹 삭제 실패:", error);
            const msg = axios.isAxiosError(error) ? error.response?.data?.message : null;
            showToast("error", msg || "삭제에 실패했습니다. (사용 중인 회원이 있는지 확인해주세요)");
        } finally {
            setIsDeleting(false);
        }
    };

    const toggleSubCollapse = (menuId: number) => {
        setCollapsedSub((prev) => {
            const currentVal = prev[menuId] ?? true;
            return { ...prev, [menuId]: !currentVal };
        });
    };

    const handleTopMenuSelect = (menuId: number) => {
        if (menuId === activeTopMenuId) return;
        setActiveTopMenuId(menuId);
    };

    // 권한 설정 저장 핸들러
    const handleSave = async () => {
        if (!groupDetail || !isGroupReady || isSaving || !hasAnyChange) return;

        const flattenMenus = (menuList: MenuResponse[]): MenuResponse[] =>
            menuList.reduce<MenuResponse[]>((acc, menu) => {
                acc.push(menu);
                if (menu.children && menu.children.length > 0) {
                    acc.push(...flattenMenus(menu.children));
                }
                return acc;
            }, []);

        const allMenus = flattenMenus(menus);
        const permManagementMenus = allMenus.filter(
            (m) => m.menuNm.includes("권한관리") || m.menuNm.includes("사용자 권한")
        );

        const isRevokingAuthMgmtUpdate = permManagementMenus.some((menu) => {
            const currentPerm = permState[menu.menuId];
            const initialPerm = groupDetail.menuPermissions?.find(
                (p) => p.menuId === menu.menuId
            );
            return initialPerm?.update === true && currentPerm?.update === false;
        });

        if (isRevokingAuthMgmtUpdate) {
            const confirmRevoke = window.confirm(
                "사용자 권한관리 메뉴의 수정 권한을 해제하려고 합니다.\n" +
                "저장할 경우 더 이상 이 페이지에서 권한을 수정할 수 없게 됩니다.\n\n정말 변경하시겠습니까?"
            );
            if (!confirmRevoke) return;
        }

        setIsSaving(true);
        try {
            const menuPermissions: MenuPermissionRequest[] = Object.entries(permState).map(([menuIdStr, perms]) => ({
                menuId: Number(menuIdStr),
                read: perms.read ?? false,
                create: perms.create ?? false,
                update: perms.update ?? false,
                delete: perms.delete ?? false,
                approve: perms.approve ?? false,
            }));

            const updatePayload: AuthGroupUpdateRequest = {
                authNm: groupDetail.authNm,
                authDesc: editedDesc,
                menuPermissions,
            };

            await AuthGroupApi.update(groupDetail.authId, updatePayload);
            showToast("success", "권한 설정이 저장되었습니다.");

            const menuNmById = new Map(allMenus.map((m) => [m.menuId, m.menuNm]));
            const savedMenuPermissions = menuPermissions.map((p) => ({
                ...p,
                menuNm: menuNmById.get(p.menuId) ?? "",
            }));

            setGroupDetail((prev) =>
                prev ? { ...prev, authDesc: editedDesc, menuPermissions: savedMenuPermissions } : prev
            );
            commitPerms();
            setIsEditing(false);
        } catch (error) {
            console.error("권한 수정 실패:", error);
            const msg = axios.isAxiosError(error) ? error.response?.data?.message : null;
            showToast("error", msg || "저장에 실패했습니다.");
        } finally {
            setIsSaving(false);
        }
    };

    /* ── 검색 필터 트리 가공 ── */
    const normalizedQuery = query.trim().toLowerCase();
    const isSearching = normalizedQuery.length > 0;

    const filterTree = useCallback(
        (list: MenuResponse[]): MenuResponse[] =>
            list.reduce<MenuResponse[]>((acc, menu) => {
                const selfMatch = menu.menuNm.toLowerCase().includes(normalizedQuery);
                const filteredChildren = menu.children ? filterTree(menu.children) : [];
                if (selfMatch || filteredChildren.length > 0) {
                    acc.push({ ...menu, children: filteredChildren.length > 0 ? filteredChildren : menu.children });
                }
                return acc;
            }, []),
        [normalizedQuery]
    );

    const visibleTopMenus = useMemo(
        () => (isSearching ? filterTree(menus) : menus),
        [isSearching, filterTree, menus]
    );

    useEffect(() => {
        if (visibleTopMenus.length === 0) return;
        if (!visibleTopMenus.some((m) => m.menuId === activeTopMenuId)) {
            setActiveTopMenuId(visibleTopMenus[0].menuId);
        }
    }, [visibleTopMenus, activeTopMenuId]);

    const activeTopMenu = visibleTopMenus.find((m) => m.menuId === activeTopMenuId) ?? null;
    const activeRole = authGroups.find((g) => g.authId === activeAuthId);

    // 헤더의 "권한 n개 · 설명 변경됨" 요약 뱃지 텍스트 (수정 모드)
    const changeSummaryText = useMemo(() => {
        const parts: string[] = [];
        if (dirtyMenuCount > 0) parts.push(`권한 ${dirtyMenuCount}개`);
        if (isDescDirty) parts.push("설명");

        if (parts.length === 0) return "변경사항 없음";

        // 항목들을 합치고 맨 뒤에 "변경됨"을 붙입니다.
        return `${parts.join(" · ")} 변경됨`;
    }, [dirtyMenuCount, isDescDirty]);

    // 읽기 모드에서 현재 선택된 대메뉴 기준 "몇 개 선택됨" 요약 (하위 메뉴 전체 × 5개 권한 슬롯 중 켜진 개수)
    const activeMenuSelectionSummary = useMemo(() => {
        if (!activeTopMenu?.children || activeTopMenu.children.length === 0) {
            return { selected: 0, total: 0 };
        }

        const flattenDescendants = (menuList: MenuResponse[]): MenuResponse[] =>
            menuList.reduce<MenuResponse[]>((acc, menu) => {
                acc.push(menu);
                if (menu.children && menu.children.length > 0) {
                    acc.push(...flattenDescendants(menu.children));
                }
                return acc;
            }, []);

        const descendants = flattenDescendants(activeTopMenu.children);
        let selected = 0;
        descendants.forEach((menu) => {
            const perm = permState[menu.menuId];
            if (!perm) return;
            PERMISSIONS.forEach((p) => {
                if (perm[p.key]) selected += 1;
            });
        });

        return { selected, total: descendants.length * PERMISSIONS.length };
    }, [activeTopMenu, permState]);

    const selectionSummaryText =
        activeMenuSelectionSummary.total > 0
            ? `권한 ${activeMenuSelectionSummary.selected}/${activeMenuSelectionSummary.total}개 부여됨`
            : "하위 메뉴 없음";

    /* ================================
        [일괄 선택 로직]
        - 행(row) 전체 선택 : 해당 행(하위 메뉴 포함)의 5개 권한을 모두 켜기/끄기
        - 열(column) 전체 선택 : 현재 대메뉴 아래 모든 최하위 메뉴의 해당 권한을 모두 켜기/끄기
        둘 다 "대상 최하위 메뉴 목록(leaves) × 대상 권한 키(keys)" 조합으로 처리하는
        같은 로직을 공유함
    ================================ */

    // leaves × keys 중 켜진 개수를 세어 checked / mixed / unchecked 판정
    const getBulkState = useCallback(
        (leaves: MenuResponse[], keys: readonly PermKey[]): CheckState => {
            const total = leaves.length * keys.length;
            if (total === 0) return "unchecked";

            let on = 0;
            leaves.forEach((leaf) => {
                keys.forEach((key) => {
                    if (permState[leaf.menuId]?.[key]) on += 1;
                });
            });

            if (on === 0) return "unchecked";
            return on === total ? "checked" : "mixed";
        },
        [permState]
    );

    // 현재 상태와 목표값이 다른 칸만 handleToggle로 뒤집어서 목표값으로 맞춤
    // (이미 목표값인 칸은 건드리지 않으므로 dirty 계산이 어긋나지 않음)
    const applyBulk = useCallback(
        (leaves: MenuResponse[], keys: readonly PermKey[], target: boolean) => {
            leaves.forEach((leaf) => {
                keys.forEach((key) => {
                    const current = !!permState[leaf.menuId]?.[key];
                    if (current !== target) handleToggle(leaf.menuId, key);
                });
            });
        },
        [permState, handleToggle]
    );

    // 모든 권한 키 목록 (행 전체 선택용)
    const allPermKeys = useMemo(() => PERMISSIONS.map((p) => p.key as PermKey), []);

    // 현재 화면에 보이는 대메뉴 아래 최하위 메뉴들 (열 전체 선택 대상)
    const activeLeaves = useMemo(
        () => (activeTopMenu?.children ? collectLeaves(activeTopMenu.children) : []),
        [activeTopMenu]
    );

    /* ── 하위 트리 렌더링 ── */
    const renderSubTree = (menuList: MenuResponse[], depth = 1) => (
        <div className="permSubChildren" style={{ ["--depth" as string]: depth }}>
            {menuList.map((menu) => {
                const hasChildren = menu.children && menu.children.length > 0;
                const isCollapsed = isSearching ? false : collapsedSub[menu.menuId] ?? true;

                // 이 행이 담당하는 최하위 메뉴들 (자식이 없으면 자기 자신)
                const rowLeaves = hasChildren ? collectLeaves(menu.children!) : [menu];
                // 행 전체 토글 상태 (5개 권한 전부 기준)
                const rowState = getBulkState(rowLeaves, allPermKeys);

                return (
                    <div key={menu.menuId} className="permSubNode">
                        <div className="permSubRow">
                            <span
                                className={`permSubLabel ${hasChildren ? "clickable" : ""}`}
                                onClick={() => hasChildren && toggleSubCollapse(menu.menuId)}
                            >
                                {/* [행 전체 선택] 메뉴명 앞 dot을 누르면 이 행의 조회~승인을 한 번에 켜기/끄기 */}
                                <PermBulkButton
                                    className="permRowDot"
                                    state={rowState}
                                    disabled={!isEditing}
                                    onClick={() => applyBulk(rowLeaves, allPermKeys, rowState !== "checked")}
                                    label={`${menu.menuNm} 전체 권한`}
                                />
                                {/* 하위 메뉴가 있는 행만 펼침 화살표 표시 */}
                                {hasChildren && (
                                    <ChevronRightIcon className={`permSubToggleIcon ${!isCollapsed ? "open" : ""}`} />
                                )}
                                {menu.menuNm}
                            </span>

                            <div className="permCheckGroup">
                                {PERMISSIONS.map((p) => (
                                    <div key={p.key} className="permCheckCell">
                                        <PermToggle
                                            state={
                                                hasChildren
                                                    ? getCheckState(menu, p.key)
                                                    : permState[menu.menuId]?.[p.key]
                                                    ? "checked"
                                                    : "unchecked"
                                            }
                                            disabled={!isEditing}
                                            onToggle={() => handleToggle(menu.menuId, p.key)}
                                            label={`${menu.menuNm} ${p.label} 권한`}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>

                        {hasChildren && !isCollapsed && renderSubTree(menu.children!, depth + 1)}
                    </div>
                );
            })}
        </div>
    );

    return (
        <section className="permissionBoard">
            {toast && (
                <div className={`permToast ${toast.type}`} role="status">
                    {toast.type === "error" && <ExclamationTriangleIcon />}
                    {toast.type === "success" && <CheckIcon />}
                    <span>{toast.message}</span>
                </div>
            )}

            {/* 역할 탭: 상단 가로 배치 (설명은 아래 별도 영역으로 분리) */}
            <div className="permissionTabsRow">
                <div className="permissionTabsBox" role="tablist" aria-label="권한 그룹">
                    {authGroups.map((role) => (
                        <button
                            key={role.authId}
                            type="button"
                            role="tab"
                            aria-selected={role.authId === activeAuthId}
                            className={`permissionTab ${role.authId === activeAuthId ? "active" : ""}`}
                            onClick={() => setActiveAuthId(role.authId)}
                            disabled={isEditing && role.authId !== activeAuthId}
                        >
                            <span>{role.authNm}</span>
                            <span className="permTabUserCount">({role.userCount ?? 0}명)</span>
                            {role.authId === activeAuthId && hasAnyChange && <span className="permTabDirtyDot" aria-hidden />}
                        </button>
                    ))}
                    {authGroups.length === 0 && !isLoading && (
                        <p className="permissionTabsEmpty">등록된 권한 그룹이 없습니다.</p>
                    )}
                </div>

                {/* 권한그룹 등록: 탭 줄 오른쪽 끝 (수정 중에는 비활성) */}
                {onRegister && (
                    <button
                        type="button"
                        className="permTabsRegister"
                        onClick={onRegister}
                        disabled={isEditing}
                    >
                        <PlusIcon aria-hidden="true" />
                        <span>{registerLabel}</span>
                    </button>
                )}
            </div>

            {/* 권한그룹 설명: 평소엔 안내 텍스트, 수정 모드에서는 textarea로 인라인 편집 */}
            <div className="permissionDescRow">
                {isEditing ? (
                    <textarea
                        className="permissionDescInput"
                        value={editedDesc}
                        onChange={(e) => setEditedDesc(e.target.value)}
                        placeholder="권한 그룹에 대한 설명을 입력하세요."
                        rows={2}
                        aria-label="권한 그룹 설명"
                    />
                ) : (
                    <p className="permissionDesc">
                        {groupDetail?.authDesc || activeRole?.authDesc || "권한 그룹 설명이 없습니다."}
                    </p>
                )}
            </div>

            {/* 대메뉴(좌측 세로 탭) + 서브메뉴(우측 상세) */}
            <div className="permMatrixPanel">
                <div className="permMatrixBody">
                    {/* 좌측: 검색창 + 대메뉴 세로 탭 */}
                    <nav className="permMenuNav" aria-label="대메뉴">
                        <div className="permNavSearchBox">
                            <MagnifyingGlassIcon className="permSearchIcon" />
                            <input
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="메뉴 검색"
                                aria-label="메뉴 검색"
                            />
                            {query && (
                                <button type="button" className="permSearchClear" onClick={() => setQuery("")} aria-label="검색어 지우기">
                                    <XMarkIcon />
                                </button>
                            )}
                        </div>

                        <div className="permNavList">
                            {isLoading && menus.length === 0 ? (
                                <div className="permNavSkeleton">
                                    {Array.from({ length: 6 }).map((_, i) => (
                                        <div key={i} className="permNavSkeletonRow" />
                                    ))}
                                </div>
                            ) : visibleTopMenus.length === 0 ? (
                                <p className="permNavEmpty">{isSearching ? "일치하는 메뉴 없음" : "메뉴 없음"}</p>
                            ) : (
                                visibleTopMenus.map((topMenu) => {
                                    const isActive = topMenu.menuId === activeTopMenuId;
                                    return (
                                        <button
                                            key={topMenu.menuId}
                                            type="button"
                                            className={`permMenuNavItem ${isActive ? "active" : ""}`}
                                            onClick={() => handleTopMenuSelect(topMenu.menuId)}
                                        >
                                            <span className="permMenuNavLabel">{topMenu.menuNm}</span>
                                            {topMenu.children && topMenu.children.length > 0 && (
                                                <span className="permMenuNavCount">{topMenu.children.length}</span>
                                            )}
                                            <ChevronRightIcon className="permMenuNavArrow" />
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </nav>

                    {/* 우측: 선택된 대메뉴의 서브메뉴 매트릭스 */}
                    <div className="permMenuDetail">
                        {!activeTopMenu ? (
                            <div className="permDetailEmpty">
                                {isSearching && visibleTopMenus.length === 0
                                    ? "검색어와 일치하는 메뉴가 없습니다."
                                    : "좌측에서 메뉴를 선택하세요."}
                            </div>
                        ) : (
                            <>
                                {/* 1단: 제목 + 변경사항/선택 요약 뱃지 + 액션 버튼 (가로 스크롤 대상 아님) */}
                                <div className="permDetailHeader">
                                    <div className="permDetailHeaderLeft">
                                        <span className="permDetailTitle">{activeTopMenu.menuNm}</span>
                                        {isEditing ? (
                                            <span className={`permDirtyBadge ${hasAnyChange ? "active" : ""}`}>
                                                <PenLineIcon />
                                                {changeSummaryText}
                                            </span>
                                        ) : (
                                            <span className="permDirtyBadge">{selectionSummaryText}</span>
                                        )}
                                    </div>
                                    <div className="permBoardActions">
                                        {isEditing ? (
                                            <>
                                                <button type="button" className="ghostButton" onClick={handleCancelEdit} disabled={isSaving}>
                                                    취소
                                                </button>
                                                <button type="button" className="primaryButton" onClick={handleSave} disabled={!isGroupReady || isSaving || !hasAnyChange}>
                                                    {isSaving ? "저장 중..." : "저장"}
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <button type="button" className="primaryButton" onClick={handleStartEdit} disabled={!isGroupReady}>
                                                    수정
                                                </button>
                                                <button
                                                    type="button"
                                                    className="dangerButton"
                                                    onClick={handleDelete}
                                                    disabled={!isGroupReady || isDeleting}
                                                >
                                                    {isDeleting ? "삭제 중..." : "삭제"}
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {/*
                                    2단(컬럼 라벨) + 하위 메뉴 목록을 하나의 스크롤 컨테이너(permMatrixScroll)로
                                    묶음. 헤더는 CSS에서 position:sticky로 위쪽에 붙어 있어 세로 스크롤 시에도
                                    계속 보이고, 가로 스크롤은 헤더와 목록이 항상 같이 움직임
                                */}
                                <div className="permMatrixScroll">
                                    <div className="permMatrixHeader">
                                        <span className="permMatrixHeaderLabel">메뉴명</span>
                                        <div className="permCheckGroup">
                                            {PERMISSIONS.map((p) => {
                                                // [열 전체 선택] 현재 대메뉴 아래 모든 최하위 메뉴의 해당 권한 상태
                                                const colState = getBulkState(activeLeaves, [p.key as PermKey]);
                                                return (
                                                    <div key={p.key} className="permCheckCell permCheckCellHeader">
                                                        {/* [열 전체 선택] 글자를 누르면 현재 대메뉴 전체의 해당 권한을 한 번에 켜기/끄기 */}
                                                        <PermBulkButton
                                                            className="permColHead"
                                                            state={colState}
                                                            disabled={!isEditing || activeLeaves.length === 0}
                                                            onClick={() => applyBulk(activeLeaves, [p.key as PermKey], colState !== "checked")}
                                                            label={`${activeTopMenu.menuNm} 전체 ${p.label} 권한`}
                                                        >
                                                            {p.label}
                                                        </PermBulkButton>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="permGroupListScroll">
                                        {activeTopMenu.children && activeTopMenu.children.length > 0 ? (
                                            renderSubTree(activeTopMenu.children, 1)
                                        ) : (
                                            <div className="permEmptyState">하위 메뉴가 없습니다.</div>
                                        )}
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
}
