import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App as AntApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { QueryClientProvider } from '@tanstack/react-query';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmProvider } from './components/ui/ConfirmProvider';
import { AuthProvider } from './features/auth/AuthContext';
import { createQueryClient } from './api/queryClient';
import { applyCssVars } from './design/tokens';
import { themeConfig } from './theme';
import './styles/global.css';
import './styles/office.css';

dayjs.locale('zh-cn');
applyCssVars();

const queryClient = createQueryClient();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <AntApp>
        <ConfirmProvider>
          <QueryClientProvider client={queryClient}>
            <BrowserRouter>
              {/* AuthProvider 要用路由（登录后回到原地址）和查询缓存（换人时清空） */}
              <AuthProvider>
                <ErrorBoundary>
                  <App />
                </ErrorBoundary>
              </AuthProvider>
            </BrowserRouter>
          </QueryClientProvider>
        </ConfirmProvider>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
