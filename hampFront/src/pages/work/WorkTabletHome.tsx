import { useEffect } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardDocumentListIcon, /*ArchiveBoxIcon*/ TruckIcon } from '@heroicons/react/24/outline';
import { useAuth } from '@/context/AuthContext';
import { FoodIcon, PlantIcon } from '@/components/icons/CustomIcons';
import { isValidWorkZone } from '@/utils/common';
import { setLastWorkZone } from '@/pages/work/WorkZoneStorage';
import '@/pages/work/WorkTabletHome.css';
// 상단 "← 생산동 변경" 버튼(workScanHomeBtn) 스타일
import '@/pages/work/WorkTabletScan.css';

export function WorkTabletHome() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const { user, logout } = useAuth();
  const zone = searchParams.get('zone');

  // 이 태블릿에서 쓴 생산동을 기억해 두면 다음 로그인 때 생산동 선택 단계를 건너뛸 수 있다
  useEffect(() => {
    if (isValidWorkZone(zone)) setLastWorkZone(zone);
  }, [zone]);

  const handleLogout = async () => {
    if (!window.confirm('로그아웃하시겠습니까?')) return;
    await logout();
  };

  if (!isValidWorkZone(zone)) {
    return <Navigate to="/work" replace />;
  }

  const isFoodZone = zone === '1';
  const zoneLabel = isFoodZone ? '식품동' : '섬유동';
  const zoneVariant = isFoodZone ? 'food' : 'crop';
  const ZoneIcon = isFoodZone ? FoodIcon : PlantIcon;

  return (
    <div className="workTabletPage">
      <div className="workTabletPanel">
        <div className={`workTabletContainer workTabletContainer--${zoneVariant}`}>

          {/* 모든 태블릿 화면은 WorkTabletGuard를 거쳐 로그인 후에만 들어오므로 항상 사용자 정보를 보여준다 */}
          <div className="workTabletTopBar">
            {/* TODO: 헴프 로고 자리 - 지금은 자리만 잡아둔 임시 표시 */}
            <button type="button" className="workScanHomeBtn" onClick={() => navigate('/work')}>
              ← 생산동 변경
            </button>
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
              <span className={`workTabletZoneBadge workTabletZoneBadge--${zoneVariant}`}>
                <ZoneIcon aria-hidden="true" />
                {zoneLabel}
              </span>
              <h1>
                HEMP 현장 태블릿 메뉴
              </h1>
              <p>원하시는 업무를 선택해 주세요.</p>
            </div>

            <div className="workTabletMenuSection">
              {/* 버튼이 1개(섬유동)면 한 줄 전체, 2개(식품동)면 2열 */}
              <div className={isFoodZone ? 'workTabletTypeButtons' : 'workTabletButton'}>
                {/* 작업지시 버튼 -> 태블릿 작업지시 스캔 화면 연결 */}
                <button
                  type="button"
                  className={`workTabletBtn workTabletBtn--${zoneVariant}`}
                  onClick={() => navigate(`/work/work-order-list?zone=${zone}`)}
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

                {/* 신고처리 버튼 -> 태블릿 신고처리 스캔 화면 연결 (식품동 전용)
                {zone === '1' && (
                  <button
                    type="button"
                    className={`workTabletBtn workTabletBtn--${zoneVariant}`}
                    onClick={() => navigate(`/work/seed-report-scan?zone=${zone}`)}
                  >
                    <ArchiveBoxIcon className="workTabletBtnIcon" aria-hidden="true" />
                    <span className="workTabletBtnText">
                      <span className="workTabletBtnTitle">신고처리</span>
                      <span className="workTabletBtnDesc">
                        입고 라벨을 스캔해
                        <br />
                        신고수량을 등록합니다
                      </span>
                    </span>
                  </button>
                )} */}

                {/* 출고처리 버튼 -> 태블릿 출고지시서 목록/상세 화면 연결 (식품동 전용) */}
                {isFoodZone && (
                  <button
                    type="button"
                    className={`workTabletBtn workTabletBtn--${zoneVariant}`}
                    onClick={() => navigate(`/work/shipment-order-list?zone=${zone}`)}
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
                )}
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
