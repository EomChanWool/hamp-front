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

/** axios 에러에서 서버 메시지 추출 */
export const getErrorMessage = (error: unknown, fallback: string) => {
    const msg = (error as any)?.response?.data?.message;
    return typeof msg === 'string' && msg.trim() ? msg : fallback;
};

// ── 코드 라벨 ─────────────────────────────────────────────────────────────────

export const DELIVERY_TYPE_LABEL: Record<string, [string, StatusTone]> = {
    NORMAL: ['전량 출고', 'good'],
    FORCED: ['강제 마감', 'warn'],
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
 */
export function FdModal({
    title,
    subtitle,
    onClose,
    isBusy = false,
    children,
    footer,
}: {
    title: ReactNode;
    subtitle?: ReactNode;
    onClose: () => void;
    isBusy?: boolean;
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
            <div className="detailModal" role="dialog" aria-modal="true">
                <div className="detailModalHeader">
                    <div>
                        <h3>{title}</h3>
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
