import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import axios from "axios";
import { CheckIcon } from "@heroicons/react/16/solid";
import { Badge } from "@components/common/Badge";
import { formatDateTime, isValidPhone } from "@/utils/common";
import type { UserDetailResponse, UserUpdateRequest } from "@/api/User";
import type { AuthGroupResponse } from "@/api/auth/Auth";
import type { MenuPermissionResponse, MenuResponse } from "@/api/Menu";
import Spinner from "@/components/common/Spinner";
import { UserApi } from "@/api/User";
import { AuthGroupApi } from "@/api/auth/Auth";
import { MenuApi } from "@/api/Menu";
import { MENU_PERM_ACTIONS, flattenMenuTree, getAvailableKeys } from "@/hooks/usePermission";
import { DetailLayout, type DetailSection } from "@/pages/layout/DetailLayout";
import "./SystemUser.css";

type GrantedMenu = {
  menuId: number;
  menuNm: string;
  actions: string[]; // 부여된 권한 라벨 (조회 / 등록·수정·삭제 / 승인)
  pages: MenuResponse[]; // 대메뉴에 포함된 화면
};
type UserAuthGroup = NonNullable<UserDetailResponse["authGroups"]>[number];

/**
 * 조회 권한이 있는 대메뉴만 모아 권한 라벨과 포함 화면을 붙여서 반환
 * - 권한은 대메뉴 단위로만 내려오므로 포함 화면은 전체 메뉴 목록에서 찾는다
 * - 메뉴 목록을 불러오지 못하면 포함 화면 없이 권한만 표시한다
 */
function buildGrantedMenus(permissions: MenuPermissionResponse[], menus: MenuResponse[]): GrantedMenu[] {
  const topMenuById = new Map(menus.map((m) => [m.menuId, m]));

  return permissions
    .filter((p) => p.read && (menus.length === 0 || topMenuById.has(p.menuId)))
    .map((p) => {
      const topMenu = topMenuById.get(p.menuId);
      const availableKeys = topMenu ? getAvailableKeys(topMenu) : null;

      return {
        menuId: p.menuId,
        menuNm: p.menuNm,
        actions: MENU_PERM_ACTIONS.filter(
          ({ key }) => p[key] && (!availableKeys || availableKeys.includes(key))
        ).map(({ label }) => label),
        pages: flattenMenuTree(topMenu?.children ?? []).filter((m) => !m.children?.length),
      };
    });
}

type AuthGroupCardProps = {
  group: UserAuthGroup;
  menus: MenuResponse[];
};

