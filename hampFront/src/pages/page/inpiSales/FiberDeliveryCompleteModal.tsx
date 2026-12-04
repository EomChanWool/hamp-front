import { useState } from 'react';
import {
    FiberDeliveryApi,
    type FiberDeliveryPendingResponse,
    type FiberDeliveryResponse,
} from '@/api/sales/FiberDelivery';
import { Badge } from '@/components/common/Badge';
import { FdModal, formatDate, formatKg, getErrorMessage } from './fiberDeliveryShared';

interface Props {
    target: FiberDeliveryPendingResponse;
    onClose: () => void;
    onCompleted: (delivery: FiberDeliveryResponse) => void;
}

/**
 * 납품완료 / 강제 마감 처리 모달
 * - 미출고 포장이 남아 있으면(forced) 강제 마감 사유 필수
 * - 납품일 / 납품장소를 비우면 서버가 마지막 출고일 / 마지막 출고지시서 인도 장소로 채움
 */
export function FiberDeliveryCompleteModal({ target, onClose, onCompleted }: Props) {
    const forced = target.forced;
    const [deliveryDate, setDeliveryDate] = useState('');
    const [deliveryPlace, setDeliveryPlace] = useState('');
    const [forceReason, setForceReason] = useState('');
    const [note, setNote] = useState('');
    const [reasonError, setReasonError] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = async () => {
        if (forced && !forceReason.trim()) {
            setReasonError(true);
            setErrorMsg(
                `출고되지 않은 포장이 ${target.unshippedPackageCount}개(${formatKg(target.unshippedQty)} kg) 남아 있어 강제 마감 사유가 필요합니다.`,
            );
            return;
        }

        setIsSaving(true);
        setErrorMsg(null);
        try {
            const res = await FiberDeliveryApi.complete({
                orderCode: target.orderCode,
                deliveryDate: deliveryDate || null,
                deliveryPlace: deliveryPlace.trim() || null,
                forceReason: forced ? forceReason.trim() : null,
                note: note.trim() || null,
            });
            onCompleted(res.data);
        } catch (error) {
            console.error('납품완료 처리 실패:', error);
            setErrorMsg(getErrorMessage(error, '납품완료 처리에 실패했습니다.'));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <FdModal
            title={
                <span className="fdTitleWithBadge">
                    {forced ? '강제 마감' : '납품완료'}
                    <Badge tone={forced ? 'warn' : 'good'}>{forced ? 'FORCED' : 'NORMAL'}</Badge>
                </span>
            }
            subtitle={`${target.orderCode} · ${target.bpNm}`}
            onClose={onClose}
            isBusy={isSaving}
            footer={
                <div className="detailModalFooterRight">
                    <button type="button" className="ghostButton" onClick={onClose} disabled={isSaving}>
                        취소
                    </button>
                    <button
                        type="button"
                        className={`primaryButton${forced ? ' fdWarnButton' : ''}`}
                        onClick={handleSubmit}
                        disabled={isSaving}
                    >
                        {isSaving ? '처리 중…' : forced ? '강제 마감' : '납품완료'}
                    </button>
                </div>
            }
        >
            <div className="fdSumBox">
                <div>
                    <small>생산</small>
                    <b>{formatKg(target.producedQty)} kg</b>
                </div>
                <div>
                    <small>납품량 (출고 완료)</small>
                    <b>{formatKg(target.shippedQty)} kg</b>
                </div>
                <div className={forced ? 'isLeft' : ''}>
                    <small>미출고</small>
                    <b>
                        {formatKg(target.unshippedQty)} kg · {target.unshippedPackageCount}포
                    </b>
                </div>
            </div>

            {forced ? (
                <div className="fdNote fdNote--warn">
                    {target.orderCode}의 포장 {target.unshippedPackageCount}개({formatKg(target.unshippedQty)} kg)가
                    출고되지 않은 채 마감됩니다. 마감 후에는 수주가 완료로 닫혀 남은 포장을 출고할 수 없습니다.
                </div>
            ) : (
                <div className="fdNote fdNote--info">
                    생산한 포장이 모두 출고됐습니다. 납품완료로 등록하면 수주 {target.orderCode}가 완료로 닫힙니다.
                </div>
            )}

            <div className="fdTwoCol">
                <label className="fdField">
                    납품일
                    <input
                        className="tableInput"
                        type="date"
                        value={deliveryDate}
                        onChange={(e) => setDeliveryDate(e.target.value)}
                        autoFocus
                    />
                    <span className="fdHint">비우면 마지막 출고일 ({formatDate(target.lastShippedAt)})</span>
                </label>
                <label className="fdField">
                    납품장소
                    <input
                        className="tableInput"
                        maxLength={255}
                        value={deliveryPlace}
                        placeholder={target.lastShipDest ?? ''}
                        onChange={(e) => setDeliveryPlace(e.target.value)}
                    />
                    <span className="fdHint">비우면 마지막 출고지시서의 인도 장소</span>
                </label>
            </div>

            {forced && (
                <label className="fdField">
                    <span className="requiredLabel">
                        강제 마감 사유 <span className="required">*</span>
                    </span>
                    <textarea
                        className={`tableInput${reasonError ? ' fdInvalid' : ''}`}
                        maxLength={255}
                        value={forceReason}
                        aria-invalid={reasonError}
                        placeholder="예: 거래처 요청으로 잔량은 당사 보관"
                        onChange={(e) => {
                            setForceReason(e.target.value);
                            if (e.target.value.trim()) setReasonError(false);
                        }}
                    />
                    <span className={reasonError ? 'fdFieldError' : 'fdHint'}>
                        {reasonError ? '강제 마감 사유를 입력해 주세요.' : '미출고 포장이 남아 있어 필수입니다.'}
                    </span>
                </label>
            )}

            <label className="fdField">
                비고
                <input className="tableInput" maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>

            {errorMsg && <div className="fdErrorBox">{errorMsg}</div>}
        </FdModal>
    );
}
