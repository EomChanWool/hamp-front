import { useNavigate } from 'react-router-dom';
import { ClipboardDocumentListIcon, TruckIcon } from '@heroicons/react/24/outline';
import { useAuth } from '@/context/AuthContext';
import '@/pages/work/WorkTabletHome.css';

export function WorkTabletHome() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const handleLogout = async () => {
    if (!window.confirm('로그아웃하시겠습니까?')) return;
    await logout();
  };

  return (
    <div className="workTabletPage">
      <div className="workTabletPanel">
        <div className="workTabletContainer">

          {/* 모든 태블릿 화면은 WorkTabletGuard를 거쳐 로그인 후에만 들어오므로 항상 사용자 정보를 보여준다 */}
          <div className="workTabletTopBar">
            {/* TODO: 헴프 로고 자리 - 지금은 자리만 잡아둔 임시 표시 */}
            <div className="workTabletLogoPlaceholder">로고</div>
            <div className="workTabletUserInfo">
              <span className="workTabletUserAvatar" aria-hidden="true">
                {(user?.userNm ?? '?').charAt(0)}
              </span>
              <div className="workTabletUserText">
                <span className="workTabletUserName">{user?.userNm ?? '사용자'}</span>
                {user?.position && <span className="workTabletUserPosition">{user.position}</span>}
              </div>
            </div>
          </div>

          <div className="workTabletMain">
            <div className="workTabletHeader">
              <h1>HEMP 현장 태블릿 메뉴</h1>
              <p>원하시는 업무를 선택해 주세요.</p>
            </div>

            <div className="workTabletMenuSection">
              <div className="workTabletTypeButtons">
                {/* 작업지시 버튼 -> 태블릿 작업지시 목록/상세 화면 연결 */}
                <button
                  type="button"
                  className="workTabletBtn"
                  onClick={() => navigate('/work/work-order-list')}
                >
                  <ClipboardDocumentListIcon className="workTabletBtnIcon" aria-hidden="true" />
                  <span className="workTabletBtnText">
                    <span className="workTabletBtnTitle">작업지시</span>
                    <span className="workTabletBtnDesc">
                      배정된 작업지시서를 확인하고
                      <br />
                      공정 진행과 투입 실적을 기록합니다
                    </span>
                  </span>
                </button>

                {/* 출고처리 버튼 -> 태블릿 출고지시서 목록/상세 화면 연결 */}
                <button
                  type="button"
                  className="workTabletBtn"
                  onClick={() => navigate('/work/shipment-order-list')}
                >
                  <TruckIcon className="workTabletBtnIcon" aria-hidden="true" />
                  <span className="workTabletBtnText">
                    <span className="workTabletBtnTitle">출고처리</span>
                    <span className="workTabletBtnDesc">
                      배정된 출고지시서를 확인하고
                      <br />
                      출고 처리를 진행합니다
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </div>

          <button type="button" className="workTabletLogoutLink" onClick={handleLogout}>
            로그아웃
          </button>

        </div>
      </div>
    </div>
  );
}
