import { useEffect, useState, useMemo, useCallback, useRef, type SyntheticEvent } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import axios from "axios";
import { ExclamationTriangleIcon, CheckIcon, MagnifyingGlassIcon } from "@heroicons/react/16/solid";
import type { MenuResponse } from "@/api/Menu";
import { MenuApi } from "@/api/Menu";
import { AuthGroupApi } from "@/api/auth/Auth";
import type { AuthGroupCreateRequest } from "@/api/auth/Auth";
import { usePermission, buildPermState } from "@/hooks/usePermission";
import {
    TopMenuAccessGrid,
    filterTopMenus,
    useMenuAccordion,
} from "@/components/permission/TopMenuAccessGrid";
import "@/pages/layout/Layout.css";
import "@components/permission/PermissonBoard.css";

export function SystemUserPermissionsCreatePage() {
    const navigate = useNavigate();
    const location = useLocation();

    const [menus, setMenus] = useState<MenuResponse[]>([]);
    const [isLoadingMenus, setIsLoadingMenus] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [query, setQuery] = useState("");
    const accordion = useMenuAccordion();

    // 권한 그룹 기본 정보
    const [form, setForm] = useState({ authId: "", authNm: "", authDesc: "" });

    // 대메뉴 단위 권한 훅
    const { initializePerms, getTopAccess, setTopAccess, toPayload } = usePermission(menus);

    const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showToast = useCallback((type: "success" | "error", message: string) => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast({ type, message });
        toastTimer.current = setTimeout(() => setToast(null), 2600);
    }, []);

    // 1. 전체 메뉴 조회 → 모든 권한 false로 초기화
    useEffect(() => {
        let isMounted = true;
        const loadMenus = async () => {
            setIsLoadingMenus(true);
            try {
                const response = await MenuApi.getList();
                if (!isMounted) return;
                const menuData = response.data ?? [];
                setMenus(menuData);
                initializePerms(buildPermState(menuData));
            } catch (error) {
                console.error("메뉴 목록 조회 실패:", error);
                if (isMounted) showToast("error", "메뉴 정보를 불러오지 못했습니다.");
            } finally {
                if (isMounted) setIsLoadingMenus(false);
            }
        };

        loadMenus();
        return () => {
            isMounted = false;
        };
    }, [initializePerms, showToast]);

    const handleFormChange = (key: keyof typeof form, value: string) => {
        setForm((prev) => ({ ...prev, [key]: value }));
    };

    const handleQueryChange = (value: string) => {
        setQuery(value);
        accordion.resetClosed();
    };

    // 선택된 대메뉴
    const pickedMenus = menus.filter((m) => getTopAccess(m.menuId) === "checked");
    const allTopIds = menus.map((m) => m.menuId);

    const validateForm = (): boolean => {
        if (!form.authId.trim()) {
            alert("권한 그룹 ID를 입력해주세요.");
            return false;
        }
        if (!form.authNm.trim()) {
            alert("권한 그룹명을 입력해주세요.");
            return false;
        }
        if (pickedMenus.length === 0) {
            alert("접근 메뉴를 하나 이상 선택해주세요.");
            return false;
        }
        return true;
    };

    // 2. 권한 그룹 생성
    const handleSubmit = async (e: SyntheticEvent) => {
        e.preventDefault();
        if (!validateForm()) return;

        const payload: AuthGroupCreateRequest = {
            authId: form.authId.trim(),
            authNm: form.authNm.trim(),
            authDesc: form.authDesc.trim(),
            // 대메뉴 체크값이 하위 페이지까지 펼쳐진 전체 메뉴 권한 목록
            menuPermissions: toPayload(),
        };

        setIsSubmitting(true);
        try {
            await AuthGroupApi.create(payload);
            alert("권한 그룹이 성공적으로 생성되었습니다.");
            navigate({ pathname: "/system/auths", search: location.search });
        } catch (error) {
            console.error("권한 그룹 생성 실패:", error);
            const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
            alert(message || "권한 그룹 생성 중 오류가 발생했습니다.");
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCancel = () => {
        navigate({ pathname: "/system/auths", search: location.search });
    };

    const items = useMemo(() => filterTopMenus(menus, query), [menus, query]);

    const summaryRows: { label: string; value: string }[] = [
        { label: "그룹ID", value: form.authId.trim() },
        { label: "그룹명", value: form.authNm.trim() },
        { label: "설명", value: form.authDesc.trim() },
        { label: "접근 메뉴", value: pickedMenus.length > 0 ? `${pickedMenus.length} / ${menus.length}개` : "" },
    ];

    return (
        <section className="screenStack permScope">
            {toast && (
                <div className={`permToast ${toast.type}`} role="status">
                    {toast.type === "error" && <ExclamationTriangleIcon />}
                    {toast.type === "success" && <CheckIcon />}
                    <span>{toast.message}</span>
                </div>
            )}

            <form className="formPage" onSubmit={handleSubmit}>
                <div className="formPageHead">
                    <h1 className="formPageTitle">신규 권한 그룹 등록</h1>
                    <span className="formPageMeta">
                        <span className="required" aria-hidden="true">*</span> 표시는 필수 입력 항목입니다
                    </span>
                </div>

                <div className="formLayout">
                    <div className="formMain">
                        {/* 1. 기본정보 */}
                        <section className="formCard" aria-labelledby="auth-sec-basic">
                            <div className="formCardHead">
                                <div>
                                    <h2 className="formCardTitle" id="auth-sec-basic">기본정보</h2>
                                    <p className="formCardDesc">권한 그룹을 구분하는 ID와 이름, 설명을 입력합니다.</p>
                                </div>
                            </div>

                            <div className="formGrid">
                                <div className="formField col3">
                                    <label className="formLabel" htmlFor="auth-id">
                                        권한 그룹 ID <span className="required" aria-hidden="true">*</span>
                                    </label>
                                    <input
                                        id="auth-id"
                                        className="formInput"
                                        value={form.authId}
                                        disabled={isSubmitting}
                                        aria-required="true"
                                        autoComplete="off"
                                        onChange={(e) => handleFormChange("authId", e.target.value)}
                                        placeholder="예: ADMIN"
                                    />
                                </div>

                                <div className="formField col3">
                                    <label className="formLabel" htmlFor="auth-name">
                                        권한 그룹명 <span className="required" aria-hidden="true">*</span>
                                    </label>
                                    <input
                                        id="auth-name"
                                        className="formInput"
                                        value={form.authNm}
                                        disabled={isSubmitting}
                                        aria-required="true"
                                        autoComplete="off"
                                        onChange={(e) => handleFormChange("authNm", e.target.value)}
                                        placeholder="예: 시스템 관리자"
                                    />
                                </div>

                                <div className="formField col6">
                                    <label className="formLabel" htmlFor="auth-desc">설명</label>
                                    <textarea
                                        id="auth-desc"
                                        className="formInput formTextarea"
                                        rows={3}
                                        value={form.authDesc}
                                        disabled={isSubmitting}
                                        onChange={(e) => handleFormChange("authDesc", e.target.value)}
                                        placeholder="권한 그룹에 대한 설명 입력"
                                    />
                                </div>
                            </div>
                        </section>

                        {/* 2. 접근 메뉴 선택 */}
                        <section className="formCard" aria-labelledby="auth-sec-perm">
                            <div className="formCardHead">
                                <div>
                                    <h2 className="formCardTitle" id="auth-sec-perm">
                                        접근 메뉴 선택 <span className="required" aria-hidden="true">*</span>
                                    </h2>
                                    <p className="formCardDesc">
                                        메뉴를 체크하면 그 아래 모든 페이지에서 조회·등록·수정·삭제·승인 기능을 사용할 수 있습니다.
                                    </p>
                                </div>
                            </div>

                            <div className="permToolbar permToolbarFlush">
                                <span className="permSummaryBadge">
                                    선택 메뉴 <b>{pickedMenus.length}</b> / {menus.length}
                                </span>
                                <span className="permToolbarSpacer" />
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
                                    disabled={isSubmitting}
                                >
                                    전체 선택
                                </button>
                                <button
                                    type="button"
                                    className="ghostButton permSmallBtn"
                                    onClick={() => setTopAccess(allTopIds, false)}
                                    disabled={isSubmitting}
                                >
                                    전체 해제
                                </button>
                            </div>

                            {isLoadingMenus ? (
                                <div className="permMenuGrid">
                                    {Array.from({ length: 6 }).map((_, i) => (
                                        <div key={i} className="permSkeletonRow" />
                                    ))}
                                </div>
                            ) : (
                                <TopMenuAccessGrid
                                    mode="edit"
                                    items={items}
                                    getState={getTopAccess}
                                    isOpen={accordion.isOpen}
                                    onToggleOpen={accordion.toggle}
                                    onPick={(topId) => setTopAccess([topId], getTopAccess(topId) !== "checked")}
                                    query={query}
                                    disabled={isSubmitting}
                                    idPrefix="perm-create"
                                    emptyText={query.trim() ? `'${query.trim()}'와 일치하는 메뉴가 없습니다.` : "메뉴가 없습니다."}
                                />
                            )}
                        </section>
                    </div>

                    {/* 우측: 요약 + 액션 */}
                    <aside className="formCard formAside" aria-label="권한 그룹 요약">
                        <section className="formAsideSection" aria-labelledby="auth-summary-title">
                            <h2 className="formCardTitle" id="auth-summary-title">권한 그룹 요약</h2>
                            <dl className="formSummaryList">
                                {summaryRows.map((row) => (
                                    <div className="formSummaryRow" key={row.label}>
                                        <dt>{row.label}</dt>
                                        <dd className={row.value ? undefined : "isEmpty"}>{row.value || "미입력"}</dd>
                                    </div>
                                ))}
                            </dl>

                            <p className="permAsideSub">선택된 메뉴</p>
                            {pickedMenus.length > 0 ? (
                                <div className="permAsideChips">
                                    {pickedMenus.map((m) => (
                                        <span key={m.menuId} className="permAsideChip">
                                            {m.menuNm}
                                        </span>
                                    ))}
                                </div>
                            ) : (
                                <p className="permAsideEmpty">선택된 메뉴가 없습니다.</p>
                            )}
                        </section>

                        <div className="formActions">
                            <button type="submit" className="primaryButton" disabled={isSubmitting}>
                                {isSubmitting ? "생성 중..." : "생성"}
                            </button>
                            <button type="button" className="ghostButton" onClick={handleCancel} disabled={isSubmitting}>
                                취소
                            </button>
                        </div>
                    </aside>
                </div>
            </form>
        </section>
    );
}
