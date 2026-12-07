import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowPathIcon,
  ChevronRightIcon,
  ClipboardDocumentListIcon,
  ExclamationTriangleIcon,
  MapPinIcon,
} from '@heroicons/react/24/outline';
import axios from 'axios';
import {
  SHIPMENT_STATUS_LABEL,
  ShipmentOrderApi,
  type ShipmentOrderLineResponse,
  type ShipmentOrderListResponse,
  type ShipmentOrderResponse,
  type ShipmentOrderStatus,
} from '@/api/ShipmentOrder';
import { isValidWorkZone } from '@/utils/common';
import '@/pages/work/WorkTabletHome.css';
import '@/pages/work/WorkSeedReportScanPage.css';
import '@/pages/work/WorkOrderScanPage.css';
import '@/pages/work/WorkOrderListPage.css';
import '@/pages/work/WorkShipmentOrderListPage.css';

/* ================================================================
   태블릿 출고처리 - 출고지시서 목록 → 상세
   - 목록: GET /shipment-orders/my (내 출고지시서, 완료되지 않은 건 전체)
   - 상세: GET /shipment-orders/{shipId}
   - 작업지시 목록 화면(WorkOrderListPage)과 같은 흐름/클래스를 쓴다
   TODO: 상세 이후 단계(박스 라벨 스캔 → 스캔 확정)는 다음 작업에서 붙인다
         · GET  /shipment-orders/{shipId}/scan-box?code=  (미리보기)
         · POST /shipment-orders/scan/confirm { shipId, boxCodes }
================================================================ */

type ViewMode = 'list' | 'detail';

const PAGE_SIZE = 10;

const getErrorMessage = (err: unknown, fallback: string) =>
  (axios.isAxiosError(err) ? err.response?.data?.message : undefined) || fallback;

/** 화면 표시용 상태 라벨 (서버 값이 확장돼도 코드 그대로 표시) */
const getStatusLabel = (status: string) => SHIPMENT_STATUS_LABEL[status as ShipmentOrderStatus] ?? status;

/** 소수 수량 합산 시 부동소수점 오차 정리 */
const roundQty = (qty: number) => Math.round(qty * 1000) / 1000;

const toQty = (value: unknown) => Math.max(0, Number(value) || 0);

const getScannedQty = (line: ShipmentOrderLineResponse) => toQty(line.scannedQty);

const getRemainingQty = (line: ShipmentOrderLineResponse) =>
  toQty(line.remainingQty ?? roundQty(toQty(line.instructQty) - getScannedQty(line)));

/** 2026-11-27T15:27:37 → 2026-11-27 15:27 */
const formatDateTime = (value?: string | null) => (value ? value.replace('T', ' ').slice(0, 16) : '-');

/** 2026-11-27(T...) → 2026-11-27 */
const formatDate = (value?: string | null) => (value ? value.slice(0, 10) : '-');

/** 상태별 안내 문구 - 작업지시 화면의 안내 배너와 같은 역할 */
const getBannerInfo = (status: string): { variant: string; text: string } => {
  switch (status as ShipmentOrderStatus) {
    case 'DONE':
      return { variant: 'done', text: '출고가 완료된 출고지시서입니다' };
    case 'PROGRESS':
      return { variant: 'progress', text: '출고 진행 중입니다 — 남은 품목을 확인해 주세요' };
    case 'DELAY':
      return { variant: 'delay', text: '출고가 지연되고 있습니다 — 담당자에게 확인해 주세요' };
    case 'WAIT':
    default:
      return { variant: 'wait', text: '출고 대기 중인 출고지시서입니다' };
  }
};

