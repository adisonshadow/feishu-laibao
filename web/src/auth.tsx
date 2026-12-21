import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { AppMeta, AuthUser } from '@shared/types';
import { getMe, loginApi, logoutApi } from '@/api';
import { buildLoginRedirect } from '@/utils/misc';
import { BrandMark } from '@/components/BrandMark';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  meta: AppMeta | null;
  /** 刚由管理员主动退出：RequireAuth 应直接回 /login 并保留 state，而不是带 redirect 参数。 */
  justLoggedOut: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setAnonymous: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [meta, setMeta] = useState<AppMeta | null>(null);
  const [justLoggedOut, setJustLoggedOut] = useState(false);
  const bootedRef = useRef(false);

  const applyAnonymous = useCallback(() => {
    setJustLoggedOut(false);
    setUser(null);
    setStatus('anonymous');
  }, []);

  const boot = useCallback(async () => {
    try {
      const me = await getMe();
      setMeta(me.meta);
      if (me.authenticated && me.user) {
        setJustLoggedOut(false);
        setUser(me.user);
        setStatus('authenticated');
      } else {
        setJustLoggedOut(false);
        setUser(null);
        setStatus('anonymous');
      }
    } catch {
      // 后端不可达或异常时先以未登录态呈现，登录页会显示具体错误提示。
      setStatus('anonymous');
    }
  }, []);

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    void boot();
  }, [boot]);

  // 任意管理接口返回 401 时全局退出，受保护路由会自动带着 redirect 跳回登录页。
  useEffect(() => {
    const onUnauthorized = () => applyAnonymous();
    window.addEventListener('fspm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('fspm:unauthorized', onUnauthorized);
  }, [applyAnonymous]);

  const login = useCallback(async (username: string, password: string) => {
    const result = await loginApi({ username, password });
    setJustLoggedOut(false);
    setUser(result.user);
    setMeta(result.meta);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    setJustLoggedOut(true);
    try {
      await logoutApi();
    } finally {
      setUser(null);
      setStatus('anonymous');
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, meta, justLoggedOut, login, logout, setAnonymous: applyAnonymous }),
    [status, user, meta, justLoggedOut, login, logout, applyAnonymous],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return context;
}

/** 全屏品牌加载态：首次校验登录态 / 路由切换时短暂展示。 */
export function AuthSplash() {
  return (
    <div className="auth-splash" role="status" aria-live="polite" aria-label="正在校验登录状态">
      <div className="auth-splash__glow" aria-hidden="true" />
      <div className="auth-splash__inner">
        <BrandMark size={58} />
        <div className="auth-splash__name">来报</div>
        <div className="auth-splash__bar" aria-hidden="true">
          <span />
        </div>
        <div className="auth-splash__hint">飞书 AI 虚拟项目经理 · 正在进入工作台…</div>
      </div>
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, justLoggedOut } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <AuthSplash />;
  if (status === 'anonymous') {
    // 主动退出：保留 loggedOut 提示，不带 redirect 参数。
    if (justLoggedOut) return <Navigate to="/login" replace state={{ loggedOut: true }} />;
    const redirect = buildLoginRedirect(location.pathname, location.search);
    return <Navigate to={redirect} replace />;
  }
  return <>{children}</>;
}
