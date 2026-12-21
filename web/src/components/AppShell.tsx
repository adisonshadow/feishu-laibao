import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { App, Drawer } from 'antd';
import {
  AppstoreOutlined,
  CheckSquareOutlined,
  ClockCircleOutlined,
  HistoryOutlined,
  LogoutOutlined,
  MenuOutlined,
  MessageOutlined,
  RightOutlined,
  SettingOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import { fetchHealth, getConfig } from '@/api';
import type { HealthInfo } from '@/api';
import { useAuth } from '@/auth';
import { Avatar, ConfirmModal } from '@/components/ui';
import { BrandWordmark } from '@/components/BrandMark';
import { cn, errorMessage, hostOf } from '@/utils/misc';
import { formatTime, formatTodayLine } from '@/utils/time';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  hint?: string;
}

const MAIN_NAV: NavItem[] = [
  { to: '/', label: '总览', icon: <AppstoreOutlined />, end: true, hint: '来报工作台' },
  { to: '/groups', label: '项目群组', icon: <TeamOutlined />, hint: '接入与维护项目群' },
  { to: '/tasks', label: '项目任务', icon: <CheckSquareOutlined />, hint: '任务进度与到期' },
  { to: '/archives', label: '历史存档', icon: <HistoryOutlined />, hint: '30 天保留与归档' },
  { to: '/conversations', label: '历史对话', icon: <MessageOutlined />, hint: '群内 @ 与回复' },
];

const SYSTEM_NAV: NavItem[] = [
  { to: '/automation', label: '自动化', icon: <ThunderboltOutlined />, hint: '运行策略与记录' },
  { to: '/config', label: '配置中心', icon: <SettingOutlined />, hint: '模型、飞书与规则' },
];

type HealthState = 'checking' | 'online' | 'degraded' | 'offline';

const HEALTH_LABEL: Record<HealthState, string> = {
  checking: '检测中',
  online: '已连接',
  degraded: '数据引擎异常',
  offline: '服务不可达',
};

function crumbsFor(pathname: string): { section: string; title: string } {
  if (pathname === '/' || pathname === '') return { section: '工作台', title: '总览' };
  if (pathname === '/groups') return { section: '工作台', title: '项目群组' };
  if (/^\/groups\/[^/]+/.test(pathname)) return { section: '项目群组', title: '群组详情' };
  if (pathname === '/tasks') return { section: '工作台', title: '项目任务' };
  if (pathname === '/archives') return { section: '工作台', title: '历史任务存档' };
  if (pathname === '/conversations') return { section: '工作台', title: '历史对话记录' };
  if (pathname === '/automation') return { section: '系统', title: '自动化' };
  if (pathname === '/config') return { section: '系统', title: '配置中心' };
  return { section: '工作台', title: '页面未找到' };
}