export function WorkShipmentOrderListPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const zone = searchParams.get('zone') ?? '';

  /* ── 목록 ── */
  const [orders, setOrders] = useState<ShipmentOrderListResponse[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [pageNo, setPageNo] = useState(0);
  const [isLastPage, setIsLastPage] = useState(true);
  const [listLoading, setListLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  /* ── 상세 (selectedOrder 가 있으면 상세 화면) ── */
  const [selectedOrder, setSelectedOrder] = useState<ShipmentOrderListResponse | null>(null);
  const [detail, setDetail] = useState<ShipmentOrderResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);

  // 상세를 빠르게 바꿔 열 때 늦게 도착한 이전 응답이 덮어쓰지 않도록
  const detailRequestRef = useRef(0);

  /* ── 목록 조회 (내 출고지시서: 완료되지 않은 건 전체) ── */
  const loadOrders = useCallback(async (targetPage: number, silent = false) => {
    if (targetPage === 0) {
      if (!silent) setListLoading(true);
    } else {
      setIsLoadingMore(true);
    }

    try {
      const res = await ShipmentOrderApi.getMyList({ page: targetPage, size: PAGE_SIZE });
      const pageData = res.data;

      setOrders((prev) => (targetPage === 0 ? pageData.content : [...prev, ...pageData.content]));
      setPageNo(pageData.number);
      setIsLastPage(pageData.last);
      setTotalElements(pageData.totalElements);
      setListError(null);
    } catch (err) {
      console.error('출고지시서 목록을 불러오지 못했습니다.', err);
      setListError(getErrorMessage(err, '출고지시서 목록을 불러오지 못했습니다.'));
    } finally {
      setListLoading(false);
      setIsLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (!isValidWorkZone(zone)) return;
    loadOrders(0);
  }, [zone, loadOrders]);

  /* ── 상세 조회 ── */
  const loadDetail = useCallback(async (shipId: string, silent = false) => {
    const requestId = ++detailRequestRef.current;
    if (!silent) {
      setDetailLoading(true);
      setDetailError(null);
    }

    try {
      const res = await ShipmentOrderApi.getDetail(shipId);
      if (requestId !== detailRequestRef.current) return;
      if (!res.data) throw new Error('empty shipment order detail');
      setDetail(res.data);
      setDetailError(null);
    } catch (err) {
      if (requestId !== detailRequestRef.current) return;
      console.error('출고지시서 상세를 불러오지 못했습니다.', err);
      if (silent) {
        // 조용한 새로고침 실패면 이전 상세를 유지
        setNotice('최신 상태를 불러오지 못했습니다. 새로고침해 주세요.');
      } else {
        setDetailError(getErrorMessage(err, '출고지시서 상세를 불러오지 못했습니다.'));
      }
    } finally {
      if (requestId === detailRequestRef.current && !silent) setDetailLoading(false);
    }
  }, []);

  const openDetail = (order: ShipmentOrderListResponse) => {
    setSelectedOrder(order);
    setDetail(null);
    setDetailError(null);
    loadDetail(order.shipId);
  };

  const closeDetail = () => {
    detailRequestRef.current += 1; // 진행 중인 상세 응답은 무시
    setSelectedOrder(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    // 완료된 출고지시서가 목록에서 빠지도록 조용히 다시 불러온다
    loadOrders(0, true);
  };

  /* ── 자동으로 사라지는 안내 ── */
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const viewMode: ViewMode = selectedOrder === null ? 'list' : 'detail';

  // 화면이 바뀌면 맨 위부터 보이게
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [viewMode]);

  /* ── 상세 파생 값 ── */

  // 단위별 총 지시수량 (단위가 섞여 있어도 "100 KG, 20 EA"처럼 나눠서 표시)
  const totalQtyLabel = useMemo(() => {
    if (!detail) return '';
    const totals = new Map<string, number>();
    detail.lines.forEach((line) => {
      totals.set(line.unit, roundQty((totals.get(line.unit) ?? 0) + toQty(line.instructQty)));
    });
    return Array.from(totals.entries())
      .map(([unit, qty]) => `${qty.toLocaleString()} ${unit}`)
      .join(', ');
  }, [detail]);

  // 출고 확정(스캔)된 LOT 전체 - 최근 스캔 순
  const confirmedLots = useMemo(() => {
    if (!detail) return [];
    return detail.lines
      .flatMap((line) =>
        (line.lots ?? []).map((lot) => ({ ...lot, itemNm: line.itemNm, unit: line.unit, lineId: line.shipOrderLineId })),
      )
      .sort((a, b) => (b.scannedAt ?? '').localeCompare(a.scannedAt ?? ''));
  }, [detail]);

  if (!isValidWorkZone(zone)) {
    return <Navigate to="/work" replace />;
  }

  const isFoodZone = zone === '1';
  const zoneLabel = isFoodZone ? '식품동' : '섬유동';
  const zoneVariant = isFoodZone ? 'food' : 'crop';

  const handleBack = () => {
    if (viewMode === 'detail') closeDetail();
    else navigate(`/work/home?zone=${encodeURIComponent(zone)}`);
  };

  const backLabel = viewMode === 'detail' ? '← 목록' : '← 돌아가기';

  /* ── 목록 화면 ── */
  const renderListView = () => (
    <div className="woListView">
      <div className="woListHead">
        <div>
          <h1>출고지시서 목록</h1>
          <p>내게 배정된 출고 대상 {totalElements.toLocaleString()}건</p>
        </div>
        <button type="button" className="woRefreshBtn" onClick={() => loadOrders(0)} disabled={listLoading}>
          <ArrowPathIcon className={listLoading ? 'woSpin' : ''} aria-hidden="true" />
          새로고침
        </button>
      </div>

      {listLoading && orders.length === 0 ? (
        <div className="woState">
          <span className="woSpinner" aria-hidden="true" />
          <p>출고지시서를 불러오는 중...</p>
        </div>
      ) : listError && orders.length === 0 ? (
        <div className="woState woState--error">
          <ExclamationTriangleIcon className="woStateIcon" aria-hidden="true" />
          <p>{listError}</p>
          <button type="button" className="workScanCancelBtn" onClick={() => loadOrders(0)}>
            다시 불러오기
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="woState">
          <ClipboardDocumentListIcon className="woStateIcon" aria-hidden="true" />
          <p>배정된 출고지시서가 없습니다.</p>
        </div>
      ) : (
        <>
          {listError && <div className="workOrderNextStepBanner workOrderNextStepBanner--error">{listError}</div>}

          <div className="woCardList">
            {orders.map((order) => (
              <button
                key={order.shipId}
                type="button"
                className="woCard"
                onClick={() => openDetail(order)}
                aria-label={`${order.shipId} 상세 보기`}
              >
                <div className="woCardMain">
                  <div className="woCardTop">
                    <span className="workOrderId">{order.shipId}</span>
                    <span className={`workOrderStatusChip workOrderStatusChip--${order.status}`}>
                      {getStatusLabel(order.status)}
                    </span>
                  </div>

                  <div className="woCardItems">{order.bpNm || '거래처 미지정'}</div>

                  <div className="woCardMeta">
                    <span>출고일 {formatDate(order.shipDate)}</span>
                    {order.orderCode && <span>수주 {order.orderCode}</span>}
                    <span>{order.lineCount.toLocaleString()}개 품목</span>
                    <span>지시수량 {toQty(order.totalInstructQty).toLocaleString()}</span>
                    {order.managerNm && <span>담당 {order.managerNm}</span>}
                  </div>
                </div>
                <ChevronRightIcon className="woCardChevron" aria-hidden="true" />
              </button>
            ))}
          </div>

          {!isLastPage && (
            <button
              type="button"
              className="woMoreBtn"
              onClick={() => loadOrders(pageNo + 1)}
              disabled={isLoadingMore}
            >
              {isLoadingMore ? '불러오는 중...' : '더 보기'}
            </button>
          )}
        </>
      )}
    </div>
  );

  /* ── 상세 화면 ── */
  const renderDetailView = () => {
    if (!selectedOrder) return null;

    if (detailLoading && !detail) {
      return (
        <div className="woState">
          <span className="woSpinner" aria-hidden="true" />
          <p>출고지시서를 불러오는 중...</p>
        </div>
      );
    }

    if (detailError && !detail) {
      return (
        <div className="woState woState--error">
          <ExclamationTriangleIcon className="woStateIcon" aria-hidden="true" />
          <p>{detailError}</p>
          <div className="workScanActionRow">
            <button type="button" className="workScanCancelBtn" onClick={closeDetail}>
              목록으로
            </button>
            <button type="button" className="workScanSubmitBtn" onClick={() => loadDetail(selectedOrder.shipId)}>
              다시 불러오기
            </button>
          </div>
        </div>
      );
    }

    if (!detail) return null;

    const banner = getBannerInfo(detail.status);

    return (
      <div className="workOutboundResult">
        {/* ① 출고지시서 요약 카드 */}
        <div className="workOutboundSummaryCard">
          <div className="workOutboundCardHead">
            <span className="workOutboundId">{detail.shipId}</span>
            <span className={`workOutboundStatusChip workOutboundStatusChip--${detail.status}`}>
              {getStatusLabel(detail.status)}
            </span>
          </div>

          <h2>{detail.bpNm || '거래처 미지정'}</h2>

          <div className="workOutboundInfoGrid">
            <div className="workOutboundInfoItem">
              <span>수주번호</span>
              <strong>{detail.orderCode || '-'}</strong>
            </div>
            <div className="workOutboundInfoItem">
              <span>납기일</span>
              <strong>{formatDate(detail.dueDate)}</strong>
            </div>
            <div className="workOutboundInfoItem">
              <span>출고일</span>
              <strong>{formatDate(detail.shipDate)}</strong>
            </div>
            <div className="workOutboundInfoItem">
              <span>담당자</span>
              <strong>{detail.managerNm || '미지정'}</strong>
            </div>
          </div>

          <div className="workOutboundQtyRow">
            <span>총 지시수량 ({detail.lines.length.toLocaleString()}개 품목)</span>
            <strong>{totalQtyLabel || '-'}</strong>
          </div>
        </div>

        {/* 상태 안내 배너 */}
        <div className={`workOutboundBanner workOutboundBanner--${banner.variant}`}>{banner.text}</div>

        {/* ② 출고 품목 */}
        <div className="workOutboundLinesSection">
          <div className="workOutboundLinesLabel">
            출고 품목
            <button
              type="button"
              className="woRefreshBtn workOutboundRefreshBtn"
              onClick={() => loadDetail(detail.shipId, true)}
              disabled={detailLoading}
            >
              <ArrowPathIcon className={detailLoading ? 'woSpin' : ''} aria-hidden="true" />
              새로고침
            </button>
          </div>

          {detail.lines.length === 0 ? (
            <div className="workOutboundLinesEmpty">등록된 출고 품목이 없습니다.</div>
          ) : (
            <div className="workOutboundLineList">
              {detail.lines.map((line) => {
                const instructedQty = toQty(line.instructQty);
                const scannedQty = getScannedQty(line);
                const remainingQty = getRemainingQty(line);
                const percent = instructedQty > 0 ? Math.min(100, (scannedQty / instructedQty) * 100) : 0;
                const isDone = remainingQty <= 0 && instructedQty > 0;

                return (
                  <div
                    className={`workOutboundItemCard ${isDone ? 'workOutboundItemCard--done' : ''}`}
                    key={line.shipOrderLineId}
                  >
                    <div className="workOutboundItemHeader">
                      <div className="workOutboundItemIdentity">
                        <strong className="workOutboundItemName">{line.itemNm}</strong>
                        <span className="workOutboundItemCode">
                          {line.itemCode} · {line.unit}
                        </span>
                      </div>

                      <div className="workOutboundItemQuantity">
                        {scannedQty.toLocaleString()} <span>/ </span>
                        {instructedQty.toLocaleString()}
                        {line.unit}
                      </div>
                    </div>

                    <div
                      className="workOutboundProgressTrack"
                      role="progressbar"
                      aria-label={`${line.itemNm} 출고 진행률`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(percent)}
                    >
                      <div className="workOutboundProgressFill" style={{ width: `${percent}%` }} />
                    </div>

                    <div className="workOutboundItemMessage">
                      {isDone
                        ? '출고 완료'
                        : `잔여 ${remainingQty.toLocaleString()}${line.unit}` +
                          ((line.lots?.length ?? 0) > 0 ? ` · 출고확정 LOT ${line.lots.length}건` : '')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ③ 출고 확정된 LOT */}
        <div className="workOutboundLinesSection">
          <div className="workOutboundLinesLabel">
            출고 확정 LOT
            <span className="workOutboundLotCount">{confirmedLots.length.toLocaleString()}건</span>
          </div>

          {confirmedLots.length === 0 ? (
            <div className="workOutboundLotEmpty">아직 출고 확정된 LOT가 없습니다.</div>
          ) : (
            <ul className="workOutboundLotList">
              {confirmedLots.map((lot) => (
                <li className="workOutboundLotRow" key={`${lot.lineId}-${lot.boxCode}-${lot.lotCode}`}>
                  <span className="workOutboundLotBadge">확정</span>
                  <span className="workOutboundLotCodes">
                    <span className="workOutboundLotCode">{lot.lotCode}</span>
                    <span className="workOutboundLotSub">
                      박스 {lot.boxCode || '-'} · {formatDateTime(lot.scannedAt)}
                    </span>
                  </span>
                  <span className="workOutboundLotItem">{lot.itemNm}</span>
                  <span className="workOutboundLotQty">
                    {toQty(lot.qty).toLocaleString()}
                    {lot.unit}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="workTabletPage">
      <div className="workScanPanel">
        <div className={`workScanContainer workScanContainer--${zoneVariant}`}>
          <div className="workScanTopBar">
            <button type="button" className="workScanHomeBtn" onClick={handleBack}>
              {backLabel}
            </button>
          </div>

          <div className="workScanMain">
            <div className="workTabletScanHeader">
              <span className={`workTabletScanZoneBadge workTabletScanZoneBadge--${zoneVariant}`}>
                <MapPinIcon aria-hidden="true" />
                {zoneLabel}
              </span>
              <ChevronRightIcon className="workTabletScanArrow" aria-hidden="true" />
              <span className={`workTabletScanProcessBadge workTabletScanProcessBadge--${zoneVariant}`}>
                출고처리
              </span>
            </div>

            {viewMode === 'list' && renderListView()}
            {viewMode === 'detail' && renderDetailView()}
          </div>

          {notice && <div className="workOrderWarnToast">{notice}</div>}
        </div>
      </div>
    </div>
  );
}
