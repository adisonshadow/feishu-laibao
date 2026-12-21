import { useEffect } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRightOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  ExclamationCircleFilled,
  MessageOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useAuth, AuthSplash } from '@/auth';
import { BrandMark, BrandWordmark } from '@/components/BrandMark';
import { sanitizeRedirect } from '@/utils/misc';
import { formatTodayLine } from '@/utils/time';

const VALUE_POINTS = [
  {
    icon: <MessageOutlined />,
    index: '01',
    title: '讨论 → 任务',
    text: '从群聊和会议纪要里提炼负责人、截止时间与优先级，写入多维表格与 EADAF。',
  },
  {
    icon: <ThunderboltOutlined />,
    index: '02',
    title: '催办 → 周报',
    text: '到期前自动 @ 责任人，每周六 11:00 汇总进展、风险与下周计划。',
  },
  {
    icon: <ClockCircleOutlined />,
    index: '03',
    title: '30 天 → 归档',
    text: '完成记录先备份本地并校验 SHA-256，确认无误后再删除多维表格记录。',
  },
];

/** EADAF SSO 回调错误码 → 可读提示（见 server/sso.ts）。 */
const AUTH_ERRORS: Record<string, string> = {
  sso_not_configured: '来报尚未完成 EADAF 单点登录配置，请联系系统管理员。',
  state_invalid: '登录请求已过期，请重新点击“使用 EADAF 账号登录”。',
  state_mismatch: '登录校验失败，请重新登录。',
  missing_code: '没有收到 EADAF 授权码，请重新登录。',
  access_denied: '你已取消 EADAF 授权，请重新登录。',
  exchange_failed: 'EADAF 登录换票失败，请重试或联系管理员。',
  profile_failed: '读取 EADAF 用户资料失败，请稍后重试。',
  forbidden: '当前 EADAF 账号没有来报访问权限，请联系管理员。',
  password_change_required: '请先在 EADAF 修改初始密码，再回来使用单点登录。',
};

