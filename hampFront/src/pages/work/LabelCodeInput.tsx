import { useState } from 'react';
import { ChevronUpIcon, PencilSquareIcon } from '@heroicons/react/24/outline';

/* ================================================================
   라벨 번호 직접 입력 (전처리 / 출고처리 공용)
   - 평소에는 버튼만 보이고, 누르면 입력칸이 열리면서 바로 포커스가 잡힌다
   - 키보드형 스캐너는 마지막에 Enter 를 보내므로 열어 둔 상태에서 그대로 찍으면 된다
   - 한 번 열면 닫기 전까지 유지 (연속 입력/스캔용)
================================================================ */

interface LabelCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter 또는 [스캔] 버튼 */
  onSubmit: () => void;
  placeholder: string;
  ariaLabel: string;
  /** 처리 대기 + 처리 중인 스캔 건수 (버튼 문구용) */
  pendingCount: number;
  disabled?: boolean;
}

export function LabelCodeInput({
  value,
  onChange,
  onSubmit,
  placeholder,
  ariaLabel,
  pendingCount,
  disabled = false,
}: LabelCodeInputProps) {
  const [isOpen, setIsOpen] = useState(false);

  const handleToggle = () => {
    // 숨겨진 칸에 입력값이 남지 않도록 닫을 때 비운다
    if (isOpen) onChange('');
    setIsOpen(!isOpen);
  };

  return (
    <div className="workPtManual">
      <button
        type="button"
        className="workPtManualToggle"
        onClick={handleToggle}
        disabled={disabled}
        aria-expanded={isOpen}
      >
        {isOpen ? <ChevronUpIcon aria-hidden="true" /> : <PencilSquareIcon aria-hidden="true" />}
        {isOpen ? '입력칸 닫기' : '라벨 번호 직접 입력'}
      </button>

      {isOpen && (
        <div className="workPtScanInput">
          <input
            type="text"
            autoFocus
            value={value}
            placeholder={placeholder}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            aria-label={ariaLabel}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSubmit();
              }
            }}
          />
          {/* 스캔 처리 중에도 다음 라벨은 계속 입력 가능 (큐로 순서대로 처리) */}
          <button type="button" disabled={!value.trim() || disabled} onClick={onSubmit}>
            {pendingCount > 0 ? `처리 중(${pendingCount})` : '스캔'}
          </button>
        </div>
      )}
    </div>
  );
}
