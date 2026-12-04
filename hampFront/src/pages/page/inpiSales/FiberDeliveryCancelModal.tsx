import { useState } from 'react';
import { FiberDeliveryApi, type FiberDeliveryResponse } from '@/api/sales/FiberDelivery';
import { CodeBadge, DELIVERY_STATUS_LABEL, FdModal, getErrorMessage } from './fiberDeliveryShared';

interface Props {
    delivery: FiberDeliveryResponse;
    onClose: () => void;
    onCancelled: (delivery: FiberDeliveryResponse) => void;
}

/**
 * 납품 취소 모달 (미확인/반려 건만, 사유 선택)
 * - 취소된 건은 이후 아무 처리도 불가
 * - 수주는 미등록 수주 목록으로 돌아가고, 다시 등록하면 새 납품코드가 생성됨
 */
export function FiberDeliveryCancelModal({ delivery, onClose, onCancelled }: Props) {
    const [cancelReason, setCancelReason] = useState('');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = async () => {
        setIsSaving(true);
        setErrorMsg(null);
        try {
            const res = await FiberDeliveryApi.cancel(delivery.deliCode, {
                cancelReason: cancelReason.trim() || null,
            });
            onCancelled(res.data);
        } catch (error) {
            console.error('납품 취소 실패:', error);
            setErrorMsg(getErrorMessage(error, '납품 취소에 실패했습니다.'));
            setIsSaving(false);
        }
    };

    return (
        <FdModal
            title={
                <span className="fdTitleWithBadge">
                    {delivery.deliCode} 취소
                    <CodeBadge map={DELIVERY_STATUS_LABEL} code={delivery.status} />
                </span>
            }
            subtitle={`${delivery.orderCode} · ${delivery.bpNm}`}
            onClose={onClose}
            isBusy={isSaving}
            footer={
                <div className="detailModalFooterRight">
                    <button type="button" className="ghostButton" onClick={onClose} disabled={isSaving}>
                        닫기
                    </button>
                    <button type="button" className="btnDanger" onClick={handleSubmit} disabled={isSaving}>
                        {isSaving ? '취소 중…' : '납품 취소'}
                    </button>
                </div>
            }
        >
            <div className="fdNote fdNote--warn">
                취소하면 이 납품은 더 이상 확인 · 반려 · 수정할 수 없습니다. 수주 {delivery.orderCode}는 미등록 수주 목록으로
                돌아가고, 다시 등록하면 새 납품코드가 만들어집니다.
            </div>

            <label className="fdField">
                취소 사유
                <textarea
                    className="tableInput"
                    maxLength={255}
                    value={cancelReason}
                    placeholder="예: 납품일 착오로 다시 등록"
                    autoFocus
                    onChange={(e) => setCancelReason(e.target.value)}
                />
                <span className="fdHint">선택 · 최대 255자</span>
            </label>

            {errorMsg && <div className="fdErrorBox">{errorMsg}</div>}
        </FdModal>
    );
}
