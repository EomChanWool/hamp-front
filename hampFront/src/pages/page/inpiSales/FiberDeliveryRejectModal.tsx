import { useState } from 'react';
import { FiberDeliveryApi, type FiberDeliveryResponse } from '@/api/sales/FiberDelivery';
import { CodeBadge, DELIVERY_STATUS_LABEL, FdModal, getErrorMessage } from './fiberDeliveryShared';

interface Props {
    delivery: FiberDeliveryResponse;
    onClose: () => void;
    onRejected: (delivery: FiberDeliveryResponse) => void;
}

/**
 * 납품 반려 모달 (미확인 건만, 사유 필수)
 * - 반려해도 수주는 그대로 진행 중, 반려된 납품은 나중에 다시 확인하거나 취소
 */
export function FiberDeliveryRejectModal({ delivery, onClose, onRejected }: Props) {
    const [rejectReason, setRejectReason] = useState('');
    const [reasonError, setReasonError] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = async () => {
        const reason = rejectReason.trim();
        if (!reason) {
            setReasonError(true);
            return;
        }
        setIsSaving(true);
        setErrorMsg(null);
        try {
            const res = await FiberDeliveryApi.reject(delivery.deliCode, { rejectReason: reason });
            onRejected(res.data);
        } catch (error) {
            console.error('납품 반려 실패:', error);
            setErrorMsg(getErrorMessage(error, '납품 반려에 실패했습니다.'));
            setIsSaving(false);
        }
    };

    return (
        <FdModal
            title={
                <span className="fdTitleWithBadge">
                    {delivery.deliCode} 반려
                    <CodeBadge map={DELIVERY_STATUS_LABEL} code={delivery.status} />
                </span>
            }
            subtitle={`${delivery.orderCode} · ${delivery.bpNm}`}
            onClose={onClose}
            isBusy={isSaving}
            footer={
                <div className="detailModalFooterRight">
                    <button type="button" className="ghostButton" onClick={onClose} disabled={isSaving}>
                        취소
                    </button>
                    <button type="button" className="btnDanger" onClick={handleSubmit} disabled={isSaving}>
                        {isSaving ? '반려 중…' : '반려'}
                    </button>
                </div>
            }
        >
            <p className="fdDialogDesc">
                반려하면 수주는 그대로 진행 중이고, 반려된 납품은 나중에 다시 확인하거나 취소할 수 있습니다.
            </p>

            <label className="fdField">
                <span className="requiredLabel">
                    반려 사유 <span className="required">*</span>
                </span>
                <textarea
                    className={`tableInput${reasonError ? ' fdInvalid' : ''}`}
                    maxLength={255}
                    value={rejectReason}
                    aria-invalid={reasonError}
                    placeholder="예: 거래처 수령 중량과 불일치 - 재계량 필요"
                    autoFocus
                    onChange={(e) => {
                        setRejectReason(e.target.value);
                        if (e.target.value.trim()) setReasonError(false);
                    }}
                />
                <span className={reasonError ? 'fdFieldError' : 'fdHint'}>
                    {reasonError ? '반려 사유를 입력해 주세요.' : '최대 255자'}
                </span>
            </label>

            {errorMsg && <div className="fdErrorBox">{errorMsg}</div>}
        </FdModal>
    );
}
