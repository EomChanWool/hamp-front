import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArchiveBoxIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardDocumentListIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  MapPinIcon,
  QrCodeIcon,
} from '@heroicons/react/24/outline';
import axios from 'axios';
import { apiClient } from '@/api/apiClient';
import type { WorkOrderResponse } from '@/api/WorkOrder';
import { WorkPerformanceApi } from '@/api/WorkPerformance';
import type {
  FinishReadyLineResponse,
  WorkOrderPerformanceDefectRequest,
  WorkOrderPerformanceMaterialQtyRequest,
  WorkOrderPerformanceStatusResponse,
  WorkOrderProductionLineResponse,
} from '@/api/WorkPerformance';
import { WorkPretreatmentApi, WORK_PRETREATMENT_SCAN_ERROR_MESSAGE } from '@/api/WorkPretreatment';
import type { WorkPretreatmentDetailResponse } from '@/api/WorkPretreatment';
import { WorkDryingApi } from '@/api/WorkDrying';
import type { ItemOptionResponse } from '@/api/master/Item';
import { DefectApi, type DefectOptionResponse } from '@/api/master/Defect';
import { isValidWorkZone } from '@/utils/common';
import { useNativeQrScan } from '@/hooks/useNativeQrScan';
import '@/pages/work/WorkTabletHome.css';
import '@/pages/work/WorkTabletScan.css';
import '@/pages/work/WorkOrderEntry.css';
import '@/pages/work/WorkOrderListPage.css';

/* ================================================================
   타입 / 상수 / 헬퍼
   - 라인 카드: GET /work-performances/{workId}/production-lines
   - 입력 화면: GET /work-performances/lines/{workOrderLineId}/performance-status
     → POST start / finish
================================================================ */

type FinishInputType = 'OUTPUT' | 'DEFECT';
type LineStatus = 'WAIT' | 'PROGRESS' | 'DONE';
type EntryMode = 'START' | 'FINISH';
type ViewMode = 'list' | 'detail' | 'entry' | 'pretreat' | 'drying';

/** 화면 표시용 자재 내역 (전송용 payload 와 달리 이름/단위까지 들고 있음) */
interface MaterialSummary {
  itemCode: string;
  itemNm: string;
  unit: string;
  qty: number;
}

const PAGE_SIZE = 10;

/**
 * 작업지시를 운영하는 구역 (식품동)
 * 작업지시 API 에 구역 구분이 없어 조회하면 식품동 건이 그대로 내려온다 → 그 외 구역(섬유동)은 조회하지 않고 안내만 보여준다
 * TODO: 섬유동 작업지시를 운영하게 되면 백엔드에 구역 조건을 추가하고 이 제한을 제거
 */
const WORK_ORDER_ZONE = '1';

const STATUS_LABEL: Record<string, string> = {
  WAIT: '대기',
  PROGRESS: '진행중',
  DONE: '완료',
  DELAY: '지연',
  /** 화면 전용: 모든 생산라인이 완료됐지만 작업지시 자체는 아직 서버에서 완료 처리 전 */
  PRODUCED: '생산완료',
};

const ENTRY_LABEL: Record<EntryMode, string> = {
  START: '공정 시작',
  FINISH: '공정 종료',
};

const KEYPAD_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'back'];

const getErrorMessage = (err: unknown, fallback: string) =>
  (axios.isAxiosError(err) ? err.response?.data?.message : undefined) || fallback;

/** 백엔드 공통 응답의 에러 코드 */
const getErrorCode = (err: unknown): string | undefined =>
  axios.isAxiosError(err) ? err.response?.data?.code : undefined;

/** 입고라벨 스캔 실패 문구: 알려진 에러 코드 → 정해진 문구, 그 외 → 서버 message */
const getScanErrorMessage = (err: unknown, code: string) => {
  const errorCode = getErrorCode(err);
  const message =
    (errorCode && WORK_PRETREATMENT_SCAN_ERROR_MESSAGE[errorCode]) ||
    getErrorMessage(err, '입고라벨을 처리하지 못했습니다.');
  return `${code} · ${message}`;
};

/** 키패드 입력을 문자열에 반영 (소수점 1개, 최대 10자리) */
const applyKeypad = (prev: string, key: string) => {
  if (key === 'back') return prev.slice(0, -1);
  if (key === '.' && prev.includes('.')) return prev;
  if (prev.length >= 10) return prev;
  return prev + key;
};

/** 자재 요약을 한 줄로 ("자재A 10kg · 자재B 3ea") */
const formatMaterials = (list: MaterialSummary[]) =>
  list.map((m) => `${m.itemNm} ${m.qty.toLocaleString()}${m.unit}`).join(' · ');

/** 라인 카드 상태 배지 종류 */
type LineCardVariant = 'START' | 'FINISH' | 'PACK' | 'DONE' | 'LOCKED' | 'NONE';

/** 라인 카드 테두리/번호 색상 종류 */
type LineCardTone = LineStatus | 'LOCKED' | 'PACK';

/* ── 생산라인 현황(production-lines) 표시용 ── */

/** 생산라인 상태별 배지 문구 / 색상 */
const PRODUCTION_STATUS_META: Record<string, { label: string; variant: LineCardVariant; tone: LineCardTone }> = {
  LOCKED: { label: '잠김', variant: 'LOCKED', tone: 'LOCKED' },
  READY: { label: '대기 · 투입입력', variant: 'START', tone: 'WAIT' },
  PRODUCING: { label: '진행중 · 실적입력', variant: 'FINISH', tone: 'PROGRESS' },
  /** 최종공정(산출 입력)은 포장구역 PC 화면에서 한다 → 태블릿에서는 진입 불가 */
  AWAITING_PACK: { label: '포장대기 · PC입력', variant: 'PACK', tone: 'PACK' },
  DONE: { label: '완료', variant: 'DONE', tone: 'DONE' },
};

/** 상단 요약 칩 순서 */
const PRODUCTION_SUMMARY_ORDER: { status: string; label: string }[] = [
  { status: 'DONE', label: '완료' },
  { status: 'AWAITING_PACK', label: '포장대기' },
  { status: 'PRODUCING', label: '진행중' },
  { status: 'READY', label: '대기' },
  { status: 'LOCKED', label: '잠김' },
];

const getProductionMeta = (status: string) =>
  PRODUCTION_STATUS_META[status] ?? { label: status || '-', variant: 'NONE' as const, tone: 'WAIT' as const };

/**
 * 태블릿에서 입력 가능한 상태인지
 * - READY(투입 입력) / PRODUCING(실적 입력)만 태블릿에서 처리
 * - LOCKED / DONE 은 입력 불가
 */
const isOpenStatus = (status: string) => status === 'READY' || status === 'PRODUCING';

/* ── 전처리(탈각씨드) 라인 ── */

/**
 * 생산라인 현황 중 전처리 라인인지
 * 전처리 라인은 작업지시 라인이 없는 가상 라인이라 공정 입력 대신 QR 대기 화면으로 보낸다.
 * TODO: 백엔드 응답에 lineType 같은 구분 필드가 생기면 그걸로 교체
 */
const isPretreatmentLine = (pl: WorkOrderProductionLineResponse) => pl.operNm === '전처리';

/* ── 건조(건조헴프박) 라인 ── */

/**
 * 생산라인 현황 중 건조 라인인지
 * 건조는 일반 공정 입력(performance start/finish) 대신 전용 API(/drying/start, /drying/complete)를 쓴다.
 * TODO: 백엔드 응답에 lineType 같은 구분 필드가 생기면 그걸로 교체
 */
const isDryingLine = (pl: WorkOrderProductionLineResponse) => pl.operNm === '건조';

/* ── 포장구역 PC 산출 대기 라인 ──
   → "포장대기 · PC입력" 배지, 태블릿 진입 불가
   - 전처리 / 건조 라인은 태블릿 전용 화면에서 처리하므로 바꾸지 않는다
   TODO: 백엔드가 production-lines 에서 바로 AWAITING_PACK 을 주면 이 보정은 제거 */

/** 이 작업지시에서 PC 산출 대기 중인 품목코드 목록 */
const pickPcFinishItemCodes = (list: FinishReadyLineResponse[] | null | undefined, workId: string) =>
  new Set((list ?? []).filter((l) => l.workId === workId).map((l) => l.itemCode));

/** 품목코드 집합 비교용 키 */
const toItemCodeKey = (codes: Set<string>) => Array.from(codes).sort().join(',');

const applyPcFinishStatus = (
  pl: WorkOrderProductionLineResponse,
  pcItemCodes: Set<string>,
): WorkOrderProductionLineResponse =>
  (pl.status === 'PRODUCING' || pl.status === 'READY') &&
  !isPretreatmentLine(pl) &&
  !isDryingLine(pl) &&
  pcItemCodes.has(pl.itemCode)
    ? { ...pl, status: 'AWAITING_PACK' }
    : pl;

/** 건조 라인 카드 배지 문구 */
const DRYING_CARD_LABEL: Record<string, string> = {
  READY: '대기 · 투입입력',
  PRODUCING: '건조중 · 산출입력',
};

/* ── 작업지시 라인 ID 찾기 ──
   production-lines 응답에는 workOrderLineId 가 없으므로
   작업지시 상세(GET /work-orders/{workId})의 라인 목록에서 품목 코드로 찾는다.
   - 작업지시당 한 번만 조회하고 캐시 (실패하면 캐시하지 않아 다음 클릭 때 다시 시도)
   - 응답 필드명이 조금 달라도 동작하도록 lines/workOrderLines, workOrderLineId/lineId 를 모두 본다 */

const WORK_ORDER_DETAIL_URL = (workId: string) => `/work-orders/${encodeURIComponent(workId)}`;

type LooseLine = { itemCode?: unknown; workOrderLineId?: unknown; lineId?: unknown };

const lineIdCache = new Map<string, Promise<Map<string, number>>>();

const fetchLineIdMap = async (workId: string): Promise<Map<string, number>> => {
  const res = await apiClient.get(WORK_ORDER_DETAIL_URL(workId));
  const data = (res.data?.data ?? {}) as { lines?: LooseLine[]; workOrderLines?: LooseLine[] };
  const lines = data.lines ?? data.workOrderLines ?? [];
  const map = new Map<string, number>();
  for (const line of lines) {
    const itemCode = typeof line.itemCode === 'string' ? line.itemCode : null;
    const rawId = line.workOrderLineId ?? line.lineId;
    const id = typeof rawId === 'number' ? rawId : Number(rawId);
    // 같은 품목이 여러 라인이면 첫 라인을 쓴다
    if (itemCode && Number.isFinite(id) && !map.has(itemCode)) map.set(itemCode, id);
  }
  return map;
};

/** 생산라인(품목) → 작업지시 라인 ID. 못 찾으면 에러 */
const resolveWorkOrderLineId = async (workId: string, itemCode: string): Promise<number> => {
  let pending = lineIdCache.get(workId);
  if (!pending) {
    pending = fetchLineIdMap(workId);
    lineIdCache.set(workId, pending);
    pending.catch(() => lineIdCache.delete(workId));
  }
  const map = await pending;
  const id = map.get(itemCode);
  if (id == null) {
    // 작업지시가 수정됐을 수 있으니 다음엔 새로 조회
    lineIdCache.delete(workId);
    throw new Error(`작업지시 라인을 찾지 못했습니다. (${itemCode})`);
  }
  return id;
};

/** 작업지시 라인 ID 캐시 비우기 (상세를 새로 열 때) */
const clearLineIdCache = (workId: string) => lineIdCache.delete(workId);

/** 전처리 라인 카드 배지 문구 (READY/PRODUCING 은 공정 입력 문구 대신 전처리 흐름에 맞춘다) */
const PRETREAT_CARD_LABEL: Record<string, string> = {
  READY: '대기 · QR스캔',
  PRODUCING: '진행중 · 계량입력',
};

/** 전처리 진행상태 (WorkPretreatment API 기준) */
const PRETREAT_STATUS_LABEL: Record<string, string> = {
  WAITING: '대기 · 입고라벨 스캔',
  PROGRESS: '진행중 · 계량입력',
  DONE: '완료',
};

/** 수량 비교 허용오차 (소수 연산 오차용) */
const QTY_EPS = 0.0001;

/** 2026-11-27T15:27:37 → 2026-11-27 15:27 */
const formatDateTime = (value?: string | null) => (value ? value.replace('T', ' ').slice(0, 16) : '-');

/** 생산라인 산출 자재 (OUT 우선, ioType 이 비어 있으면 전체) */
const productionOutputs = (pl: WorkOrderProductionLineResponse): MaterialSummary[] => {
  const list = pl.outputs ?? [];
  const outs = list.filter((m) => m.ioType === 'OUT');
  return (outs.length > 0 ? outs : list).map(({ itemCode, itemNm, unit, qty }) => ({ itemCode, itemNm, unit, qty }));
};

