import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiberWorkOrderApi } from "@/api/inpi/FiberWorkOrder";
import { getErrorMessage } from "@/utils/fiberWorkOrder";
import "@/components/modal/ScanModal.css";

export interface InpiWorkOrdersScanModalProps {
  open: boolean;
  onClose: () => void;
  onScanned: () => void;
}

export function InpiWorkOrdersScanModal({
  open,
  onClose,
  onScanned,
}: InpiWorkOrdersScanModalProps) {
  if (!open) return null;
  return <InpiWorkOrdersScanModalContent onClose={onClose} onScanned={onScanned} />;
}

function InpiWorkOrdersScanModalContent({
  onClose,
  onScanned,
}: Omit<InpiWorkOrdersScanModalProps, "open">) {
  const [scanCode, setScanCode] = useState("");
  const [isScanning, setIsScanning] = useState(false);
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
    try {
      const res = await FiberWorkOrderApi.scan(code);
      window.alert(res.data?.message || res.message || "작업이 시작되었습니다.");
      setScanCode("");
      onScanned();
      onClose();
    } catch (error) {
      console.error("섬유 작업지시서 스캔 실패:", error);
      window.alert(getErrorMessage(error, "스캔 처리에 실패했습니다."));
    } finally {
      setIsScanning(false);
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
      aria-labelledby="inpi-wo-scan-modal-title"
    >
      <div className="detailModalHeader">
        <h3 id="inpi-wo-scan-modal-title">작업지시서 바코드 스캔 (작업 시작)</h3>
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
          섬유동 현장에서는 공용 바코드 프로그램이 같은 API(<code>POST /api/fiber-work-orders/scan</code>)를 호출합니다.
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
            placeholder="FWO-20261126-01"
            aria-label="작업지시서 바코드 값"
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
        
      </div>
      <div className="detailModalFooter">
          <button type="button" className="ghostButton" onClick={onClose}>
            닫기
          </button>
        </div>
    </div>
  </div>
);

  return createPortal(modal, document.body);
}