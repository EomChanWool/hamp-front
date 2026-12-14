import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '@/components/common/Badge';
import type { StatusTone } from '@/types';

// ── 포맷 ──────────────────────────────────────────────────────────────────────

/** 수량 표시 (소수 최대 2자리) - 목업 fmtNum 과 동일 */
export const formatQty = (n?: number | null) => (n ?? 0).toLocaleString('ko-KR', { maximumFractionDigits: 2 });

/** ISO 일시 → yyyy-MM-dd HH:mm (로컬) */
export const formatDateTime = (s?: string | null) => {
    if (!s) return '-';
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.replace('T', ' ').slice(0, 16);
    const p = (x: number) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** ISO 일시 → MM-dd HH:mm (로컬, 표 셀용 짧은 형태) */
export const formatShortDateTime = (s?: string | null) => (s ? formatDateTime(s).slice(5) : '-');

/** axios 에러에서 서버 메시지 추출 */
export const getErrorMessage = (error: unknown, fallback: string) => {
    const msg = (error as any)?.response?.data?.message;
    return typeof msg === 'string' && msg.trim() ? msg : fallback;
};

// ── 코드 라벨 ─────────────────────────────────────────────────────────────────

/** 납품 상태 - 식품은 승인 없이 등록 즉시 완료 */
export const DELIVERY_STATUS_LABEL: Record<string, [string, StatusTone]> = {
    CONFIRMED: ['완료', 'good'],
    CANCELLED: ['취소', 'muted'],
};

/** 출고지시서 상태 (목업 라벨 기준) */
export const SHIPMENT_STATUS_LABEL: Record<string, [string, StatusTone]> = {
    WAIT: ['대기', 'muted'],
    PROGRESS: ['스캔중', 'info'],
    CONFIRMED: ['승인대기', 'warn'],
    DONE: ['승인완료', 'good'],
};

/** 코드값 → 공용 Badge (모르는 코드는 코드 그대로 muted) */
export function CodeBadge({ map, code }: { map: Record<string, [string, StatusTone]>; code?: string | null }) {
    if (!code) return <span className="sdDash">-</span>;
    const [label, tone] = map[code] ?? [code, 'muted' as StatusTone];
    return <Badge tone={tone}>{label}</Badge>;
}

// ── 모달 ──────────────────────────────────────────────────────────────────────

/**
 * 식품 납품 화면 전용 모달 — 공용 detailModal 클래스 껍데기를 그대로 씀
 * - body 로 포털하고, 포털로 빠지며 끊긴 [data-theme] 을 래퍼에 다시 붙임
 * - 위에 다른 모달이 겹쳐 열려 있으면 isBusy 로 막아 Esc 가 아래 모달까지 닫지 않게 함
 * - 배지는 title 안에 넣지 말고 badges 로 넘김 (`.detailModalHeader span` 부제목 스타일 회피)
 */
export function SdModal({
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
    /** narrow: 취소처럼 짧은 모달용 좁은 폭 */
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
        <div className="sdScope" data-theme={theme}>
            <div className="modalOverlay" onClick={handleClose} />
            <div className={`detailModal${size === 'narrow' ? ' sdModal--narrow' : ''}`} role="dialog" aria-modal="true">
                <div className="detailModalHeader">
                    <div className="sdModalHead">
                        <div className="sdModalTitleRow">
                            <h3>{title}</h3>
                            {badges && <div className="sdModalBadges">{badges}</div>}
                        </div>
                        {subtitle && <span>{subtitle}</span>}
                    </div>
                    <button type="button" className="detailModalClose" onClick={handleClose} disabled={isBusy} aria-label="닫기">
                        ✕
                    </button>
                </div>
                <div className="detailModalBody sdModalBody">{children}</div>
                {footer && <div className="detailModalFooter">{footer}</div>}
            </div>
        </div>,
        document.body,
    );
}
