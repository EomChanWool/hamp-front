import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import {
    BuildingOffice2Icon,
    CalendarDaysIcon,
    ChatBubbleBottomCenterTextIcon,
    CubeIcon,
    ExclamationCircleIcon,
    MapPinIcon,
    QrCodeIcon,
    TagIcon,
    UserIcon,
} from '@heroicons/react/24/outline';
import Spinner from '@/components/common/Spinner';
import { FiberDeliveryApi, type FiberDeliveryDetailResponse } from '@/api/sales/FiberDelivery';
import {
    CodeBadge,
    DELIVERY_TYPE_LABEL,
    FdModal,
    formatDateTime,
    formatKg,
    getErrorMessage,
} from './fiberDeliveryShared';

interface Props {
    deliCode: string;
    onClose: () => void;
    /** 수정 / 취소 후 목록 새로고침용 */
    onChanged: (kind: 'updated' | 'cancelled') => void;
}

type Row = { label: string; icon: ComponentType<{ className?: string }>; view: ReactNode; edit?: ReactNode };

/**
 * 납품 상세 / 수정 / 취소 모달 (RowDetailModal 과 같은 흐름: 상세 → [수정] → 저장/취소)
 * - 수정 가능: 납품일, 납품장소, 강제 마감 사유(FORCED 만), 비고
 * - 강제 마감 사유는 비워서 저장하면 기존 사유 유지
 * - 납품 취소(수정 모드 왼쪽 위험 버튼): 수주가 진행(IN_PROGRESS)으로 돌아가고 납품 대기 목록으로 복귀
 */
