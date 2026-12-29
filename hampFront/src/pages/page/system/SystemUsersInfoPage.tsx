import { useEffect, useState, type ReactNode } from "react";
import axios from "axios";
import { Badge } from "@components/common/Badge";
import { formatDateTime } from "@/utils/common";
import { apiClient } from "@/api/apiClient";
import { useAuth } from "@/context/AuthContext";
import type { UserDetailResponse, ApiResponseUserDetailResponse, UserUpdateRequest } from "@/api/system/User";
import Spinner from "@/components/common/Spinner";
import { isValidPhone } from "@/utils/common";
import "./SystemUser.css";
import { useNavigate } from "react-router-dom";
import {
  BriefcaseIcon,
  BuildingOfficeIcon,
  CalendarDaysIcon,
  CheckBadgeIcon,
  IdentificationIcon,
  InformationCircleIcon,
  KeyIcon,
  LockClosedIcon,
  PhoneIcon,
  UserIcon,
} from "@heroicons/react/24/outline";

const EMPTY_PASSWORD = { current: "", new: "", confirm: "" };

/* 섹션 헤더: 아이콘 타일 + 제목 + 설명 */
function SectionHead({ icon, title, desc }: { icon: ReactNode; title: string; desc?: string }) {
  return (
    <div className="profileSectionHead">
      <span className="profileIconTile">{icon}</span>
      <div>
        <h2 className="profileSectionTitle">{title}</h2>
        {desc && <p className="profileSectionDesc">{desc}</p>}
      </div>
    </div>
  );
}

/* 아이콘 + 라벨(좌) - 값(우) 한 줄 */
function Row({
  icon,
  label,
  hint,
  required,
  children,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="profileRow">
      <div className="profileRowLabel">
        <span className="profileRowIcon">{icon}</span>
        <div className="profileRowLabelText">
          <span>
            {label}
            {required && <span className="profileRequired">*</span>}
          </span>
          {hint && <small>{hint}</small>}
        </div>
      </div>
      <div className="profileRowValue">{children}</div>
    </div>
  );
}

