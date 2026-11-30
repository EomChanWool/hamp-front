import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import Barcode from "react-barcode";
import { createPortal } from "react-dom";
import "@/components/modal/LabelPrintModal.css";

/**
 *  ┌────────────────────────┐
 *  │ title           badge  │  굵은 첫 줄 (필수) + 오른쪽 배지 (선택, 예: 01 / 05)
 *  │ subLeft      subRight  │  작은 안내 줄 (선택, 예: 거래처 · 수주 / 작업일)
 *  │ name (code)   qty+unit │  이름(좌) + 수량(우) 한 줄 (선택)
 *  │  ||||||||||||||||||||  │  바코드 (남는 높이를 크게 사용)
 *  └────────────────────────┘
 */
export interface LabelItem {
  /** React key 용 고유값 (selectable 일 때 선택 키로도 사용) */
  id: string;
  /** 바코드로 찍을 값 (비어 있으면 id 사용) */
  barcode: string;
  /** 첫 줄(굵게). 예) LOT번호, 설비코드, "씨드 입고", 제품명 */
  title: string;
  /** 첫 줄 오른쪽 작은 배지. 예) 포장 순번 "01 / 05" */
  badge?: string;
  /** 둘째 줄 왼쪽 작은 글씨. 예) 거래처 · 수주번호 */
  subLeft?: string;
  /** 둘째 줄 오른쪽 작은 글씨. 예) 작업일 2026-11-26 */
  subRight?: string;
  /** 이름. 예) 품목명, 설비명, 제품 LOT */
  name?: string;
  /** 이름 뒤 괄호 코드. 예) 품목코드 */
  code?: string;
  /** 수량 (undefined 이면 수량 숨김) */
  qty?: number;
  /** 수량 앞 문구 (기본 "수량") */
  qtyLabel?: string;
  /** 수량 뒤 단위 */
  unit?: string;
}

export interface LabelPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: LabelItem[];
  /** 모달 제목 (기본: 라벨 인쇄 미리보기) */
  modalTitle?: string;
  /** 제목 아래 설명 (기본: 출력 건수 안내) */
  subtitle?: ReactNode;
  /** 미리보기 아래 안내 문구 (인쇄되지 않음) */
  footerNote?: ReactNode;
  /** 값이 있으면 [인쇄] 클릭 시 확인창을 먼저 띄운다. 취소하면 인쇄하지 않음 */
  confirmMessage?: string;
  /**
   * 인쇄 흐름이 끝난 뒤(브라우저 afterprint) 호출된다. 인자로 실제 인쇄한 라벨 목록을 넘긴다.
   * LOT 관리처럼 "출력완료" 처리 API 를 호출할 때 사용.
   * ※ 브라우저는 인쇄창에서 '취소'를 눌러도 afterprint 를 발생시킨다.
   */
  onPrinted?: (printed: LabelItem[]) => void | Promise<void>;
  /** onPrinted 처리 중(API 호출 등)에는 버튼 잠금 */
  isBusy?: boolean;
  /**
   * true 면 "전체 출력 / 고른 라벨만(재출력)" 선택이 생긴다. (기본 false)
   * 고른 라벨만 모드에서는 카드를 눌러 출력할 라벨을 고른다.
   */
  selectable?: boolean;
}

type PrintRange = "all" | "pick";

export function LabelPrintModal(props: LabelPrintModalProps) {
  if (!props.isOpen) return null;
  // 열릴 때마다 선택 상태를 새로 시작하도록 내용 컴포넌트를 따로 둔다
  return <LabelPrintModalContent {...props} />;
}

