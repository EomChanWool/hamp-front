import { useCallback, useState, type ReactNode } from "react";
import { CheckIcon, MinusIcon, ChevronDownIcon } from "@heroicons/react/16/solid";
import type { MenuResponse } from "@/api/Menu";
import { flattenMenus, type CheckState } from "@/hooks/usePermission";

/* ================================
    대메뉴 아코디언 그리드 (조회 / 수정 / 등록 공용)
    - 조회·수정 모두 같은 형태: 왼쪽 영역 + 오른쪽 화살표(포함된 페이지 펼침)
    - view : 왼쪽 = 세로 막대 + 메뉴명 (눌러도 펼침), 체크/카드 강조색 없음
    - edit : 왼쪽 = 대메뉴 체크, 부여된 카드는 초록 테두리/배경으로 강조
================================ */

export type TopMenuItem = {
    menu: MenuResponse;
    subHit: boolean; // 하위 페이지명이 검색어와 일치 → 자동 펼침
};

/** 검색: 대메뉴명 일치 → 그대로, 하위 페이지명 일치 → subHit */
export const filterTopMenus = (menus: MenuResponse[], query: string): TopMenuItem[] => {
    const q = query.trim().toLowerCase();
    return menus.flatMap((menu): TopMenuItem[] => {
        if (!q || menu.menuNm.toLowerCase().includes(q)) return [{ menu, subHit: false }];
        const hit = flattenMenus(menu.children ?? []).some((m) => m.menuNm.toLowerCase().includes(q));
        return hit ? [{ menu, subHit: true }] : [];
    });
};

/** 대메뉴 아래 실제 페이지(최하위 메뉴) 목록 */
const collectPages = (menu: MenuResponse): MenuResponse[] =>
    flattenMenus(menu.children ?? []).filter((m) => !m.children || m.children.length === 0);

/** 펼침 상태 관리 (검색으로 자동 펼친 항목도 직접 접을 수 있게 closed를 따로 둠) */
export function useMenuAccordion() {
    const [open, setOpen] = useState<Set<number>>(() => new Set());
    const [closed, setClosed] = useState<Set<number>>(() => new Set());

    const isOpen = useCallback(
        (item: TopMenuItem) => !closed.has(item.menu.menuId) && (open.has(item.menu.menuId) || item.subHit),
        [open, closed]
    );

    const setMany = useCallback((ids: number[], willOpen: boolean) => {
        setOpen((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => (willOpen ? next.add(id) : next.delete(id)));
            return next;
        });
        setClosed((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => (willOpen ? next.delete(id) : next.add(id)));
            return next;
        });
    }, []);

    const toggle = useCallback((item: TopMenuItem) => setMany([item.menu.menuId], !isOpen(item)), [isOpen, setMany]);

    const isAllOpen = useCallback((items: TopMenuItem[]) => items.length > 0 && items.every(isOpen), [isOpen]);

    const toggleAll = useCallback(
        (items: TopMenuItem[]) => setMany(items.map((i) => i.menu.menuId), !isAllOpen(items)),
        [isAllOpen, setMany]
    );

    const reset = useCallback(() => {
        setOpen(new Set());
        setClosed(new Set());
    }, []);

    /** 검색어가 바뀌면 "검색 항목 직접 접음" 기록만 초기화 */
    const resetClosed = useCallback(() => setClosed(new Set()), []);

    return { isOpen, toggle, isAllOpen, toggleAll, reset, resetClosed };
}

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

type TopMenuAccessGridProps = {
    mode: "view" | "edit";
    items: TopMenuItem[];
    getState: (topId: number) => CheckState;
    isOpen: (item: TopMenuItem) => boolean;
    onToggleOpen: (item: TopMenuItem) => void;
    onPick?: (topId: number) => void;
    /** 마지막 저장 상태 대비 변경 여부 (수정 모드에서 "추가" 표시용) */
    isChanged?: (topId: number) => boolean;
    query?: string;
    disabled?: boolean;
    idPrefix: string;
    emptyText: ReactNode;
};

