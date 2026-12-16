import { apiClient } from '@/api/apiClient';
import type { ApiResponse } from '@/api/Common';

/** 메뉴 권한 요청 타입 */
export interface MenuPermissionRequest {
  menuId: number;
  /** 조회 권한 */
  read: boolean;
  /** 등록·수정·삭제 권한 */
  write: boolean;
  /** 승인 권한 */
  approve: boolean;
}

/** 메뉴 권한 응답 타입 */
export interface MenuPermissionResponse {
  /** 대메뉴 ID */
  menuId: number;
  /** 대메뉴 이름 */
  menuNm: string;
  /** 조회 권한 */
  read: boolean;
  /** 등록·수정·삭제 권한 */
  write: boolean;
  /** 승인 권한 */
  approve: boolean;
}

/** 메뉴에서 사용되는 액션 종류 */
export type MenuAction = 'CREATE' | 'READ' | 'UPDATE' | 'DELETE' | 'APPROVE';

/** 메뉴 응답 데이터 타입 */
export interface MenuResponse {
  /** 메뉴 ID */
  menuId: number;
  /** 상위 메뉴 ID */
  parentId?: number | null;
  /** 메뉴 이름 */
  menuNm: string;
  /** 메뉴 깊이 */
  depth: number;
  /** 프론트 라우팅 경로 */
  urlPath?: string | null;
  /** 정렬 순서 */
  sortOrder: number;
  /** 이 메뉴에서 실제로 쓰이는 액션 목록 (권한 그룹 편집 화면에서 상관없는 체크박스를 숨기는 용도) */
  allowedActions: MenuAction[];
  /** 소메뉴 목록 (소메뉴 자신은 빈 배열) */
  children?: MenuResponse[];
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 메뉴 목록 조회 API 최종 응답 타입 */
export type ApiResponseListMenuResponse = ApiResponse<MenuResponse[]>;

// ── 메뉴 관리 API 함수 ────────────────────────────────────────────────────────

export const MenuApi = {
  /** 전체 메뉴 목록 조회 */
  getList: async (): Promise<ApiResponseListMenuResponse> => {
    const res = await apiClient.get('/menus');
    return res.data;
  },

  /** 내 메뉴 목록 조회 */
  getMyList: async (): Promise<ApiResponseListMenuResponse> => {
    const res = await apiClient.get('/menus/my');
    return res.data;
  },
};
