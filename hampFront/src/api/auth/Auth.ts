import { apiClient } from '@/api/apiClient';
import type { ApiResponse } from '@/api/Common';
import type { Belong } from '@/api/system/User';

/** 토큰 응답 데이터 */
export interface TokenResponse {
  accessToken: string;
}

/** 토큰 응답 API 최종 타입 */
export type ApiResponseTokenResponse = ApiResponse<TokenResponse>;

/** 로그인 요청 */
export interface LoginRequest {
  userId: string;
  password: string;
}

/** 로그인 성공 유저 정보 및 토큰 데이터 */
export interface LoginResponse {
  accessToken: string;
  userId: string;
  userNm: string;
  phone: string;
  position: string;
  belong: Belong;
  use: boolean;
  createdAt: string;
}

/** 비밀번호 변경 요청 */
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

// ── API 최종 응답 타입 ────────────────────────────────────────────────────────

/** 로그인 API 최종 응답 타입 */
export type ApiResponseLoginResponse = ApiResponse<LoginResponse>;

// ── 인증 API 함수 ────────────────────────────────────────────────────────────

export const AuthApi = {
  /** 로그인 */
  login: async (data: LoginRequest): Promise<ApiResponseLoginResponse> => {
    const res = await apiClient.post('/auth/login', data);
    return res.data;
  },

  /** 로그아웃 */
  logout: async (): Promise<ApiResponse<string>> => {
    const res = await apiClient.post('/auth/logout');
    return res.data;
  },

  /** 토큰 재발급 */
  refresh: async (): Promise<ApiResponseTokenResponse> => {
    const res = await apiClient.post('/auth/refresh');
    return res.data;
  },

  /** 비밀번호 변경 */
  changePassword: async (data: ChangePasswordRequest): Promise<ApiResponseTokenResponse> => {
    const res = await apiClient.post('/auth/change-password', data);
    return res.data;
  },
};
