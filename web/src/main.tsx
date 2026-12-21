import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App as AntApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import App from '@/App';
import { AuthProvider } from '@/auth';
import { themeConfig } from '@/theme';
import '@/styles/tokens.css';
import '@/styles/shell.css';
import '@/styles/components.css';
import '@/styles/pages.css';

const container = document.getElementById('root');
if (!container) throw new Error('未找到应用挂载节点');

createRoot(container).render(
  <StrictMode>
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <AntApp>
        <BrowserRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
);
