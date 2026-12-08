import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '@/components/common/Badge';
import type { StatusTone } from '@/types';

// ── 포맷 ──────────────────────────────────────────────────────────────────────

/** kg 표시 (소수 2자리) */
export const formatKg = (n?: number | null) =>
    (n ?? 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 원 표시 (정수) */
export const formatWon = (n?: number | null) => Math.round(n ?? 0).toLocaleString('ko-KR');

/** 차트 축/라벨용 짧은 금액 (만/억) */
export const formatMan = (n?: number | null) => {
    const v = n ?? 0;
    if (v === 0) return '0';
    if (Math.abs(v) >= 1e8) return `${(v / 1e8).toFixed(v % 1e8 === 0 ? 0 : 1)}억`;
    return `${Math.round(v / 1e4).toLocaleString('ko-KR')}만`;
};

/** ISO 일시 → yyyy-MM-dd HH:mm (로컬) */
export const formatDateTime = (s?: string | null) => {
    if (!s) return '-';
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.replace('T', ' ').slice(0, 16);
    const p = (x: number) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** ISO 일시 → yyyy-MM-dd (로컬) */
export const formatDate = (s?: string | null) => (s ? formatDateTime(s).slice(0, 10) : '-');

/** ISO 일시 → MM-dd HH:mm (로컬, 표 셀용 짧은 형태) */
export const formatShortDateTime = (s?: string | null) => (s ? formatDateTime(s).slice(5) : '-');

/** 납기까지 남은 일수 → 표시 문구 */
export const formatDaysToDue = (d?: number | null) => {
    if (d === null || d === undefined) return '납기 없음';
    if (d < 0) return `${-d}일 지남`;
    if (d === 0) return '오늘 납기';
    return `D-${d}`;
};

/** axios 에러에서 서버 메시지 추출 */
export const getErrorMessage = (error: unknown, fallback: string) => {
    const msg = (error as any)?.response?.data?.message;
    return typeof msg === 'string' && msg.trim() ? msg : fallback;
};

// ── 코드 라벨 ─────────────────────────────────────────────────────────────────

export const DELIVERY_TYPE_LABEL: Record<string, [string, StatusTone]> = {
    NORMAL: ['전량 출고', 'muted'],
    FORCED: ['강제 마감', 'warn'],
};

/**
 * 납품 상태
 * - 'danger' 톤이 StatusTone 에 없으면 Badge 쪽에 추가하거나 다른 톤으로 바꿔 주세요.
 */
export const DELIVERY_STATUS_LABEL: Record<string, [string, StatusTone]> = {
    UNCONFIRMED: ['미확인', 'info'],
    CONFIRMED: ['완료', 'good'],
    REJECTED: ['반려', 'danger' as StatusTone],
    CANCELLED: ['취소', 'muted'],
};

export const WORK_STATUS_LABEL: Record<string, [string, StatusTone]> = {
    COMPLETED: ['작업 완료', 'good'],
    IN_PROGRESS: ['작업 중', 'info'],
    WAITING: ['대기', 'muted'],
};

export const STAGE_LABEL: Record<string, string> = {
    PENDING_DELIVERY: '납품 대기',
    PRODUCING: '생산 중',
    RECEIVED: '접수',
};

/** 코드값 → 공용 Badge (모르는 코드는 코드 그대로 muted) */
export function CodeBadge({ map, code }: { map: Record<string, [string, StatusTone]>; code?: string | null }) {
    if (!code) return <span className="fdDash">-</span>;
    const [label, tone] = map[code] ?? [code, 'muted' as StatusTone];
    return <Badge tone={tone}>{label}</Badge>;
}

// ── 모달 ──────────────────────────────────────────────────────────────────────

/**
 * 납품 화면 전용 모달 — 공용 detailModal 클래스(RowDetailModal 과 같은 모양)를 그대로 씀
 * - 본문이 표/폼이라 RowDetailModal(필드 목록 전용) 대신 껍데기만 재사용
 * - body 로 포털하고, 포털로 빠지며 끊긴 [data-theme] 을 래퍼에 다시 붙임
 * - 위에 다른 모달이 겹쳐 열려 있으면 isBusy 로 막아 Esc 가 아래 모달까지 닫지 않게 함
 * - 배지는 title 안에 넣지 말고 badges 로 넘김
 *   (App.css 의 `.detailModalHeader span` 부제목 스타일이 title 안 span·Badge 에도 걸려
 *    제목이 회색 작은 글씨가 되고 배지가 세로로 쌓이던 문제)
 */
export function FdModal({
    title,
    badges,
    subtitle,
    onClose,
    isBusy = false,
    size,
    children,
    footer,
}: {
    /** 제목 텍스트 (span 으로 감싸지 말 것) */
    title: ReactNode;
    /** 제목 오른쪽에 한 줄로 붙는 배지 */
    badges?: ReactNode;
    subtitle?: ReactNode;
    onClose: () => void;
    isBusy?: boolean;
    /** narrow: 확인 다이얼로그용 좁은 폭 */
    size?: 'narrow';
    children: ReactNode;
    footer?: ReactNode;
}) {
    const [theme] = useState(
        () => document.querySelector('[data-theme]')?.getAttribute('data-theme') ?? undefined,
    );

    const handleClose = () => {
        if (!isBusy) onClose();
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isBusy) onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose, isBusy]);

    return createPortal(
        <div className="fdScope" data-theme={theme}>
            <div className="modalOverlay" onClick={handleClose} />
            <div className={`detailModal${size === 'narrow' ? ' fdModal--narrow' : ''}`} role="dialog" aria-modal="true">
                <div className="detailModalHeader">
                    <div className="fdModalHead">
                        <div className="fdModalTitleRow">
                            <h3>{title}</h3>
                            {badges && <div className="fdModalBadges">{badges}</div>}
                        </div>
                        {subtitle && <span>{subtitle}</span>}
                    </div>
                    <button type="button" className="detailModalClose" onClick={handleClose} disabled={isBusy} aria-label="닫기">
                        ✕
                    </button>
                </div>
                <div className="detailModalBody fdModalBody">{children}</div>
                {footer && <div className="detailModalFooter">{footer}</div>}
            </div>
        </div>,
        document.body,
    );
}