export function FiberDeliveryDetailModal({ deliCode, onClose, onChanged }: Props) {
    const [detail, setDetail] = useState<FiberDeliveryDetailResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const [deliveryDate, setDeliveryDate] = useState('');
    const [deliveryPlace, setDeliveryPlace] = useState('');
    const [forceReason, setForceReason] = useState('');
    const [note, setNote] = useState('');

    const delivery = detail?.delivery;
    const isForced = delivery?.deliveryType === 'FORCED';

    /** 폼을 현재 납품 값으로 되돌림 */
    const resetForm = (d = delivery) => {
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
            onChanged('updated');
        } catch (error) {
            console.error('납품 수정 실패:', error);
            setErrorMsg(getErrorMessage(error, '납품 수정에 실패했습니다.'));
        } finally {
            setIsSaving(false);
        }
    };

    const handleCancelDelivery = async () => {
        if (!delivery) return;
        const ok = window.confirm(
            `${delivery.deliCode}을(를) 취소할까요?\n수주 ${delivery.orderCode}가 진행(IN_PROGRESS)으로 돌아가 납품 대기 목록으로 이동하며, 그 뒤 출고 취소도 할 수 있습니다.`,
        );
        if (!ok) return;

        setIsSaving(true);
        setErrorMsg(null);
        try {
            await FiberDeliveryApi.cancel(delivery.deliCode);
            window.alert(`${delivery.deliCode} 납품을 취소했습니다. 수주 ${delivery.orderCode}는 진행 상태로 돌아갑니다.`);
            onChanged('cancelled');
        } catch (error) {
            console.error('납품 취소 실패:', error);
            setErrorMsg(getErrorMessage(error, '납품 취소에 실패했습니다.'));
        } finally {
            setIsSaving(false);
        }
    };

    const rows: Row[] = delivery
        ? [
              { label: '납품코드', icon: QrCodeIcon, view: delivery.deliCode },
              { label: '수주번호', icon: QrCodeIcon, view: delivery.orderCode },
              {
                  label: '거래처',
                  icon: BuildingOffice2Icon,
                  view: `${delivery.bpNm}${delivery.bpManagerNm ? ` · 담당 ${delivery.bpManagerNm}` : ''}`,
              },
              { label: '등록 방식', icon: TagIcon, view: <CodeBadge map={DELIVERY_TYPE_LABEL} code={delivery.deliveryType} /> },
              {
                  label: '납품일',
                  icon: CalendarDaysIcon,
                  view: delivery.deliveryDate,
                  edit: (
                      <input
                          className="tableInput"
                          type="date"
                          value={deliveryDate}
                          onChange={(e) => setDeliveryDate(e.target.value)}
                      />
                  ),
              },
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
              {
                  label: '납품장소',
                  icon: MapPinIcon,
                  view: delivery.deliveryPlace || '-',
                  edit: (
                      <input
                          className="tableInput"
                          maxLength={255}
                          value={deliveryPlace}
                          onChange={(e) => setDeliveryPlace(e.target.value)}
                      />
                  ),
              },
              ...(isForced
                  ? [
                        {
                            label: '강제 마감 사유',
                            icon: ChatBubbleBottomCenterTextIcon,
                            view: delivery.forceReason || '-',
                            edit: (
                                <input
                                    className="tableInput"
                                    maxLength={255}
                                    value={forceReason}
                                    placeholder={`비우면 유지: ${delivery.forceReason ?? ''}`}
                                    onChange={(e) => setForceReason(e.target.value)}
                                />
                            ),
                        },
                    ]
                  : []),
              {
                  label: '비고',
                  icon: ChatBubbleBottomCenterTextIcon,
                  view: delivery.note || '-',
                  edit: (
                      <input className="tableInput" maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
                  ),
              },
              { label: '처리자', icon: UserIcon, view: delivery.completedByNm || '-' },
          ]
        : [];

    return (
        <FdModal
            title={isEditing ? '납품 수정' : '납품 상세'}
            subtitle={deliCode}
            onClose={onClose}
            isBusy={isSaving}
            footer={
                delivery && (
                    <>
                        <div className="detailModalFooterLeft">
                            {isEditing && (
                                <button
                                    type="button"
                                    className="btnDanger"
                                    onClick={handleCancelDelivery}
                                    disabled={isSaving}
                                >
                                    납품 취소
                                </button>
                            )}
                        </div>
                        <div className="detailModalFooterRight">
                            {isEditing ? (
                                <>
                                    <button
                                        type="button"
                                        className="ghostButton"
                                        onClick={() => {
                                            resetForm();
                                            setIsEditing(false);
                                        }}
                                        disabled={isSaving}
                                    >
                                        취소
                                    </button>
                                    <button type="button" className="primaryButton" onClick={handleSave} disabled={isSaving}>
                                        {isSaving ? '저장 중…' : '저장'}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <button type="button" className="ghostButton" onClick={onClose}>
                                        닫기
                                    </button>
                                    <button type="button" className="primaryButton" onClick={() => setIsEditing(true)}>
                                        수정
                                    </button>
                                </>
                            )}
                        </div>
                    </>
                )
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
                    <div className="detailRows">
                        {rows.map(({ label, icon: Icon, view, edit }) => (
                            <div key={label} className="detailRow">
                                <div className="detailRowLabel">
                                    <Icon className="detailRowIcon" aria-hidden="true" />
                                    <span>{label}</span>
                                </div>
                                <div className="detailRowValue">{isEditing && edit ? edit : view}</div>
                            </div>
                        ))}
                    </div>

                    {errorMsg && <div className="fdErrorBox">{errorMsg}</div>}

                    <p className="fdSectionLabel">납품품목</p>
                    <div className="fdTableWrap">
                        <table className="fdSubTable">
                            <thead>
                                <tr>
                                    <th scope="col">제품</th>
                                    <th scope="col">품목코드</th>
                                    <th scope="col" className="isNum">출고 중량 ({delivery.products[0]?.unit ?? 'kg'})</th>
                                </tr>
                            </thead>
                            <tbody>
                                {delivery.products.length ? (
                                    delivery.products.map((p) => (
                                        <tr key={p.itemCode}>
                                            <td>{p.itemNm}</td>
                                            <td><span className="fdCode">{p.itemCode}</span></td>
                                            <td className="isNum">{formatKg(p.qty)}</td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr><td colSpan={3} className="fdEmptyCell">납품품목이 없습니다.</td></tr>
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
                                            <td><span className="fdCode">{s.shipId}</span></td>
                                            <td>{s.shipDate}</td>
                                            <td className="fdNum">{formatDateTime(s.shippedAt)}</td>
                                            <td>{s.shipDest || '-'}</td>
                                            <td className="isNum">{s.packageCount}</td>
                                            <td className="isNum">{formatKg(s.shipQty)}</td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr><td colSpan={6} className="fdEmptyCell">출고지시서가 없습니다.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </FdModal>
    );
}