/** 권한 그룹 1개의 메뉴 권한 현황 카드 (대메뉴별 부여 권한 + 포함 화면) */
function AuthGroupCard({ group, menus }: AuthGroupCardProps) {
  const grantedMenus = useMemo(
    () => buildGrantedMenus(group.menuPermissions ?? [], menus),
    [group.menuPermissions, menus]
  );

  return (
    <article className="authCard">
      <header className="authCardHead">
        <div className="authCardTitleWrap">
          <h4 className="authCardTitle">{group.authNm}</h4>
          {group.authDesc && <p className="authCardDesc">{group.authDesc}</p>}
        </div>
      </header>

      <div className="authCardBody">
        {grantedMenus.length === 0 ? (
          <p className="authCardEmpty">설정된 유효 메뉴 권한이 없습니다.</p>
        ) : (
          <div className="authCategoryGrid">
            {grantedMenus.map((menu) => (
              <div key={menu.menuId} className="authCategory">
                <div className="authCategoryHead">
                  <span>{menu.menuNm}</span>
                  {menu.pages.length > 0 && <em>{menu.pages.length}</em>}
                </div>
                <ul className="authActions" aria-label={`${menu.menuNm} 부여 권한`}>
                  {menu.actions.map((label) => (
                    <li key={label} className="authAction">
                      <CheckIcon aria-hidden="true" />
                      {label}
                    </li>
                  ))}
                </ul>
                {menu.pages.length > 0 && (
                  <div className="authTags">
                    {menu.pages.map((page) => (
                      <span key={page.menuId} className="authTag">
                        {page.menuNm}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

export function SystemUserDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const [user, setUser] = useState<UserDetailResponse | null>(null);
  const [authGroups, setAuthGroups] = useState<AuthGroupResponse[]>([]);
  const [menus, setMenus] = useState<MenuResponse[]>([]); // 권한 카드의 포함 화면 표시용

  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingGroups, setIsLoadingGroups] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeactivating, setIsDeactivating] = useState(false);

  const [isEditing, setIsEditing] = useState(false);

  const [form, setForm] = useState<Record<string, string>>({
    userId: "",
    userNm: "",
    phone: "",
    position: "",
    use: "",
    createdAt: "",
  });
  const [authIds, setAuthIds] = useState<string[]>([]);

  const isBusy = isUpdating || isDeactivating || isLoadingGroups;

  const sections: DetailSection<UserDetailResponse>[] = [
    {
      title: "기본 정보",
      fields: [
        { label: "이름", key: "userNm", editable: true, required: true },
        { label: "전화번호", key: "phone", editable: true },
        { label: "직책", key: "position", editable: true },
      ],
    },
  ];

  // 1. 전체 권한 그룹 목록 조회
  useEffect(() => {
    let isMounted = true;
    const loadAuthGroups = async () => {
      setIsLoadingGroups(true);
      try {
        const response = await AuthGroupApi.getList();
        if (isMounted) setAuthGroups(response.data ?? []);
      } catch (error) {
        console.error("권한 그룹 목록 조회 실패:", error);
      } finally {
        if (isMounted) setIsLoadingGroups(false);
      }
    };
    loadAuthGroups();
    return () => {
      isMounted = false;
    };
  }, []);

  // 2. 전체 메뉴 목록 조회 (실패해도 권한 자체는 표시되므로 화면은 막지 않음)
  useEffect(() => {
    let isMounted = true;
    const loadMenus = async () => {
      try {
        const response = await MenuApi.getList();
        if (isMounted) setMenus(response.data ?? []);
      } catch (error) {
        console.error("메뉴 목록 조회 실패:", error);
      }
    };
    loadMenus();
    return () => {
      isMounted = false;
    };
  }, []);

  // 3. 사용자 상세 데이터 조회
  const fetchUserDetail = async () => {
    if (!userId) return;
    setIsLoading(true);

    try {
      const encodedUserId = encodeURIComponent(userId);
      const response = await UserApi.getDetail(encodedUserId);
      const userData = response.data;

      if (userData) {
        setUser(userData);
        setForm({
          userId: userData.userId,
          userNm: userData.userNm || "",
          phone: userData.phone || "",
          position: userData.position || "",
          use: userData.use ? "Y" : "N",
          createdAt: formatDateTime(userData.createdAt),
        });
        setAuthIds(userData.authGroups?.map((g) => g.authId) || []);
      }
    } catch (error) {
      console.error("사용자 상세 조회 실패:", error);
      alert("상세 정보를 불러오는 중 오류가 발생했습니다.");
      navigate({ pathname: "/system/users", search: location.search });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUserDetail();
  }, [userId, navigate, location.search]);

  // 수정 모드를 빠져나오면 원본으로 롤백
  useEffect(() => {
    if (user && !isEditing) {
      setForm({
        userId: user.userId,
        userNm: user.userNm || "",
        phone: user.phone || "",
        position: user.position || "",
        use: user.use ? "Y" : "N",
        createdAt: formatDateTime(user.createdAt),
      });
      setAuthIds(user.authGroups?.map((g) => g.authId) || []);
    }
  }, [isEditing, user]);

  const handleAuthCheck = (authId: string, checked: boolean) => {
    setAuthIds((prev) =>
      checked ? [...prev, authId] : prev.filter((id) => id !== authId)
    );
  };

  const handleSave = async () => {
    if (!user || isUpdating) return;

    if (!form.userNm?.trim()) {
      alert("이름을 입력해주세요.");
      return;
    }
    if (!authIds || authIds.length === 0) {
      alert("최소 하나 이상의 권한 그룹을 선택해주세요.");
      return;
    }
    if (!isValidPhone(form.phone)) {
      alert("전화번호 형식이 올바르지 않습니다.\n예: 02-1234-5678, 010-1234-5678");
      return;
    }

    setIsUpdating(true);
    try {
      const updatePayload: UserUpdateRequest = {
        userNm: form.userNm.trim(),
        phone: form.phone?.trim() ? form.phone.trim() : null,
        position: form.position?.trim() ? form.position.trim() : null,
        authIds,
      };

      await UserApi.update(encodeURIComponent(user.userId), updatePayload);

      alert("수정되었습니다.");
      await fetchUserDetail();
      setIsEditing(false);
    } catch (err) {
      console.error("저장 실패:", err);
      const errorMessage = axios.isAxiosError(err) ? err.response?.data?.message : null;
      alert(errorMessage || "수정에 실패했습니다.");
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDeactivate = async () => {
    if (!user || !user.use || isDeactivating) return;

    const confirmed = window.confirm(
      `${user.userNm}(${user.userId}) 회원을 비활성화하시겠습니까?\n비활성화 후에는 로그인할 수 없습니다.`
    );
    if (!confirmed) return;

    setIsDeactivating(true);
    try {
      await UserApi.delete(encodeURIComponent(user.userId));
      alert("회원이 비활성화되었습니다.");
      navigate({ pathname: "/system/users", search: location.search });
    } catch (error) {
      console.error("회원 비활성화 실패:", error);
      const message = axios.isAxiosError(error) ? error.response?.data?.message : null;
      alert(message || "회원 비활성화에 실패했습니다.");
    } finally {
      setIsDeactivating(false);
    }
  };

  if (isLoading) {
    return (
      <section className="screenStack">
        <div className="detailCard" aria-busy="true">
          <div className="flex justify-center p-10">
            <Spinner />
          </div>
        </div>
      </section>
    );
  }

  if (!user) return null;

  const goList = () =>
    navigate({ pathname: "/system/users", search: location.search });

  return (
    <section className="screenStack">
      <DetailLayout
        title={user.userNm}
        subtitle={
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span className="userIdText">{form.userId}</span>
            <Badge tone={form.use === "Y" ? "good" : "muted"}>
              {form.use === "Y" ? "사용" : "미사용"}
            </Badge>
          </div>
        }
        meta={`등록일자 ${form.createdAt}`}
        sections={sections}
        form={form}
        isEditing={isEditing}
        isBusy={isBusy}
        onChangeField={(key, val) => setForm((prev) => ({ ...prev, [key]: val }))}
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
        footerLeft={
          isEditing &&
          user.use && (
            <button
              type="button"
              className="btnDanger"
              onClick={handleDeactivate}
              disabled={isBusy}
            >
              {isDeactivating ? "비활성화 처리 중..." : "회원 비활성화"}
            </button>
          )
        }
        footerRight={
          isEditing ? (
            <>
              <button
                type="button"
                className="ghostButton"
                onClick={() => setIsEditing(false)}
                disabled={isBusy}
              >
                취소
              </button>
              <button
                type="button"
                className="primaryButton"
                onClick={handleSave}
                disabled={isBusy}
              >
                {isUpdating ? "저장 중..." : "저장"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="ghostButton"
                onClick={goList}
                disabled={isBusy}
              >
                목록
              </button>
              <button
                type="button"
                className="primaryButton"
                onClick={() => setIsEditing(true)}
                disabled={isBusy}
              >
                수정
              </button>
            </>
          )
        }
      >
        <section className="detailSection">
          <div className="detailSectionHead">
            <h3 className="detailSectionTitle">
              권한 그룹
              {isEditing && (
                <span className="required" aria-hidden="true">
                  {" "}
                  *
                </span>
              )}
            </h3>
            <span className="detailSectionMeta">
              {isEditing
                ? `${authIds.length}개 선택`
                : `${user.authGroups?.length ?? 0}개`}
            </span>
          </div>

          {isEditing ? (
            isLoadingGroups ? (
              <p className="authGroupEmpty">권한 그룹 목록을 불러오는 중...</p>
            ) : authGroups.length === 0 ? (
              <p className="authGroupEmpty">선택 가능한 권한 그룹이 없습니다.</p>
            ) : (
              <div className="authPickGrid" role="group" aria-label="권한 그룹 선택">
                {authGroups.map((auth) => {
                  const checked = authIds.includes(auth.authId);
                  return (
                    <button
                      key={auth.authId}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      className={`authPick${checked ? " isChecked" : ""}`}
                      disabled={isBusy}
                      onClick={() => handleAuthCheck(auth.authId, !checked)}
                    >
                      <span className="authPickBox" aria-hidden="true">
                        {checked && <CheckIcon />}
                      </span>
                      <span className="authPickText">
                        <strong>{auth.authNm}</strong>
                        {auth.authDesc && <small>{auth.authDesc}</small>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          ) : user.authGroups && user.authGroups.length > 0 ? (
            <div className="authCardList">
              {user.authGroups.map((group) => (
                <AuthGroupCard key={group.authId} group={group} menus={menus} />
              ))}
            </div>
          ) : (
            <p className="authGroupEmpty">지정된 권한 그룹이 없습니다.</p>
          )}
        </section>
      </DetailLayout>
    </section>
  );
}
