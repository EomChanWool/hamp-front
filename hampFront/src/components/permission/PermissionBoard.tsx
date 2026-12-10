import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
    MagnifyingGlassIcon,
    ExclamationTriangleIcon,
    CheckIcon,
    PlusIcon,
} from "@heroicons/react/16/solid";
import axios from "axios";
import type {
    AuthGroupResponse,
    AuthGroupDetailResponse,
    AuthGroupUpdateRequest,
} from "@/api/auth/Auth";
import { AuthGroupApi } from "@/api/auth/Auth";
import type { MenuResponse } from "@/api/Menu";
import { MenuApi } from "@/api/Menu";
import { usePermission, buildPermState, flattenMenus } from "@/hooks/usePermission";
import {
    TopMenuAccessGrid,
    filterTopMenus,
    useMenuAccordion,
} from "@/components/permission/TopMenuAccessGrid";
import "./PermissonBoard.css";

type PermissionBoardProps = {
    // 권한그룹 탭 줄 오른쪽 끝에 등록 버튼을 띄운다 (없으면 버튼 숨김)
    onRegister?: () => void;
    registerLabel?: string;
};

type ViewFilter = "granted" | "all";

// '사용자 권한관리' 페이지 판별 (이 페이지의 수정 권한을 잃으면 더 이상 권한 수정 불가)
const isAuthMgmtMenu = (m: MenuResponse) => m.menuNm.includes("권한관리") || m.menuNm.includes("사용자 권한");

