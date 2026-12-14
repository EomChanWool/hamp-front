import { useEffect, useState } from 'react';
import Spinner from '@/components/common/Spinner';
import { DeliveryApi, type DeliveryResponse, type DeliverySalesOrderResponse } from '@/api/sales/Delivery';
import { SdModal, formatQty, getErrorMessage } from './seedDeliveryShared';

interface Props {
    /** 미등록 수주 목록에서 고른 수주번호 */
    orderCode: string;
    onClose: () => void;
    onRegistered: (delivery: DeliveryResponse) => void;
}

/**
 * 식품 납품 등록 모달
 * - 등록 = 확인: 저장 즉시 완료(CONFIRMED), 재고 차감, 수주 마감
 * - 모달을 열 때 GET /deliveries/sales-orders/{orderCode} 로 최신 DONE 출고 합계를 다시 받음
 * - activeDeliCode 가 있으면(이미 활성 납품 존재) 등록 불가
 * - 납품일은 필수 (기본값 없이 직접 선택)
 */
export function SeedDeliveryRegisterModal({ orderCode, onClose, onRegistered }: Props) {
    const [preview, setPreview] = useState<DeliverySalesOrderResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [deliveryDate, setDeliveryDate] = useState('');
    const [deliveryPlace, setDeliveryPlace] = useState('');
    const [note, setNote] = useState('');
    const [dateError, setDateError] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setIsLoading(true);
            setLoadError(null);
            try {
                const res = await DeliveryApi.getSalesOrder(orderCode);
                if (!cancelled) setPreview(res?.data ?? null);
            } catch (error) {
                if (!cancelled) {
                    console.error('납품 등록용 수주 조회 실패:', error);
                    setLoadError(getErrorMessage(error, '수주 정보를 불러오지 못했습니다.'));
                }
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [orderCode]);

    const isBlocked = !!preview?.activeDeliCode;
    const items = preview?.items ?? [];
    // 품목 단위가 모두 같을 때만 합계 옆에 단위를 붙임
    const units = Array.from(new Set(items.map((i) => i.unit).filter(Boolean)));
    const totalUnit = units.length === 1 ? ` ${units[0]}` : '';

    const handleSubmit = async () => {
        if (!preview || isBlocked) return;
        if (!deliveryDate) {
            setDateError(true);
            setErrorMsg('납품일을 선택해 주세요.');
            return;
        }

        setIsSaving(true);
        setErrorMsg(null);
        try {
            const res = await DeliveryApi.register({
                orderCode: preview.orderCode,
                deliveryDate,
                deliveryPlace: deliveryPlace.trim() || null,
                note: note.trim() || null,
            });
            onRegistered(res.data);
        } catch (error) {
            console.error('납품 등록 실패:', error);
            setErrorMsg(getErrorMessage(error, '납품 등록에 실패했습니다.'));
            setIsSaving(false);
        }
    };

    return (
        <SdModal
            title="납품 등록"
            subtitle={preview ? `${preview.orderCode} · ${preview.bpNm}` : orderCode}
            onClose={onClose}
            isBusy={isSaving}
            footer={
                <div className="detailModalFooterRight">
                    <button type="button" className="ghostButton" onClick={onClose} disabled={isSaving}>
                        취소
                    </button>
                    <button
                        type="button"
                        className="primaryButton"
                        onClick={handleSubmit}
                        disabled={isSaving || isLoading || !preview || isBlocked}
                    >
                        {isSaving ? '등록 중…' : '등록 (완료 처리)'}
                    </button>
                </div>
            }
        >
            {isLoading ? (
                <div className="sdStateBox">
                    <Spinner />
                </div>
            ) : !preview ? (
                <div className="sdErrorBox">{loadError ?? '수주 정보를 찾을 수 없습니다.'}</div>
            ) : (
                <>
                    <div className="sdSumBox">
                        <div>
                            <small>거래처</small>
                            <b className="isText">{preview.bpNm}</b>
                        </div>
                        <div>
                            <small>납기일</small>
                            <b>{preview.dueDate || '-'}</b>
                        </div>
                        <div>
                            <small>예상 납품량 (합계)</small>
                            <b>
                                {formatQty(preview.totalDoneQty)}
                                {totalUnit}
                            </b>
                        </div>
                    </div>

                    <div className="sdTableWrap">
                        <table className="sdSubTable">
                            <thead>
                                <tr>
                                    <th scope="col">품목</th>
                                    <th scope="col">품목코드</th>
                                    <th scope="col" className="isNum">
                                        출고 합계
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {items.length ? (
                                    items.map((i) => (
                                        <tr key={i.itemCode}>
                                            <td>{i.itemNm}</td>
                                            <td>
                                                <span className="sdCode">{i.itemCode}</span>
                                            </td>
                                            <td className="isNum">
                                                {formatQty(i.doneQty)} {i.unit}
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={3} className="sdEmptyCell">
                                            DONE 출고 품목이 없습니다.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {isBlocked ? (
                        <div className="sdNote sdNote--danger">
                            이 수주에는 이미 등록된 납품 <b>{preview.activeDeliCode}</b>이 있어 새로 등록할 수 없습니다.
                            다시 등록하려면 납품 목록에서 해당 납품을 먼저 취소하세요.
                        </div>
                    ) : (
                        <div className="sdNote sdNote--info">
                            등록하는 순간 바로 <b>완료</b> 처리됩니다 — 이 합계만큼 재고가 차감되고 수주 {preview.orderCode}가
                            마감돼요.
                        </div>
                    )}

                    <fieldset className="sdEditBox" disabled={isBlocked || isSaving}>
                        <legend className="sdSrOnly">납품 등록 입력</legend>
                        <div className="sdTwoCol">
                            <label className="sdField">
                                <span className="requiredLabel">
                                    납품일 <span className="required">*</span>
                                </span>
                                <input
                                    className={`tableInput${dateError ? ' sdInvalid' : ''}`}
                                    type="date"
                                    value={deliveryDate}
                                    aria-invalid={dateError}
                                    autoFocus
                                    onChange={(e) => {
                                        setDeliveryDate(e.target.value);
                                        if (e.target.value) {
                                            setDateError(false);
                                            setErrorMsg(null);
                                        }
                                    }}
                                />
                                {dateError && <span className="sdFieldError">납품일을 선택해 주세요.</span>}
                            </label>
                            <label className="sdField">
                                {/* 납품일과 라벨 구조를 맞춰야 입력칸 높이가 어긋나지 않음 */}
                                <span className="requiredLabel">납품장소</span>
                                <input
                                    className="tableInput"
                                    maxLength={255}
                                    value={deliveryPlace}
                                    placeholder={`예: ${preview.bpNm} 물류센터`}
                                    onChange={(e) => setDeliveryPlace(e.target.value)}
                                />
                            </label>
                        </div>
                        <label className="sdField">
                            비고
                            <textarea
                                className="tableInput"
                                maxLength={255}
                                value={note}
                                placeholder="선택 입력"
                                onChange={(e) => setNote(e.target.value)}
                            />
                        </label>
                    </fieldset>

                    {errorMsg && <div className="sdErrorBox">{errorMsg}</div>}
                </>
            )}
        </SdModal>
    );
}
