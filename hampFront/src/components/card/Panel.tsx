
import type { ReactNode } from "react";

/**
 * 제목 + 우측 액션 버튼이 있는 흰색 카드 컨테이너. 페이지 콘텐츠를 감싸는 기본 단위
 */
type PanelProps = {
  title: ReactNode;
  action?: string | ReactNode;
  onAction?: () => void;
  toolbar?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function Panel({
  title,
  action,
  onAction,
  toolbar,
  children,
  className = "",
}: PanelProps) {
  const actionNode =
    typeof action === "string" ? (
      <button type="button" className="miniButton primary" onClick={onAction}>
        {action}
      </button>
    ) : (
      action
    );

  return (
    <section className={`panel ${className}`.trim()}>
      <div className="panelTitleRow">
        <h2>{title}</h2>
        {actionNode && <div className="panelTitleActions">{actionNode}</div>}
      </div>

      <div className="panelInner">
        {toolbar && <div className="panelToolbar">{toolbar}</div>}
        {children}
      </div>
    </section>
  );
}
