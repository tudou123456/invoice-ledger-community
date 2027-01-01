import type { ReactNode } from 'react';
import { Button, Result, Spin } from 'antd';
import { FileTextOutlined } from '@ant-design/icons';
import { version as APP_VERSION } from '../../../package.json';
import './auth.css';

export const PRODUCT_NAME = '票册 · 发票台账社区版';

interface AuthFrameProps {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthFrame({ title, subtitle, children, footer }: AuthFrameProps) {
  return (
    <div className="auth">
      <aside className="auth-hero">
        <div className="auth-hero__brand">
          <span className="auth-hero__mark">
            <FileTextOutlined />
          </span>
          <span className="auth-hero__name">{PRODUCT_NAME}</span>
        </div>
        <div className="auth-hero__foot">数据仅存本机 · v{APP_VERSION}</div>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <header className="auth-card__head">
            <h1 className="auth-card__title">{title}</h1>
            {subtitle ? <p className="auth-card__subtitle">{subtitle}</p> : null}
          </header>
          {children}
          {footer ? <div className="auth-card__foot">{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}

/** 确认登录态期间的整屏等待。 */
export function AuthLoading({ text = '正在进入系统…' }: { text?: string }) {
  return (
    <div className="auth-loading" role="status" aria-live="polite">
      <span className="auth-loading__mark">
        <FileTextOutlined />
      </span>
      <Spin size="small" />
      <span className="auth-loading__text">{text}</span>
    </div>
  );
}

/** 服务不可用、无法确认登录态：给重试入口，而不是把人当成未登录弹到登录页。 */
export function AuthBootstrapError({ onRetry }: { onRetry: () => void }) {
  return (
    <AuthFrame title="连不上服务器" subtitle="暂时无法确认登录状态。请确认服务已经启动，然后重试。">
      <Result
        status="warning"
        title="服务没有应答"
        subTitle="如果是本机使用，请双击 start.cmd 重新启动服务；如果是访问其他电脑，请确认那台电脑已开机并在同一网络。"
      />
      <Button type="primary" size="large" block onClick={onRetry}>
        重试
      </Button>
    </AuthFrame>
  );
}
