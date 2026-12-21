import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { BrandMark } from '@/components/BrandMark';

interface AppErrorBoundaryState {
  hasError: boolean;
}

/**
 * 兜底错误边界：页面渲染异常时展示品牌化错误页，而不是白屏。
 * 不把异常详情写入控制台或界面，避免意外泄露请求数据。
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 仅标记状态；错误细节不落日志/不外显。
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="fatal-error">
        <div className="fatal-error__glow" aria-hidden="true" />
        <div className="fatal-error__card">
          <BrandMark size={56} />
          <div className="eyebrow" style={{ marginTop: 24 }}>
            <span className="eyebrow__mark" aria-hidden="true" />
            LAIBAO · UNEXPECTED ERROR
          </div>
          <h1>页面开小差了</h1>
          <p>
            来报控制台在渲染这个页面时遇到了意外问题。你的登录态与数据没有受到影响，可以重新加载页面，或先返回总览。
          </p>
          <div className="fatal-error__actions">
            <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                window.location.assign('/');
              }}
            >
              返回总览
            </button>
          </div>
        </div>
      </div>
    );
  }
}