/** 생산라인 단위 (산출 자재 단위 → 없으면 빈 값) */
const productionUnit = (pl: WorkOrderProductionLineResponse) => pl.outputs?.[0]?.unit ?? '';

/**
 * 착유(헴프오일) 라인 산출물 중 부산물 헴프박 → 건조 투입량 기본값
 * - 착유 라인이 아직 실적을 기록하지 않았거나 헴프박 산출이 없으면 null
 */
const findHempCakeOutput = (lines: WorkOrderProductionLineResponse[]): MaterialSummary | null => {
  const oilLine = lines.find((pl) => pl.operNm === '착유');
  if (!oilLine) return null;
  return productionOutputs(oilLine).find((m) => m.itemNm.includes('박') && m.qty > 0) ?? null;
};

/** 자재별 입력 수량 → 전송 payload / 화면 요약. 값이 잘못되면 null */
const buildMaterialPayload = (
  materials: ItemOptionResponse[],
  qtys: Record<string, string>,
  { requireAll }: { requireAll: boolean },
): { payload: WorkOrderPerformanceMaterialQtyRequest[]; summary: MaterialSummary[] } | null => {
  const rows = materials.map((m) => ({
    itemCode: m.itemCode,
    itemNm: m.itemNm,
    unit: m.unit,
    qty: Number(qtys[m.itemCode] || 0),
  }));

  if (rows.some((row) => Number.isNaN(row.qty) || row.qty < 0)) return null;
  if (requireAll && rows.some((row) => row.qty <= 0)) return null;

  const filled = rows.filter((row) => row.qty > 0);
  return {
    payload: filled.map(({ itemCode, qty }) => ({ itemCode, qty })),
    summary: filled,
  };
};

/* ================================================================
   공통 입력 컴포넌트
================================================================ */

function NumericKeypad({ onPress, disabled = false }: { onPress: (key: string) => void; disabled?: boolean }) {
  return (
    <div className="workScanKeypad">
      {KEYPAD_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          className="workScanKeypadBtn"
          onClick={() => onPress(key)}
          disabled={disabled}
          aria-label={key === 'back' ? '지우기' : key}
        >
          {key === 'back' ? '⌫' : key}
        </button>
      ))}
    </div>
  );
}

/**
 * 자재별 수량 입력 (자재 목록 + 선택된 자재의 큰 숫자 표시 + 키패드)
 * - 목록에서 자재를 누르면 그 자재가 키패드 입력 대상이 된다
 */
function MaterialQtyInput({
  materials,
  values,
  activeCode,
  onSelect,
  onKeyPress,
  disabled = false,
}: {
  materials: ItemOptionResponse[];
  values: Record<string, string>;
  activeCode: string;
  onSelect: (itemCode: string) => void;
  onKeyPress: (key: string) => void;
  disabled?: boolean;
}) {
  if (materials.length === 0) {
    return <div className="workOrderMaterialEmpty">등록된 자재가 없습니다.</div>;
  }

  const active = materials.find((m) => m.itemCode === activeCode) ?? materials[0];

  return (
    <>
      <div className="workOrderMaterialList">
        {materials.map((m) => (
          <button
            key={m.itemCode}
            type="button"
            className={`workOrderMaterialRow ${activeCode === m.itemCode ? 'active' : ''}`}
            onClick={() => onSelect(m.itemCode)}
            disabled={disabled}
          >
            <span className="workOrderMaterialName">{m.itemNm}</span>
            <strong className="workOrderMaterialQty">
              {values[m.itemCode] || '0'} <span>{m.unit}</span>
            </strong>
          </button>
        ))}
      </div>

      {/* 지금 입력 중인 자재를 크게 보여준다 (태블릿에서 어느 칸을 입력 중인지 바로 보이게) */}
      <div className="woEntryQtyHero" aria-live="polite">
        <span className="woEntryQtyHeroLabel">{active.itemNm}</span>
        <strong className="woEntryQtyHeroValue">
          {values[active.itemCode] || '0'}
          <span>{active.unit}</span>
        </strong>
      </div>

      <NumericKeypad onPress={onKeyPress} disabled={disabled} />
    </>
  );
}

/** 단위가 같은지 (대소문자 무시, 한쪽이 비어 있으면 같다고 본다) */
const isSameUnit = (a?: string | null, b?: string | null) =>
  !a || !b || a.trim().toUpperCase() === b.trim().toUpperCase();

/* ================================================================
   공정 시작 폼 (START_READY → 투입자재 수량 입력)
================================================================ */

function PerformanceStartForm({
  ready,
  onCancel,
  onDone,
  onDirtyChange,
  onRecheck,
}: {
  ready: WorkOrderPerformanceStatusResponse;
  onCancel: () => void;
  onDone: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onRecheck: () => void;
}) {
  const materials = ready.requiredMaterials ?? [];

  const [materialQtys, setMaterialQtys] = useState<Record<string, string>>({});
  const [activeItemCode, setActiveItemCode] = useState(materials[0]?.itemCode ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 입력 중이면 뒤로가기 시 확인하도록 부모에게 알린다
  const isDirty = isSubmitting || Object.values(materialQtys).some((v) => v !== '');
  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const handleKeyPress = useCallback(
    (key: string) => {
      if (!activeItemCode) return;
      setError(null);
      setMaterialQtys((prev) => ({
        ...prev,
        [activeItemCode]: applyKeypad(prev[activeItemCode] ?? '', key),
      }));
    },
    [activeItemCode],
  );

  // 투입 합계 (단위가 모두 같을 때만 의미가 있음)
  const firstUnit = materials[0]?.unit ?? '';
  const canSum = materials.length > 1 && materials.every((m) => isSameUnit(m.unit, firstUnit));
  const totalQty = materials.reduce((sum, m) => sum + (Number(materialQtys[m.itemCode] || 0) || 0), 0);
  const filledCount = materials.filter((m) => Number(materialQtys[m.itemCode] || 0) > 0).length;

  const handleConfirm = async () => {
    if (isSubmitting) return;
    const built = buildMaterialPayload(materials, materialQtys, { requireAll: true });

    if (!built) {
      setError('모든 투입자재의 수량을 올바르게 입력해 주세요.');
      return;
    }

    const summaryText = built.summary
      .map((m) => `${m.itemNm} ${m.qty.toLocaleString()}${m.unit}`)
      .join('\n');

    if (!window.confirm(`${ready.operNm} 공정을 아래 투입량으로 시작하시겠습니까?\n\n${summaryText}`)) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await WorkPerformanceApi.startPerformance({
        workOrderLineId: ready.workOrderLineId,
        operCode: ready.operCode,
        materials: built.payload,
      });
      onDone(`${ready.operNm} 공정이 시작되었습니다.`);
    } catch (err) {
      setError(getErrorMessage(err, '공정 시작 등록에 실패했습니다.'));
      setIsSubmitting(false);
    }
  };

  return (
    <div className="workOrderPerformanceForm">
      <div className="workOrderPerformanceLabel">원료 투입량 입력</div>
      <div className="woEntryHelper">※ 투입할 원료를 저울로 계량한 값을 입력하세요. 모든 투입자재의 수량이 필요합니다.</div>

      <MaterialQtyInput
        materials={materials}
        values={materialQtys}
        activeCode={activeItemCode}
        onSelect={setActiveItemCode}
        onKeyPress={handleKeyPress}
        disabled={isSubmitting}
      />

      {materials.length > 1 && (
        <div className="woEntryBalance">
          <span>
            입력 {filledCount}/{materials.length}
          </span>
          {canSum && (
            <strong>
              투입 합계 {totalQty.toLocaleString()} {firstUnit}
            </strong>
          )}
        </div>
      )}

      {error && (
        <div className="workScanErrorMsg">
          {error}
          <button type="button" className="woEntryRecheckBtn" onClick={onRecheck} disabled={isSubmitting}>
            상태 다시 확인
          </button>
        </div>
      )}

      <div className="workScanActionRow">
        <button type="button" className="workScanCancelBtn" onClick={onCancel} disabled={isSubmitting}>
          취소
        </button>
        <button
          type="button"
          className="workScanSubmitBtn woEntrySubmit--START"
          onClick={handleConfirm}
          disabled={isSubmitting || materials.length === 0}
        >
          {isSubmitting ? '등록 중...' : '작업 시작'}
        </button>
      </div>
    </div>
  );
}

/* ================================================================
   공정 종료 폼 (FINISH_READY → 산출자재 / 불량 입력)
================================================================ */