export function PermissionBoard({ onRegister, registerLabel = "등록" }: PermissionBoardProps = {}) {
    const [authGroups, setAuthGroups] = useState<AuthGroupResponse[]>([]);
    const [activeAuthId, setActiveAuthId] = useState<string | null>(null);
    const [groupDetail, setGroupDetail] = useState<AuthGroupDetailResponse | null>(null);

    const [menus, setMenus] = useState<MenuResponse[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editedDesc, setEditedDesc] = useState("");

    const [query, setQuery] = useState("");
    const [viewFilter, setViewFilter] = useState<ViewFilter>("granted");
    const accordion = useMenuAccordion();

    // 대메뉴 단위 권한 훅
    const {
        permState,
        basePerm,
        initializePerms,
        getTopAccess,
        setTopAccess,
        isTopDirty,
        dirtyTopCount,
        isDirty,
        resetPerms,
        commitPerms,
        toPayload,
    } = usePermission(menus);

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
                const [authRes, menuRes] = await Promise.all([AuthGroupApi.getList(), MenuApi.getList()]);
                if (!isMounted) return;

                const groups = authRes.data ?? [];
                setAuthGroups(groups);
                if (groups.length > 0) {
                    setActiveAuthId((prev) => (prev && groups.some((g) => g.authId === prev) ? prev : groups[0].authId));
                } else {
                    setActiveAuthId(null);
                    setGroupDetail(null);
                }
                setMenus(menuRes.data ?? []);
            } catch (error) {
                console.error("데이터 초기화 실패:", error);
                if (isMounted) showToast("error", "메뉴/권한 그룹 정보를 불러오지 못했습니다.");
            } finally {
                if (isMounted) setIsLoading(false);
            }
        };

        fetchData();
        return () => {
            isMounted = false;
        };
    }, [showToast]);

    // 2. 선택된 권한 그룹의 상세 정보 → 권한 상태 동기화
    useEffect(() => {
        if (!activeAuthId || menus.length === 0) return;

        let isMounted = true;
        const fetchGroupDetail = async () => {
            setIsLoading(true);
            setIsEditing(false);
            // 조회가 끝나기 전에 이전 그룹 정보로 수정·저장·삭제되지 않도록 비운다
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
                    initializePerms(buildPermState(menus, detail.menuPermissions ?? []));
                }
            } catch (error) {
                console.error("권한 그룹 상세 조회 실패:", error);
                if (isMounted) showToast("error", "권한 정보를 불러오지 못했습니다.");
            } finally {
                if (isMounted) setIsLoading(false);
            }
        };

        fetchGroupDetail();
        return () => {
            isMounted = false;
        };
    }, [activeAuthId, menus, showToast, initializePerms]);

    const isDescDirty = editedDesc !== (groupDetail?.authDesc ?? "");
    const hasAnyChange = isDirty || isDescDirty;
    const isGroupReady = !isLoading && !!groupDetail && groupDetail.authId === activeAuthId;
    const activeRole = authGroups.find((g) => g.authId === activeAuthId);

    const handleTabChange = (authId: string) => {
        if (authId === activeAuthId) return;
        setActiveAuthId(authId);
        setQuery("");
        accordion.reset();
    };

    const handleStartEdit = () => {
        if (!isGroupReady) return;
        setEditedDesc(groupDetail?.authDesc ?? "");
        setQuery("");
        setIsEditing(true);
    };

    const handleCancelEdit = () => {
        if (hasAnyChange && !window.confirm("변경사항이 저장되지 않았습니다. 취소하시겠습니까?")) return;
        resetPerms();
        setEditedDesc(groupDetail?.authDesc ?? "");
        setQuery("");
        setIsEditing(false);
    };

    const handleQueryChange = (value: string) => {
        setQuery(value);
        accordion.resetClosed();
    };

    // 권한 그룹 삭제
    const handleDelete = async () => {
        if (!activeAuthId || !groupDetail || !isGroupReady || isDeleting) return;

        const confirmMsg = `"${groupDetail.authNm}" 권한 그룹을 삭제하시겠습니까?\n(이 권한 그룹을 사용 중인 회원이 없을 때만 삭제 가능합니다.)`;
        if (!window.confirm(confirmMsg)) return;

        setIsDeleting(true);
        try {
            await AuthGroupApi.delete(activeAuthId);
            showToast("success", "권한 그룹이 삭제되었습니다.");

            const updatedGroups = authGroups.filter((g) => g.authId !== activeAuthId);
            setAuthGroups(updatedGroups);
            if (updatedGroups.length > 0) {
                handleTabChange(updatedGroups[0].authId);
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

    // 권한 설정 저장
    const handleSave = async () => {
        if (!groupDetail || !isGroupReady || isSaving || !hasAnyChange) return;

        // '사용자 권한관리' 페이지 수정 권한이 사라지는 대메뉴가 있으면 경고
        const revokedTop = menus.find((top) =>
            flattenMenus([top]).some(
                (m) =>
                    isAuthMgmtMenu(m) && basePerm[m.menuId]?.update === true && permState[m.menuId]?.update === false
            )
        );
        if (
            revokedTop &&
            !window.confirm(
                `'${revokedTop.menuNm}' 메뉴 접근을 해제하려고 합니다.\n` +
                    "여기에는 '사용자 권한관리' 페이지가 포함되어 있어, 저장하면 이 그룹 사용자는 더 이상 권한을 수정할 수 없습니다.\n\n" +
                    "정말 변경하시겠습니까?"
            )
        ) {
            return;
        }

        setIsSaving(true);
        try {
            // 대메뉴 체크값이 하위 페이지까지 펼쳐진 전체 메뉴 권한 목록
            const menuPermissions = toPayload();
            const updatePayload: AuthGroupUpdateRequest = {
                authNm: groupDetail.authNm,
                authDesc: editedDesc,
                menuPermissions,
            };

            await AuthGroupApi.update(groupDetail.authId, updatePayload);
            showToast("success", "권한 설정이 저장되었습니다.");

            const menuNmById = new Map(flattenMenus(menus).map((m) => [m.menuId, m.menuNm]));
            setGroupDetail((prev) =>
                prev
                    ? {
                          ...prev,
                          authDesc: editedDesc,
                          menuPermissions: menuPermissions.map((p) => ({ ...p, menuNm: menuNmById.get(p.menuId) ?? "" })),
                      }
                    : prev
            );
            commitPerms();
            setQuery("");
            setIsEditing(false);
        } catch (error) {
            console.error("권한 수정 실패:", error);
            const msg = axios.isAxiosError(error) ? error.response?.data?.message : null;
            showToast("error", msg || "저장에 실패했습니다.");
        } finally {
            setIsSaving(false);
        }
    };

    /* ── 표시용 파생 값 ── */
    const checkedCount = menus.filter((m) => getTopAccess(m.menuId) === "checked").length;
    const mixedCount = menus.filter((m) => getTopAccess(m.menuId) === "mixed").length;

    const items = useMemo(() => {
        const list = filterTopMenus(menus, isEditing ? query : "");
        if (!isEditing && viewFilter === "granted") {
            return list.filter(({ menu }) => getTopAccess(menu.menuId) !== "unchecked");
        }
        return list;
    }, [menus, isEditing, query, viewFilter, getTopAccess]);

    const dirtyText = useMemo(() => {
        const parts: string[] = [];
        if (dirtyTopCount > 0) parts.push(`메뉴 ${dirtyTopCount}개`);
        if (isDescDirty) parts.push("설명");
        return parts.length === 0 ? "변경사항 없음" : `${parts.join(" · ")} 변경됨`;
    }, [dirtyTopCount, isDescDirty]);

    const emptyText =
        isEditing && query.trim() ? (
            `'${query.trim()}'와 일치하는 메뉴가 없습니다.`
        ) : !isEditing && viewFilter === "granted" ? (
            <>
                부여된 메뉴가 없습니다. <b>수정</b>을 눌러 접근 메뉴를 선택하세요.
            </>
        ) : (
            "메뉴가 없습니다."
        );

    const allTopIds = menus.map((m) => m.menuId);

    return (
        <section className="permissionBoard">
            {toast && (
                <div className={`permToast ${toast.type}`} role="status">
                    {toast.type === "error" && <ExclamationTriangleIcon />}
                    {toast.type === "success" && <CheckIcon />}
                    <span>{toast.message}</span>
                </div>
            )}

            {/* 권한그룹 탭 */}
            <div className="permissionTabsRow">
                <div className="permissionTabsBox" role="tablist" aria-label="권한 그룹">
                    {authGroups.map((role) => (
                        <button
                            key={role.authId}
                            type="button"
                            role="tab"
                            aria-selected={role.authId === activeAuthId}
                            className={`permissionTab ${role.authId === activeAuthId ? "active" : ""}`}
                            onClick={() => handleTabChange(role.authId)}
                            disabled={isEditing && role.authId !== activeAuthId}
                        >
                            <span>{role.authNm}</span>
                            <span className="permTabUserCount">{role.userCount ?? 0}명</span>
                            {role.authId === activeAuthId && hasAnyChange && <span className="permTabDirtyDot" aria-hidden />}
                        </button>
                    ))}
                    {authGroups.length === 0 && !isLoading && (
                        <p className="permissionTabsEmpty">등록된 권한 그룹이 없습니다.</p>
                    )}
                </div>

                {onRegister && (
                    <button type="button" className="permTabsRegister" onClick={onRegister} disabled={isEditing}>
                        <PlusIcon aria-hidden="true" />
                        <span>{registerLabel}</span>
                    </button>
                )}
            </div>

            {activeAuthId && (
                <>
                    {/* 그룹 헤더: 이름 + ID + 설명 / 액션 */}
                    <div className="permGroupHead">
                        <div className="permGroupHeadText">
                            <h3 className="permGroupHeadTitle">
                                {groupDetail?.authNm ?? activeRole?.authNm}
                                <span className="permGroupHeadId">{activeAuthId}</span>
                            </h3>
                            {isEditing ? (
                                <textarea
                                    className="permGroupDescInput"
                                    value={editedDesc}
                                    onChange={(e) => setEditedDesc(e.target.value)}
                                    placeholder="권한 그룹에 대한 설명을 입력하세요."
                                    rows={2}
                                    aria-label="권한 그룹 설명"
                                />
                            ) : (
                                <p className="permGroupHeadDesc">
                                    {groupDetail?.authDesc || activeRole?.authDesc || "권한 그룹 설명이 없습니다."}
                                </p>
                            )}
                        </div>
                        <div className="permGroupHeadActions">
                            {isEditing ? (
                                <>
                                    <button type="button" className="ghostButton" onClick={handleCancelEdit} disabled={isSaving}>
                                        취소
                                    </button>
                                    <button
                                        type="button"
                                        className="primaryButton"
                                        onClick={handleSave}
                                        disabled={!isGroupReady || isSaving || !hasAnyChange}
                                    >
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

                    {/* 툴바 */}
                    <div className="permToolbar">
                        <span className="permSummaryBadge">
                            접근 가능 메뉴 <b>{checkedCount}</b> / {menus.length}
                            {mixedCount > 0 && <span className="dim">· 일부 {mixedCount}</span>}
                        </span>
                        {isEditing && <span className={`permDirtyBadge ${hasAnyChange ? "active" : ""}`}>{dirtyText}</span>}
                        <span className="permToolbarSpacer" />

                        {isEditing ? (
                            <>
                                <div className="permSearchBox">
                                    <MagnifyingGlassIcon />
                                    <input
                                        value={query}
                                        onChange={(e) => handleQueryChange(e.target.value)}
                                        placeholder="메뉴·페이지 검색"
                                        aria-label="메뉴·페이지 검색"
                                    />
                                </div>
                                <button type="button" className="ghostButton permSmallBtn" onClick={() => accordion.toggleAll(items)}>
                                    {accordion.isAllOpen(items) ? "모두 접기" : "모두 펼치기"}
                                </button>
                                <button
                                    type="button"
                                    className="ghostButton permSmallBtn"
                                    onClick={() => setTopAccess(allTopIds, true)}
                                    disabled={isSaving}
                                >
                                    전체 선택
                                </button>
                                <button
                                    type="button"
                                    className="ghostButton permSmallBtn"
                                    onClick={() => setTopAccess(allTopIds, false)}
                                    disabled={isSaving}
                                >
                                    전체 해제
                                </button>
                            </>
                        ) : (
                            <>
                                <button type="button" className="ghostButton permSmallBtn" onClick={() => accordion.toggleAll(items)}>
                                    {accordion.isAllOpen(items) ? "모두 접기" : "모두 펼치기"}
                                </button>
                                <div className="permSegmented" role="group" aria-label="보기">
                                    <button
                                        type="button"
                                        className={viewFilter === "granted" ? "on" : ""}
                                        aria-pressed={viewFilter === "granted"}
                                        onClick={() => setViewFilter("granted")}
                                    >
                                        부여된 메뉴
                                    </button>
                                    <button
                                        type="button"
                                        className={viewFilter === "all" ? "on" : ""}
                                        aria-pressed={viewFilter === "all"}
                                        onClick={() => setViewFilter("all")}
                                    >
                                        전체 메뉴
                                    </button>
                                </div>
                            </>
                        )}
                    </div>

                    {/* 대메뉴 아코디언 그리드 */}
                    {isLoading && !groupDetail ? (
                        <div className="permMenuGrid">
                            {Array.from({ length: 6 }).map((_, i) => (
                                <div key={i} className="permSkeletonRow" />
                            ))}
                        </div>
                    ) : (
                        <TopMenuAccessGrid
                            mode={isEditing ? "edit" : "view"}
                            items={items}
                            getState={getTopAccess}
                            isOpen={accordion.isOpen}
                            onToggleOpen={accordion.toggle}
                            onPick={(topId) => setTopAccess([topId], getTopAccess(topId) !== "checked")}
                            isChanged={isTopDirty}
                            query={isEditing ? query : ""}
                            disabled={isSaving}
                            idPrefix="perm-list"
                            emptyText={emptyText}
                        />
                    )}
                </>
            )}
        </section>
    );
}