/**
 * 확인용 다이얼로그 (확인 / 확인 취소)
 * - onOk 가 성공하면 부모가 닫음(언마운트), 실패하면 서버 메시지를 보여주고 그대로 둠
 */
export function FdConfirmDialog({
    title,
    description,
    okLabel,
    okClassName = 'primaryButton',
    onOk,
    onClose,
}: {
    title: ReactNode;
    description: ReactNode;
    okLabel: string;
    okClassName?: string;
    onOk: () => Promise<void>;
    onClose: () => void;
}) {
    const [isBusy, setIsBusy] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const handleOk = async () => {
        setIsBusy(true);
        setErrorMsg(null);
        try {
            await onOk();
        } catch (error) {
            console.error(`${okLabel} 실패:`, error);
            setErrorMsg(getErrorMessage(error, `${okLabel}에 실패했습니다.`));
            setIsBusy(false);
        }
    };

    return (
        <FdModal
            title={title}
            onClose={onClose}
            isBusy={isBusy}
            size="narrow"
            footer={
                <div className="detailModalFooterRight">
                    <button type="button" className="ghostButton" onClick={onClose} disabled={isBusy}>
                        닫기
                    </button>
                    <button type="button" className={okClassName} onClick={handleOk} disabled={isBusy} autoFocus>
                        {isBusy ? '처리 중…' : okLabel}
                    </button>
                </div>
            }
        >
            <p className="fdDialogDesc">{description}</p>
            {errorMsg && <div className="fdErrorBox">{errorMsg}</div>}
        </FdModal>
    );
}