export function LoginPage() {
  const { status } = useAuth();
  const [searchParams] = useSearchParams();
  const redirect = sanitizeRedirect(searchParams.get('redirect'));
  const authErrorCode = searchParams.get('auth_error') || '';
  const loggedOut = searchParams.get('logged_out') === '1';

  useEffect(() => {
    document.title = '登录 · 来报';
  }, []);

  if (status === 'loading') return <AuthSplash />;
  if (status === 'authenticated') return <Navigate to={redirect} replace />;

  const error = authErrorCode ? AUTH_ERRORS[authErrorCode] || '登录失败，请稍后重试或联系管理员。' : null;
  const loginHref = `/auth/login?redirect=${encodeURIComponent(redirect)}`;

  return (
    <div className="login">
      <section className="login-brand" aria-label="产品介绍">
        <div className="login-brand__grid" aria-hidden="true" />
        <div className="login-brand__glow login-brand__glow--one" aria-hidden="true" />
        <div className="login-brand__glow login-brand__glow--two" aria-hidden="true" />

        <div className="login-brand__art" aria-hidden="true">
          <svg viewBox="0 0 520 520" fill="none">
            <defs>
              <radialGradient id="login-core" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(260 260) rotate(90) scale(120)">
                <stop stopColor="#6F8DFF" stopOpacity="0.5" />
                <stop offset="1" stopColor="#6F8DFF" stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle cx="260" cy="260" r="118" fill="url(#login-core)" />
            <circle cx="260" cy="260" r="112" stroke="#A9BAFF" strokeOpacity="0.28" strokeWidth="1.2" />
            <circle cx="260" cy="260" r="176" stroke="#A9BAFF" strokeOpacity="0.2" strokeWidth="1.2" strokeDasharray="3 8" />
            <circle cx="260" cy="260" r="238" stroke="#A9BAFF" strokeOpacity="0.12" strokeWidth="1.2" />
            <ellipse cx="260" cy="260" rx="222" ry="92" transform="rotate(-28 260 260)" stroke="#C7D2FE" strokeOpacity="0.3" strokeWidth="1.4" />
            <ellipse cx="260" cy="260" rx="204" ry="78" transform="rotate(38 260 260)" stroke="#93A9FF" strokeOpacity="0.26" strokeWidth="1.4" strokeDasharray="5 7" />
            <path d="M260 196l17.5 46.5L324 260l-46.5 17.5L260 324l-17.5-46.5L196 260l46.5-17.5L260 196z" fill="#FFFFFF" fillOpacity="0.94" />
            <circle cx="260" cy="260" r="11" fill="#335CFF" />
            <circle cx="430" cy="164" r="8" fill="#FFD98A" />
            <circle cx="92" cy="344" r="6" fill="#7DE2B4" />
            <circle cx="150" cy="128" r="4" fill="#A9BAFF" />
            <circle cx="404" cy="392" r="5" fill="#A9BAFF" />
            <circle cx="364" cy="122" r="3" fill="#FFFFFF" fillOpacity="0.6" />
            <circle cx="180" cy="426" r="3" fill="#FFFFFF" fillOpacity="0.5" />
          </svg>
        </div>

        <div className="login-brand__top">
          <BrandWordmark size={44} inverse subtitle="飞书 AI 虚拟项目经理 · FSPM" />
        </div>

        <div className="login-brand__content">
          <div className="eyebrow eyebrow--light">
            <span className="eyebrow__mark" aria-hidden="true" />
            AI VIRTUAL PROJECT MANAGER
          </div>
          <h1 className="login-brand__title">
            把项目作战室，
            <br />
            搬进<span className="login-brand__title-accent">飞书群</span>。
          </h1>
          <p className="login-brand__lead">
            来报（飞书 AI 虚拟项目经理）会从群讨论里提炼任务、按时催办、每周六写周报，并在 30 天后把完成记录安全归档。
            你只需要回到这张控制台，掌握全局。
          </p>

          <ul className="login-values">
            {VALUE_POINTS.map((point) => (
              <li className="login-value" key={point.index}>
                <span className="login-value__icon" aria-hidden="true">
                  {point.icon}
                </span>
                <div className="login-value__text">
                  <div className="login-value__head">
                    <span className="login-value__index">{point.index}</span>
                    <span className="login-value__title">{point.title}</span>
                  </div>
                  <p>{point.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="login-brand__foot">
          <span className="login-brand__foot-item">
            <span className="login-brand__pulse" aria-hidden="true" />
            EADAF 数据引擎 · 加密存储
          </span>
            <span className="login-brand__foot-item">来报 · FSPM v0.1.0</span>
        </div>
      </section>

      <section className="login-panel" aria-label="EADAF 单点登录">
        <div className="login-panel__top">
          <span className="login-panel__badge">
            <SafetyCertificateOutlined aria-hidden="true" /> EADAF 统一身份认证
          </span>
          <span className="login-panel__date">{formatTodayLine()}</span>
        </div>

        <div className="login-card">
          <div className="login-card__brand">
            <BrandMark size={42} />
            <div>
              <span className="login-card__brand-name">来报</span>
              <span className="login-card__brand-meta">飞书 AI 虚拟项目经理 · 管理后台</span>
            </div>
          </div>

          <div className="login-card__heading">
            <div className="eyebrow">
              <span className="eyebrow__mark" aria-hidden="true" />
              EADAF SINGLE SIGN-ON
            </div>
            <h2>使用 EADAF 账号登录</h2>
            <p>来报管理后台已接入 EADAF 单点登录，不再使用独立账号与密码。点击下方按钮将跳转到 EADAF 完成统一身份认证。</p>
          </div>

          {loggedOut && !error ? (
            <div className="login-notice login-notice--ok" role="status">
              <CheckCircleFilled aria-hidden="true" />
              <span>你已安全退出。请重新使用 EADAF 账号单点登录进入来报工作台。</span>
            </div>
          ) : null}

          {error ? (
            <div className="login-notice login-notice--error" role="alert">
              <ExclamationCircleFilled aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <a className="login-submit" href={loginHref} style={{ textDecoration: 'none' }}>
            使用 EADAF 账号登录
            <ArrowRightOutlined aria-hidden="true" />
          </a>

          <div className="login-security">
            <SafetyCertificateOutlined aria-hidden="true" />
            <p>
              登录由 <strong>EADAF 统一身份认证</strong> 完成，来报不保存你的 EADAF 密码；浏览器只持有 <strong>HttpOnly 会话 Cookie</strong>。
              首次登录或密码被管理员重置时，请先在 EADAF 修改初始密码，再回来登录。
            </p>
          </div>
        </div>

        <div className="login-panel__foot">
          <span>© 2026 来报 · 飞书 AI 虚拟项目经理</span>
          <span className="login-panel__foot-sep" aria-hidden="true" />
          <span>Asia/Shanghai</span>
          <span className="login-panel__foot-sep" aria-hidden="true" />
          <span>来报 · 管理后台</span>
        </div>
      </section>
    </div>
  );
}
