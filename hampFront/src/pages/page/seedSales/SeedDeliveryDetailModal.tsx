import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import {
    BuildingOffice2Icon,
    CalendarDaysIcon,
    ChatBubbleBottomCenterTextIcon,
    CubeIcon,
    MapPinIcon,
    QrCodeIcon,
    UserIcon,
} from '@heroicons/react/24/outline';
import Spinner from '@/components/common/Spinner';
import { DeliveryApi, type DeliveryDetailResponse, type DeliveryResponse } from '@/api/sales/Delivery';
import {
    CodeBadge,
    DELIVERY_STATUS_LABEL,
    SHIPMENT_STATUS_LABEL,
    SdModal,
    formatDateTime,
    formatQty,
    getErrorMessage,
} from './seedDeliveryShared';

interface Props {
    deliCode: string;
    /** 위에 취소 모달이 떠 있으면 true — 이 모달이 Esc/바깥 클릭으로 닫히지 않게 */
    isBlocked?: boolean;
    onClose: () => void;
    /** 취소 선택 (실제 처리는 페이지가 취소 모달을 띄워 진행) */
    onCancel: (delivery: DeliveryResponse) => void;
}

type Row = { label: string; icon: ComponentType<{ className?: string }>; view: ReactNode };

/**
 * 식품 납품 상세 모달 (읽기 전용)
 * - 완료: 납품 취소만 가능
 * - 취소: 아무 처리도 불가
 * - 이 수주에 달린 출고지시서 목록을 같이 보여줌
 */
export function SeedDeliveryDetailModal({ deliCode, isBlocked = false, onClose, onCancel }: Props) {
    const [detail, setDetail] = useState<DeliveryDetailResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setIsLoading(true);
            setErrorMsg(null);
            try {
                const res = await DeliveryApi.getDetail(deliCode);
                if (!cancelled) setDetail(res?.data ?? null);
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

    const delivery = detail?.delivery;
    const isConfirmed = delivery?.status === 'CONFIRMED';
    const isCancelled = delivery?.status === 'CANCELLED';

    const rows: Row[] = delivery
        ? [
              { label: '수주번호', icon: QrCodeIcon, view: delivery.orderCode },
              { label: '거래처', icon: BuildingOffice2Icon, view: delivery.bpNm || '-' },
              { label: '납품일', icon: CalendarDaysIcon, view: delivery.deliveryDate || '-' },
              { label: '납품량', icon: CubeIcon, view: formatQty(delivery.deliveryQty) },
              { label: '납품장소', icon: MapPinIcon, view: delivery.deliveryPlace || '-' },
              { label: '비고', icon: ChatBubbleBottomCenterTextIcon, view: delivery.note || '-' },
              {
                  label: '등록 = 확인',
                  icon: UserIcon,
                  view: `${delivery.confirmedByNm || delivery.registeredByNm || '-'} · ${formatDateTime(
                      delivery.confirmedAt ?? delivery.createdAt,
                  )}`,
              },
          ]
        : [];

    const stateNote = delivery ? (
        isCancelled ? (
            <div className="sdNote sdNote--muted">
                <b>취소</b> · {delivery.cancelledByNm || '-'} · {formatDateTime(delivery.cancelledAt)}
                <br />
                {delivery.cancelReason ? `사유: ${delivery.cancelReason}` : '사유 없음'}
                <br />
                취소된 납품은 더 이상 처리할 수 없습니다. 수주는 미등록 수주 목록에서 다시 등록할 수 있습니다.
            </div>
        ) : (
            <div className="sdNote sdNote--good">
                <b>완료</b> · 등록과 동시에 완료 처리되었습니다. 잘못 등록했다면 <b>납품 취소</b>로 재고를 복구하고
                수주를 다시 열 수 있습니다.
            </div>
        )
    ) : null;

    return (
        <SdModal
            title="납품 상세"
            badges={delivery && <CodeBadge map={DELIVERY_STATUS_LABEL} code={delivery.status} />}
            subtitle={deliCode}
            onClose={onClose}
            isBusy={isBlocked}
            footer={
                delivery &&
                (isConfirmed ? (
                    <>
                        <div className="detailModalFooterLeft">
                            <button type="button" className="btnDanger" onClick={() => onCancel(delivery)}>
                                납품 취소
                            </button>
                        </div>
                        <div className="detailModalFooterRight">
                            <button type="button" className="ghostButton" onClick={onClose}>
                                닫기
                            </button>
                        </div>
                    </>
                ) : (
                    <div className="detailModalFooterRight">
                        <button type="button" className="ghostButton" onClick={onClose}>
                            닫기
                        </button>
                    </div>
                ))
            }
        >
            {isLoading ? (
                <div className="sdStateBox">
                    <Spinner />
                </div>
            ) : !detail || !delivery ? (
                <div className="sdErrorBox">{errorMsg ?? '납품 정보를 찾을 수 없습니다.'}</div>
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

                    <p className="sdSectionLabel">이 수주에 달린 출고지시서</p>
                    <div className="sdTableWrap">
                        <table className="sdSubTable">
                            <thead>
                                <tr>
                                    <th scope="col">출고지시서</th>
                                    <th scope="col">출고일</th>
                                    <th scope="col">상태</th>
                                    <th scope="col" className="isNum">
                                        스캔확정 수량
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {detail.shipments?.length ? (
                                    detail.shipments.map((s) => (
                                        <tr key={s.shipId}>
                                            <td>
                                                <span className="sdCode">{s.shipId}</span>
                                            </td>
                                            <td className="sdNum">{s.shipDate || '-'}</td>
                                            <td>
                                                <CodeBadge map={SHIPMENT_STATUS_LABEL} code={s.status} />
                                            </td>
                                            <td className="isNum">{formatQty(s.qty)}</td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={4} className="sdEmptyCell">
                                            출고지시서가 없습니다.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </SdModal>
    );
}
