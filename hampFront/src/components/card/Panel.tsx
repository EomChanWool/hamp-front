import type { ReactNode } from "react";

/**
 * 제목 + 우측 액션 버튼이 있는 흰색 카드 컨테이너. 페이지 콘텐츠를 감싸는 기본 단위
 *
 * 사용 예)
 * <Panel title="출입 이력 조회 목록" toolbar={<SearchBand ... />}>
 *   <table>...</table>
 * </Panel>
 */
type PanelProps = {
  title: ReactNode;
  // string 이면 기본 버튼으로 렌더링(onAction 연결), ReactNode 면 그대로 렌더링(버튼 그룹 등)
  action?: string | ReactNode;
  onAction?: () => void;
  // 패널 안 맨 위(목록 위)에 놓이는 검색/툴바 영역. 보통 <SearchBand />
  toolbar?: ReactNode;
  children: ReactNode;
};

export function Panel({ title, action, onAction, toolbar, children }: PanelProps) {
  const actionNode =
    typeof action === "string" ? (
      <button type="button" className="miniButton primary" onClick={onAction}>
        {action}
      </button>
    ) : (
      action
    );

  return (
    <section className="panel">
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
