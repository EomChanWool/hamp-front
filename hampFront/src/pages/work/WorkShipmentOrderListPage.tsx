import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArchiveBoxIcon,
  ArrowPathIcon,
  ChevronRightIcon,
  ClipboardDocumentListIcon,
  ExclamationTriangleIcon,
  MapPinIcon,
  QrCodeIcon,
} from '@heroicons/react/24/outline';
import axios from 'axios';
import {
  SHIPMENT_STATUS_LABEL,
  ShipmentOrderApi,
  type ShipmentOrderLineResponse,
  type ShipmentOrderListResponse,
  type ShipmentOrderLotScanResponse,
  type ShipmentOrderResponse,
  type ShipmentOrderStatus,
} from '@/api/ShipmentOrder';
import { isValidWorkZone } from '@/utils/common';
import { useNativeQrScan } from '@/hooks/useNativeQrScan';
import '@/pages/work/WorkTabletHome.css';
import '@/pages/work/WorkTabletScan.css';
import '@/pages/work/WorkOrderEntry.css';
import '@/pages/work/WorkOrderListPage.css';
import '@/pages/work/WorkShipmentOrderListPage.css';

/* ================================================================
   태블릿 출고처리 - 출고지시서 목록 → 상세 → 박스 스캔 → 출고 확정
   - 목록: GET /shipment-orders/my (내 출고지시서, 완료되지 않은 건 전체)
   - 상세: GET /shipment-orders/{shipId}
   - 박스 라벨 스캔: GET /shipment-orders/{shipId}/scan-box?code=
       · 미리보기 전용(서버 저장 안 함) → 화면에 "스캔 대기" 목록으로 쌓는다
       · 방금 찍은 라벨(품목 / LOT / 박스 / 수량)을 상단 미리보기 카드로 보여준다
   - 출고 확정: POST /shipment-orders/scan/confirm { shipId, boxCodes }
       · 성공하면 응답(최신 출고지시서)으로 상세를 바로 갱신하고 스캔 대기 목록을 비운다
       · 전량 스캔이 끝나면 서버가 CONFIRMED(승인대기)로 바꾼다 → 관리자 웹에서 승인해야 DONE
   - CONFIRMED(승인대기) / DONE(완료) 건은 스캔·확정 불가 (조회만)
   - 스캔 UX 는 작업지시 전처리 화면(WorkOrderListPage > PretreatmentView)과 같은 구성/클래스를 쓴다
     (키보드형 스캐너 입력칸 + 앱 카메라 스캔 + 스캔 대기 프레임 + 연속 스캔 큐)
================================================================ */

type ViewMode = 'list' | 'detail';

/** 스캔 대기(미확정) 박스 - 미리보기 응답 + 화면에서 찍은 시각 */
interface PendingBox extends ShipmentOrderLotScanResponse {
  /** 태블릿에서 스캔한 시각 (HH:mm:ss) */
  scannedAt: string;
}

const PAGE_SIZE = 10;

/** 수량 비교 허용오차 (소수 연산 오차용) */
const QTY_EPS = 0.0001;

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

/** 지금 시각 HH:mm:ss (스캔 대기 목록 표시용) */
const nowTime = () => {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
};

/** 이미 출고 확정된 박스 코드 */
const getConfirmedBoxCodes = (detail: ShipmentOrderResponse | null) =>
  new Set(
    (detail?.lines ?? []).flatMap((line) => (line.lots ?? []).map((lot) => lot.boxCode).filter(Boolean)),
  );

/** 스캔/출고 확정이 가능한 상태인지 (승인대기·완료 건은 불가) */
const isScannable = (status: string) => status !== 'DONE' && status !== 'CONFIRMED';

/** 스캔 불가 상태일 때 안내 문구 */
const getNotScannableMessage = (status: string) =>
  status === 'CONFIRMED'
    ? '전량 스캔이 끝나 관리자 승인 대기 중인 출고지시서입니다.'
    : '출고가 완료된 출고지시서입니다.';

