import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiberShipmentApi } from '@/api/ioInpi/FiberShipment';
import { formatDateTime } from "@/utils/common";
import { fmtKg, getErrorMessage } from "@/utils/fiberWorkOrder";
import "@/components/modal/ScanModal.css";

const SCAN_LOG_MAX = 8;

type ScanLog = {
  key: number;
  ok: boolean;
  code: string;
  message: string;
  detail: string;
  at: string;
};

const SCAN_ACTION_LABEL: Record<string, string> = {
  CHECK_STARTED: "검수 시작",
  PACKAGE_CHECKED: "포대 확인",
  CHECK_FINISHED: "검수 완료",
};

export interface InpiOutboundScanModalProps {
  open: boolean;
  onClose: () => void;
  onScanned: () => void;
}

export function InpiOutboundScanModal({
  open,
  onClose,
  onScanned,
}: InpiOutboundScanModalProps) {
  if (!open) return null;
  return <InpiOutboundScanModalContent onClose={onClose} onScanned={onScanned} />;
}

function InpiOutboundScanModalContent({
  onClose,
  onScanned,
}: Omit<InpiOutboundScanModalProps, "open">) {
  const [scanCode, setScanCode] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [scanLog, setScanLog] = useState<ScanLog[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isScanning) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isScanning, onClose]);

  const handleScan = async () => {
    const code = scanCode.trim();
    if (!code || isScanning) return;

    setIsScanning(true);
    const push = (ok: boolean, message: string, detail = "") =>
      setScanLog((prev) =>
        [
          {
            key: Date.now() + Math.random(),
            ok,
            code,
            message,
            detail,
            at: new Date().toTimeString().slice(0, 8),
          },
          ...prev,
        ].slice(0, SCAN_LOG_MAX),
      );

    try {
      const res = await FiberShipmentApi.scan(code);
      const d = res.data as
        | {
            message?: string;
            action?: string;
            shipId?: string;
            packageCode?: string;
            packageQty?: number;
            checkedCount?: number;
            lineCount?: number;
            scannedAt?: string;
          }
        | undefined;
      const detail = d
        ? [
            d.action ? (SCAN_ACTION_LABEL[d.action] ?? d.action) : "",
            d.shipId,
            d.packageCode && d.packageQty != null
              ? `${d.packageCode} ${fmtKg(d.packageQty)} kg`
              : "",
            `포대 ${d.checkedCount ?? 0} / ${d.lineCount ?? 0}`,
            d.action === "CHECK_FINISHED" && d.scannedAt
              ? `마감 ${formatDateTime(d.scannedAt)}`
              : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "";
      push(true, d?.message || res.message || "처리되었습니다.", detail);
      setScanCode("");
      onScanned();
    } catch (error) {
      console.error("섬유 출고 바코드 스캔 실패:", error);
      push(false, getErrorMessage(error, "스캔 처리에 실패했습니다."));
      setScanCode("");
    } finally {
      setIsScanning(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  const modal = (
    <div
      className="detailModalBackdrop fwo-scanModalBackdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isScanning) onClose();
      }}
    >
      <div
        className="detailModal fwo-scanModal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inpi-outbound-scan-modal-title"
      >
        <div className="detailModalHeader">
          <h3 id="inpi-outbound-scan-modal-title">출고 바코드 스캔 (현장 대체 입력)</h3>
          <button
            type="button"
            className="detailModalClose"
            onClick={onClose}
            disabled={isScanning}
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        <div className="detailModalBody">
          <p className="fwo-hint">
            섬유동 현장에서는 공용 바코드 프로그램이 같은 API(<code>POST /api/fiber-shipments/scan</code>)를 호출합니다.
          </p>

          <form
            className="fwo-scan"
            onSubmit={(e) => {
              e.preventDefault();
              void handleScan();
            }}
          >
            <input
              ref={inputRef}
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
              placeholder="FSH-20261127-01 또는 FP-20261124-02-01"
              aria-label="지시서 또는 포대 바코드 값"
              autoComplete="off"
              disabled={isScanning}
            />
            <button
              type="submit"
              className="ghostButton"
              disabled={isScanning || !scanCode.trim()}
            >
              {isScanning ? "처리 중..." : "스캔"}
            </button>
          </form>

          {scanLog.length > 0 && (
            <ul className="fsh-scanFeed" aria-live="polite">
              {scanLog.map((item) => (
                <li key={item.key} className={item.ok ? "is-ok" : "is-err"}>
                  <i aria-hidden="true" />
                  <div>
                    <span className="fwo-code">{item.code}</span> · {item.message}
                    <small>
                      {item.at}
                      {item.detail && ` · ${item.detail}`}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="detailModalFooter">
          <button
            type="button"
            className="ghostButton"
            onClick={onClose}
            disabled={isScanning}
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}