function SidebarContent({
  onNavigate,
  pendingConfig,
  health,
}: {
  onNavigate?: () => void;
  pendingConfig: boolean;
  health: HealthState;
}) {
  const { user, meta } = useAuth();
  const envLabel = meta?.environment === 'production' ? '生产环境' : '开发环境';

  const renderItem = (item: NavItem) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) => cn('nav-item', isActive && 'is-active')}
      title={item.hint}
    >
      <span className="nav-item__icon" aria-hidden="true">
        {item.icon}
      </span>
      <span className="nav-item__label">{item.label}</span>
      {item.to === '/config' && pendingConfig ? <span className="nav-item__badge">待配置</span> : null}
      <span className="nav-item__arrow" aria-hidden="true">
        <RightOutlined />
      </span>
    </NavLink>
  );

  return (
    <div className="sidebar-inner">
      <Link to="/" className="sidebar__brand" onClick={onNavigate} aria-label="返回总览">
        <BrandWordmark size={40} />
      </Link>

      <div className="sidebar__workspace">
        <span className="sidebar__workspace-pulse" aria-hidden="true" />
        <span>来报工作台</span>
        <span className="sidebar__workspace-tag">WORKSPACE</span>
      </div>

      <nav className="sidebar__nav" aria-label="主导航">
        <div className="nav-section">
          <div className="nav-section__label">工作台</div>
          {MAIN_NAV.map(renderItem)}
        </div>
        <div className="nav-section">
          <div className="nav-section__label">系统</div>
          {SYSTEM_NAV.map(renderItem)}
        </div>
      </nav>

      <div className="sidebar__spacer" />

      <div className="side-status" aria-label={`EADAF 数据引擎状态：${HEALTH_LABEL[health]}`}>
        <div className="side-status__head">
          <span className={`status-dot status-dot--${health}`} aria-hidden="true" />
          <span className="side-status__label">EADAF 数据引擎</span>
          <span className={`side-status__state side-status__state--${health}`}>{HEALTH_LABEL[health]}</span>
        </div>
        <div className="side-status__meta">
          {hostOf(meta?.eadafBaseUrl) || 'eadaf'} · FSPM v{meta?.version ?? '0.1.0'}
        </div>
      </div>

      <div className="side-admin">
        <Avatar name={user?.displayName ?? user?.username ?? '管'} size={36} />
        <div className="side-admin__text">
          <span className="side-admin__name">{user?.displayName || user?.username || '管理员'}</span>
          <span className="side-admin__role">
            {user?.username ? `@${user.username}` : '管理员'} · {envLabel}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn icon-btn--onDark side-admin__logout"
          aria-label="退出登录"
          title="退出登录"
          onClick={() => window.dispatchEvent(new Event('fspm:request-logout'))}
        >
          <LogoutOutlined />
        </button>
      </div>
      <div className="sidebar__footnote">来报 · 飞书 AI 虚拟项目经理</div>
    </div>
  );
}

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { message } = App.useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingConfig, setPendingConfig] = useState(false);
  const [health, setHealth] = useState<HealthState>('checking');
  const [now, setNow] = useState(() => new Date());
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const refreshConfigStatus = useCallback(() => {
    getConfig()
      .then((data) => setPendingConfig(!data.status.setupReady))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshConfigStatus();
    const onStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ setupReady?: boolean }>).detail;
      if (detail && typeof detail.setupReady === 'boolean') setPendingConfig(!detail.setupReady);
      else refreshConfigStatus();
    };
    const onRefresh = () => refreshConfigStatus();
    const onRequestLogout = () => {
      setLogoutError(null);
      setLogoutOpen(true);
    };
    window.addEventListener('fspm:config-status', onStatus);
    window.addEventListener('fspm:config-refresh', onRefresh);
    window.addEventListener('fspm:request-logout', onRequestLogout);
    return () => {
      window.removeEventListener('fspm:config-status', onStatus);
      window.removeEventListener('fspm:config-refresh', onRefresh);
      window.removeEventListener('fspm:request-logout', onRequestLogout);
    };
  }, [refreshConfigStatus]);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      const result: HealthInfo = await fetchHealth();
      if (!alive) return;
      if (result.ok) setHealth('online');
      else if (result.eadaf && result.eadaf.configured && !result.eadaf.reachable) setHealth('degraded');
      else setHealth('offline');
    };
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo(0, 0);
    document.title = `${crumbsFor(location.pathname).title} · 来报`;
  }, [location.pathname]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const crumbs = crumbsFor(location.pathname);

  const handleLogout = async () => {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
      setLogoutOpen(false);
      message.success('已安全退出');
    } catch (error) {
      // 即使退出接口异常，本地登录态也已清理；仍回到登录页避免停留在受保护页面。
      setLogoutOpen(false);
      message.warning(errorMessage(error, '已清除本地会话'));
    } finally {
      setLoggingOut(false);
      navigate('/login', { replace: true, state: { loggedOut: true } });
    }
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>

      <aside className="app-sidebar" aria-label="侧边导航">
        <SidebarContent pendingConfig={pendingConfig} health={health} />
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar__left">
            <button
              type="button"
              className="topbar__menu"
              aria-label="打开导航菜单"
              onClick={() => setMobileOpen(true)}
            >
              <MenuOutlined />
            </button>
            <nav className="topbar__crumbs" aria-label="面包屑">
              <span className="topbar__crumb-section">{crumbs.section}</span>
              <span className="topbar__crumb-sep" aria-hidden="true">
                /
              </span>
              <span className="topbar__crumb-current">{crumbs.title}</span>
            </nav>
          </div>
          <div className="topbar__right">
            <span className="topbar__live">
              <span className={`status-dot status-dot--${health === 'online' ? 'online' : health === 'checking' ? 'checking' : 'warn'}`} aria-hidden="true" />
              {health === 'online' ? '系统运行正常' : health === 'checking' ? '正在检测服务' : '服务状态异常'}
            </span>
            <span className="topbar__divider" aria-hidden="true" />
            <span className="topbar__date">
              <ClockCircleOutlined aria-hidden="true" />
              <span>{formatTodayLine(now)}</span>
            </span>
            <span className="topbar__tz">
              {formatTime(now.toISOString())} · Asia/Shanghai
            </span>
          </div>
        </header>

        <main className="app-content" id="main-content">
          <Outlet />
          <footer className="app-foot">
            <span>来报 · 飞书 AI 虚拟项目经理</span>
            <span className="app-foot__dot" aria-hidden="true" />
            <span>数据由 EADAF 提供</span>
            <span className="app-foot__dot" aria-hidden="true" />
            <span>来报 · 管理后台</span>
          </footer>
        </main>
      </div>

      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        placement="left"
        size={292}
        closable={false}
        className="mobile-nav-drawer"
        styles={{ body: { padding: 0, background: '#081120' }, section: { background: '#081120' } }}
        aria-label="导航菜单"
      >
        <SidebarContent onNavigate={() => setMobileOpen(false)} pendingConfig={pendingConfig} health={health} />
      </Drawer>

      <ConfirmModal
        open={logoutOpen}
        title="退出登录？"
        description="退出后需要重新输入管理员账号与密码才能进入来报工作台。"
        confirmText="退出登录"
        cancelText="继续工作"
        loading={loggingOut}
        error={logoutError}
        icon={<LogoutOutlined />}
        onConfirm={() => void handleLogout()}
        onCancel={() => {
          if (!loggingOut) {
            setLogoutOpen(false);
            setLogoutError(null);
          }
        }}
      />
    </div>
  );
}
