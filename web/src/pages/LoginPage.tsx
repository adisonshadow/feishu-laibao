import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { App } from 'antd';
import {
  ApiOutlined,
  ArrowRightOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  ExclamationCircleFilled,
  EyeInvisibleOutlined,
  EyeOutlined,
  LockOutlined,
  MessageOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useAuth, AuthSplash } from '@/auth';
import { BrandMark, BrandWordmark } from '@/components/BrandMark';
import { ApiError, toApiError } from '@/api';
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

function loginErrorMessage(error: ApiError): string {
  if (error.isNetwork || error.code === 'NETWORK_ERROR') {
    return '无法连接到管理服务，请确认服务正在运行或检查网络后重试。';
  }
  if (error.code === 'INVALID_CREDENTIALS') return '账号或密码不正确，请重新输入。';
  if (error.code === 'TOO_MANY_ATTEMPTS') return error.message || '尝试次数过多，请稍后再试。';
  if (error.code === 'VALIDATION_ERROR') return error.message || '请填写管理员账号与密码。';
  return error.message || '登录失败，请稍后重试。';
}

export function LoginPage() {
  const { status, login } = useAuth();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const redirect = sanitizeRedirect(searchParams.get('redirect'));

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [touched, setTouched] = useState(false);

  const loggedOut = Boolean((location.state as { loggedOut?: boolean } | null)?.loggedOut);

  useEffect(() => {
    document.title = '登录 · 来报';
  }, []);

  if (status === 'loading') return <AuthSplash />;
  if (status === 'authenticated') return <Navigate to={redirect} replace />;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setTouched(true);
    setError(null);

    const nextFieldErrors: { username?: string; password?: string } = {};
    if (!username.trim()) nextFieldErrors.username = '请输入管理员账号';
    if (!password) nextFieldErrors.password = '请输入管理员密码';
    setFieldErrors(nextFieldErrors);
    if (nextFieldErrors.username || nextFieldErrors.password) return;

    setSubmitting(true);
    try {
      await login(username.trim(), password);
      message.success('登录成功，欢迎回到来报工作台');
      navigate(redirect, { replace: true });
    } catch (err) {
      setError(loginErrorMessage(toApiError(err)));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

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

      <section className="login-panel" aria-label="管理员登录">
        <div className="login-panel__top">
          <span className="login-panel__badge">
            <LockOutlined aria-hidden="true" /> 管理员安全入口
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
              ADMIN ACCESS
            </div>
            <h2>欢迎回来</h2>
            <p>登录后可管理项目群、查看任务与归档、配置模型与飞书应用。</p>
          </div>

          {loggedOut && !error ? (
            <div className="login-notice login-notice--ok" role="status">
              <CheckCircleFilled aria-hidden="true" />
              <span>你已安全退出。请重新输入管理员账号与密码进入控制台。</span>
            </div>
          ) : null}

          {error ? (
            <div className="login-notice login-notice--error" role="alert">
              <ExclamationCircleFilled aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <form className="login-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
            <div className="login-field">
              <label htmlFor="login-username">管理员账号</label>
              <div className={`login-input${touched && fieldErrors.username ? ' has-error' : ''}`}>
                <span className="login-input__icon" aria-hidden="true">
                  <UserOutlined />
                </span>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (fieldErrors.username) setFieldErrors((prev) => ({ ...prev, username: undefined }));
                    if (error) setError(null);
                  }}
                  placeholder="admin"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  disabled={submitting}
                  aria-invalid={Boolean(touched && fieldErrors.username)}
                  aria-describedby={touched && fieldErrors.username ? 'login-username-error' : undefined}
                />
              </div>
              {touched && fieldErrors.username ? (
                <div className="login-field__error" id="login-username-error">
                  {fieldErrors.username}
                </div>
              ) : null}
            </div>

            <div className="login-field">
              <div className="login-field__label-row">
                <label htmlFor="login-password">登录密码</label>
                <span className="login-field__hint">由部署环境配置</span>
              </div>
              <div className={`login-input${touched && fieldErrors.password ? ' has-error' : ''}`}>
                <span className="login-input__icon" aria-hidden="true">
                  <LockOutlined />
                </span>
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    if (error) setError(null);
                  }}
                  placeholder="请输入管理员密码"
                  autoComplete="current-password"
                  disabled={submitting}
                  aria-invalid={Boolean(touched && fieldErrors.password)}
                  aria-describedby={touched && fieldErrors.password ? 'login-password-error' : undefined}
                />
                <button
                  type="button"
                  className="login-input__toggle"
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={submitting}
                  tabIndex={0}
                >
                  {showPassword ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                </button>
              </div>
              {touched && fieldErrors.password ? (
                <div className="login-field__error" id="login-password-error">
                  {fieldErrors.password}
                </div>
              ) : null}
            </div>

            <button type="submit" className="login-submit" disabled={submitting}>
              {submitting ? (
                <>
                  <span className="login-submit__spinner" aria-hidden="true" />
                  正在验证身份…
                </>
              ) : (
                <>
                  进入来报工作台
                  <ArrowRightOutlined aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="login-security">
            <SafetyCertificateOutlined aria-hidden="true" />
            <p>
              登录态通过 <strong>HttpOnly Cookie</strong> 保护，不在浏览器本地存储账号或密钥。
              管理员账号与密码由部署环境配置，如遗忘请联系系统管理员。
            </p>
          </div>
        </div>

        <div className="login-panel__foot">
          <span>© 2026 来报 · 飞书 AI 虚拟项目经理</span>
          <span className="login-panel__foot-sep" aria-hidden="true" />
          <span>Asia/Shanghai</span>
          <span className="login-panel__foot-sep" aria-hidden="true" />
          <span>阶段一 · 管理后台</span>
        </div>
      </section>
    </div>
  );
}