/** 상태별 안내 문구 - 작업지시 화면의 안내 배너와 같은 역할 */
const getBannerInfo = (status: string): { variant: string; text: string } => {
  switch (status as ShipmentOrderStatus) {
    case 'DONE':
      return { variant: 'done', text: '출고가 완료된 출고지시서입니다' };
    case 'CONFIRMED':
      return { variant: 'confirmed', text: '전량 스캔이 완료되었습니다 — 관리자 승인 대기 중입니다' };
    case 'PROGRESS':
      return { variant: 'progress', text: '출고 진행 중입니다 — 남은 품목의 박스 라벨을 스캔해 주세요' };
    case 'DELAY':
      return { variant: 'delay', text: '출고가 지연되고 있습니다 — 담당자에게 확인해 주세요' };
    case 'WAIT':
    default:
      return { variant: 'wait', text: '출고 대기 중입니다 — 박스 라벨을 스캔한 뒤 출고 확정을 눌러 주세요' };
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

  /* ── 박스 스캔 (미리보기) ── */
  const [codeInput, setCodeInput] = useState('');
  /** 처리 대기 + 처리 중인 스캔 건수 (스캐너로 연속으로 찍으면 1보다 커질 수 있음) */
  const [pendingScans, setPendingScans] = useState(0);
  const isScanning = pendingScans > 0;
  /** 스캔은 됐지만 아직 출고 확정 전인 박스 (최근 스캔이 위) */
  const [pendingBoxes, setPendingBoxes] = useState<PendingBox[]>([]);
  /** 방금 찍은 라벨 (미리보기 카드) */
  const [lastPreview, setLastPreview] = useState<PendingBox | null>(null);
  const [scanFailure, setScanFailure] = useState<string | null>(null);

  /* ── 출고 확정 ── */
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // 상세를 빠르게 바꿔 열 때 늦게 도착한 이전 응답이 덮어쓰지 않도록
  const detailRequestRef = useRef(0);

  /* ── 스캔 처리용 ref ──
     - activeShipIdRef : 지금 열려 있는 출고지시서 (다른 건으로 바뀐 뒤 도착한 스캔 응답은 버린다)
     - detailRef       : 최신 상세 (스캔 응답 검증용)
     - acceptedCodesRef: 스캔 대기 목록에 들어간 박스 코드 (state 반영 전에도 중복을 막기 위해 동기 관리)
     - inflightCodesRef: 큐에 들어가 처리 중인 코드
     - scanGenRef      : 상세를 닫거나 바꾸면 +1 → 이전 큐의 결과/카운트는 무시 */
  const activeShipIdRef = useRef<string | null>(null);
  const detailRef = useRef<ShipmentOrderResponse | null>(detail);
  detailRef.current = detail;
  const acceptedCodesRef = useRef<Set<string>>(new Set());
  const inflightCodesRef = useRef<Set<string>>(new Set());
  const scanGenRef = useRef(0);
  const scanChain = useRef<Promise<void>>(Promise.resolve());
  const confirmingRef = useRef(false);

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

  /** 스캔/확정 상태 초기화 (상세를 열거나 닫을 때) */
  const resetScanState = useCallback(() => {
    scanGenRef.current += 1;
    scanChain.current = Promise.resolve();
    acceptedCodesRef.current = new Set();
    inflightCodesRef.current = new Set();
    confirmingRef.current = false;
    setCodeInput('');
    setPendingScans(0);
    setPendingBoxes([]);
    setLastPreview(null);
    setScanFailure(null);
    setIsConfirming(false);
    setConfirmError(null);
    setToast(null);
  }, []);

  const openDetail = (order: ShipmentOrderListResponse) => {
    resetScanState();
    activeShipIdRef.current = order.shipId;
    setSelectedOrder(order);
    setDetail(null);
    setDetailError(null);
    loadDetail(order.shipId);
  };

  const closeDetail = () => {
    detailRequestRef.current += 1; // 진행 중인 상세 응답은 무시
    activeShipIdRef.current = null;
    resetScanState();
    setSelectedOrder(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    // 완료된 출고지시서가 목록에서 빠지도록 조용히 다시 불러온다
    loadOrders(0, true);
  };

  /* ── 상세가 갱신되면 이미 확정된 박스는 스캔 대기 목록에서 뺀다 (다른 태블릿에서 먼저 확정한 경우 등) ── */
  useEffect(() => {
    if (!detail) return;
    const confirmed = getConfirmedBoxCodes(detail);
    if (confirmed.size === 0) return;
    setPendingBoxes((prev) => {
      const next = prev.filter((box) => !confirmed.has(box.boxCode));
      if (next.length === prev.length) return prev;
      acceptedCodesRef.current = new Set(next.map((box) => box.boxCode));
      return next;
    });
    setLastPreview((prev) => (prev && confirmed.has(prev.boxCode) ? null : prev));
  }, [detail]);

  /* ── 승인대기/완료로 바뀌면 남은 스캔 대기 박스는 비운다 (다른 태블릿에서 먼저 전량 확정한 경우 등) ──
     스캔 섹션이 숨겨진 상태로 대기 박스가 남아 있으면 뒤로 가기 시 확인창이 잘못 뜬다 */
  useEffect(() => {
    if (!detail || isScannable(detail.status)) return;
    scanGenRef.current += 1; // 처리 중이던 스캔 결과는 무시
    scanChain.current = Promise.resolve();
    acceptedCodesRef.current = new Set();
    inflightCodesRef.current = new Set();
    setPendingScans(0);
    setPendingBoxes([]);
    setLastPreview(null);
    setCodeInput('');
  }, [detail]);

  /* ── 자동으로 사라지는 안내 ── */
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!scanFailure) return;
    const timer = setTimeout(() => setScanFailure(null), 5000);
    return () => clearTimeout(timer);
  }, [scanFailure]);

  /* ── 박스 라벨 스캔 (미리보기) ──
     - 한 건씩 독립 호출. 실패(형식 오류 / 다른 출고지시서 / 이미 출고된 박스 등)는 알림만 띄우고 목록은 그대로
     - 스캐너로 연속으로 찍어도 순서가 꼬이지 않게 promise chain 으로 한 건씩 처리 */
  const processScan = useCallback(async (shipId: string, code: string): Promise<boolean> => {
    setScanFailure(null);
    try {
      const res = await ShipmentOrderApi.scanBox(shipId, code);
      if (activeShipIdRef.current !== shipId) return false;
      const data = res.data;
      if (!data) throw new Error('empty scan-box response');

      const line = detailRef.current?.lines.find((l) => l.shipOrderLineId === data.shipOrderLineId);
      if (!line) {
        setScanFailure(`${code} · 이 출고지시서의 출고 품목과 맞지 않는 박스입니다.`);
        return false;
      }

      // 서버가 코드 형식을 정리해서 돌려줄 수 있으므로 응답 boxCode 기준으로 한 번 더 중복 확인
      const boxCode = data.boxCode || code;
      if (acceptedCodesRef.current.has(boxCode)) {
        setScanFailure(`${boxCode} · 이미 스캔한 박스입니다.`);
        return false;
      }
      if (getConfirmedBoxCodes(detailRef.current).has(boxCode)) {
        setScanFailure(`${boxCode} · 이미 출고 확정된 박스입니다.`);
        return false;
      }

      const box: PendingBox = { ...data, boxCode, scannedAt: nowTime() };
      acceptedCodesRef.current.add(boxCode);
      setPendingBoxes((prev) => [box, ...prev]);
      setLastPreview(box);
      setConfirmError(null);
      setToast(`${box.itemNm} · ${toQty(box.qty).toLocaleString()}${box.unit} 스캔됨`);
      return true;
    } catch (err) {
      if (activeShipIdRef.current !== shipId) return false;
      setScanFailure(`${code} · ${getErrorMessage(err, '박스 라벨을 확인하지 못했습니다.')}`);
      return false;
    }
  }, []);

  const enqueueScan = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      const shipId = activeShipIdRef.current;
      const current = detailRef.current;
      if (!shipId || !current) return;

      if (!isScannable(current.status)) {
        setScanFailure(getNotScannableMessage(current.status));
        return;
      }
      if (confirmingRef.current) {
        setScanFailure('출고 확정 처리 중에는 스캔할 수 없습니다.');
        return;
      }
      // 이 화면에서 이미 찍었거나 처리 중인 박스면 서버 호출 없이 안내
      if (acceptedCodesRef.current.has(code) || inflightCodesRef.current.has(code)) {
        setScanFailure(`${code} · 이미 스캔한 박스입니다.`);
        return;
      }
      if (getConfirmedBoxCodes(current).has(code)) {
        setScanFailure(`${code} · 이미 출고 확정된 박스입니다.`);
        return;
      }

      const gen = scanGenRef.current;
      const inflight = inflightCodesRef.current;
      inflight.add(code);
      setPendingScans((n) => n + 1);

      scanChain.current = scanChain.current
        .then(() => (gen === scanGenRef.current ? processScan(shipId, code) : false))
        .then(() => undefined)
        .catch(() => undefined)
        .finally(() => {
          inflight.delete(code);
          if (gen === scanGenRef.current) setPendingScans((n) => Math.max(n - 1, 0));
        });
    },
    [processScan],
  );

  /** 라벨 번호 직접 입력 → 스캔 (키보드형 스캐너는 마지막에 Enter 를 보내므로 그대로 동작) */
  const submitCodeInput = () => {
    const code = codeInput.trim();
    if (!code) return;
    setCodeInput('');
    enqueueScan(code);
  };

  // 앱(네이티브) 카메라 스캔
  const { isNative, startScan } = useNativeQrScan(async (barcode) => {
    enqueueScan(barcode);
  });

  /** 스캔 대기 목록에서 한 박스 빼기 */
  const removePendingBox = (boxCode: string) => {
    acceptedCodesRef.current.delete(boxCode);
    setPendingBoxes((prev) => prev.filter((box) => box.boxCode !== boxCode));
    setLastPreview((prev) => (prev?.boxCode === boxCode ? null : prev));
    setConfirmError(null);
  };

  /** 스캔 대기 목록 전체 비우기 */
  const clearPendingBoxes = () => {
    if (pendingBoxes.length === 0) return;
    if (!window.confirm(`스캔한 박스 ${pendingBoxes.length}개를 모두 지우시겠습니까?`)) return;
    acceptedCodesRef.current = new Set();
    setPendingBoxes([]);
    setLastPreview(null);
    setConfirmError(null);
  };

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

  // 라인별 스캔 대기 수량 / 박스 수
  const pendingByLine = useMemo(() => {
    const map = new Map<number, { count: number; qty: number }>();
    pendingBoxes.forEach((box) => {
      const prev = map.get(box.shipOrderLineId) ?? { count: 0, qty: 0 };
      map.set(box.shipOrderLineId, { count: prev.count + 1, qty: roundQty(prev.qty + toQty(box.qty)) });
    });
    return map;
  }, [pendingBoxes]);

  // 스캔 대기 수량이 잔여 수량보다 많은 라인
  const overLines = useMemo(() => {
    if (!detail) return [];
    return detail.lines.filter((line) => {
      const pending = pendingByLine.get(line.shipOrderLineId)?.qty ?? 0;
      return pending > getRemainingQty(line) + QTY_EPS;
    });
  }, [detail, pendingByLine]);

  // 스캔 대기 합계 (단위별)
  const pendingTotalLabel = useMemo(() => {
    const totals = new Map<string, number>();
    pendingBoxes.forEach((box) => {
      totals.set(box.unit, roundQty((totals.get(box.unit) ?? 0) + toQty(box.qty)));
    });
    return Array.from(totals.entries())
      .map(([unit, qty]) => `${qty.toLocaleString()} ${unit}`)
      .join(', ');
  }, [pendingBoxes]);

  /* ── 출고 확정 ── */
  const handleConfirm = async () => {
    if (!detail || pendingBoxes.length === 0 || isConfirming || isScanning) return;

    const summaryText = detail.lines
      .filter((line) => pendingByLine.has(line.shipOrderLineId))
      .map((line) => {
        const p = pendingByLine.get(line.shipOrderLineId)!;
        return `${line.itemNm} · 박스 ${p.count}개 · ${p.qty.toLocaleString()}${line.unit}`;
      })
      .join('\n');

    const overText =
      overLines.length > 0
        ? `\n\n⚠ 잔여 수량보다 많이 스캔한 품목이 있습니다.\n${overLines.map((l) => `- ${l.itemNm}`).join('\n')}`
        : '';

    if (
      !window.confirm(
        `아래 박스 ${pendingBoxes.length}개를 출고 확정하시겠습니까?\n\n${summaryText}${overText}\n\n확정 후에는 되돌릴 수 없습니다.`,
      )
    ) {
      return;
    }

    const shipId = detail.shipId;
    const boxCodes = pendingBoxes.map((box) => box.boxCode);

    setIsConfirming(true);
    confirmingRef.current = true;
    setConfirmError(null);
    setScanFailure(null);

    try {
      const res = await ShipmentOrderApi.confirmScan({ shipId, boxCodes });
      if (activeShipIdRef.current !== shipId) return;

      acceptedCodesRef.current = new Set();
      setPendingBoxes([]);
      setLastPreview(null);

      if (res.data) {
        detailRequestRef.current += 1; // 진행 중이던 이전 상세 응답이 덮어쓰지 않게
        setDetail(res.data);
        setToast(
          res.data.status === 'CONFIRMED'
            ? `박스 ${boxCodes.length}개 확정 — 전량 스캔 완료, 관리자 승인 대기로 넘어갔습니다.`
            : `박스 ${boxCodes.length}개 출고가 확정되었습니다.`,
        );
      } else {
        setToast(`박스 ${boxCodes.length}개 출고가 확정되었습니다.`);
        await loadDetail(shipId, true);
      }
    } catch (err) {
      if (activeShipIdRef.current !== shipId) return;
      setConfirmError(getErrorMessage(err, '출고 확정 처리에 실패했습니다.'));
      // 다른 태블릿에서 먼저 확정했을 수 있으니 서버 기준으로 맞춘다 (이미 확정된 박스는 대기 목록에서 빠짐)
      loadDetail(shipId, true);
    } finally {
      if (activeShipIdRef.current === shipId) setIsConfirming(false);
      confirmingRef.current = false;
    }
  };

  if (!isValidWorkZone(zone)) {
    return <Navigate to="/work" replace />;
  }

  const isFoodZone = zone === '1';
  const zoneLabel = isFoodZone ? '식품동' : '섬유동';
  const zoneVariant = isFoodZone ? 'food' : 'crop';

  const handleBack = () => {
    if (viewMode === 'detail') {
      if (isConfirming) return;
      if (
        (pendingBoxes.length > 0 || isScanning) &&
        !window.confirm('출고 확정하지 않은 스캔 박스가 있습니다. 저장하지 않고 나가시겠습니까?')
      ) {
        return;
      }
      closeDetail();
    } else {
      navigate(`/work/home?zone=${encodeURIComponent(zone)}`);
    }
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

  /* ── 박스 스캔 섹션 (스캐너 입력 + 카메라 + 방금 찍은 라벨 미리보기) ── */
  const renderScanSection = (current: ShipmentOrderResponse) => {
    const previewLine = lastPreview
      ? current.lines.find((line) => line.shipOrderLineId === lastPreview.shipOrderLineId)
      : undefined;
    const isPreviewOver = previewLine ? overLines.some((l) => l.shipOrderLineId === previewLine.shipOrderLineId) : false;

    return (
      <div className="workOutboundLinesSection">
        <div className="workOutboundLinesLabel">
          박스 라벨 스캔
          {isScanning && <span className="workShipScanBusy">처리 중 {pendingScans}건</span>}
        </div>

        {scanFailure && (
          <div className="workPtScanFail" role="alert">
            <span>{scanFailure}</span>
            <button type="button" aria-label="닫기" onClick={() => setScanFailure(null)}>
              ✕
            </button>
          </div>
        )}

        {/* 라벨 번호 직접 입력 / 키보드형 스캐너 입력칸 */}
        <div className="workPtScanInput">
          <input
            type="text"
            value={codeInput}
            placeholder="박스 라벨 번호 입력 또는 스캐너로 스캔"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            aria-label="박스 라벨 번호"
            disabled={isConfirming}
            onChange={(e) => setCodeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitCodeInput();
              }
            }}
          />
          {/* 스캔 처리 중에도 다음 라벨은 계속 입력 가능 (큐로 순서대로 처리) */}
          <button type="button" disabled={!codeInput.trim() || isConfirming} onClick={submitCodeInput}>
            {isScanning ? `처리 중(${pendingScans})` : '스캔'}
          </button>
        </div>

        {lastPreview ? (
          <>
            {/* 방금 찍은 라벨 미리보기 */}
            <div
              className={`workShipPreview ${isPreviewOver ? 'workShipPreview--over' : ''}`}
              aria-live="polite"
            >
              <div className="workShipPreviewHead">
                <span className="workShipPreviewBadge">방금 스캔</span>
                <span className="workShipPreviewTime">{lastPreview.scannedAt}</span>
              </div>
              <div className="workShipPreviewItem">
                <strong>{lastPreview.itemNm}</strong>
                <span>{lastPreview.itemCode}</span>
              </div>
              <div className="workShipPreviewGrid">
                <div className="workShipPreviewCell">
                  <span>박스</span>
                  <strong>{lastPreview.boxCode}</strong>
                </div>
                <div className="workShipPreviewCell">
                  <span>LOT</span>
                  <strong>{lastPreview.lotCode || '-'}</strong>
                </div>
                <div className="workShipPreviewCell workShipPreviewCell--qty">
                  <span>수량(추정)</span>
                  <strong>
                    {toQty(lastPreview.qty).toLocaleString()}
                    <small>{lastPreview.unit}</small>
                  </strong>
                </div>
              </div>
              {previewLine && (
                <div className="workShipPreviewFoot">
                  {isPreviewOver
                    ? `⚠ ${previewLine.itemNm} 잔여 ${getRemainingQty(previewLine).toLocaleString()}${previewLine.unit}보다 많이 스캔했습니다`
                    : `${previewLine.itemNm} 품목에 반영됩니다 · 잔여 ${getRemainingQty(previewLine).toLocaleString()}${previewLine.unit}`}
                </div>
              )}
            </div>

            {isNative && (
              <button
                type="button"
                className={`workPtCamBtn workPtCamBtn--${zoneVariant} workPtCamBtn--compact`}
                onClick={startScan}
                disabled={isConfirming}
                aria-label="QR 카메라로 스캔"
              >
                <QrCodeIcon aria-hidden="true" />
                박스 추가 스캔
              </button>
            )}
          </>
        ) : (
          <div className="workScanWaiting">
            <div className={`workScanTarget workScanTarget--${zoneVariant}`}>
              <span className="workScanTargetCorner workScanTargetCorner--tl" />
              <span className="workScanTargetCorner workScanTargetCorner--tr" />
              <span className="workScanTargetCorner workScanTargetCorner--bl" />
              <span className="workScanTargetCorner workScanTargetCorner--br" />
              <span className="workScanTargetLine" />
              <div className="workScanTargetLabel">
                <ArchiveBoxIcon className="workScanWaitingIconSvg" />
              </div>
            </div>
            <h1>스캔 대기 중</h1>
            <p>
              {pendingBoxes.length > 0
                ? `스캔한 박스 ${pendingBoxes.length}개가 확정 대기 중입니다. 계속 스캔하거나 출고 확정을 눌러 주세요.`
                : '출고할 박스의 라벨을 스캔하면 어떤 품목/LOT 인지 여기에 표시됩니다.'}
            </p>
            {isNative && (
              <button
                type="button"
                className={`workPtCamBtn workPtCamBtn--${zoneVariant}`}
                onClick={startScan}
                disabled={isConfirming}
                aria-label="QR 카메라로 스캔"
              >
                <QrCodeIcon aria-hidden="true" />
                QR 카메라로 스캔
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  /* ── 스캔 대기(미확정) 박스 목록 ── */
  const renderPendingSection = () => (
    <div className="workOutboundLinesSection">
      <div className="workOutboundLinesLabel">
        스캔한 박스 (확정 전)
        <span className="workOutboundLotCount">{pendingBoxes.length.toLocaleString()}개</span>
        {pendingBoxes.length > 0 && (
          <button
            type="button"
            className="workShipClearBtn"
            onClick={clearPendingBoxes}
            disabled={isConfirming}
          >
            전체 지우기
          </button>
        )}
      </div>

      {pendingBoxes.length === 0 ? (
        <div className="workOutboundLotEmpty">아직 스캔한 박스가 없습니다.</div>
      ) : (
        <ul className="workOutboundLotList">
          {pendingBoxes.map((box) => (
            <li
              className={`workOutboundLotRow workShipPendingRow ${lastPreview?.boxCode === box.boxCode ? 'workShipPendingRow--latest' : ''}`}
              key={box.boxCode}
            >
              <span className="workOutboundLotBadge workShipPendingBadge">대기</span>
              <span className="workOutboundLotCodes">
                <span className="workOutboundLotCode">{box.lotCode || '-'}</span>
                <span className="workOutboundLotSub">
                  박스 {box.boxCode} · {box.scannedAt}
                </span>
              </span>
              <span className="workOutboundLotItem">{box.itemNm}</span>
              <span className="workOutboundLotQty">
                {toQty(box.qty).toLocaleString()}
                {box.unit}
              </span>
              <button
                type="button"
                className="workShipRemoveBtn"
                onClick={() => removePendingBox(box.boxCode)}
                disabled={isConfirming}
                aria-label={`${box.boxCode} 삭제`}
              >
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  /* ── 하단 출고 확정 바 ── */
  const renderConfirmBar = () => (
    <div className="workShipConfirmBar">
      <div className="workShipConfirmSummary">
        <span>확정 대기 박스</span>
        <strong>
          {pendingBoxes.length.toLocaleString()}개{pendingTotalLabel ? ` · ${pendingTotalLabel}` : ''}
        </strong>
      </div>

      {overLines.length > 0 && (
        <div className="woEntryWarn">
          잔여 수량보다 많이 스캔한 품목이 있습니다: {overLines.map((l) => l.itemNm).join(', ')}
        </div>
      )}

      {confirmError && (
        <div className="workScanErrorMsg">
          {confirmError}
          <button
            type="button"
            className="woEntryRecheckBtn"
            onClick={() => detail && loadDetail(detail.shipId, true)}
            disabled={isConfirming}
          >
            상태 다시 확인
          </button>
        </div>
      )}

      <div className="workScanActionRow">
        <button
          type="button"
          className="workScanCancelBtn"
          onClick={clearPendingBoxes}
          disabled={isConfirming || pendingBoxes.length === 0}
        >
          스캔 비우기
        </button>
        <button
          type="button"
          className="workScanSubmitBtn woEntrySubmit--START"
          onClick={handleConfirm}
          disabled={isConfirming || isScanning || pendingBoxes.length === 0}
        >
          {isConfirming
            ? '확정 중...'
            : isScanning
              ? '스캔 처리 중...'
              : pendingBoxes.length > 0
                ? `출고 확정 (${pendingBoxes.length})`
                : '출고 확정'}
        </button>
      </div>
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
    const canScan = isScannable(detail.status);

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

        {/* ② 박스 라벨 스캔 (승인대기·완료 건은 숨김) */}
        {canScan && renderScanSection(detail)}

        {/* ③ 출고 품목 (확정 + 스캔 대기 진행률) */}
        <div className="workOutboundLinesSection">
          <div className="workOutboundLinesLabel">
            출고 품목
            <button
              type="button"
              className="woRefreshBtn workOutboundRefreshBtn"
              onClick={() => loadDetail(detail.shipId, true)}
              disabled={detailLoading || isConfirming}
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
                const pending = pendingByLine.get(line.shipOrderLineId);
                const pendingQty = pending?.qty ?? 0;
                const isOver = pendingQty > remainingQty + QTY_EPS;
                const isDone = remainingQty <= 0 && instructedQty > 0;

                const scannedPercent = instructedQty > 0 ? Math.min(100, (scannedQty / instructedQty) * 100) : 0;
                const pendingPercent =
                  instructedQty > 0 ? Math.min(100 - scannedPercent, (pendingQty / instructedQty) * 100) : 0;
                const isLatest = lastPreview?.shipOrderLineId === line.shipOrderLineId;

                let message: string;
                if (isDone) {
                  message = '출고 완료';
                } else {
                  message =
                    `잔여 ${remainingQty.toLocaleString()}${line.unit}` +
                    ((line.lots?.length ?? 0) > 0 ? ` · 출고확정 LOT ${line.lots.length}건` : '');
                  if (pending) {
                    message += ` · 스캔 대기 ${pending.count}박스 +${pendingQty.toLocaleString()}${line.unit}`;
                  }
                }

                return (
                  <div
                    className={[
                      'workOutboundItemCard',
                      isDone ? 'workOutboundItemCard--done' : '',
                      isLatest && !isDone ? 'workShipItemCard--latest' : '',
                      isOver ? 'workShipItemCard--over' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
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
                        {scannedQty.toLocaleString()}
                        {pendingQty > 0 && <em className="workShipPendingQty">+{pendingQty.toLocaleString()}</em>}
                        <span> / </span>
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
                      aria-valuenow={Math.round(scannedPercent)}
                    >
                      <div className="workOutboundProgressFill" style={{ width: `${scannedPercent}%` }} />
                      {pendingPercent > 0 && (
                        <div
                          className={`workShipProgressPending ${isOver ? 'workShipProgressPending--over' : ''}`}
                          style={{ width: `${pendingPercent}%` }}
                        />
                      )}
                    </div>

                    <div className={`workOutboundItemMessage ${isOver ? 'workShipItemMessage--over' : ''}`}>
                      {message}
                      {isOver && ' · 잔여 수량 초과'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ④ 스캔한 박스 (확정 전) */}
        {canScan && renderPendingSection()}

        {/* ⑤ 출고 확정된 LOT */}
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

        {/* ⑥ 하단 출고 확정 */}
        {canScan && renderConfirmBar()}
      </div>
    );
  };

  return (
    <div className="workTabletPage">
      <div className="workScanPanel">
        <div className={`workScanContainer workScanContainer--${zoneVariant}`}>
          <div className="workScanTopBar">
            <button type="button" className="workScanHomeBtn" onClick={handleBack} disabled={isConfirming}>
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

          {toast && <div className="workScanSuccessToast">{toast}</div>}

          {notice && !toast && <div className="workOrderWarnToast">{notice}</div>}
        </div>
      </div>
    </div>
  );
}
