import { useEffect, useId, useMemo, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import axios from "axios";
import { ChevronDownIcon, CheckIcon } from "@heroicons/react/16/solid";
import { Badge } from "@components/common/Badge";
import { formatDateTime, isValidPhone } from "@/utils/common";
import type { UserDetailResponse, UserUpdateRequest } from "@/api/system/User";
import type { AuthGroupResponse } from "@/api/system/AuthGroup";
import type { MenuResponse } from "@/api/Menu";
import Spinner from "@/components/common/Spinner";
import { UserApi, BELONG_OPTIONS, isBelong } from "@/api/system/User";
import { AuthGroupApi } from "@/api/system/AuthGroup";
import { MenuApi } from "@/api/Menu";
import { MENU_PERM_ACTIONS, buildMenuPermState } from "@/hooks/usePermission";
import { MenuPermissionMatrix, groupTopMenus, toReadText } from "@/components/permission/MenuPermissionMatrix";
import { removeHiddenMenus } from "@/utils/hiddenMenu";
import { DetailLayout, type DetailSection } from "@/pages/layout/DetailLayout";
import "@/components/permission/PermissonBoard.css";
import "./SystemUser.css";

type MenuStatus = "loading" | "ready" | "failed";
type UserAuthGroup = NonNullable<UserDetailResponse["authGroups"]>[number];

type AuthGroupCardProps = {
  group: UserAuthGroup;
  menus: MenuResponse[];
  menuStatus: MenuStatus;
  collapsed: boolean;
  onToggle: () => void;
};

/**
 * 권한 그룹 1개의 메뉴 권한 현황
 * - 접힘: 업무 그룹별로 조회 가능한 메뉴 이름만 미리보기
 * - 펼침: 권한관리 화면과 같은 표를 조회 전용으로 사용
 */
function AuthGroupCard({ group, menus, menuStatus, collapsed, onToggle }: AuthGroupCardProps) {
  const bodyId = useId();

  const { permState, grantedMenus } = useMemo(() => {
    const permissions = group.menuPermissions ?? [];
    // 메뉴 목록을 불러오지 못하면 권한 정보에 있는 대메뉴명만으로 표시한다
    const topMenus =
      menuStatus === "failed"
        ? permissions.map(({ menuId, menuNm }) => ({ menuId, menuNm }) as MenuResponse)
        : menus;
    const state = buildMenuPermState(topMenus, permissions);
    return { permState: state, grantedMenus: topMenus.filter((m) => state[m.menuId].read) };
  }, [group.menuPermissions, menus, menuStatus]);

  // 업무 그룹별 전체 대메뉴 수
  const groupTotals = useMemo(
    () => new Map(groupTopMenus(menus).map((g) => [g.key, g.menus.length])),
    [menus]
  );

  const hasGranted = grantedMenus.length > 0;
  const isReady = menuStatus === "ready";

  const isFullAccess =
    isReady &&
    grantedMenus.length === menus.length &&
    grantedMenus.every((m) => MENU_PERM_ACTIONS.every(({ key }) => permState[m.menuId][key]));

  return (
    <article className="userPermCard">
      <header className="permGroupHead">
        <div className="permGroupHeadText">
          <h4 className="permGroupHeadTitle">
            {group.authNm}
            <span className="permGroupHeadId">{group.authId}</span>
          </h4>
          {group.authDesc && <p className="permGroupHeadDesc">{group.authDesc}</p>}
        </div>

        {hasGranted && (
          <div className="permGroupHeadActions">
            {isFullAccess && <span className="userPermFull">모든 메뉴, 모든 권한</span>}
            <button
              type="button"
              className="userPermToggle"
              aria-expanded={!collapsed}
              aria-controls={bodyId}
              aria-label={`${group.authNm} ${collapsed ? "권한 자세히 보기" : "접기"}`}
              onClick={onToggle}
            >
              {collapsed ? "자세히" : "접기"}
              <ChevronDownIcon aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      {menuStatus === "loading" ? (
        <p className="userPermNotice">메뉴 권한을 불러오는 중...</p>
      ) : !hasGranted ? (
        <p className="userPermNotice">조회 가능한 메뉴가 없습니다.</p>
      ) : (
        <div id={bodyId} className="userPermBody">
          {!collapsed && !isReady && (
            <p className="userPermNotice">포함 화면 정보를 불러오지 못해 메뉴 권한만 표시합니다.</p>
          )}
          {collapsed ? (
            <div className="userPermPreview">
              {groupTopMenus(grantedMenus).map(({ key, label, menus: granted }) => {
                const total = groupTotals.get(key) ?? granted.length;
                return (
                  <div key={key} className="userPermPreviewItem">
                    <p className="userPermPreviewHead">
                      <b>{label}</b>
                      {/* 일부만 조회할 수 있을 때만 표시 */}
                      {granted.length < total && <span>{toReadText(granted.length, total)}</span>}
                    </p>
                    <p className="userPermPreviewMenus">
                      {granted.map((m, i) => (
                        <span key={m.menuId}>
                          {m.menuNm}
                          {i < granted.length - 1 && ","}
                        </span>
                      ))}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <MenuPermissionMatrix
              mode="view"
              menus={grantedMenus}
              allMenus={isReady ? menus : undefined}
              getPerm={(menuId) => permState[menuId]}
              emptyText="조회 가능한 메뉴가 없습니다."
              emptyPagesText={isReady ? undefined : "-"}
            />
          )}
        </div>
      )}
    </article>
  );
}

export function SystemUserDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const [user, setUser] = useState<UserDetailResponse | null>(null);
  const [authGroups, setAuthGroups] = useState<AuthGroupResponse[]>([]);
  const [menus, setMenus] = useState<MenuResponse[]>([]); // 권한 표의 메뉴·포함 화면 표시용
  const [menuStatus, setMenuStatus] = useState<MenuStatus>("loading");

  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingGroups, setIsLoadingGroups] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeactivating, setIsDeactivating] = useState(false);

  const [isEditing, setIsEditing] = useState(false);

  // authId별 접힘 상태 (직접 바꾸기 전에는 그룹이 1개면 펼침, 여러 개면 접힘)
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});

  const [form, setForm] = useState<Record<string, string>>({
    userId: "",
    userNm: "",
    phone: "",
    position: "",
    belong: "",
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
         {
          label: "소속",
          key: "belong",
          editable: true,
          required: true,
          options: BELONG_OPTIONS,
          placeholder: "소속 선택",
        },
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
        if (!isMounted) return;
        // 라우터에서 숨긴 화면(hidden)은 권한 화면에서도 제외
        const list = removeHiddenMenus(response.data ?? []);
        setMenus(list);
        setMenuStatus(list.length > 0 ? "ready" : "failed");
      } catch (error) {
        console.error("메뉴 목록 조회 실패:", error);
        if (isMounted) setMenuStatus("failed");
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
          belong: userData.belong || "",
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
        belong: user.belong || "",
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
    const { belong } = form;
    if (!isBelong(belong)) {
      alert("소속을 선택해주세요.");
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
        belong,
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

  const isCollapsed = (authId: string) =>
    collapsedMap[authId] ?? (user?.authGroups?.length ?? 0) > 1;

  const toggleCollapse = (authId: string) => {
    setCollapsedMap((prev) => ({ ...prev, [authId]: !isCollapsed(authId) }));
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
            <div className="userPermList permScope">
              {user.authGroups.map((group) => (
                <AuthGroupCard
                  key={group.authId}
                  group={group}
                  menus={menus}
                  menuStatus={menuStatus}
                  collapsed={isCollapsed(group.authId)}
                  onToggle={() => toggleCollapse(group.authId)}
                />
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
