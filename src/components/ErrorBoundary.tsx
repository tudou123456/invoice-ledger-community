import React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<React.PropsWithChildren, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    console.error('[ui] 页面渲染异常', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: '#f5f7fb',
            fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 520,
              background: '#fff',
              border: '1px solid #e9eef7',
              borderRadius: 14,
              padding: '32px 36px',
              boxShadow: '0 12px 32px rgba(15,23,42,0.08)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 650, color: '#0f172a' }}>页面出现异常</div>
            <div style={{ color: '#64748b', fontSize: 13, margin: '10px 0 20px', lineHeight: 1.8 }}>
              已记录错误信息。可以刷新页面重试；如果问题持续，请检查服务日志。
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                border: 0,
                borderRadius: 8,
                background: '#1d4ed8',
                color: '#fff',
                padding: '9px 20px',
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              刷新页面
            </button>
            <pre
              style={{
                marginTop: 20,
                padding: 12,
                background: '#f8fafc',
                borderRadius: 8,
                color: '#64748b',
                fontSize: 11,
                textAlign: 'left',
                overflow: 'auto',
                maxHeight: 160,
                whiteSpace: 'pre-wrap',
              }}
            >
              {this.state.error.message}
            </pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