function LabelPrintModalContent({
  onClose,
  items,
  modalTitle = "라벨 인쇄 미리보기",
  subtitle,
  footerNote,
  confirmMessage,
  onPrinted,
  isBusy = false,
  selectable = false,
}: LabelPrintModalProps) {
  const [range, setRange] = useState<PrintRange>("all");
  const [picked, setPicked] = useState<Set<string>>(() => new Set());

  const isPick = selectable && range === "pick";
  const printItems = useMemo(
    () => (isPick ? items.filter((item) => picked.has(item.id)) : items),
    [isPick, items, picked],
  );
  const firstPrintId = printItems[0]?.id;
  const isSingle = items.length === 1;

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBusy, onClose]);

  const changeRange = (next: PrintRange) => {
    setRange(next);
    setPicked(new Set());
  };

  const toggle = (id: string) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePrint = () => {
    if (isBusy || printItems.length === 0) return;
    if (confirmMessage && !window.confirm(confirmMessage)) return;

    if (onPrinted) {
      const printed = printItems;
      window.addEventListener(
        "afterprint",
        () => {
          void onPrinted(printed);
        },
        { once: true },
      );
    }

    window.focus();
    window.print();
  };

  const defaultSubtitle = selectable
    ? `출력 ${printItems.length}장 / 전체 ${items.length}장`
    : `선택한 항목만 라벨로 출력됩니다. (총 ${items.length}건)`;

  const modal = (
    <div id="label-print-root" className="label-print-root">
      <div className="label-modal__overlay">
        <div
          className={`label-modal ${isSingle ? "label-modal--single" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="label-modal-title"
        >
          <div className="label-modal__header">
            <div className="label-modal__heading">
              <h2 id="label-modal-title" className="label-modal__title">
                {modalTitle}
              </h2>
              <p className="label-modal__subtitle">{subtitle ?? defaultSubtitle}</p>
            </div>

            <div className="label-modal__actions">
              <button
                type="button"
                className="ghostButton label-modal__btn"
                onClick={onClose}
                disabled={isBusy}
              >
                닫기
              </button>
              <button
                type="button"
                className="primaryButton label-modal__btn"
                onClick={handlePrint}
                disabled={isBusy || printItems.length === 0}
              >
                {isBusy ? "처리 중..." : selectable ? `인쇄 (${printItems.length}장)` : "인쇄"}
              </button>
            </div>
          </div>

          {selectable && (
            <div className="label-modal__toolbar">
              <div className="label-modal__range" role="radiogroup" aria-label="출력 범위">
                <label>
                  <input
                    type="radio"
                    name="labelPrintRange"
                    value="all"
                    checked={range === "all"}
                    onChange={() => changeRange("all")}
                  />
                  전체 출력
                </label>
                <label>
                  <input
                    type="radio"
                    name="labelPrintRange"
                    value="pick"
                    checked={range === "pick"}
                    onChange={() => changeRange("pick")}
                  />
                  고른 라벨만 (재출력)
                </label>
              </div>
              {isPick && (
                <div className="label-modal__pickActions">
                  <span>라벨을 눌러 고르세요 · {picked.size}장 선택</span>
                  <button
                    type="button"
                    className="label-modal__linkBtn"
                    onClick={() => setPicked(new Set(items.map((item) => item.id)))}
                  >
                    모두 선택
                  </button>
                  <button
                    type="button"
                    className="label-modal__linkBtn"
                    disabled={picked.size === 0}
                    onClick={() => setPicked(new Set())}
                  >
                    선택 해제
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="label-modal__body">
            <div className={`label-modal__grid ${isSingle ? "label-modal__grid--single" : ""}`}>
              {items.map((item) => {
                const included = !isPick || picked.has(item.id);
                const className = [
                  "label-card",
                  isPick ? "label-card--pickable" : "",
                  included ? "" : "is-excluded",
                  isPick && included ? "is-picked" : "",
                  item.id === firstPrintId ? "is-print-first" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                const pickProps = isPick
                  ? {
                      role: "checkbox" as const,
                      "aria-checked": included,
                      "aria-label": `${item.barcode || item.id} 라벨 선택`,
                      tabIndex: 0,
                      onClick: () => toggle(item.id),
                      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
                        if (e.key === " " || e.key === "Enter") {
                          e.preventDefault();
                          toggle(item.id);
                        }
                      },
                    }
                  : {};

                return (
                  <div key={item.id} className={className} {...pickProps}>
                    {/* 1. 제목 + 배지 */}
                    <div className="label-card__head">
                      <div className="label-card__title">{item.title}</div>
                      {item.badge && <span className="label-card__badge">{item.badge}</span>}
                    </div>

                    {/* 2. 작은 안내 줄 */}
                    {(item.subLeft || item.subRight) && (
                      <div className="label-card__sub">
                        <span className="label-card__subLeft">{item.subLeft}</span>
                        <span className="label-card__subRight">{item.subRight}</span>
                      </div>
                    )}

                    {/* 3. 이름 · 수량 한 줄 */}
                    {(item.name || item.qty !== undefined) && (
                      <div className="label-card__meta">
                        <div className="label-card__name">
                          {item.name}
                          {item.name && item.code && (
                            <span className="label-card__code"> ({item.code})</span>
                          )}
                        </div>

                        {item.qty !== undefined && (
                          <div className="label-card__qty">
                            {item.qtyLabel ?? "수량"}{" "}
                            <strong>
                              {item.qty.toLocaleString()}
                              {item.unit ? ` ${item.unit}` : ""}
                            </strong>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 4. 바코드 (QR 이 빠진 만큼 막대를 높게) */}
                    <div className="label-card__barcode">
                      <Barcode
                        value={item.barcode || item.id}
                        width={1.6}
                        height={100}
                        fontSize={16}
                        displayValue={true}
                        margin={0}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {footerNote && <p className="label-modal__note">{footerNote}</p>}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