function PerformanceFinishForm({
  ready,
  fallbackUnit,
  inputQty,
  onCancel,
  onDone,
  onDirtyChange,
  onRecheck,
}: {
  ready: WorkOrderPerformanceStatusResponse;
  fallbackUnit: string;
  /** 공정 시작 때 기록한 투입량 (없으면 null → 투입량 대비 검사 생략) */
  inputQty: number | null;
  onCancel: () => void;
  onDone: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onRecheck: () => void;
}) {
  const materials = ready.requiredMaterials ?? [];

  const [materialQtys, setMaterialQtys] = useState<Record<string, string>>({});
  const [activeItemCode, setActiveItemCode] = useState(materials[0]?.itemCode ?? '');
  const [finishInputType, setFinishInputType] = useState<FinishInputType>('OUTPUT');

  const [defectQty, setDefectQty] = useState('');
  const [selectedDefectCode, setSelectedDefectCode] = useState('');
  const [defectEntries, setDefectEntries] = useState<WorkOrderPerformanceDefectRequest[]>([]);
  const [isDefectDropdownOpen, setIsDefectDropdownOpen] = useState(false);

  const [defectOptions, setDefectOptions] = useState<DefectOptionResponse[]>([]);
  const [isDefectOptionsLoading, setIsDefectOptionsLoading] = useState(true);
  const [defectOptionsError, setDefectOptionsError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDirty =
    isSubmitting ||
    Object.values(materialQtys).some((v) => v !== '') ||
    defectQty !== '' ||
    defectEntries.length > 0;
  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const loadDefectOptions = useCallback(async () => {
    setIsDefectOptionsLoading(true);
    try {
      const res = await DefectApi.getOptions(ready.operCode);
      setDefectOptions(res.data ?? []);
      setDefectOptionsError(null);
    } catch (err) {
      console.error('불량 유형 목록을 불러오지 못했습니다.', err);
      setDefectOptionsError('불량 유형을 불러오지 못했습니다.');
      setDefectOptions([]);
    } finally {
      setIsDefectOptionsLoading(false);
    }
  }, [ready.operCode]);

  useEffect(() => {
    loadDefectOptions();
  }, [loadDefectOptions]);

  // defCode -> 불량명 (옵션에 없으면 코드 그대로 표시)
  const getDefectName = (defCode: string) =>
    defectOptions.find((option) => option.defCode === defCode)?.defNm ?? defCode;

  // 불량 단위는 현재 공정의 산출자재 단위를 따른다 (선택된 자재 우선 → 첫 자재 → 라인 단위)
  const defectUnit =
    materials.find((m) => m.itemCode === activeItemCode)?.unit ?? materials[0]?.unit ?? fallbackUnit;

  const handleMaterialKeyPress = useCallback(
    (key: string) => {
      if (!activeItemCode) return;
      setError(null);
      setMaterialQtys((prev) => ({
        ...prev,
        [activeItemCode]: applyKeypad(prev[activeItemCode] ?? '', key),
      }));
    },
    [activeItemCode],
  );

  const handleDefectKeypadPress = useCallback((key: string) => {
    setError(null);
    setDefectQty((prev) => applyKeypad(prev, key));
  }, []);

  const handleAddDefect = () => {
    const qty = Number(defectQty);

    if (!selectedDefectCode) {
      setError('불량 유형을 선택해 주세요.');
      return;
    }

    if (!defectQty || Number.isNaN(qty) || qty <= 0) {
      setError('불량 수량을 입력해 주세요.');
      return;
    }

    setDefectEntries((prev) => {
      const existing = prev.find((item) => item.defCode === selectedDefectCode);

      if (existing) {
        return prev.map((item) =>
          item.defCode === selectedDefectCode ? { ...item, qty: item.qty + qty } : item,
        );
      }

      return [...prev, { defCode: selectedDefectCode, qty }];
    });

    setDefectQty('');
    setError(null);
  };

  const handleRemoveDefect = (defCode: string) => {
    setDefectEntries((prev) => prev.filter((entry) => entry.defCode !== defCode));
    if (selectedDefectCode === defCode) setSelectedDefectCode('');
    setError(null);
  };

  /* ── 투입량 대비 합계 (모든 단위가 라인 단위와 같을 때만 비교) ── */
  const outputTotal = materials.reduce((sum, m) => sum + (Number(materialQtys[m.itemCode] || 0) || 0), 0);
  const totalDefectQty = defectEntries.reduce((sum, entry) => sum + entry.qty, 0);
  const resultTotal = outputTotal + totalDefectQty;
  const canCompare =
    inputQty != null &&
    inputQty > 0 &&
    materials.every((m) => isSameUnit(m.unit, fallbackUnit)) &&
    isSameUnit(defectUnit, fallbackUnit);
  const isOverInput = canCompare && resultTotal > (inputQty as number) + QTY_EPS;

  const handleConfirm = async () => {
    if (isSubmitting) return;
    const built = buildMaterialPayload(materials, materialQtys, { requireAll: false });

    if (!built) {
      setError('산출자재 수량을 올바르게 입력해 주세요.');
      return;
    }

    // 불량 수량을 입력해 놓고 "불량 내역 추가"를 누르지 않은 상태
    if (defectQty) {
      setError('입력한 불량 수량을 불량 내역에 추가해 주세요.');
      return;
    }

    // 산출자재도 불량도 하나도 없으면 종료할 수 없음
    if (built.payload.length === 0 && defectEntries.length === 0) {
      setError('산출자재 또는 불량 수량을 입력해 주세요.');
      return;
    }

    const outputText =
      built.summary.length > 0
        ? built.summary.map((m) => `${m.itemNm} ${m.qty.toLocaleString()}${m.unit}`).join('\n')
        : '없음';

    const defectText =
      defectEntries.length > 0
        ? defectEntries
            .map((entry) => `${getDefectName(entry.defCode)} ${entry.qty.toLocaleString()}${defectUnit}`)
            .join('\n')
        : '없음';

    const overText = isOverInput
      ? `\n\n⚠ 산출 + 불량 합계(${resultTotal.toLocaleString()} ${fallbackUnit})가 ` +
        `투입량(${(inputQty as number).toLocaleString()} ${fallbackUnit})보다 많습니다.`
      : '';

    if (
      !window.confirm(
        `${ready.operNm} 공정을 종료하시겠습니까?\n\n` +
          `[산출자재]\n${outputText}\n\n` +
          `[불량]\n${defectText}` +
          overText,
      )
    ) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await WorkPerformanceApi.finishPerformance({
        workOrderLineId: ready.workOrderLineId,
        operCode: ready.operCode,
        materials: built.payload,
        ...(defectEntries.length > 0
          ? { defects: defectEntries.map((entry) => ({ defCode: entry.defCode, qty: entry.qty })) }
          : {}),
      });
      onDone(`${ready.operNm} 공정이 종료되었습니다.`);
    } catch (err) {
      setError(getErrorMessage(err, '공정 종료 처리에 실패했습니다.'));
      setIsSubmitting(false);
    }
  };

  return (
    <div className="workOrderFinishForm">
      {/* 산출자재 / 불량 입력 선택 */}
      <div className="workOrderFinishTabs">
        <button
          type="button"
          className={finishInputType === 'OUTPUT' ? 'active' : ''}
          onClick={() => {
            setFinishInputType('OUTPUT');
            setIsDefectDropdownOpen(false);
            setError(null);
          }}
          disabled={isSubmitting}
        >
          산출자재 입력
        </button>

        <button
          type="button"
          className={finishInputType === 'DEFECT' ? 'active' : ''}
          onClick={() => {
            setFinishInputType('DEFECT');
            setError(null);
          }}
          disabled={isSubmitting}
        >
          불량 입력{defectEntries.length > 0 ? ` (${defectEntries.length})` : ''}
        </button>
      </div>

      {/* 산출자재 탭 */}
      {finishInputType === 'OUTPUT' && (
        <>
          <div className="workOrderFinishLabel">산출자재 수량</div>
          <div className="woEntryHelper">※ 저울 계량값을 자재별로 입력하세요. 불합격·불량분은 "불량 입력" 탭에서 추가합니다.</div>
          <MaterialQtyInput
            materials={materials}
            values={materialQtys}
            activeCode={activeItemCode}
            onSelect={setActiveItemCode}
            onKeyPress={handleMaterialKeyPress}
            disabled={isSubmitting}
          />
        </>
      )}

      {/* 불량 탭: 불량 유형 선택 */}
      {finishInputType === 'DEFECT' && (
        <div className="workOrderDefectSelector">
          <div className="workOrderFinishLabel">불량 유형</div>

          <div className="workOrderDefectDropdown">
            <button
              type="button"
              className={`workOrderDefectDropdownTrigger ${isDefectDropdownOpen ? 'isOpen' : ''}`}
              onClick={() => {
                if (
                  !isDefectDropdownOpen &&
                  !isDefectOptionsLoading &&
                  (defectOptionsError || defectOptions.length === 0)
                ) {
                  loadDefectOptions();
                }
                setIsDefectDropdownOpen((prev) => !prev);
                setError(null);
              }}
            >
              <span>
                {selectedDefectCode
                  ? getDefectName(selectedDefectCode)
                  : isDefectOptionsLoading
                    ? '불량 유형을 불러오는 중...'
                    : '불량 유형을 선택하세요'}
              </span>

              <ChevronDownIcon
                className={`workOrderDefectDropdownIcon ${isDefectDropdownOpen ? 'isOpen' : ''}`}
              />
            </button>

            {isDefectDropdownOpen && (
              <div className="workOrderDefectDropdownMenu">
                {defectOptionsError || defectOptions.length === 0 ? (
                  <div className="workOrderDefectDropdownEmpty">
                    <div>
                      {isDefectOptionsLoading
                        ? '불러오는 중...'
                        : defectOptionsError ?? '등록된 불량 유형이 없습니다.'}
                    </div>
                    {!isDefectOptionsLoading && (
                      <button
                        type="button"
                        className="workOrderDefectRetryBtn"
                        onClick={loadDefectOptions}
                      >
                        다시 불러오기
                      </button>
                    )}
                  </div>
                ) : (
                  defectOptions.map((option) => (
                    <button
                      key={option.defCode}
                      type="button"
                      className={`workOrderDefectDropdownOption ${selectedDefectCode === option.defCode ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedDefectCode(option.defCode);
                        setIsDefectDropdownOpen(false);
                        setError(null);
                      }}
                    >
                      <span>{option.defNm}</span>
                      {selectedDefectCode === option.defCode && (
                        <span className="workOrderDefectDropdownCheck">✓</span>
                      )}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 불량 탭: 수량 + 키패드 + 추가 */}
      {finishInputType === 'DEFECT' && (
        <>
          <div className="workOrderFinishLabel">불량 수량</div>

          <div className="workScanQtyDisplay">
            {defectQty || '0'}
            <span>{defectUnit}</span>
          </div>

          <NumericKeypad onPress={handleDefectKeypadPress} disabled={isSubmitting} />

          <button
            type="button"
            className="workOrderAddDefectBtn"
            onClick={handleAddDefect}
            disabled={isSubmitting}
          >
            불량 내역 추가
          </button>
        </>
      )}

      {/* 현재까지 입력된 산출자재 / 불량 내역 요약 */}
      <div className="workOrderDefectSummary">
        {materials.map((m) => (
          <div key={m.itemCode} className="workOrderDefectSummaryRow">
            <span>산출 · {m.itemNm}</span>
            <strong>
              {Number(materialQtys[m.itemCode] || 0).toLocaleString()} {m.unit}
            </strong>
          </div>
        ))}

        <div className="workOrderDefectSummaryHead">
          <span>불량 내역</span>
          {defectEntries.length > 0 && <strong>{defectEntries.length}건</strong>}
        </div>

        {defectEntries.length === 0 ? (
          <div className="workOrderDefectEmpty">등록된 불량 내역이 없습니다.</div>
        ) : (
          defectEntries.map((entry) => {
            const defectName = getDefectName(entry.defCode);

            return (
              <div key={entry.defCode} className="workOrderDefectItem">
                <div className="workOrderDefectItemName">
                  <span>{defectName}</span>
                  <span className="workOrderDefectItemQty">
                    · {entry.qty.toLocaleString()} {defectUnit}
                  </span>
                </div>

                <button
                  type="button"
                  className="workOrderDefectDeleteBtn"
                  onClick={() => handleRemoveDefect(entry.defCode)}
                  disabled={isSubmitting}
                  aria-label={`${defectName} 삭제`}
                >
                  삭제
                </button>
              </div>
            );
          })
        )}

        {/* 투입량 대비 합계 */}
        {canCompare && (
          <div className={`woEntryBalance ${isOverInput ? 'woEntryBalance--over' : ''}`}>
            <span>산출 + 불량 / 투입</span>
            <strong>
              {resultTotal.toLocaleString()} / {(inputQty as number).toLocaleString()} {fallbackUnit}
            </strong>
          </div>
        )}
      </div>

      {isOverInput && (
        <div className="woEntryWarn">산출 + 불량 합계가 투입량보다 많습니다. 계량값을 다시 확인해 주세요.</div>
      )}

      {error && (
        <div className="workScanErrorMsg">
          {error}
          <button type="button" className="woEntryRecheckBtn" onClick={onRecheck} disabled={isSubmitting}>
            상태 다시 확인
          </button>
        </div>
      )}

      <div className="woEntryFooterNote">
        작업 완료 시 실적이 기록되고, 포장 단계가 있는 품목은 포장대기로 전환되어 포장구역 PC에서 산출을 입력합니다.
      </div>

      <div className="workScanActionRow">
        <button type="button" className="workScanCancelBtn" onClick={onCancel} disabled={isSubmitting}>
          취소
        </button>
        <button
          type="button"
          className="workScanSubmitBtn woEntrySubmit--FINISH"
          onClick={handleConfirm}
          disabled={isSubmitting}
        >
          {isSubmitting ? '등록 중...' : '작업 완료'}
        </button>
      </div>
    </div>
  );
}

/* ================================================================
   공정 입력 화면 (목업의 원료 투입량 입력 / 생산실적 입력 화면)
   - 라인 카드 클릭 → GET /work-performances/lines/{workOrderLineId}/performance-status
     · action = START_READY  → 공정 시작 전: 투입자재(IN) 수량 입력 → POST start
     · action = FINISH_READY → 공정 종료 전: 산출자재(OUT) / 불량 입력 → POST finish
   - 화면 모드는 카드 상태가 아니라 서버 action 기준 (다른 태블릿에서 먼저 시작했어도 맞게 뜸)
   - 최종공정 산출 입력은 포장구역 PC 담당
     · FINISH_READY 인데 이 라인/공정이 산출 입력 대기 목록(GET /finish-ready)에 있으면
       종료 폼 대신 "포장구역 PC에서 입력" 안내만 보여준다
     · 대기 목록 조회에 실패하면 막지 않고 기존처럼 종료 폼을 보여준다
================================================================ */

/** 카드 상태에서 기대하는 action (다르면 안내 문구만 보여준다) */
const EXPECTED_ACTION: Record<string, EntryMode> = {
  READY: 'START',
  PRODUCING: 'FINISH',
};

function PerformanceEntryView({
  workId,
  productionLine,
  onCancel,
  onDone,
  onDirtyChange,
}: {
  workId: string;
  productionLine: WorkOrderProductionLineResponse;
  onCancel: () => void;
  onDone: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const unit = productionUnit(productionLine);

  const [ready, setReady] = useState<WorkOrderPerformanceStatusResponse | null>(null);
  /** 이 공정의 산출 입력을 포장구역 PC 에서 해야 하는지 */
  const [isPcFinish, setIsPcFinish] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadReady = useCallback(async () => {
    setIsLoading(true);
    try {
      // 1) 품목 코드로 작업지시 라인 ID 를 찾고  2) 그 라인의 공정 진행 상태를 조회
      const lineId = await resolveWorkOrderLineId(workId, productionLine.itemCode);
      const res = await WorkPerformanceApi.getPerformanceStatus(lineId);
      const data = res.data;
      if (!data) throw new Error('empty performance-status');
      if (data.action !== 'START_READY' && data.action !== 'FINISH_READY') {
        throw new Error(`unknown action: ${String(data.action)}`);
      }

      // 라우팅 자재가 정의되지 않은 공정이면 라인 품목 하나로 입력받는다
      const materials =
        data.requiredMaterials && data.requiredMaterials.length > 0
          ? data.requiredMaterials
          : ([{ itemCode: productionLine.itemCode, itemNm: productionLine.itemNm, unit }] as ItemOptionResponse[]);

      // 종료 단계면 포장구역 PC 담당(최종공정)인지 확인
      let pcFinish = false;
      if (data.action === 'FINISH_READY') {
        try {
          const finishReady = await WorkPerformanceApi.getFinishReadyList();
          pcFinish = (finishReady.data ?? []).some(
            (l) => l.workOrderLineId === data.workOrderLineId && l.operCode === data.operCode,
          );
        } catch (e) {
          // 확인을 못 하면 막지 않는다 (태블릿에서 그대로 종료 입력 가능)
          console.warn('산출 입력 대기 목록 확인 실패 - 태블릿 입력을 허용합니다.', e);
        }
      }

      setReady({ ...data, requiredMaterials: materials });
      setIsPcFinish(pcFinish);
      setLoadError(null);
    } catch (err) {
      console.error('공정 진행 상태를 불러오지 못했습니다.', err);
      const fallback = err instanceof Error && !axios.isAxiosError(err) && err.message.startsWith('작업지시 라인')
        ? err.message
        : '공정 진행 상태를 불러오지 못했습니다.';
      setLoadError(getErrorMessage(err, fallback));
    } finally {
      setIsLoading(false);
    }
  }, [workId, productionLine.itemCode, productionLine.itemNm, unit]);

  useEffect(() => {
    loadReady();
  }, [loadReady]);

  if (isLoading && !ready) {
    return (
      <div className="woState">
        <span className="woSpinner" aria-hidden="true" />
        <p>공정 정보를 불러오는 중...</p>
      </div>
    );
  }

  if (loadError || !ready) {
    return (
      <div className="woState woState--error">
        <ExclamationTriangleIcon className="woStateIcon" aria-hidden="true" />
        <p>{loadError ?? '공정 정보를 불러오지 못했습니다.'}</p>
        <div className="workScanActionRow">
          <button type="button" className="workScanCancelBtn" onClick={onCancel}>
            돌아가기
          </button>
          <button type="button" className="workScanSubmitBtn" onClick={loadReady}>
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }

  const mode: EntryMode = ready.action === 'FINISH_READY' ? 'FINISH' : 'START';
  const outs = productionOutputs(productionLine);
  const expected = EXPECTED_ACTION[productionLine.status];
  const isMismatch = expected !== undefined && expected !== mode;

  const title = mode === 'START' ? '원료 투입량 입력' : isPcFinish ? '최종공정 산출 입력' : '생산실적 입력';

  return (
    <div className="woEntryView">
      {/* 라인 / 공정 정보 */}
      <div className="workOrderItemCard">
        <div className="woEntryTitleRow">
          <h2 className="woEntryTitle">{title}</h2>
          {isLoading && <span className="woSpinner woSpinner--sm" aria-label="새로고침 중" />}
        </div>
        <div className="workOrderCardHead">
          <span className="workOrderId">{productionLine.itemNm}</span>
          {productionLine.operNm && (
            <span className={`woLineOperChip woLineOperChip--${isPcFinish ? 'PACK' : mode}`}>
              {productionLine.operNm}
            </span>
          )}
          <span className={`woEntryChip woEntryChip--${mode}`}>{ENTRY_LABEL[mode]}</span>
        </div>
        <div className="workScanInfoGrid">
          <div className="workScanInfoItem">
            <span>공정</span>
            <strong>
              {ready.operSeq}. {ready.operNm}
            </strong>
          </div>
          <div className="workScanInfoItem">
            <span>작업지시</span>
            <strong>{workId}</strong>
          </div>
        </div>

        {/* 종료 시에는 시작 때 기록한 투입량을 같이 보여준다 */}
        {mode === 'FINISH' && productionLine.inputQty != null && (
          <div className="woEntryInputs">
            <div className="woEntryInputsLabel">투입 내역</div>
            <div className="woEntryInputsRow woEntryInputsRow--strong">
              <span>투입량</span>
              <strong>
                {productionLine.inputQty.toLocaleString()} {unit}
              </strong>
            </div>
          </div>
        )}

        {/* 이미 기록된 산출 내역이 있으면 같이 보여준다 */}
        {outs.length > 0 && (
          <div className="woEntryInputs">
            <div className="woEntryInputsLabel">기록된 산출 내역</div>
            {outs.map((m, idx) => (
              <div key={`${m.itemCode}-${idx}`} className="woEntryInputsRow">
                <span>{m.itemNm}</span>
                <strong>
                  {m.qty.toLocaleString()} {m.unit}
                </strong>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 카드 상태와 서버 상태가 다를 때 (다른 태블릿에서 먼저 처리한 경우 등) */}
      {isMismatch && !isPcFinish && (
        <div className="workOrderNextStepBanner workOrderNextStepBanner--next">
          <span>
            {mode === 'FINISH'
              ? '이미 시작된 공정입니다. 산출 수량을 입력해 주세요.'
              : '아직 시작되지 않은 공정입니다. 투입 수량을 입력해 주세요.'}
          </span>
        </div>
      )}

      {/* 입력 폼 (action 이 바뀌면 새 폼으로 다시 그린다) */}
      <div className="woEntryFormCard">
        {mode === 'FINISH' && isPcFinish ? (
          <div className="workOrderPerformanceForm">
            <div className="woEntryNoMaterial">
              <strong>포장구역 PC에서 산출량을 입력합니다</strong>
              <span>
                {ready.operNm} 공정은 최종공정입니다. 포장구역 PC의 [산출 입력] 화면 목록에 이 작업지시({workId})가 올라가
                있으니, 그 화면에서 산출량과 불량을 입력해 주세요.
              </span>
            </div>
            <div className="workScanActionRow">
              <button type="button" className="workScanCancelBtn" onClick={onCancel}>
                돌아가기
              </button>
              <button type="button" className="workScanSubmitBtn" onClick={loadReady} disabled={isLoading}>
                {isLoading ? '확인 중...' : '상태 다시 확인'}
              </button>
            </div>
          </div>
        ) : mode === 'START' ? (
          <PerformanceStartForm
            key={`START-${ready.workOrderLineId}-${ready.operCode}`}
            ready={ready}
            onCancel={onCancel}
            onDone={onDone}
            onDirtyChange={onDirtyChange}
            onRecheck={loadReady}
          />
        ) : (
          <PerformanceFinishForm
            key={`FINISH-${ready.workOrderLineId}-${ready.operCode}-${ready.perfId ?? ''}`}
            ready={ready}
            fallbackUnit={unit}
            inputQty={productionLine.inputQty}
            onCancel={onCancel}
            onDone={onDone}
            onDirtyChange={onDirtyChange}
            onRecheck={loadReady}
          />
        )}
      </div>
    </div>
  );
}

/* ================================================================
   전처리 화면 (탈각씨드 라인)
   - 진입 시 GET /work-performances/pretreatment/{workId} 로 화면을 채운다
     · 목표치 instructQtySum / 누적 inputQty / 스캔된 입고건 receipts → 재진입해도 그대로 복원
   - 상태별로
     WAITING : 입고라벨 QR 스캔(POST scan-receipt) → 응답 inputQty/canStart 로 즉시 갱신
               → canStart 가 true 면 작업 시작(POST start) → PROGRESS 로 전환 (화면에 그대로 머문다)
     PROGRESS: 계량 결과(탈각씨드 / 껍질) 입력 → 작업 완료(POST complete, body { hullQty, semiSeedQty })
               → 성공하면 상세로 돌아가 생산라인 현황을 다시 불러온다
     DONE    : 결과만 표시
   - 스캔은 한 건씩 독립 호출. 실패(중복/형식오류/수주불일치 등)는 알림만 띄우고 화면 상태는 유지
   - 스캔 UX 는 공통 스캔 스타일(WorkTabletScan.css)의 구성/클래스를 쓴다
     (키보드형 스캐너 입력칸 + 앱 카메라 스캔 + 스캔 대기 프레임)
================================================================ */

const PRETREAT_SEMI_SEED = 'SEMI_SEED';
const PRETREAT_HULL = 'HULL';

function PretreatmentView({
  workId,
  productionLine,
  zoneVariant,
  onCancel,
  onDone,
  onDirtyChange,
}: {
  workId: string;
  productionLine: WorkOrderProductionLineResponse;
  zoneVariant: string;
  onCancel: () => void;
  onDone: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [info, setInfo] = useState<WorkPretreatmentDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  /* ── 스캔 ── */
  const [codeInput, setCodeInput] = useState('');
  /** 처리 대기 + 처리 중인 스캔 건수 (스캐너로 연속으로 찍으면 1보다 커질 수 있음) */
  const [pendingScans, setPendingScans] = useState(0);
  const isScanning = pendingScans > 0;
  const [toast, setToast] = useState<string | null>(null);
  const [scanFailure, setScanFailure] = useState<string | null>(null);
  /** 마지막 스캔 응답의 canStart (스캔 전이면 null → 단건조회 수량으로 판단) */
  const [lastCanStart, setLastCanStart] = useState<boolean | null>(null);

  /* ── 시작 / 완료 ── */
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultQtys, setResultQtys] = useState<Record<string, string>>({});
  const [activeResultCode, setActiveResultCode] = useState(PRETREAT_SEMI_SEED);

  const unit = productionLine.outputs?.[0]?.unit || 'KG';

  const loadInfo = useCallback(
    async (silent = false) => {
      if (!silent) {
        setIsLoading(true);
        // 새로 불러오면 서버 수량 기준으로 다시 판단
        setLastCanStart(null);
      }
      try {
        const res = await WorkPretreatmentApi.getDetail(workId);
        if (!res.data) throw new Error('empty pretreatment detail');
        setInfo(res.data);
        setLoadError(null);
      } catch (err) {
        console.error('전처리 작업지시를 불러오지 못했습니다.', err);
        if (!silent) setLoadError(getErrorMessage(err, '전처리 작업지시를 불러오지 못했습니다.'));
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [workId],
  );

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const status = info?.status ?? '';
  const targetQty = info?.instructQtySum ?? 0;
  /** 투입 누적 = 이번 작업지시에 스캔한 입고건 수량 합계 (서버 inputQty) */
  const inputQty = info?.inputQty ?? 0;
  const receipts = info?.receipts ?? [];
  const remainQty = Math.max(targetQty - inputQty, 0);
  const isOver = inputQty > targetQty + QTY_EPS;
  /** 목표 수량과 정확히 일치하는지: 마지막 스캔 응답의 canStart 우선, 없으면(재진입 등) 단건조회 수량으로 판단 */
  const isTargetMet = lastCanStart ?? (targetQty > 0 && Math.abs(inputQty - targetQty) < QTY_EPS);
  /** 작업시작 가능: 대기 상태 + 목표 일치 + 처리 중인 스캔 없음 */
  const canStart = status === 'WAITING' && isTargetMet && !isScanning;

  // 입력 중이면 뒤로가기 시 확인 (스캔은 서버에 바로 저장되므로 제외)
  const isDirty =
    isSubmitting || isScanning || codeInput !== '' || Object.values(resultQtys).some((v) => v !== '');
  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  // 토스트 3초 / 스캔 실패 5초 후 자동 닫힘 (전처리 신고 화면과 동일)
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

  /* ── 스캔 처리 ──
     - 스캐너로 연속으로 찍어도 순서가 꼬이지 않게 promise chain 으로 한 건씩 처리한다
     - 각 스캔은 독립 호출: 한 건 실패해도 화면 상태(누적/목록)는 그대로, 다음 스캔은 계속 처리 */
  const statusRef = useRef(status);
  statusRef.current = status;
  const submittingRef = useRef(isSubmitting);
  submittingRef.current = isSubmitting;
  /** 성공했거나 처리 대기 중인 라벨 (같은 라벨이 연속으로 읽히는 경우 서버 호출 없이 막음) */
  const scannedCodesRef = useRef<Set<string>>(new Set());
  const scanChain = useRef<Promise<void>>(Promise.resolve());

  /** 한 건 처리. 성공하면 true */
  const processScan = useCallback(
    async (code: string): Promise<boolean> => {
      if (statusRef.current !== 'WAITING') {
        setScanFailure('작업 시작 전(대기) 상태에서만 입고라벨을 스캔할 수 있습니다.');
        return false;
      }
      if (submittingRef.current) {
        setScanFailure('작업 시작 처리 중에는 스캔할 수 없습니다.');
        return false;
      }

      setScanFailure(null);
      setError(null);
      try {
        const res = await WorkPretreatmentApi.scanReceipt(workId, code);
        const data = res.data;
        if (!data) throw new Error('empty scan-receipt response');

        // 응답으로 즉시 갱신 (누적 수량 / 목표 / 작업시작 가능 여부)
        setLastCanStart(data.canStart);
        setInfo((prev) =>
          prev ? { ...prev, inputQty: data.inputQty, instructQtySum: data.instructQtySum } : prev,
        );
        setToast(
          data.canStart
            ? `${code} 스캔됨 · 목표 수량을 채웠습니다`
            : `${code} 스캔됨 · 투입 누적 ${data.inputQty.toLocaleString()} / ${data.instructQtySum.toLocaleString()} ${unit}`,
        );

        // 스캔된 입고건 목록(receipts) 갱신 — 실패해도 위에서 반영한 수량은 유지
        await loadInfo(true);
        return true;
      } catch (err) {
        // 중복 / 형식 오류 / 수주 불일치 등 → 알림만, 화면 상태는 그대로
        setScanFailure(getScanErrorMessage(err, code));
        return false;
      }
    },
    [workId, unit, loadInfo],
  );

  const enqueueScan = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      // 이 화면에서 이미 찍었거나 처리 대기 중인 라벨이면 서버 호출 없이 안내
      if (scannedCodesRef.current.has(code)) {
        setScanFailure(`${code} · 이미 스캔한 입고라벨입니다.`);
        return;
      }
      scannedCodesRef.current.add(code);
      setPendingScans((n) => n + 1);

      scanChain.current = scanChain.current
        .then(() => processScan(code))
        .then((ok) => {
          // 실패한 라벨은 다시 찍을 수 있게 풀어준다 (서버가 다시 판단)
          if (!ok) scannedCodesRef.current.delete(code);
        })
        .catch(() => {
          scannedCodesRef.current.delete(code);
        })
        .finally(() => setPendingScans((n) => Math.max(n - 1, 0)));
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

  /* ── 작업 시작 ──
     성공하면 WAITING → PROGRESS. 상세로 돌아가지 않고 이 화면에서 PROGRESS 상태로 다시 그린다 */
  const handleStart = async () => {
    if (!canStart || isSubmitting) return;
    if (
      !window.confirm(
        `전처리 작업을 시작하시겠습니까?\n\n` +
          `투입 ${inputQty.toLocaleString()} / 목표 ${targetQty.toLocaleString()} ${unit}\n` +
          `(입고건 ${receipts.length}건)`,
      )
    ) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setScanFailure(null);
    try {
      await WorkPretreatmentApi.start(workId);
      setLastCanStart(null);
      // 재조회가 실패해도 화면은 진행중으로 넘어가도록 먼저 반영
      setInfo((prev) => (prev ? { ...prev, status: 'PROGRESS' } : prev));
      setToast('전처리 작업이 시작되었습니다.');
      await loadInfo(true); // startAt 등 서버 값으로 갱신
    } catch (err) {
      setError(getErrorMessage(err, '전처리 작업 시작에 실패했습니다.'));
      // 다른 태블릿에서 바뀌었을 수 있으니 서버 기준으로 다시 맞춘다
      setLastCanStart(null);
      await loadInfo(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  /* ── 작업 완료 (계량 결과) ── */
  const resultMaterials = useMemo(
    () =>
      [
        { itemCode: PRETREAT_SEMI_SEED, itemNm: '탈각씨드', unit },
        { itemCode: PRETREAT_HULL, itemNm: '껍질', unit },
      ] as ItemOptionResponse[],
    [unit],
  );

  const handleResultKeyPress = useCallback(
    (key: string) => {
      setError(null);
      setResultQtys((prev) => ({
        ...prev,
        [activeResultCode]: applyKeypad(prev[activeResultCode] ?? '', key),
      }));
    },
    [activeResultCode],
  );

  const semiSeedQty = Number(resultQtys[PRETREAT_SEMI_SEED] || 0);
  const hullQty = Number(resultQtys[PRETREAT_HULL] || 0);
  const resultTotal = semiSeedQty + hullQty;
  const isResultOver = inputQty > 0 && resultTotal > inputQty + QTY_EPS;

  /**
   * 작업 완료: POST /work-performances/{workId}/pretreatment/complete
   * body = { hullQty: 껍질, semiSeedQty: 탈각씨드 }  → 성공 시 PROGRESS → DONE
   */
  const handleComplete = async () => {
    if (isSubmitting) return;
    if (status !== 'PROGRESS') {
      setError('진행중 상태에서만 작업을 완료할 수 있습니다.');
      return;
    }
    if (Number.isNaN(semiSeedQty) || Number.isNaN(hullQty) || semiSeedQty < 0 || hullQty < 0) {
      setError('계량 수량을 올바르게 입력해 주세요.');
      return;
    }
    if (semiSeedQty <= 0) {
      setError('탈각씨드 수량을 입력해 주세요.');
      return;
    }
    if (isResultOver) {
      setError(
        `탈각씨드 + 껍질(${resultTotal.toLocaleString()} ${unit})이 투입량(${inputQty.toLocaleString()} ${unit})보다 많습니다. 다시 계량해 주세요.`,
      );
      return;
    }

    if (
      !window.confirm(
        `전처리 작업을 완료하시겠습니까?\n\n` +
          `탈각씨드 ${semiSeedQty.toLocaleString()} ${unit}\n` +
          `껍질 ${hullQty.toLocaleString()} ${unit}\n` +
          `(투입 ${inputQty.toLocaleString()} ${unit})\n\n확정 후에는 되돌릴 수 없습니다.`,
      )
    ) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await WorkPretreatmentApi.complete(workId, { hullQty, semiSeedQty });
      // 상세로 돌아가서 생산라인 현황을 서버 기준으로 다시 불러온다
      onDone('전처리 작업이 완료되었습니다.');
    } catch (err) {
      setError(getErrorMessage(err, '전처리 작업 완료 처리에 실패했습니다.'));
      setIsSubmitting(false);
      // 다른 태블릿에서 이미 완료했을 수 있으니 서버 기준으로 다시 맞춘다 (입력값은 유지)
      await loadInfo(true);
    }
  };

  /* ── 렌더 ── */
  if (isLoading && !info) {
    return (
      <div className="woState">
        <span className="woSpinner" aria-hidden="true" />
        <p>전처리 작업지시를 불러오는 중...</p>
      </div>
    );
  }

  if (loadError && !info) {
    return (
      <div className="woState woState--error">
        <ExclamationTriangleIcon className="woStateIcon" aria-hidden="true" />
        <p>{loadError}</p>
        <div className="workScanActionRow">
          <button type="button" className="workScanCancelBtn" onClick={onCancel}>
            돌아가기
          </button>
          <button type="button" className="workScanSubmitBtn" onClick={() => loadInfo()}>
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }

  if (!info) return null;

  const chipMode = status === 'PROGRESS' ? 'FINISH' : 'START';

  /** 스캔한 입고건 목록 + 합계 */
  const renderReceipts = () => (
    <div className="workPtKv">
      {receipts.map((r) => (
        <div className="workPtKvRow" key={r.receiptId}>
          <span className="k">
            입고건 #{r.receiptId}
            {r.itemCode ? ` · ${r.itemCode}` : ''} · {formatDateTime(r.scannedAt)}
          </span>
          <span className="v">
            {r.inputQty.toLocaleString()} {unit}
          </span>
        </div>
      ))}
      <div className="workPtKvRow workPtKvRow--total">
        <span className="k">투입 누적</span>
        <span className="v">
          {inputQty.toLocaleString()} {unit}
        </span>
      </div>
    </div>
  );

  return (
    <div className="woEntryView">
      {/* 작업지시 고정 정보 */}
      <div className="workOrderItemCard">
        <div className="workOrderCardHead">
          <span className="workOrderId">{productionLine.itemNm}</span>
          <span className={`woLineOperChip woLineOperChip--${chipMode}`}>{productionLine.operNm}</span>
          <span className={`woEntryChip woEntryChip--${chipMode}`}>
            {PRETREAT_STATUS_LABEL[status] ?? status}
          </span>
        </div>
        <div className="workScanInfoGrid">
          <div className="workScanInfoItem">
            <span>작업지시</span>
            <strong>{info.workId}</strong>
          </div>
          <div className="workScanInfoItem">
            <span>작업일</span>
            <strong>{info.workDate}</strong>
          </div>
          <div className="workScanInfoItem">
            <span>거래처</span>
            <strong>{info.bpNm || '-'}</strong>
          </div>
          <div className="workScanInfoItem">
            <span>수주</span>
            <strong>{info.orderCode || '-'}</strong>
          </div>
          <div className="workScanInfoItem">
            <span>목표 수량</span>
            <strong>
              {targetQty.toLocaleString()} {unit}
            </strong>
          </div>
          {status !== 'WAITING' && (
            <div className="workScanInfoItem">
              <span>시작 일시</span>
              <strong>{formatDateTime(info.startAt)}</strong>
            </div>
          )}
        </div>
      </div>

      <div className="woEntryFormCard">
        {/* ── WAITING: 입고라벨 스캔 → 투입 누적 ── */}
        {status === 'WAITING' && (
          <div className="workPtBody">
            {scanFailure && (
              <div className="workPtScanFail" role="alert">
                <span>{scanFailure}</span>
                <button type="button" aria-label="닫기" onClick={() => setScanFailure(null)}>
                  ✕
                </button>
              </div>
            )}

            {/* 투입 누적 / 목표 진행 */}
            <div className="woPtProgress">
              <div className="woLineSummaryText">
                <span>
                  {isTargetMet
                    ? '목표 수량을 채웠습니다 · 작업 시작 가능'
                    : isOver
                      ? '목표 수량 초과'
                      : `목표까지 ${remainQty.toLocaleString()} ${unit} 남음`}
                </span>
                <strong>
                  투입 누적 {inputQty.toLocaleString()} / 목표 {targetQty.toLocaleString()} {unit}
                </strong>
              </div>
              <div className="woLineSummaryBar">
                <div
                  className="woLineSummaryBarFill"
                  style={{ width: `${targetQty > 0 ? Math.min((inputQty / targetQty) * 100, 100) : 0}%` }}
                />
              </div>
            </div>

            {/* 라벨 번호 직접 입력 / 키보드형 스캐너 입력칸 */}
            <div className="workPtScanInput">
              <input
                type="text"
                value={codeInput}
                placeholder="라벨 번호 입력 또는 스캐너로 스캔"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-label="입고 라벨 번호"
                disabled={isSubmitting}
                onChange={(e) => setCodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitCodeInput();
                  }
                }}
              />
              {/* 스캔 처리 중에도 다음 라벨은 계속 입력 가능 (큐로 순서대로 처리) */}
              <button type="button" disabled={!codeInput.trim() || isSubmitting} onClick={submitCodeInput}>
                {isScanning ? `처리 중(${pendingScans})` : '스캔'}
              </button>
            </div>

            {receipts.length === 0 ? (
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
                <p>입고 라벨을 스캔하면 투입 수량이 쌓입니다. 목표 수량을 채우면 작업을 시작할 수 있습니다.</p>
                {isNative && (
                  <button
                    type="button"
                    className={`workPtCamBtn workPtCamBtn--${zoneVariant}`}
                    onClick={startScan}
                    disabled={isSubmitting}
                    aria-label="QR 카메라로 스캔"
                  >
                    <QrCodeIcon aria-hidden="true" />
                    QR 카메라로 스캔
                  </button>
                )}
              </div>
            ) : (
              <>
                {isNative && (
                  <button
                    type="button"
                    className={`workPtCamBtn workPtCamBtn--${zoneVariant} workPtCamBtn--compact`}
                    onClick={startScan}
                    disabled={isSubmitting}
                    aria-label="QR 카메라로 스캔"
                  >
                    <QrCodeIcon aria-hidden="true" />
                    입고건 추가 스캔
                  </button>
                )}
                <div className="workPtLabel">스캔한 입고건 {receipts.length}건</div>
                {renderReceipts()}
              </>
            )}

            {isOver && <div className="workScanErrorMsg">투입 누적이 목표 수량을 초과했습니다. 관리자에게 확인해 주세요.</div>}
            {error && <div className="workScanErrorMsg">{error}</div>}

            <div className="workScanActionRow">
              <button type="button" className="workScanCancelBtn" onClick={onCancel} disabled={isSubmitting}>
                취소
              </button>
              <button
                type="button"
                className="workScanSubmitBtn"
                onClick={handleStart}
                disabled={!canStart || isSubmitting}
              >
                {isSubmitting ? '시작 중...' : isScanning ? '스캔 처리 중...' : '작업 시작'}
              </button>
            </div>
          </div>
        )}

        {/* ── PROGRESS: 계량 결과 입력 ── */}
        {status === 'PROGRESS' && (
          <div className="workPtBody">
            <div className="workPtLabel">투입 내역 (입고건 {receipts.length}건)</div>
            {renderReceipts()}

            <div className="workPtLabel">계량 결과 입력</div>
            <MaterialQtyInput
              materials={resultMaterials}
              values={resultQtys}
              activeCode={activeResultCode}
              onSelect={setActiveResultCode}
              onKeyPress={handleResultKeyPress}
            />

            <div className="workScanQtySummary">
              <div className="workScanQtySummaryItem">
                <span>탈각씨드</span>
                <strong>
                  {semiSeedQty.toLocaleString()} {unit}
                </strong>
              </div>
              <div className="workScanQtySummaryItem">
                <span>껍질</span>
                <strong>
                  {hullQty.toLocaleString()} {unit}
                </strong>
              </div>
              <div className="workScanQtySummaryItem workScanQtySummaryItem--total">
                <span>합계 / 투입</span>
                <strong>
                  {resultTotal.toLocaleString()} / {inputQty.toLocaleString()}
                </strong>
              </div>
            </div>

            {isResultOver && (
              <div className="workPtGuard workPtGuard--bad">탈각씨드 + 껍질이 투입량보다 많습니다. 다시 계량해 주세요.</div>
            )}
            {error && <div className="workScanErrorMsg">{error}</div>}

            <div className="workScanActionRow">
              <button type="button" className="workScanCancelBtn" onClick={onCancel} disabled={isSubmitting}>
                취소
              </button>
              <button
                type="button"
                className="workScanSubmitBtn"
                onClick={handleComplete}
                disabled={isSubmitting || isResultOver}
              >
                {isSubmitting ? '등록 중...' : '작업 완료'}
              </button>
            </div>
          </div>
        )}

        {/* ── DONE / 기타 ── */}
        {status !== 'WAITING' && status !== 'PROGRESS' && (
          <div className="workPtBody">
            <div className="workPtLabel">투입 내역</div>
            {renderReceipts()}
            <p className="workPtHint">
              {status === 'DONE' ? '전처리 작업이 완료되었습니다.' : `현재 상태: ${status || '-'}`}
            </p>
            <div className="workScanActionRow">
              <button type="button" className="workScanCancelBtn" onClick={onCancel}>
                돌아가기
              </button>
            </div>
          </div>
        )}
      </div>

      {toast && <div className="workScanSuccessToast">{toast}</div>}
    </div>
  );
}

/* ================================================================
   건조 화면 (건조헴프박 라인)
   - READY     : 건조실 투입 헴프박 수량 입력 → POST /work-performances/{workId}/drying/start { inputQty }
                 (착유 라인 실적의 헴프박 수량을 기본값으로 채운다 · 수정 가능)
   - PRODUCING : 건조헴프박 산출수량 입력 → POST /work-performances/{workId}/drying/complete { outputQty }
                 (수분 손실로 투입량보다 줄어드는 게 정상 → 투입량 초과는 막는다)
   - 성공하면 상세로 돌아가 생산라인 현황을 다시 불러온다
     (건조는 포장 단계 없음 → DONE → 농축/분쇄 라인 잠금 해제는 서버가 판단)
   - 건조 전용 단건조회 API 가 없으므로 화면 모드는 생산라인 카드 상태(status)로 정한다
================================================================ */

function DryingView({
  workId,
  productionLine,
  hempCake,
  onCancel,
  onDone,
  onDirtyChange,
}: {
  workId: string;
  productionLine: WorkOrderProductionLineResponse;
  /** 착유 라인의 헴프박 산출 실적 (투입량 기본값, 없으면 null) */
  hempCake: MaterialSummary | null;
  onCancel: () => void;
  onDone: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const unit = productionUnit(productionLine) || hempCake?.unit || 'KG';
  const mode: 'START' | 'COMPLETE' | 'NONE' =
    productionLine.status === 'READY' ? 'START' : productionLine.status === 'PRODUCING' ? 'COMPLETE' : 'NONE';

  // 작업 시작 화면이면 헴프박 실적값을 미리 채워 둔다
  const prefillText = mode === 'START' && hempCake ? String(hempCake.qty) : '';

  const [qtyText, setQtyText] = useState(prefillText);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 기본값에서 바뀌었을 때만 뒤로가기 확인
  const isDirty = isSubmitting || qtyText !== prefillText;
  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const handleKeyPress = useCallback((key: string) => {
    setError(null);
    setQtyText((prev) => applyKeypad(prev, key));
  }, []);

  const qty = Number(qtyText || 0);
  const inputQty = productionLine.inputQty;

  /* ── 작업 시작 (투입량) ── */
  const isOverHempCake = mode === 'START' && hempCake != null && qty > hempCake.qty + QTY_EPS;

  /* ── 작업 완료 (산출량) ── */
  const isOverInput = mode === 'COMPLETE' && inputQty != null && qty > inputQty + QTY_EPS;
  const lossQty = mode === 'COMPLETE' && inputQty != null && qty > 0 ? inputQty - qty : null;
  const lossRate = lossQty != null && inputQty ? (lossQty / inputQty) * 100 : null;

  const handleStart = async () => {
    if (isSubmitting) return;
    if (Number.isNaN(qty) || qty <= 0) {
      setError('건조실 투입 수량을 입력해 주세요.');
      return;
    }

    const overText = isOverHempCake
      ? `\n\n⚠ 착유 실적의 헴프박(${hempCake!.qty.toLocaleString()} ${unit})보다 많습니다.`
      : '';
    if (!window.confirm(`건조 작업을 시작하시겠습니까?\n\n투입 헴프박 ${qty.toLocaleString()} ${unit}${overText}`)) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await WorkDryingApi.startDrying(workId, { inputQty: qty });
      onDone('건조 작업이 시작되었습니다.');
    } catch (err) {
      setError(getErrorMessage(err, '건조 작업 시작에 실패했습니다.'));
      setIsSubmitting(false);
    }
  };

  const handleComplete = async () => {
    if (isSubmitting) return;
    if (Number.isNaN(qty) || qty <= 0) {
      setError('건조헴프박 산출 수량을 입력해 주세요.');
      return;
    }
    if (isOverInput) {
      setError(
        `산출량(${qty.toLocaleString()} ${unit})이 투입량(${(inputQty as number).toLocaleString()} ${unit})보다 많습니다. 다시 계량해 주세요.`,
      );
      return;
    }

    const inputText = inputQty != null ? `투입 ${inputQty.toLocaleString()} ${unit}\n` : '';
    const lossText =
      lossQty != null && lossRate != null
        ? `\n감량 ${lossQty.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${unit} (${lossRate.toFixed(1)}%)`
        : '';

    if (
      !window.confirm(
        `건조 작업을 완료하시겠습니까?\n\n${inputText}산출 건조헴프박 ${qty.toLocaleString()} ${unit}${lossText}\n\n확정 후에는 되돌릴 수 없습니다.`,
      )
    ) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await WorkDryingApi.completeDrying(workId, { outputQty: qty });
      onDone('건조 작업이 완료되었습니다.');
    } catch (err) {
      setError(getErrorMessage(err, '건조 작업 완료 처리에 실패했습니다.'));
      setIsSubmitting(false);
    }
  };

  const chipMode = mode === 'COMPLETE' ? 'FINISH' : 'START';
  const statusLabel = DRYING_CARD_LABEL[productionLine.status] ?? getProductionMeta(productionLine.status).label;

  return (
    <div className="woEntryView">
      {/* 라인 / 공정 정보 */}
      <div className="workOrderItemCard">
        <div className="woEntryTitleRow">
          <h2 className="woEntryTitle">
            {mode === 'COMPLETE' ? '건조 산출량 입력' : '건조실 투입량 입력'}
          </h2>
        </div>
        <div className="workOrderCardHead">
          <span className="workOrderId">{productionLine.itemNm}</span>
          <span className={`woLineOperChip woLineOperChip--${chipMode}`}>{productionLine.operNm}</span>
          <span className={`woEntryChip woEntryChip--${chipMode}`}>{statusLabel}</span>
        </div>
        <div className="workScanInfoGrid">
          <div className="workScanInfoItem">
            <span>작업지시</span>
            <strong>{workId}</strong>
          </div>
          <div className="workScanInfoItem">
            <span>투입 원료</span>
            <strong>{hempCake?.itemNm ?? '헴프박'}</strong>
          </div>
        </div>

        {/* 착유 라인에서 나온 헴프박 (투입 기준값) */}
        {hempCake && (
          <div className="woEntryInputs">
            <div className="woEntryInputsLabel">착유(헴프오일) 부산물</div>
            <div className="woEntryInputsRow">
              <span>{hempCake.itemNm}</span>
              <strong>
                {hempCake.qty.toLocaleString()} {hempCake.unit || unit}
              </strong>
            </div>
          </div>
        )}

        {/* 완료 화면에서는 시작 때 기록한 투입량을 같이 보여준다 */}
        {mode === 'COMPLETE' && inputQty != null && (
          <div className="woEntryInputs">
            <div className="woEntryInputsLabel">투입 내역</div>
            <div className="woEntryInputsRow woEntryInputsRow--strong">
              <span>건조실 투입량</span>
              <strong>
                {inputQty.toLocaleString()} {unit}
              </strong>
            </div>
          </div>
        )}
      </div>

      <div className="woEntryFormCard">
        {mode === 'NONE' ? (
          <div className="workPtBody">
            <p className="workPtHint">
              {productionLine.status === 'DONE'
                ? '건조 작업이 완료되었습니다.'
                : `지금은 입력할 수 없는 상태입니다. (${getProductionMeta(productionLine.status).label})`}
            </p>
            <div className="workScanActionRow">
              <button type="button" className="workScanCancelBtn" onClick={onCancel}>
                돌아가기
              </button>
            </div>
          </div>
        ) : (
          <div className="workOrderPerformanceForm">
            <div className="workOrderPerformanceLabel">
              {mode === 'START' ? '건조실 투입 헴프박 수량' : '건조헴프박 산출 수량'}
            </div>
            <div className="woEntryHelper">
              {mode === 'START'
                ? hempCake
                  ? '※ 헴프오일 실적의 헴프박 수량이 자동 입력되어 있습니다. 실제 건조실에 넣은 양과 다르면 수정하세요.'
                  : '※ 건조실에 투입할 헴프박을 저울로 계량한 값을 입력하세요.'
                : '※ 건조가 끝난 헴프박을 계량한 값을 입력하세요. 수분이 빠져 투입량보다 줄어드는 게 정상입니다.'}
            </div>

            {/* 지금 입력 중인 수량 (크게) */}
            <div className="woEntryQtyHero" aria-live="polite">
              <span className="woEntryQtyHeroLabel">{mode === 'START' ? '투입량' : '산출량'}</span>
              <strong className="woEntryQtyHeroValue">
                {qtyText || '0'}
                <span>{unit}</span>
              </strong>
            </div>

            {/* 기본값이 채워져 있으면 키패드가 뒤에 이어 붙으므로 지우기 / 다시 채우기 버튼을 둔다 */}
            <div className="woDryTools">
              {mode === 'START' && hempCake && qtyText !== prefillText && (
                <button
                  type="button"
                  className="woDryToolBtn"
                  onClick={() => {
                    setQtyText(prefillText);
                    setError(null);
                  }}
                  disabled={isSubmitting}
                >
                  헴프박 실적값 넣기
                </button>
              )}
              <button
                type="button"
                className="woDryToolBtn"
                onClick={() => {
                  setQtyText('');
                  setError(null);
                }}
                disabled={isSubmitting || qtyText === ''}
              >
                전체 지우기
              </button>
            </div>

            <NumericKeypad onPress={handleKeyPress} disabled={isSubmitting} />

            {/* 기준값 대비 */}
            {mode === 'START' && hempCake && (
              <div className={`woEntryBalance ${isOverHempCake ? 'woEntryBalance--over' : ''}`}>
                <span>투입 / 헴프박 실적</span>
                <strong>
                  {qty.toLocaleString()} / {hempCake.qty.toLocaleString()} {unit}
                </strong>
              </div>
            )}
            {mode === 'COMPLETE' && inputQty != null && (
              <div className={`woEntryBalance ${isOverInput ? 'woEntryBalance--over' : ''}`}>
                <span>
                  산출 / 투입
                  {lossRate != null && !isOverInput ? ` · 감량 ${lossRate.toFixed(1)}%` : ''}
                </span>
                <strong>
                  {qty.toLocaleString()} / {inputQty.toLocaleString()} {unit}
                </strong>
              </div>
            )}

            {isOverHempCake && (
              <div className="woEntryWarn">착유 실적의 헴프박보다 많이 투입합니다. 계량값을 확인해 주세요.</div>
            )}
            {isOverInput && (
              <div className="woEntryWarn">산출량이 투입량보다 많습니다. 건조 후 다시 계량해 주세요.</div>
            )}

            {error && <div className="workScanErrorMsg">{error}</div>}

            <div className="woEntryFooterNote">
              {mode === 'START'
                ? '작업 시작 시 건조실 투입량이 기록되고 건조중으로 전환됩니다.'
                : '건조는 포장 단계 없이 완료 처리되며, 건조헴프박은 농축·분쇄 공정의 투입 원료로 사용됩니다.'}
            </div>

            <div className="workScanActionRow">
              <button type="button" className="workScanCancelBtn" onClick={onCancel} disabled={isSubmitting}>
                취소
              </button>
              {mode === 'START' ? (
                <button
                  type="button"
                  className="workScanSubmitBtn woEntrySubmit--START"
                  onClick={handleStart}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? '등록 중...' : '작업 시작'}
                </button>
              ) : (
                <button
                  type="button"
                  className="workScanSubmitBtn woEntrySubmit--FINISH"
                  onClick={handleComplete}
                  disabled={isSubmitting || isOverInput}
                >
                  {isSubmitting ? '등록 중...' : '작업 완료'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ================================================================
   페이지
================================================================ */

export function WorkOrderListPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const zone = searchParams.get('zone') ?? '';

  /* ── 목록 ── */
  const [orders, setOrders] = useState<WorkOrderResponse[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [pageNo, setPageNo] = useState(0);
  const [isLastPage, setIsLastPage] = useState(true);
  const [listLoading, setListLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  /* ── 상세 (selectedOrder 가 있으면 상세 화면, 상단 정보는 목록 데이터를 그대로 쓴다) ── */
  const [selectedOrder, setSelectedOrder] = useState<WorkOrderResponse | null>(null);

  /* ── 생산라인 현황 ── */
  const [productionLines, setProductionLines] = useState<WorkOrderProductionLineResponse[] | null>(null);
  const [linesLoading, setLinesLoading] = useState(false);
  const [linesError, setLinesError] = useState<string | null>(null);

  /* ── 공정 입력 화면 (entryLine 이 있으면 입력 화면) ── */
  const [entryLine, setEntryLine] = useState<WorkOrderProductionLineResponse | null>(null);

  /* ── 전처리 화면 (pretreatLine 이 있으면 QR 대기 / 계량 입력 화면) ── */
  const [pretreatLine, setPretreatLine] = useState<WorkOrderProductionLineResponse | null>(null);

  /* ── 건조 화면 (dryingLine 이 있으면 건조 투입 / 산출 입력 화면) ── */
  const [dryingLine, setDryingLine] = useState<WorkOrderProductionLineResponse | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [completedBanner, setCompletedBanner] = useState<string | null>(null);

  // 입력 폼에 값이 있는지 (뒤로가기 확인용)
  const formDirtyRef = useRef(false);

  // 상세에 열린 작업지시의 PC 산출 대기 품목 (SSE 변경 감지용)
  const pcFinishKeyRef = useRef<string | null>(null);

  const handleDirtyChange = useCallback((dirty: boolean) => {
    formDirtyRef.current = dirty;
  }, []);

  const selectedWorkId = selectedOrder?.workId ?? null;

  /* ── 목록 조회 (내 작업지시: 완료되지 않은 건 전체) ── */
  const loadOrders = useCallback(async (targetPage: number, silent = false) => {
    if (targetPage === 0) {
      if (!silent) setListLoading(true);
    } else {
      setIsLoadingMore(true);
    }

    try {
      const res = await WorkPerformanceApi.getMyList({ page: targetPage, size: PAGE_SIZE });
      const pageData = res.data;

      setOrders((prev) =>
        targetPage === 0 ? pageData.content : [...prev, ...pageData.content],
      );
      setPageNo(pageData.number);
      setIsLastPage(pageData.last);
      setTotalElements(pageData.totalElements);
      setListError(null);
    } catch (err) {
      console.error('작업지시 목록을 불러오지 못했습니다.', err);
      setListError(getErrorMessage(err, '작업지시 목록을 불러오지 못했습니다.'));
    } finally {
      setListLoading(false);
      setIsLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (zone !== WORK_ORDER_ZONE) return;
    loadOrders(0);
  }, [zone, loadOrders]);

  /* ── 생산라인 현황 조회 ── */
  const loadLines = useCallback(async (workId: string, silent = false) => {
    if (!silent) {
      setLinesLoading(true);
      setLinesError(null);
    }

    try {
      const [res, finishReady] = await Promise.all([
        WorkPerformanceApi.getProductionLines(workId),
        // PC 산출 대기 목록은 표시 보정용이라 실패해도 라인 현황은 그대로 보여준다
        WorkPerformanceApi.getFinishReadyList().catch((e) => {
          console.warn('산출 입력 대기 목록을 불러오지 못했습니다.', e);
          return null;
        }),
      ]);
      const pcItemCodes = pickPcFinishItemCodes(finishReady?.data, workId);
      pcFinishKeyRef.current = finishReady ? toItemCodeKey(pcItemCodes) : null;

      const list = [...(res.data ?? [])]
        .map((pl) => applyPcFinishStatus(pl, pcItemCodes))
        .sort((a, b) => a.seq - b.seq);
      setProductionLines(list);
      setLinesError(null);
    } catch (err) {
      console.error('생산라인 현황을 불러오지 못했습니다.', err);
      if (silent) {
        // 조용한 새로고침 실패면 이전 현황을 유지
        setNotice('최신 상태를 불러오지 못했습니다. 새로고침해 주세요.');
      } else {
        setLinesError(getErrorMessage(err, '생산라인 현황을 불러오지 못했습니다.'));
      }
    } finally {
      if (!silent) setLinesLoading(false);
    }
  }, []);

  const resetEntry = useCallback(() => {
    setEntryLine(null);
    setPretreatLine(null);
    setDryingLine(null);
    formDirtyRef.current = false;
  }, []);

  /** 입력 중인 값이 있으면 나가기 전에 확인 */
  const confirmLeaveEntry = () =>
    !formDirtyRef.current ||
    window.confirm('입력 중인 내용이 있습니다. 저장하지 않고 나가시겠습니까?');

  const openDetail = (order: WorkOrderResponse) => {
    resetEntry();
    setProductionLines(null);
    setLinesError(null);
    setSelectedOrder(order);
    clearLineIdCache(order.workId);
    loadLines(order.workId);
  };

  const closeDetail = () => {
    resetEntry();
    setSelectedOrder(null);
    setProductionLines(null);
    setLinesError(null);
    // 완료된 작업지시가 목록에서 빠지도록 조용히 다시 불러온다
    loadOrders(0, true);
  };

  const openEntry = (pl: WorkOrderProductionLineResponse) => {
    formDirtyRef.current = false;
    setPretreatLine(null);
    setDryingLine(null);
    setEntryLine(pl);
  };

  const openPretreatment = (pl: WorkOrderProductionLineResponse) => {
    formDirtyRef.current = false;
    setEntryLine(null);
    setDryingLine(null);
    setPretreatLine(pl);
  };

  const openDrying = (pl: WorkOrderProductionLineResponse) => {
    formDirtyRef.current = false;
    setEntryLine(null);
    setPretreatLine(null);
    setDryingLine(pl);
  };

  /** 입력 / 전처리 / 건조 화면 → 상세 (취소 버튼 / 상단 뒤로가기) */
  const closeEntry = () => {
    if (!confirmLeaveEntry()) return;
    const shouldReload = pretreatLine !== null || dryingLine !== null;
    resetEntry();
    // 전처리(스캔/작업시작) · 건조(등록 실패 후 상태 변경 가능)는 라인 현황을 조용히 다시 불러온다
    if (shouldReload && selectedWorkId) loadLines(selectedWorkId, true);
  };

  /* ── 상세를 보는 동안 PC 산출 등록을 실시간 반영 ──
     포장구역 PC 에서 산출을 등록하면 대기 목록이 바뀐다 → 이 작업지시 몫이 바뀌었으면 라인 현황을 조용히 다시 불러온다
     (헴프오일 완료 → 건조헴프박 잠금 해제 같은 후속 라인 변화가 태블릿에 바로 보이게) */
  useEffect(() => {
    if (!selectedWorkId) return;
    const unsubscribe = WorkPerformanceApi.subscribeFinishReady({
      onData: (list) => {
        const key = toItemCodeKey(pickPcFinishItemCodes(list, selectedWorkId));
        if (key !== pcFinishKeyRef.current) {
          pcFinishKeyRef.current = key;
          loadLines(selectedWorkId, true);
        }
      },
    });
    return unsubscribe;
  }, [selectedWorkId, loadLines]);

  /* ── 자동으로 사라지는 안내/토스트 ── */
  useEffect(() => {
    if (!completedBanner) return;
    const timer = setTimeout(() => setCompletedBanner(null), 3000);
    return () => clearTimeout(timer);
  }, [completedBanner]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  /* ── 시작/종료 확정 완료 → 상세로 돌아가서 서버 기준으로 다시 불러온다 ── */
  const handlePerformanceDone = useCallback(
    async (message: string) => {
      resetEntry();
      setCompletedBanner(message);
      if (selectedWorkId) await loadLines(selectedWorkId, true);
    },
    [selectedWorkId, loadLines, resetEntry],
  );

  const viewMode: ViewMode =
    selectedOrder === null
      ? 'list'
      : pretreatLine
        ? 'pretreat'
        : dryingLine
          ? 'drying'
          : entryLine
            ? 'entry'
            : 'detail';

  /** 착유 라인의 헴프박 산출 실적 (건조 투입 기본값 / 카드 문구) */
  const hempCake = useMemo(() => findHempCakeOutput(productionLines ?? []), [productionLines]);

  // 화면이 바뀌면 맨 위부터 보이게
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [viewMode]);

  if (!isValidWorkZone(zone)) {
    return <Navigate to="/work" replace />;
  }

  const isFoodZone = zone === '1';
  const zoneLabel = isFoodZone ? '식품동' : '섬유동';
  const zoneVariant = isFoodZone ? 'food' : 'crop';

  const isSubView = viewMode === 'entry' || viewMode === 'pretreat' || viewMode === 'drying';

  const handleBack = () => {
    if (isSubView) closeEntry();
    else if (viewMode === 'detail') closeDetail();
    else navigate(`/work/home?zone=${encodeURIComponent(zone)}`);
  };

  const backLabel = isSubView ? '← 상세' : viewMode === 'detail' ? '← 목록' : '← 돌아가기';

  /* ── 렌더 헬퍼 ── */

  /**
   * 생산라인 현황 카드 (production-lines 기준)
   * - 전처리 라인 → 전처리 화면, 건조 라인 → 건조 화면,
   *   일반 라인 → 공정 입력 화면 (라인 ID 는 입력 화면에서 찾는다)
   */
  const renderProductionLine = (pl: WorkOrderProductionLineResponse) => {
    const baseMeta = getProductionMeta(pl.status);
    const pretreat = isPretreatmentLine(pl);
    const drying = !pretreat && isDryingLine(pl);
    const customLabel = pretreat ? PRETREAT_CARD_LABEL[pl.status] : drying ? DRYING_CARD_LABEL[pl.status] : undefined;
    const meta = customLabel ? { ...baseMeta, label: customLabel } : baseMeta;
    const unit = productionUnit(pl);
    const outs = productionOutputs(pl);

    let subtitle: string;
    switch (pl.status) {
      case 'LOCKED':
        // lockedReason 이 이미 "○○ 완료 후 가능" 형태로 오므로 그대로 쓴다
        subtitle = pl.lockedReason || '선행 라인 완료 후 진행 가능';
        break;
      case 'READY':
        subtitle = '투입량을 입력해 작업을 시작하세요';
        break;
      case 'PRODUCING':
        subtitle = pl.inputQty != null ? `투입 ${pl.inputQty.toLocaleString()} ${unit}` : '투입 내역 없음';
        break;
      case 'AWAITING_PACK':
        subtitle = [
          pl.inputQty != null ? `투입 ${pl.inputQty.toLocaleString()} ${unit}` : null,
          outs.length > 0 ? `산출 ${formatMaterials(outs)}` : null,
          '포장구역 PC에서 산출 입력',
        ]
          .filter(Boolean)
          .join(' · ');
        break;
      case 'DONE':
        subtitle =
          pl.finalQty != null
            ? `최종 ${pl.finalQty.toLocaleString()} ${unit}` + (outs.length > 0 ? ` · 산출 ${formatMaterials(outs)}` : '')
            : outs.length > 0
              ? `산출 ${formatMaterials(outs)}`
              : '모든 공정 완료';
        break;
      default:
        subtitle = '-';
    }

    if (pretreat && pl.status === 'READY') subtitle = '입고라벨 QR을 스캔해 전처리를 시작하세요';
    if (pretreat && pl.status === 'PRODUCING') {
      subtitle = [
        pl.inputQty != null ? `투입 ${pl.inputQty.toLocaleString()} ${unit}` : null,
        '계량 결과를 입력하세요',
      ]
        .filter(Boolean)
        .join(' · ');
    }

    if (drying && pl.status === 'READY') {
      subtitle = hempCake
        ? `헴프오일 부산물 ${hempCake.itemNm} ${hempCake.qty.toLocaleString()} ${hempCake.unit || unit} 투입 대기`
        : '헴프박을 건조실에 투입하고 투입량을 입력하세요';
    }
    if (drying && pl.status === 'PRODUCING') {
      subtitle = [
        pl.inputQty != null ? `투입 ${pl.inputQty.toLocaleString()} ${unit}` : null,
        '건조 후 산출량을 입력하세요',
      ]
        .filter(Boolean)
        .join(' · ');
    }

    // 포장대기(최종공정 산출)는 포장구역 PC 담당이라 태블릿에서는 진입하지 않는다
    const canEnter = isOpenStatus(pl.status);

    const handleClick = () => {
      if (!canEnter) return;
      if (pretreat) openPretreatment(pl);
      else if (drying) openDrying(pl);
      else openEntry(pl);
    };

    return (
      <button
        key={`${pl.seq}-${pl.itemCode}`}
        type="button"
        className={`woLineCard woLineCard--${meta.tone}`}
        onClick={handleClick}
        disabled={!canEnter}
        aria-label={`${pl.itemNm} ${meta.label}`}
      >
        <span className="woLineSeq">
          {pl.status === 'DONE' ? (
            '✓'
          ) : pl.status === 'LOCKED' ? (
            <LockClosedIcon className="woLineSeqIcon" aria-hidden="true" />
          ) : (
            pl.seq
          )}
        </span>

        <div className="woLineInfo">
          <div className="woLineNameRow">
            <span className="woLineName">{pl.itemNm}</span>
            {pl.operNm && <span className={`woLineOperChip woLineOperChip--${meta.variant}`}>{pl.operNm}</span>}
          </div>
          <div className="woLineMeta">{subtitle}</div>
        </div>

        <div className="woLineSide">
          <span className={`woLineStatus woLineStatus--${meta.variant}`}>
            {pl.status === 'DONE' && <span aria-hidden="true">✓</span>}
            {pl.status === 'LOCKED' && <LockClosedIcon className="woLineStatusIcon" aria-hidden="true" />}
            {meta.label}
          </span>
          {canEnter && <ChevronRightIcon className="woLineChevron" aria-hidden="true" />}
        </div>
      </button>
    );
  };

  /* ── 목록 화면 ── */
  const renderUnsupportedZoneView = () => (
    <div className="woListView">
      <div className="woListHead">
        <div>
          <h1>작업지시 목록</h1>
        </div>
      </div>
      <div className="woState">
        <ClipboardDocumentListIcon className="woStateIcon" aria-hidden="true" />
        <p>{zoneLabel} 작업지시는 준비 중입니다.</p>
      </div>
    </div>
  );

  const renderListView = () => (
    <div className="woListView">
      <div className="woListHead">
        <div>
          <h1>작업지시 목록</h1>
          <p>내게 배정된 진행 대상 {totalElements.toLocaleString()}건</p>
        </div>
        <button
          type="button"
          className="woRefreshBtn"
          onClick={() => loadOrders(0)}
          disabled={listLoading}
        >
          <ArrowPathIcon className={listLoading ? 'woSpin' : ''} aria-hidden="true" />
          새로고침
        </button>
      </div>

      {listLoading && orders.length === 0 ? (
        <div className="woState">
          <span className="woSpinner" aria-hidden="true" />
          <p>작업지시를 불러오는 중...</p>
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
          <p>배정된 작업지시가 없습니다.</p>
        </div>
      ) : (
        <>
          {listError && (
            <div className="workOrderNextStepBanner workOrderNextStepBanner--error">{listError}</div>
          )}

          <div className="woCardList">
            {orders.map((order) => (
              <button
                key={order.workId}
                type="button"
                className="woCard"
                onClick={() => openDetail(order)}
                aria-label={`${order.workId} 상세 보기`}
              >
                <div className="woCardMain">
                  <div className="woCardTop">
                    <span className="workOrderId">{order.workId}</span>
                    <span className={`workOrderStatusChip workOrderStatusChip--${order.status}`}>
                      {STATUS_LABEL[order.status] ?? order.status}
                    </span>
                  </div>

                  <div className="woCardItems">{order.itemNms.join(' · ') || '-'}</div>

                  <div className="woCardMeta">
                    <span>작업일 {order.workDate}</span>
                    {order.orderCode && <span>수주 {order.orderCode}</span>}
                    <span>{order.lineCount}개 라인</span>
                    <span>지시수량 {order.totalInstructQty.toLocaleString()}</span>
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

  /* ── 상세 화면 (상단: 목록 데이터, 라인: production-lines) ── */
  const renderDetailView = () => {
    if (!selectedOrder) return null;

    const lines = productionLines ?? [];
    const hasActionable = lines.some((pl) => isOpenStatus(pl.status));

    // 상태별 개수 (요약 칩)
    const statusCounts = lines.reduce<Record<string, number>>((acc, pl) => {
      acc[pl.status] = (acc[pl.status] ?? 0) + 1;
      return acc;
    }, {});
    const doneLineCount = statusCounts.DONE ?? 0;
    const totalLineCount = lines.length;

    // 모든 생산라인이 끝나면 상단 뱃지를 "생산완료"로 표시
    // (selectedOrder 는 목록 데이터라 상세에 있는 동안 갱신되지 않음 → 라인 현황 기준으로 판단)
    const isAllLinesDone = totalLineCount > 0 && doneLineCount === totalLineCount;
    const headerStatus = isAllLinesDone ? 'PRODUCED' : selectedOrder.status;

    return (
      <div className="workOrderResult">
        <div className="workOrderItemCard">
          <div className="workOrderCardHead">
            <span className="workOrderId">{selectedOrder.workId}</span>
            <span className={`workOrderStatusChip workOrderStatusChip--${headerStatus}`}>
              {STATUS_LABEL[headerStatus] ?? headerStatus}
            </span>
          </div>
          <div className="workScanInfoGrid">
            <div className="workScanInfoItem">
              <span>작업일</span>
              <strong>{selectedOrder.workDate}</strong>
            </div>
            <div className="workScanInfoItem">
              <span>담당자</span>
              <strong>{selectedOrder.managerNm || '미지정'}</strong>
            </div>
            {selectedOrder.orderCode && (
              <div className="workScanInfoItem">
                <span>수주</span>
                <strong>{selectedOrder.orderCode}</strong>
              </div>
            )}
          </div>
        </div>

        {/* 라인 버튼으로 공정을 시작/종료한다는 안내 */}
        {hasActionable && (
          <div className="workOrderNextStepBanner workOrderNextStepBanner--next">
            <span>라인을 누르면 지금 해야 할 공정의 입력 화면으로 이동합니다 (전처리는 QR 스캔, 건조는 건조 전용 화면)</span>
          </div>
        )}

        {/* 모든 라인 완료 안내 */}
        {isAllLinesDone && (
          <div className="workOrderNextStepBanner woDoneBanner">
            <span>모든 생산 라인이 완료되었습니다.</span>
          </div>
        )}

        <div className="woLineSection">
          <div className="woLineSectionHead">
            <div className="workOrderRoutingLabel woLineSectionLabel">생산 라인 (공정 순서대로)</div>
            <button
              type="button"
              className="woRefreshBtn"
              onClick={() => loadLines(selectedOrder.workId, productionLines !== null)}
              disabled={linesLoading}
            >
              <ArrowPathIcon className={linesLoading ? 'woSpin' : ''} aria-hidden="true" />
              새로고침
            </button>
          </div>

          {linesLoading && productionLines === null ? (
            <div className="woState">
              <span className="woSpinner" aria-hidden="true" />
              <p>생산라인 현황을 불러오는 중...</p>
            </div>
          ) : linesError && productionLines === null ? (
            <div className="woState woState--error">
              <ExclamationTriangleIcon className="woStateIcon" aria-hidden="true" />
              <p>{linesError}</p>
              <button
                type="button"
                className="workScanCancelBtn"
                onClick={() => loadLines(selectedOrder.workId)}
              >
                다시 불러오기
              </button>
            </div>
          ) : lines.length === 0 ? (
            <div className="workOrderRoutingEmpty">등록된 라인이 없습니다.</div>
          ) : (
            <>
              {/* 생산라인 진행 요약 (완료 n/전체 m + 상태별 개수) */}
              <div className="woLineSummary">
                <div className="woLineSummaryProgress">
                  <div className="woLineSummaryText">
                    <span>전체 진행</span>
                    <strong>
                      {doneLineCount}/{totalLineCount}
                    </strong>
                  </div>
                  <div className="woLineSummaryBar">
                    <div
                      className="woLineSummaryBarFill"
                      style={{ width: `${totalLineCount > 0 ? (doneLineCount / totalLineCount) * 100 : 0}%` }}
                    />
                  </div>
                </div>
                <div className="woLineSummaryChips">
                  {PRODUCTION_SUMMARY_ORDER.filter(({ status }) => (statusCounts[status] ?? 0) > 0).map(
                    ({ status, label }) => (
                      <span
                        key={status}
                        className={`woLineSummaryChip woLineSummaryChip--${getProductionMeta(status).variant}`}
                      >
                        {label} {statusCounts[status]}
                      </span>
                    ),
                  )}
                </div>
              </div>

              <div className="woLineList">{lines.map((pl) => renderProductionLine(pl))}</div>
            </>
          )}
        </div>
      </div>
    );
  };

  /* ── 공정 입력 화면 ── */
  const renderEntryView = () => {
    if (!selectedWorkId || !entryLine) return null;

    return (
      <PerformanceEntryView
        key={`${selectedWorkId}:${entryLine.seq}`}
        workId={selectedWorkId}
        productionLine={entryLine}
        onCancel={closeEntry}
        onDone={handlePerformanceDone}
        onDirtyChange={handleDirtyChange}
      />
    );
  };

  /* ── 전처리 화면 ── */
  const renderPretreatView = () => {
    if (!selectedWorkId || !pretreatLine) return null;

    return (
      <PretreatmentView
        key={`${selectedWorkId}:${pretreatLine.seq}`}
        workId={selectedWorkId}
        productionLine={pretreatLine}
        zoneVariant={zoneVariant}
        onCancel={closeEntry}
        onDone={handlePerformanceDone}
        onDirtyChange={handleDirtyChange}
      />
    );
  };

  /* ── 건조 화면 ── */
  const renderDryingView = () => {
    if (!selectedWorkId || !dryingLine) return null;

    return (
      <DryingView
        key={`${selectedWorkId}:${dryingLine.seq}:${dryingLine.status}`}
        workId={selectedWorkId}
        productionLine={dryingLine}
        hempCake={hempCake}
        onCancel={closeEntry}
        onDone={handlePerformanceDone}
        onDirtyChange={handleDirtyChange}
      />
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
                작업지시
              </span>
              {viewMode === 'entry' && (
                <>
                  <ChevronRightIcon className="workTabletScanArrow" aria-hidden="true" />
                  <span className={`workTabletScanProcessBadge workTabletScanProcessBadge--${zoneVariant}`}>
                    공정 입력
                  </span>
                </>
              )}
              {viewMode === 'pretreat' && (
                <>
                  <ChevronRightIcon className="workTabletScanArrow" aria-hidden="true" />
                  <span className={`workTabletScanProcessBadge workTabletScanProcessBadge--${zoneVariant}`}>
                    전처리
                  </span>
                </>
              )}
              {viewMode === 'drying' && (
                <>
                  <ChevronRightIcon className="workTabletScanArrow" aria-hidden="true" />
                  <span className={`workTabletScanProcessBadge workTabletScanProcessBadge--${zoneVariant}`}>
                    건조
                  </span>
                </>
              )}
            </div>

            {viewMode === 'list' && (zone === WORK_ORDER_ZONE ? renderListView() : renderUnsupportedZoneView())}
            {viewMode === 'detail' && renderDetailView()}
            {viewMode === 'entry' && renderEntryView()}
            {viewMode === 'pretreat' && renderPretreatView()}
            {viewMode === 'drying' && renderDryingView()}
          </div>

          {completedBanner && <div className="workScanSuccessToast">{completedBanner}</div>}

          {notice && !completedBanner && <div className="workOrderWarnToast">{notice}</div>}
        </div>
      </div>
    </div>
  );
}