export function SystemUsersInfoPage() {
  const { user: authUser, changePassword, updateUser } = useAuth();
  const navigate = useNavigate();

  const [user, setUser] = useState<UserDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const [form, setForm] = useState({
    userNm: "",
    phone: "",
    position: "",
    authIds: [] as string[],
  });
  const [passwordForm, setPasswordForm] = useState(EMPTY_PASSWORD);

  useEffect(() => {
    let isMounted = true;
    const loadData = async () => {
      if (!authUser?.userId) return;
      setIsLoading(true);
      try {
        const userRes = await apiClient.get<ApiResponseUserDetailResponse>(
          `/users/${encodeURIComponent(authUser.userId)}`,
        );
        if (isMounted && userRes.data.data) setUser(userRes.data.data);
      } catch (e) {
        console.error(e);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };
    loadData();
    return () => {
      isMounted = false;
    };
  }, [authUser?.userId]);

  // 수정 모드 진입/취소 시 폼을 서버 값으로 초기화
  useEffect(() => {
    if (user && !isEditing) {
      setForm({
        userNm: user.userNm || "",
        phone: user.phone || "",
        position: user.position || "",
        authIds: user.authGroups?.map((g) => g.authId) || [],
      });
      setPasswordForm(EMPTY_PASSWORD);
    }
  }, [isEditing, user]);

  const handleSave = async () => {
    if (!user || isUpdating) return;

    if (!form.userNm.trim()) {
      alert("이름을 입력해주세요.");
      return;
    }

    // 소속은 이 화면에서 변경할 수 없지만 수정 API의 필수값이라 기존 값을 그대로 보낸다
    if (!user.belong) {
      alert("소속이 지정되어 있지 않습니다. 관리자에게 문의해주세요.");
      return;
    }

    // 비밀번호 검증
    const wantsPasswordChange = !!(passwordForm.current || passwordForm.new || passwordForm.confirm);
    if (wantsPasswordChange) {
      if (passwordForm.new !== passwordForm.confirm) {
        alert("새 비밀번호와 새 비밀번호 확인이 일치하지 않습니다.");
        return;
      }
      if (!passwordForm.new) {
        alert("새 비밀번호를 입력해주세요.");
        return;
      }
      if (!passwordForm.current) {
        alert("현재 비밀번호를 입력해주세요.");
        return;
      }
    }

    // 전화번호: 선택 입력, 값이 있으면 형식 검사
    if (!isValidPhone(form.phone)) {
      alert("전화번호 형식이 올바르지 않습니다.\n예: 02-1234-5678, 010-1234-5678");
      return;
    }

    setIsUpdating(true);
    try {
      const userNm = form.userNm.trim();
      const phone = form.phone.trim();
      const position = form.position.trim();

      const updatePayload: UserUpdateRequest = {
        userNm,
        phone: phone || null,
        position: position || null,
        belong: user.belong,
        authIds: form.authIds,
      };

      if (passwordForm.new) {
        await changePassword({
          currentPassword: passwordForm.current,
          newPassword: passwordForm.new,
        });
      }

      // 정보 수정 (위에서 저장된 새 토큰이 요청 인터셉터를 통해 자동으로 사용된다)
      await apiClient.put(`/users/${encodeURIComponent(user.userId)}`, updatePayload);

      // 화면(상세 정보) 갱신: phone 은 서버 저장 형태(null)와 맞춤
      setUser({ ...user, userNm, phone: phone || null, position: position || null } as UserDetailResponse);

      updateUser({ userNm });

      alert("정보가 수정되었습니다.");
      setIsEditing(false);
    } catch (e) {
      console.error(e);
      const message = axios.isAxiosError(e) ? e.response?.data?.message : null;
      alert(message || (e instanceof Error ? e.message : null) || "저장에 실패했습니다.");
    } finally {
      setIsUpdating(false);
    }
  };

  if (isLoading)
    return (
      <div className="screenStack">
        <Spinner />
      </div>
    );
  if (!user) return <div className="screenStack">사용자 정보를 불러올 수 없습니다.</div>;

  const initial = (user.userNm || user.userId || "?").trim().charAt(0).toUpperCase();

  return (
    <section className="screenStack">
      <div className="profilePage">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          {/* ── 배너 + 아바타 + 타이틀 ── */}
          <div className="profileBanner" aria-hidden="true" />

          <header className="profileHead">
            <div className="profileAvatar" aria-hidden="true">
              {initial}
            </div>

            <div className="profileHeadText">
              <h1 className="profileTitle">
                {user.userNm}
                {isEditing && <span className="profileModeTag">수정 중</span>}
              </h1>
              <p className="profileDesc">
                {user.userId}
                {user.position ? ` · ${user.position}` : ""}
              </p>
            </div>

            <div className="profileActions">
              {isEditing ? (
                <>
                  <button
                    type="button"
                    className="ghostButton"
                    onClick={() => setIsEditing(false)}
                    disabled={isUpdating}
                  >
                    취소
                  </button>
                  <button type="button" className="primaryButton" disabled={isUpdating} onClick={handleSave}>
                    {isUpdating ? "저장 중..." : "저장"}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="ghostButton" onClick={() => navigate(-1)}>
                    이전
                  </button>
                  <button type="button" className="primaryButton" onClick={() => setIsEditing(true)}>
                    수정
                  </button>
                </>
              )}
            </div>
          </header>

          {/* ── 기본 정보 ── */}
          <section className="profileSection">
            <SectionHead icon={<InformationCircleIcon />} title="기본 정보" desc="계정에 등록된 개인 정보입니다." />

            <Row icon={<IdentificationIcon />} label="사용자 ID">{user.userId}</Row>

            <Row icon={<UserIcon />} label="이름" required={isEditing}>
              {isEditing ? (
                <input
                  className="profileInput"
                  disabled={isUpdating}
                  value={form.userNm}
                  onChange={(e) => setForm({ ...form, userNm: e.target.value })}
                />
              ) : (
                user.userNm
              )}
            </Row>

            <Row icon={<PhoneIcon />} label="전화번호" hint={isEditing ? "예: 010-1234-5678" : undefined}>
              {isEditing ? (
                <input
                  className="profileInput"
                  type="tel"
                  disabled={isUpdating}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              ) : (
                user.phone || "-"
              )}
            </Row>

            <Row icon={<BriefcaseIcon />} label="직책">
              {isEditing ? (
                <input
                  className="profileInput"
                  disabled={isUpdating}
                  value={form.position}
                  onChange={(e) => setForm({ ...form, position: e.target.value })}
                />
              ) : (
                user.position || "-"
              )}
            </Row>

            <Row icon={<BuildingOfficeIcon />} label="소속">
              {user.belong || "-"}
            </Row>

            <Row icon={<CheckBadgeIcon />} label="사용 여부">
              <Badge tone={user.use ? "good" : "muted"}>{user.use ? "사용" : "미사용"}</Badge>
            </Row>

            <Row icon={<CalendarDaysIcon />} label="생성일시">{formatDateTime(user.createdAt)}</Row>
          </section>

          {/* ── 보안 ── */}
          <section className="profileSection">
            <SectionHead icon={<LockClosedIcon />} title="보안" desc="비밀번호를 변경할 수 있습니다." />

            {isEditing ? (
              <>
                <Row icon={<KeyIcon />} label="현재 비밀번호" hint="변경할 때만 입력">
                  <input
                    type="password"
                    autoComplete="current-password"
                    className="profileInput"
                    disabled={isUpdating}
                    value={passwordForm.current}
                    onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                  />
                </Row>
                <Row icon={<KeyIcon />} label="새 비밀번호">
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="profileInput"
                    disabled={isUpdating}
                    value={passwordForm.new}
                    onChange={(e) => setPasswordForm({ ...passwordForm, new: e.target.value })}
                  />
                </Row>
                <Row icon={<KeyIcon />} label="새 비밀번호 확인">
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="profileInput"
                    disabled={isUpdating}
                    value={passwordForm.confirm}
                    onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
                  />
                </Row>
              </>
            ) : (
              <Row icon={<KeyIcon />} label="비밀번호">
                <span className="profileMask">••••••••</span>
                <span className="profileHint">수정 화면에서 변경할 수 있습니다.</span>
              </Row>
            )}
          </section>
        </form>
      </div>
    </section>
  );
}