import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import {
    BuildingOffice2Icon,
    CalendarDaysIcon,
    ChatBubbleBottomCenterTextIcon,
    CubeIcon,
    ExclamationCircleIcon,
    MapPinIcon,
    QrCodeIcon,
    UserIcon,
} from '@heroicons/react/24/outline';
import Spinner from '@/components/common/Spinner';
import {
    FiberDeliveryApi,
    type FiberDeliveryDetailResponse,
    type FiberDeliveryResponse,
} from '@/api/sales/FiberDelivery';
import {
    CodeBadge,
    DELIVERY_STATUS_LABEL,
    DELIVERY_TYPE_LABEL,
    FdModal,
    formatDateTime,
    formatKg,
    getErrorMessage,
} from './fiberDeliveryShared';

/** 상세에서 고를 수 있는 처리 (실제 처리는 페이지가 다이얼로그를 띄워 진행) */
export type FiberDeliveryAction = 'confirm' | 'unconfirm' | 'cancel' | 'reject';

interface Props {
    deliCode: string;
    /** 위에 확인/반려 다이얼로그가 떠 있으면 true — 이 모달이 Esc/바깥 클릭으로 닫히지 않게 */
    isBlocked?: boolean;
    onClose: () => void;
    /** 수정 저장 후 (목록 새로고침용) */
    onSaved: () => void;
    /** 확인 / 확인 취소 / 취소 / 반려 선택 */
    onAction: (action: FiberDeliveryAction, delivery: FiberDeliveryResponse) => void;
}

type Row = { label: string; icon: ComponentType<{ className?: string }>; view: ReactNode };

/**
 * 납품 상세 모달
 * - 미확인: 수정 저장 · 확인 · 반려 · 취소
 * - 반려: 수정 저장 · 다시 확인 · 취소
 * - 완료: 읽기 전용, 확인 취소만 (고치려면 확인 취소 후 수정)
 * - 취소: 읽기 전용, 아무 처리도 불가
 * - 강제 마감 사유는 비워서 저장하면 기존 사유 유지
 */
