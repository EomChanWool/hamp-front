import type { MenuResponse } from "@/api/Menu";
import { menuRoutes } from "@/router";

/* ================================
    라우터에서 hidden 처리한 화면을 권한 화면용 메뉴 트리에서 제외
    - 기준: router의 menuRoutes (hidden: true)
      → 나중에 hidden만 지우면 사이드바와 권한 화면에 같이 다시 나타난다
    - DB/백엔드는 그대로 두고 화면 표시만 거른다
    - 권한 값은 대메뉴 단위로만 저장되므로, 소메뉴를 빼도 저장 내용에는 영향 없음

    주의: router 파일 → 페이지 → 이 파일 → router 로 순환 import가 생기므로
         menuRoutes는 모듈 최상단에서 읽지 말고 함수 안에서만 읽는다.
================================ */

/** "/facility/cctv/" · "facility//cctv" → "/facility/cctv" */
const normPath = (path: string) => `/${path}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");

/** "CCTV 현황" ↔ "CCTV현황" 같은 띄어쓰기 차이 흡수 */
const normName = (name: string) => name.replace(/\s+/g, "");

type HiddenIndex = { paths: Set<string>; names: Set<string> };

const buildHiddenIndex = (): HiddenIndex => {
    const paths = new Set<string>();
    const names = new Set<string>();
    menuRoutes.forEach((group) => {
        group.items.forEach((item) => {
            if (!item.hidden) return;
            if (item.path) paths.add(normPath(`${group.path}/${item.path}`));
            // urlPath가 비어 있는 메뉴용 예비 기준: "대메뉴명>화면명"
            // (납품현황처럼 같은 이름이 다른 대메뉴에도 있으므로 대메뉴명까지 같이 비교)
            if (item.name) names.add(`${normName(group.title)}>${normName(item.name)}`);
        });
    });
    return { paths, names };
};

const isHidden = (menu: MenuResponse, topNm: string, index: HiddenIndex) =>
    menu.urlPath
        ? index.paths.has(normPath(menu.urlPath))
        : index.names.has(`${topNm}>${normName(menu.menuNm)}`);

const prune = (list: MenuResponse[], topNm: string, index: HiddenIndex): MenuResponse[] =>
    list.flatMap((menu) => {
        if (isHidden(menu, topNm, index)) return [];
        if (!menu.children || menu.children.length === 0) return [menu];

        const children = prune(menu.children, topNm, index);
        // 중간 메뉴의 하위 화면이 전부 숨겨지면 중간 메뉴도 뺀다
        // (남겨두면 '포함 화면'에 중간 메뉴 이름이 화면처럼 표시됨)
        return children.length > 0 ? [{ ...menu, children }] : [];
    });

/**
 * 권한 화면용 메뉴 트리: 라우터에서 hidden 처리한 화면 제외
 * - 대메뉴(최상위)는 권한 저장 단위이므로 그대로 둔다
 */
export const removeHiddenMenus = (menus: MenuResponse[]): MenuResponse[] => {
    const index = buildHiddenIndex();
    return menus.map((top) =>
        top.children && top.children.length > 0
            ? { ...top, children: prune(top.children, normName(top.menuNm), index) }
            : top
    );
};
