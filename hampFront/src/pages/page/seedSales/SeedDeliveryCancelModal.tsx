import { useState } from 'react';
import { DeliveryApi, type DeliveryResponse } from '@/api/sales/Delivery';
import { CodeBadge, DELIVERY_STATUS_LABEL, SdModal, formatQty, getErrorMessage } from './seedDeliveryShared';

interface Props {
    delivery: DeliveryResponse;
    onClose: () => void;
    onCancelled: (delivery: DeliveryResponse) => void;
}

/**
 * 식품 납품 취소 모달 (완료 건만, 사유 선택)
 * - 취소하면 재고 복구 + 수주 재오픈 → 미등록 수주 목록으로 돌아감
 * - 취소된 건은 이후 아무 처리도 불가
 */
export function SeedDeliveryCancelModal({ delivery, onClose, onCancelled }: Props) {
    const [cancelReason, setCancelReason] = useState('');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = async () => {
        setIsSaving(true);
        setErrorMsg(null);
        try {
            const res = await DeliveryApi.cancel(delivery.deliCode, {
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
        <SdModal
            title={`${delivery.deliCode} 취소`}
            badges={<CodeBadge map={DELIVERY_STATUS_LABEL} code={delivery.status} />}
            subtitle={`${delivery.orderCode} · ${delivery.bpNm}`}
            onClose={onClose}
            isBusy={isSaving}
            size="narrow"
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
            <div className="sdSumBox sdSumBox--two">
                <div>
                    <small>납품일</small>
                    <b>{delivery.deliveryDate || '-'}</b>
                </div>
                <div>
                    <small>납품량</small>
                    <b>{formatQty(delivery.deliveryQty)}</b>
                </div>
            </div>

            <div className="sdNote sdNote--warn">
                취소하면 차감했던 재고가 복구되고, 수주 {delivery.orderCode}는 다시 <b>미등록 수주</b>로 돌아가 새로 납품을
                등록할 수 있어요. 취소한 납품은 되돌릴 수 없습니다.
            </div>

            <label className="sdField">
                취소 사유
                <textarea
                    className="tableInput"
                    maxLength={255}
                    value={cancelReason}
                    placeholder="예: 납품량 착오, 거래처 요청 등"
                    autoFocus
                    onChange={(e) => setCancelReason(e.target.value)}
                />
                <span className="sdHint">선택 · 최대 255자</span>
            </label>

            {errorMsg && <div className="sdErrorBox">{errorMsg}</div>}
        </SdModal>
    );
}