export function TopMenuAccessGrid({
    mode,
    items,
    getState,
    isOpen,
    onToggleOpen,
    onPick,
    isChanged,
    query = "",
    disabled,
    idPrefix,
    emptyText,
}: TopMenuAccessGridProps) {
    if (items.length === 0) {
        return <div className="permEmptyResult">{emptyText}</div>;
    }

    return (
        <div className="permMenuGrid">
            {items.map((item) => {
                const { menu } = item;
                const state = getState(menu.menuId);
                const on = state === "checked";
                const mixed = state === "mixed";
                const opened = isOpen(item);
                const changed = isChanged?.(menu.menuId) ?? false;
                const bodyId = `${idPrefix}-body-${menu.menuId}`;
                const pages = collectPages(menu);

                const body = (
                    <div className="permMenuBody" id={bodyId}>
                        <div className="permMenuBodyClip">
                            <div className="permMenuBodyInner">
                                {pages.length > 0 ? (
                                    <div className="permSubTags">
                                        {pages.map((p) => (
                                            <span key={p.menuId} className="permSubTag">
                                                <Highlight text={p.menuNm} query={query} />
                                            </span>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="permSubCaption">하위 페이지가 없습니다.</p>
                                )}
                            </div>
                        </div>
                    </div>
                );

                const isView = mode === "view";

                const itemClass = [
                    "permMenuItem",
                    isView ? "isView" : "isEdit",
                    on ? "isOn" : "",
                    mixed ? "isMixed" : "",
                    isView && state === "unchecked" ? "isMuted" : "",
                    opened ? "isOpen" : "",
                ]
                    .filter(Boolean)
                    .join(" ");

                const name = (
                    <span className="permMenuName">
                        <Highlight text={menu.menuNm} query={query} />
                    </span>
                );

                return (
                    <div key={menu.menuId} className={itemClass}>
                        <div className="permMenuRow">
                            {isView ? (
                                // 조회: 왼쪽 영역을 눌러도 펼침 (체크 대신 메뉴명 앞 세로 막대)
                                <button
                                    type="button"
                                    className="permMenuPick"
                                    aria-expanded={opened}
                                    aria-controls={bodyId}
                                    aria-label={`${menu.menuNm} (${on ? "접근 가능" : mixed ? "일부 부여" : "미부여"})`}
                                    onClick={() => onToggleOpen(item)}
                                >
                                    <span className="permMenuBar" aria-hidden="true" />
                                    {name}
                                    {mixed && <span className="permPartialMark">일부</span>}
                                </button>
                            ) : (
                                // 수정: 왼쪽 영역 = 대메뉴 체크
                                <button
                                    type="button"
                                    className="permMenuPick"
                                    role="checkbox"
                                    aria-checked={on ? true : mixed ? "mixed" : false}
                                    disabled={disabled}
                                    onClick={() => onPick?.(menu.menuId)}
                                >
                                    <span className={`permCkBox ${state}`} aria-hidden="true">
                                        {on ? <CheckIcon /> : mixed ? <MinusIcon /> : null}
                                    </span>
                                    {name}
                                    {changed && on && <span className="permChangedMark">추가</span>}
                                    {mixed && <span className="permPartialMark">일부</span>}
                                </button>
                            )}

                            {/* 오른쪽 화살표 = 포함된 페이지 펼침 (조회/수정 동일) */}
                            <button
                                type="button"
                                className="permMenuToggle"
                                aria-expanded={opened}
                                aria-controls={bodyId}
                                aria-label={`${menu.menuNm} 소메뉴 ${opened ? "접기" : "펼치기"}`}
                                // 조회 모드에선 왼쪽 버튼이 같은 역할이라 탭 이동은 한 번만
                                tabIndex={isView ? -1 : undefined}
                                onClick={() => onToggleOpen(item)}
                            >
                                <ChevronDownIcon className="permChev" />
                            </button>
                        </div>
                        {body}
                    </div>
                );
            })}
        </div>
    );
}