export function FiberDeliveryDetailModal({ deliCode, isBlocked = false, onClose, onSaved, onAction }: Props) {
    const [detail, setDetail] = useState<FiberDeliveryDetailResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const [deliveryDate, setDeliveryDate] = useState('');
    const [deliveryPlace, setDeliveryPlace] = useState('');
    const [forceReason, setForceReason] = useState('');
    const [note, setNote] = useState('');

    const delivery = detail?.delivery;
    const isForced = delivery?.deliveryType === 'FORCED';
    const isConfirmed = delivery?.status === 'CONFIRMED';
    const isRejected = delivery?.status === 'REJECTED';
    const isCancelled = delivery?.status === 'CANCELLED';
    /** 수정 불가 (완료 / 취소) */
    const isLocked = isConfirmed || isCancelled;

    /** 폼을 납품 값으로 맞춤 */
    const resetForm = (d?: FiberDeliveryResponse) => {
        setDeliveryDate(d?.deliveryDate ?? '');
        setDeliveryPlace(d?.deliveryPlace ?? '');
        setForceReason('');
        setNote(d?.note ?? '');
        setErrorMsg(null);
    };

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setIsLoading(true);
            try {
                const res = await FiberDeliveryApi.getDetail(deliCode);
                if (cancelled || !res?.data) return;
                setDetail(res.data);
                resetForm(res.data.delivery);
            } catch (error) {
                if (!cancelled) {
                    console.error('납품 상세 조회 실패:', error);
                    setErrorMsg(getErrorMessage(error, '납품 상세를 불러오지 못했습니다.'));
                }
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [deliCode]);

    const isDirty =
        !!delivery &&
        (deliveryDate !== (delivery.deliveryDate ?? '') ||
            deliveryPlace.trim() !== (delivery.deliveryPlace ?? '') ||
            forceReason.trim() !== '' ||
            note.trim() !== (delivery.note ?? ''));

    const handleSave = async () => {
        if (!deliveryDate) {
            setErrorMsg('납품일을 입력해 주세요.');
            return;
        }
        setIsSaving(true);
        setErrorMsg(null);
        try {
            await FiberDeliveryApi.update(deliCode, {
                deliveryDate,
                deliveryPlace: deliveryPlace.trim() || null,
                forceReason: isForced ? forceReason.trim() || null : null,
                note: note.trim() || null,
            });
            window.alert(`${deliCode} 수정했습니다.`);
            onSaved();
        } catch (error) {
            console.error('납품 수정 실패:', error);
            setErrorMsg(getErrorMessage(error, '납품 수정에 실패했습니다.'));
        } finally {
            setIsSaving(false);
        }
    };

    /** 저장 안 한 수정이 있으면 한 번 묻고 처리 다이얼로그로 넘김 */
    const handleAction = (action: FiberDeliveryAction) => {
        if (!delivery) return;
        if (isDirty && (action === 'confirm' || action === 'reject')) {
            const ok = window.confirm('저장하지 않은 수정 내용이 있습니다. 저장하지 않고 진행할까요?');
            if (!ok) return;
        }
        onAction(action, delivery);
    };

    const rows: Row[] = delivery
        ? [
              { label: '수주번호', icon: QrCodeIcon, view: delivery.orderCode },
              {
                  label: '거래처',
                  icon: BuildingOffice2Icon,
                  view: `${delivery.bpNm}${delivery.bpManagerNm ? ` · 담당 ${delivery.bpManagerNm}` : ''}`,
              },
              { label: '납품일', icon: CalendarDaysIcon, view: delivery.deliveryDate },
              { label: '납품량', icon: CubeIcon, view: `${formatKg(delivery.deliveryQty)} kg` },
              {
                  label: '미출고량',
                  icon: ExclamationCircleIcon,
                  view:
                      delivery.unshippedQty > 0 ? (
                          <span className="valueText warn">{formatKg(delivery.unshippedQty)} kg</span>
                      ) : (
                          '0.00 kg'
                      ),
              },
              { label: '납품장소', icon: MapPinIcon, view: delivery.deliveryPlace || '-' },
              ...(isForced
                  ? [
                        {
                            label: '강제 마감 사유',
                            icon: ChatBubbleBottomCenterTextIcon,
                            view: delivery.forceReason || '-',
                        },
                    ]
                  : []),
              { label: '비고', icon: ChatBubbleBottomCenterTextIcon, view: delivery.note || '-' },
              {
                  label: '등록자',
                  icon: UserIcon,
                  view: `${delivery.registeredByNm || '-'} · ${formatDateTime(delivery.createdAt)}`,
              },
          ]
        : [];

    const stateNote = delivery ? (
        delivery.status === 'UNCONFIRMED' ? (
            <div className="fdNote fdNote--info">
                확인 전입니다. 내용이 맞으면 <b>확인</b>(수주 완료), 맞지 않으면 사유를 적어 <b>반려</b>하세요.
                {delivery.rejectReason && (
                    <>
                        <br />
                        이전 반려: {delivery.rejectReason}
                    </>
                )}
            </div>
        ) : isRejected ? (
            <div className="fdNote fdNote--danger">
                <b>반려</b> · {delivery.rejectedByNm || '-'} · {formatDateTime(delivery.rejectedAt)}
                <br />
                {delivery.rejectReason}
                <br />
                바로잡았으면 다시 확인하고, 다시 등록해야 하면 취소하세요.
            </div>
        ) : isCancelled ? (
            <div className="fdNote fdNote--muted">
                <b>취소</b> · {delivery.cancelledByNm || '-'} · {formatDateTime(delivery.cancelledAt)}
                {delivery.cancelReason && (
                    <>
                        <br />
                        {delivery.cancelReason}
                    </>
                )}
                <br />
                취소된 납품은 더 이상 처리할 수 없습니다. 수주는 미등록 수주 목록에서 다시 등록하면 새 납품코드로
                만들어집니다.
            </div>
        ) : (
            <div className="fdNote fdNote--good">
                <b>완료</b> · 확인 {delivery.confirmedByNm || '-'} · {formatDateTime(delivery.confirmedAt)}. 완료 건은
                수정 · 취소할 수 없습니다. 고치려면 확인 취소를 먼저 하세요.
                {delivery.rejectReason && (
                    <>
                        <br />
                        이전 반려: {delivery.rejectReason}
                    </>
                )}
            </div>
        )
    ) : null;

    return (
        <FdModal
            title={
                <span className="fdTitleWithBadge">
                    납품 상세
                    {delivery && <CodeBadge map={DELIVERY_STATUS_LABEL} code={delivery.status} />}
                    {delivery && <CodeBadge map={DELIVERY_TYPE_LABEL} code={delivery.deliveryType} />}
                </span>
            }
            subtitle={deliCode}
            onClose={onClose}
            isBusy={isSaving || isBlocked}
            footer={
                delivery &&
                (isCancelled ? (
                    <div className="detailModalFooterRight">
                        <button type="button" className="ghostButton" onClick={onClose}>
                            닫기
                        </button>
                    </div>
                ) : isConfirmed ? (
                    <>
                        <div className="detailModalFooterLeft">
                            <button
                                type="button"
                                className="btnDanger"
                                onClick={() => handleAction('unconfirm')}
                                disabled={isSaving}
                            >
                                확인 취소
                            </button>
                        </div>
                        <div className="detailModalFooterRight">
                            <button type="button" className="ghostButton" onClick={onClose}>
                                닫기
                            </button>
                        </div>
                    </>
                ) : (
                    <>
                        <div className="detailModalFooterLeft">
                            <button
                                type="button"
                                className="btnDanger"
                                onClick={() => handleAction('cancel')}
                                disabled={isSaving}
                            >
                                납품 취소
                            </button>
                            {!isRejected && (
                                <button
                                    type="button"
                                    className="btnDanger"
                                    onClick={() => handleAction('reject')}
                                    disabled={isSaving}
                                >
                                    반려
                                </button>
                            )}
                        </div>
                        <div className="detailModalFooterRight">
                            <button
                                type="button"
                                className="ghostButton"
                                onClick={handleSave}
                                disabled={isSaving || !isDirty}
                            >
                                {isSaving ? '저장 중…' : '수정 저장'}
                            </button>
                            <button
                                type="button"
                                className="primaryButton"
                                onClick={() => handleAction('confirm')}
                                disabled={isSaving}
                            >
                                {isRejected ? '다시 확인' : '확인'}
                            </button>
                        </div>
                    </>
                ))
            }
        >
            {isLoading ? (
                <div className="fdStateBox">
                    <Spinner />
                </div>
            ) : !detail || !delivery ? (
                <div className="fdErrorBox">{errorMsg ?? '납품 정보를 찾을 수 없습니다.'}</div>
            ) : (
                <>
                    {stateNote}

                    <div className="detailRows">
                        {rows.map(({ label, icon: Icon, view }) => (
                            <div key={label} className="detailRow">
                                <div className="detailRowLabel">
                                    <Icon className="detailRowIcon" aria-hidden="true" />
                                    <span>{label}</span>
                                </div>
                                <div className="detailRowValue">{view}</div>
                            </div>
                        ))}
                    </div>

                    <p className="fdSectionLabel">납품품목</p>
                    <div className="fdTableWrap">
                        <table className="fdSubTable">
                            <thead>
                                <tr>
                                    <th scope="col">제품</th>
                                    <th scope="col">품목코드</th>
                                    <th scope="col" className="isNum">
                                        출고 중량 ({delivery.products[0]?.unit ?? 'kg'})
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {delivery.products.length ? (
                                    delivery.products.map((p) => (
                                        <tr key={p.itemCode}>
                                            <td>{p.itemNm}</td>
                                            <td>
                                                <span className="fdCode">{p.itemCode}</span>
                                            </td>
                                            <td className="isNum">{formatKg(p.qty)}</td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={3} className="fdEmptyCell">
                                            납품품목이 없습니다.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    <p className="fdSectionLabel">출고 완료된 출고지시서</p>
                    <div className="fdTableWrap">
                        <table className="fdSubTable">
                            <thead>
                                <tr>
                                    <th scope="col">출고지시서</th>
                                    <th scope="col">출고 예정일</th>
                                    <th scope="col">실제 출고일시</th>
                                    <th scope="col">인도 장소</th>
                                    <th scope="col" className="isNum">포장 수</th>
                                    <th scope="col" className="isNum">출고 중량 (kg)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {detail.shipments.length ? (
                                    detail.shipments.map((s) => (
                                        <tr key={s.shipId}>
                                            <td>
                                                <span className="fdCode">{s.shipId}</span>
                                            </td>
                                            <td>{s.shipDate}</td>
                                            <td className="fdNum">{formatDateTime(s.shippedAt)}</td>
                                            <td>{s.shipDest || '-'}</td>
                                            <td className="isNum">{s.packageCount}</td>
                                            <td className="isNum">{formatKg(s.shipQty)}</td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={6} className="fdEmptyCell">
                                            출고지시서가 없습니다.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {!isCancelled && (
                    <>
                    <p className="fdSectionLabel">수정</p>
                    <fieldset className="fdEditBox" disabled={isLocked || isSaving}>
                        <legend className="fdSrOnly">납품 수정</legend>
                        <div className="fdTwoCol">
                            <label className="fdField">
                                <span className="requiredLabel">
                                    납품일 <span className="required">*</span>
                                </span>
                                <input
                                    className="tableInput"
                                    type="date"
                                    value={deliveryDate}
                                    onChange={(e) => setDeliveryDate(e.target.value)}
                                />
                            </label>
                            <label className="fdField">
                                납품장소
                                <input
                                    className="tableInput"
                                    maxLength={255}
                                    value={deliveryPlace}
                                    onChange={(e) => setDeliveryPlace(e.target.value)}
                                />
                            </label>
                        </div>
                        {isForced && (
                            <label className="fdField">
                                강제 마감 사유
                                <textarea
                                    className="tableInput"
                                    maxLength={255}
                                    value={forceReason}
                                    placeholder={delivery.forceReason ?? ''}
                                    onChange={(e) => setForceReason(e.target.value)}
                                />
                                <span className="fdHint">비워서 저장하면 기존 사유가 유지됩니다.</span>
                            </label>
                        )}
                        <label className="fdField">
                            비고
                            <input
                                className="tableInput"
                                maxLength={255}
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                            />
                        </label>
                        {isConfirmed && (
                            <span className="fdHint">완료 건은 수정할 수 없습니다. 확인 취소 후 수정하세요.</span>
                        )}
                    </fieldset>
                    </>
                    )}

                    {errorMsg && <div className="fdErrorBox">{errorMsg}</div>}
                </>
            )}
        </FdModal>
    );
}
