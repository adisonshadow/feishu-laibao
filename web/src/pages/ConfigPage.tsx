import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { App, AutoComplete, Button, Input, InputNumber, Select, Slider, Switch } from 'antd';
import {
  ApiOutlined,
  ArrowRightOutlined,
  BellOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleFilled,
  ControlOutlined,
  DownOutlined,
  ExclamationCircleFilled,
  EyeInvisibleOutlined,
  EyeOutlined,
  GlobalOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  KeyOutlined,
  LinkOutlined,
  LockOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SyncOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  UndoOutlined,
  UpOutlined,
} from '@ant-design/icons';
import {
  MAX_ARCHIVE_RETENTION_DAYS,
  MODEL_SUGGESTIONS,
  TASK_DELETE_USER_LIMIT,
  WEEKLY_BRIEF_LABEL,
} from '@shared/constants';
import type {
  ConfigPublic,
  ConfigResponse,
  ConfigUpdateInput,
  FeishuUserCandidate,
  SetupStep,
  TaskDeleteAuthorizedUser,
  TestResult,
  TestSnapshot,
} from '@shared/types';
import { describeError, getConfig, listFeishuUsers, testFeishu, testModel, toApiError, updateConfig } from '@/api';
import { useApi } from '@/hooks/useApi';
import { PageHeader } from '@/components/PageHeader';
import {
  Badge,
  ConfirmModal,
  CopyButton,
  ErrorState,
  Notice,
  Sk,
} from '@/components/ui';
import { cn, isHttpUrl, parseFieldErrors } from '@/utils/misc';
import {
  formatDateTime,
  formatFullDate,
} from '@/utils/time';

/* -------------------------------------------------------------------------- */
/* 常量与表单模型                                                               */
/* -------------------------------------------------------------------------- */

const SECTION_KEYS = ['model', 'feishu', 'rules', 'authorization'] as const;
type SectionKey = (typeof SECTION_KEYS)[number];

function isSectionKey(value: string | null): value is SectionKey {
  return Boolean(value && (SECTION_KEYS as readonly string[]).includes(value));
}

interface ConfigFormValues {
  botName: string;
  timezone: string;
  promptGuidance: string;
  botPersona: string;
  modelProvider: string;
  modelName: string;
  modelBaseUrl: string;
  modelApiKey: string;
  modelTemperature: number;
  modelMaxTokens: number;
  feishuAppId: string;
  feishuAppSecret: string;
  feishuVerificationToken: string;
  feishuEncryptKey: string;
  feishuDomain: string;
  weeklyBriefEnabled: boolean;
  reminderEnabled: boolean;
  reminderLeadHours: number;
  archiveEnabled: boolean;
  archiveRetentionDays: number;
  taskDeleteAuthorizedUsers: TaskDeleteAuthorizedUser[];
}

const FIELD_IDS: Record<string, string> = {
  botName: 'cfg-bot-name',
  timezone: 'cfg-timezone',
  promptGuidance: 'cfg-prompt-guidance',
  botPersona: 'cfg-bot-persona',
  modelName: 'cfg-model-name',
  modelBaseUrl: 'cfg-model-base-url',
  modelApiKey: 'cfg-model-api-key',
  modelTemperature: 'cfg-model-temperature',
  modelMaxTokens: 'cfg-model-max-tokens',
  feishuAppId: 'cfg-feishu-app-id',
  feishuAppSecret: 'cfg-feishu-app-secret',
  feishuVerificationToken: 'cfg-feishu-verification-token',
  feishuEncryptKey: 'cfg-feishu-encrypt-key',
  feishuDomain: 'cfg-feishu-domain',
  reminderLeadHours: 'cfg-reminder-lead-hours',
  archiveRetentionDays: 'cfg-archive-retention-days',
  taskDeleteAuthorizedUsers: 'cfg-task-delete-users',
};

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Shanghai', label: 'Asia/Shanghai · 北京时间（UTC+8，默认）' },
  { value: 'Asia/Hong_Kong', label: 'Asia/Hong_Kong · 香港（UTC+8）' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore · 新加坡（UTC+8）' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo · 东京（UTC+9）' },
  { value: 'UTC', label: 'UTC · 协调世界时' },
];

const MODEL_OPTIONS = MODEL_SUGGESTIONS.map((item) => ({
  value: item.value,
  label: `${item.value} · ${item.hint}`,
}));

const LEAD_PRESETS = [12, 24, 48, 72];
const TOKEN_PRESETS = [1024, 2048, 4096, 8192];
const RETENTION_PRESETS = [30, 60, 90];

const NAV_ITEMS: Array<{ key: SectionKey; num: string; title: string; desc: string; icon: ReactNode }> = [
  { key: 'model', num: '01', title: '模型服务', desc: 'DeepSeek · API Key · 参数', icon: <RobotOutlined /> },
  { key: 'feishu', num: '02', title: '飞书应用与事件', desc: 'App 凭据 · 长连接 · Webhook', icon: <ApiOutlined /> },
  { key: 'rules', num: '03', title: '运行规则', desc: 'Bot 名称 · 周报 · 提醒 · 归档', icon: <ControlOutlined /> },
  { key: 'authorization', num: '04', title: '任务授权', desc: '任务删除 · 多用户授权', icon: <SafetyCertificateOutlined /> },
];

const STEP_ICON: Record<SetupStep['key'], ReactNode> = {
  model: <RobotOutlined />,
  feishu: <ApiOutlined />,
  webhook: <LinkOutlined />,
  group: <TeamOutlined />,
};

function formFromConfig(config: ConfigPublic): ConfigFormValues {
  return {
    botName: config.botName || '',
    timezone: config.timezone || 'Asia/Shanghai',
    promptGuidance: config.promptGuidance || '',
    botPersona: config.botPersona || '',
    modelProvider: config.model.provider || 'deepseek',
    modelName: config.model.model || '',
    modelBaseUrl: config.model.baseUrl || '',
    modelApiKey: '',
    modelTemperature: config.model.temperature,
    modelMaxTokens: config.model.maxTokens,
    feishuAppId: config.feishu.appId || '',
    feishuAppSecret: '',
    feishuVerificationToken: '',
    feishuEncryptKey: '',
    feishuDomain: config.feishu.domain || 'https://open.feishu.cn',
    weeklyBriefEnabled: config.rules.weeklyBriefEnabled,
    reminderEnabled: config.rules.reminderEnabled,
    reminderLeadHours: config.rules.reminderLeadHours,
    archiveEnabled: config.rules.archiveEnabled,
    archiveRetentionDays: config.rules.archiveRetentionDays,
    taskDeleteAuthorizedUsers: normalizeTaskDeleteAuthorizedUsersInput(config.taskDeleteAuthorizedUsers || []),
  };
}

function normalizeTaskDeleteAuthorizedUsersInput(value: unknown[]): TaskDeleteAuthorizedUser[] {
  const seen = new Set<string>();
  const users: TaskDeleteAuthorizedUser[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const openId = String(item.openId || '').trim();
    if (!/^ou_[A-Za-z0-9_-]+$/.test(openId) || seen.has(openId)) continue;
    seen.add(openId);
    const name = String(item.name || openId).trim().slice(0, 100) || openId;
    users.push({ openId, name });
    if (users.length >= TASK_DELETE_USER_LIMIT) break;
  }
  return users;
}

function validateForm(values: ConfigFormValues): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!values.botName.trim()) errors.botName = '请输入虚拟项目经理名称';
  else if (values.botName.trim().length > 60) errors.botName = '名称最多 60 个字符';
  if (values.botPersona.length > 1000) errors.botPersona = '人格设定最多 1000 个字符';

  if (!values.modelName.trim()) errors.modelName = '请选择或输入模型名称';
  else if (values.modelName.trim().length > 80) errors.modelName = '模型名称最多 80 个字符';

  if (!values.modelBaseUrl.trim()) errors.modelBaseUrl = '请输入模型 API Base URL';
  else if (!isHttpUrl(values.modelBaseUrl.trim())) errors.modelBaseUrl = 'API Base URL 必须是 http(s):// 开头的有效地址';

  if (
    typeof values.modelTemperature !== 'number' ||
    !Number.isFinite(values.modelTemperature) ||
    values.modelTemperature < 0 ||
    values.modelTemperature > 2
  ) {
    errors.modelTemperature = 'Temperature 需在 0–2 之间';
  }

  if (!Number.isInteger(values.modelMaxTokens) || values.modelMaxTokens < 128 || values.modelMaxTokens > 32768) {
    errors.modelMaxTokens = '最大输出 Token 需为 128–32768 的整数';
  }

  if (values.feishuDomain.trim() && !isHttpUrl(values.feishuDomain.trim())) {
    errors.feishuDomain = '开放平台地址必须是 http(s):// 开头的有效地址';
  }

  if (!Number.isInteger(values.reminderLeadHours) || values.reminderLeadHours < 1 || values.reminderLeadHours > 168) {
    errors.reminderLeadHours = '提前提醒需为 1–168 的整数小时';
  }

  if (
    !Number.isInteger(values.archiveRetentionDays) ||
    values.archiveRetentionDays < 1 ||
    values.archiveRetentionDays > MAX_ARCHIVE_RETENTION_DAYS
  ) {
    errors.archiveRetentionDays = `保留天数需为 1–${MAX_ARCHIVE_RETENTION_DAYS} 的整数`;
  }

  if (values.taskDeleteAuthorizedUsers.length > TASK_DELETE_USER_LIMIT) {
    errors.taskDeleteAuthorizedUsers = `最多设置 ${TASK_DELETE_USER_LIMIT} 个授权用户`;
  } else if (values.taskDeleteAuthorizedUsers.some((user) => !/^ou_/.test(user.openId))) {
    errors.taskDeleteAuthorizedUsers = '授权用户必须选择带飞书 open_id 的群成员';
  }

  return errors;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* -------------------------------------------------------------------------- */
/* 子组件                                                                       */
/* -------------------------------------------------------------------------- */

function Field({
  id,
  label,
  required = false,
  aside,
  hint,
  error,
  children,
  className,
}: {
  id?: string;
  label: ReactNode;
  required?: boolean;
  aside?: ReactNode;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('field', error && 'field--error', className)}>
      <div className="field__head">
        <label className="field__label" htmlFor={id}>
          {label}
          {required ? (
            <span className="field__req" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
        {aside ? <span className="field__aside">{aside}</span> : null}
      </div>
      {children}
      {error ? (
        <div className="field__error" role="alert">
          <ExclamationCircleFilled aria-hidden="true" /> {error}
        </div>
      ) : null}
      {hint ? <div className="field__hint">{hint}</div> : null}
    </div>
  );
}

function SecretInput({
  id,
  value,
  onChange,
  placeholder,
  visible,
  onToggle,
  ariaLabel,
  error,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  visible: boolean;
  onToggle: () => void;
  ariaLabel: string;
  error?: boolean;
  disabled?: boolean;
}) {
  return (
    <Input
      id={id}
      className="secret-input"
      type={visible ? 'text' : 'password'}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      autoComplete="new-password"
      spellCheck={false}
      status={error ? 'error' : undefined}
      disabled={disabled}
      suffix={
        <button
          type="button"
          className="eye-btn"
          aria-label={visible ? `隐藏${ariaLabel}` : `显示${ariaLabel}`}
          aria-pressed={visible}
          title={visible ? '隐藏' : '显示'}
          onClick={onToggle}
          tabIndex={0}
        >
          {visible ? <EyeOutlined aria-hidden="true" /> : <EyeInvisibleOutlined aria-hidden="true" />}
        </button>
      }
    />
  );
}

function SectionHead({
  num,
  code,
  title,
  description,
  id,
  status,
}: {
  num: string;
  code: string;
  title: string;
  description: ReactNode;
  id: string;
  status?: ReactNode;
}) {
  return (
    <div className="config-section__head">
      <div className="config-section__heading">
        <span className="config-section__num" aria-hidden="true">
          {num}
        </span>
        <div>
          <div className="eyebrow">
            <span className="eyebrow__mark" aria-hidden="true" />
            {code}
          </div>
          <h2 className="config-section__title" id={id}>
            {title}
          </h2>
          <p className="config-section__desc">{description}</p>
        </div>
      </div>
      {status ? <div className="config-section__status">{status}</div> : null}
    </div>
  );
}

function TestResultPanel({
  scope,
  result,
  stale,
  dirtyInput,
  onRetry,
}: {
  scope: 'model' | 'feishu';
  result: TestResult;
  stale: boolean;
  dirtyInput: boolean;
  onRetry: () => void;
}) {
  const ok = result.ok;
  return (
    <div
      className={cn('test-result', ok ? 'test-result--ok' : 'test-result--fail')}
      role="status"
      aria-live="polite"
    >
      <div className="test-result__head">
        <span className="test-result__icon" aria-hidden="true">
          {ok ? <CheckCircleFilled /> : <CloseCircleFilled />}
        </span>
        <div className="test-result__heading">
          <div className="test-result__title">
            {ok ? '连接成功' : '连接失败'}
            <Badge tone={ok ? 'mint' : 'coral'} size="sm">
              本次测试
            </Badge>
          </div>
          <p className="test-result__message">{result.message || (ok ? '连接正常' : '测试未通过，请检查配置')}</p>
        </div>
        <Button size="small" icon={<ReloadOutlined />} onClick={onRetry}>
          重新测试
        </Button>
      </div>
      <div className="test-result__metrics">
        <div className="test-metric">
          <span className="test-metric__label">耗时</span>
          <span className="test-metric__value">
            {typeof result.latencyMs === 'number' ? `${result.latencyMs} ms` : '—'}
          </span>
        </div>
        {scope === 'model' ? (
          <div className="test-metric">
            <span className="test-metric__label">实际模型</span>
            <span className="test-metric__value mono">{result.model || '—'}</span>
          </div>
        ) : (
          <>
            <div className="test-metric">
              <span className="test-metric__label">机器人名称</span>
              <span className="test-metric__value">{result.botName || '—'}</span>
            </div>
            <div className="test-metric test-metric--wide">
              <span className="test-metric__label">Bot Open ID</span>
              <span className="test-metric__value mono-inline">
                <code className="mono">{result.botOpenId || '—'}</code>
                {result.botOpenId ? (
                  <CopyButton text={result.botOpenId} label="复制 Bot Open ID" successText="已复制 Bot Open ID" />
                ) : null}
              </span>
            </div>
          </>
        )}
        <div className="test-metric">
          <span className="test-metric__label">测试时间</span>
          <span className="test-metric__value">{formatFullDate(result.checkedAt)}</span>
        </div>
      </div>
      {stale ? (
        <div className="test-result__note test-result__note--warn">
          <InfoCircleOutlined aria-hidden="true" /> 测试后表单又有改动，结果可能不对应当前输入，建议重新测试。
        </div>
      ) : null}
      {dirtyInput ? (
        <div className="test-result__note">
          <InfoCircleOutlined aria-hidden="true" /> 测试使用当前输入，不会保存配置；点击「保存配置」后才会生效。
        </div>
      ) : null}
    </div>
  );
}

function LastTestSnapshot({
  scope,
  snapshot,
}: {
  scope: 'model' | 'feishu';
  snapshot: TestSnapshot;
}) {
  const label = scope === 'model' ? '模型连接' : '飞书凭据';
  if (!snapshot.at && !snapshot.message) {
    return (
      <div className="test-snapshot test-snapshot--empty">
        <InfoCircleOutlined aria-hidden="true" />
        尚未进行过{label}测试。填写上方内容后点击「测试{scope === 'model' ? '模型连接' : '飞书凭据'}」，无需保存即可验证。
      </div>
    );
  }
  const tone = snapshot.ok === true ? 'ok' : snapshot.ok === false ? 'fail' : 'neutral';
  return (
    <div className={cn('test-snapshot', `test-snapshot--${tone}`)}>
      <span className="test-snapshot__icon" aria-hidden="true">
        {tone === 'ok' ? <CheckCircleFilled /> : tone === 'fail' ? <CloseCircleFilled /> : <InfoCircleOutlined />}
      </span>
      <div className="test-snapshot__body">
        <div className="test-snapshot__head">
          <span className="test-snapshot__title">
            最近一次{label}测试记录
            <Badge tone={tone === 'ok' ? 'mint' : tone === 'fail' ? 'amber' : 'neutral'} size="sm">
              历史快照 · 可能已过期
            </Badge>
          </span>
          {snapshot.at ? (
            <span className="test-snapshot__time" title={formatFullDate(snapshot.at)}>
              {formatFullDate(snapshot.at)}
            </span>
          ) : null}
        </div>
        <p className="test-snapshot__message">{snapshot.message || (tone === 'ok' ? '连接成功' : '暂无测试结论')}</p>
        <p className="test-snapshot__hint">
          该结论来自上次保存的测试快照，修改{scope === 'model' ? '模型、Base URL 或 API Key' : 'App ID 或 App Secret'} 后可能已失效，请重新测试。
        </p>
      </div>
    </div>
  );
}

function ConfigSkeleton() {
  return (
    <div className="page-enter config-skeleton" role="status" aria-label="正在加载配置中心">
      <div className="card config-savebar config-savebar--skeleton">
        <Sk w={150} h={22} r={11} />
        <div className="config-savebar__actions">
          <Sk w={92} h={36} r={9} />
          <Sk w={112} h={36} r={9} />
        </div>
      </div>
      <div className="config-layout">
        <aside className="config-nav config-nav--skeleton">
          {Array.from({ length: 4 }, (_, index) => (
            <Sk key={index} w="100%" h={72} r={14} />
          ))}
          <Sk w="100%" h={128} r={16} style={{ marginTop: 14 }} />
        </aside>
        <div className="config-main">
          {Array.from({ length: 4 }, (_, index) => (
            <div className="card config-section config-section--skeleton" key={index}>
              <div className="config-section__sk-head">
                <Sk w={36} h={36} r={11} />
                <div style={{ flex: 1 }}>
                  <Sk w={120} h={10} />
                  <Sk w="36%" h={22} style={{ marginTop: 10 }} />
                  <Sk w="76%" h={11} style={{ marginTop: 12 }} />
                </div>
              </div>
              <div className="config-grid">
                {Array.from({ length: 4 }, (_, fieldIndex) => (
                  <div key={fieldIndex} className="config-section__sk-field">
                    <Sk w={92} h={11} />
                    <Sk w="100%" h={40} r={10} style={{ marginTop: 9 }} />
                    <Sk w="66%" h={9} style={{ marginTop: 8 }} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 页面                                                                         */
/* -------------------------------------------------------------------------- */

export function ConfigPage() {
  const { message } = App.useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data, error, loading, reload, setData } = useApi(getConfig, []);
  const feishuUsersState = useApi(listFeishuUsers, []);

  const [form, setForm] = useState<ConfigFormValues | null>(null);
  const [baseline, setBaseline] = useState<ConfigFormValues | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionKey>(() => {
    const raw = new URLSearchParams(location.search).get('section');
    return isSectionKey(raw) ? raw : 'model';
  });
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>({});

  const [modelTesting, setModelTesting] = useState(false);
  const [modelTest, setModelTest] = useState<TestResult | null>(null);
  const [modelTestFp, setModelTestFp] = useState<string | null>(null);
  const [modelTestError, setModelTestError] = useState<string | null>(null);

  const [feishuTesting, setFeishuTesting] = useState(false);
  const [feishuTest, setFeishuTest] = useState<TestResult | null>(null);
  const [feishuTestFp, setFeishuTestFp] = useState<string | null>(null);
  const [feishuTestError, setFeishuTestError] = useState<string | null>(null);

  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [reloadConfirmOpen, setReloadConfirmOpen] = useState(false);

  const initializedRef = useRef(false);
  const topbarRef = useRef<HTMLElement | null>(null);

  const dirty = Boolean(form && baseline && JSON.stringify(form) !== JSON.stringify(baseline));

  const initForm = useCallback((config: ConfigPublic) => {
    const next = formFromConfig(config);
    setForm(next);
    setBaseline(next);
    setErrors({});
    setSaveError(null);
    setModelTest(null);
    setModelTestFp(null);
    setModelTestError(null);
    setFeishuTest(null);
    setFeishuTestFp(null);
    setFeishuTestError(null);
    setAdvancedOpen(!config.feishu.domain || config.feishu.domain !== 'https://open.feishu.cn');
    initializedRef.current = true;
  }, []);

  // 首次加载（或手动「重新加载」后）用服务端数据初始化表单；后续保存由响应直接更新，避免覆盖未保存修改。
  useEffect(() => {
    if (data && !initializedRef.current) initForm(data.config);
  }, [data, initForm]);

  const scrollToSection = useCallback((key: SectionKey) => {
    const element = document.getElementById(`section-${key}`);
    if (!element) return;
    const header = document.querySelector('.topbar') as HTMLElement | null;
    const bar = document.querySelector('.config-savebar') as HTMLElement | null;
    const offset = (header?.offsetHeight ?? 68) + (bar?.offsetHeight ?? 64) + 22;
    const top = element.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, []);

  const updateSectionParam = useCallback(
    (key: SectionKey) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('section', key);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // 支持通过 ?section=model|feishu|rules 打开并滚动到对应小节（包括从总览 / 空态跳转）。
  useEffect(() => {
    if (!data) return;
    const section = new URLSearchParams(location.search).get('section');
    if (!isSectionKey(section)) return;
    setActiveSection(section);
    const timer = window.setTimeout(() => scrollToSection(section), 100);
    return () => window.clearTimeout(timer);
  }, [location.key, location.search, data !== undefined, scrollToSection]);

  // 滚动监听：高亮当前所在小节。
  useEffect(() => {
    if (!data) return;
    let raf = 0;
    const compute = () => {
      raf = 0;
      const header = document.querySelector('.topbar') as HTMLElement | null;
      const bar = document.querySelector('.config-savebar') as HTMLElement | null;
      const threshold = (header?.offsetHeight ?? 68) + (bar?.offsetHeight ?? 64) + 56;
      let current: SectionKey = 'model';
      for (const key of SECTION_KEYS) {
        const element = document.getElementById(`section-${key}`);
        if (element && element.getBoundingClientRect().top <= threshold) current = key;
      }
      setActiveSection(current);
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(compute);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    compute();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [data !== undefined]);

  // 刷新 / 关闭页面前提示未保存修改。
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // 站内点击离开本页时的未保存拦截（仅拦截真正切换 pathname 的链接）。
  useEffect(() => {
    if (!dirty) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as Element | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [dirty]);

  const goSection = (key: SectionKey) => {
    setActiveSection(key);
    updateSectionParam(key);
    scrollToSection(key);
  };

  const focusFirstError = (nextErrors: Record<string, string>) => {
    const firstKey = Object.keys(nextErrors)[0];
    if (!firstKey) return;
    if (firstKey === 'feishuDomain') setAdvancedOpen(true);
    const id = FIELD_IDS[firstKey];
    window.setTimeout(() => {
      const element = id ? document.getElementById(id) : null;
      if (!element) return;
      element.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      try {
        element.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }, 60);
  };

  function setField<K extends keyof ConfigFormValues>(key: K, value: ConfigFormValues[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setSaveError(null);
  }

  const toggleSecret = (key: string) => {
    setVisibleSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const requestReload = () => {
    if (saving || loading) return;
    if (dirty) setReloadConfirmOpen(true);
    else {
      initializedRef.current = false;
      reload();
    }
  };

  const confirmReload = () => {
    setReloadConfirmOpen(false);
    initializedRef.current = false;
    reload();
  };

  const handleReset = () => {
    if (!baseline || saving) return;
    setForm(baseline);
    setErrors({});
    setSaveError(null);
    message.info('已还原为上次保存的配置');
  };

  const handleSave = async () => {
    if (!form || saving) return;
    const nextErrors = validateForm(form);
    setErrors(nextErrors);
    setSaveError(null);
    if (Object.keys(nextErrors).length) {
      setSaveError('请先修正标红的字段，再保存配置。');
      focusFirstError(nextErrors);
      return;
    }

    const payload: ConfigUpdateInput = {
      botName: form.botName.trim(),
      timezone: form.timezone,
      promptGuidance: form.promptGuidance,
      botPersona: form.botPersona,
      modelProvider: form.modelProvider.trim() || 'deepseek',
      modelName: form.modelName.trim(),
      modelBaseUrl: form.modelBaseUrl.trim(),
      modelTemperature: form.modelTemperature,
      modelMaxTokens: form.modelMaxTokens,
      feishuAppId: form.feishuAppId.trim(),
      feishuDomain: form.feishuDomain.trim(),
      weeklyBriefEnabled: form.weeklyBriefEnabled,
      reminderEnabled: form.reminderEnabled,
      reminderLeadHours: form.reminderLeadHours,
      archiveEnabled: form.archiveEnabled,
      archiveRetentionDays: form.archiveRetentionDays,
      taskDeleteAuthorizedUsers: normalizeTaskDeleteAuthorizedUsersInput(form.taskDeleteAuthorizedUsers),
    };

    // 密钥只提交用户本次新输入的非空值；留空绝不发送，避免覆盖已保存的密钥。
    const newModelApiKey = form.modelApiKey.trim();
    if (newModelApiKey) payload.modelApiKey = newModelApiKey;
    const newAppSecret = form.feishuAppSecret.trim();
    if (newAppSecret) payload.feishuAppSecret = newAppSecret;
    const newVerificationToken = form.feishuVerificationToken.trim();
    if (newVerificationToken) payload.feishuVerificationToken = newVerificationToken;
    const newEncryptKey = form.feishuEncryptKey.trim();
    if (newEncryptKey) payload.feishuEncryptKey = newEncryptKey;

    setSaving(true);
    try {
      const updated = await updateConfig(payload);
      setData(updated);
      initForm(updated.config);
      window.dispatchEvent(new CustomEvent('fspm:config-status', { detail: { setupReady: updated.status.setupReady } }));
      message.success('配置已保存并生效');
    } catch (err) {
      const apiError = toApiError(err);
      const fieldMap = parseFieldErrors(apiError.details);
      const mapped: Record<string, string> = {};
      for (const [path, text] of Object.entries(fieldMap)) {
        const base = path.split('.')[0];
        if (base in FIELD_IDS) mapped[base] = text;
      }
      setErrors(mapped);
      setSaveError(apiError.message || '保存失败，请稍后重试');
      if (Object.keys(mapped).length) focusFirstError(mapped);
      message.error(`保存失败：${apiError.message || '请稍后重试'}`);
    } finally {
      setSaving(false);
    }
  };

  const stepTitles = data?.status.steps.map((step) => step.title) ?? [];
  const doneCount = data?.status.steps.filter((step) => step.done).length ?? 0;
  const pendingSteps = data?.status.steps.filter((step) => !step.done) ?? [];
  const totalSteps = data?.status.steps.length ?? 4;

  const header = (
    <PageHeader
      eyebrow="SETTINGS · 配置中心"
      title="配置中心"
      description="在这里管理 DeepSeek 模型、飞书应用与事件接入、虚拟项目经理的运行规则与任务授权设置。密钥只写不读，服务端加密存储，界面仅展示掩码。"
      meta={
        data ? (
          <>
            <span className="head-meta">
              <SafetyCertificateOutlined aria-hidden="true" /> 配置就绪度 {doneCount}/{totalSteps}
            </span>
            {pendingSteps.length > 0 ? (
              <span className="head-meta head-meta--muted">
                待完成：{pendingSteps.map((step) => step.title).join('、')}
              </span>
            ) : (
              <span className="head-meta tone-mint">全部配置项已就绪</span>
            )}
            <span className="head-meta head-meta--muted">修改即时校验 · 保存后生效</span>
          </>
        ) : undefined
      }
    />
  );

  if (!data && loading) {
    return (
      <div className="page-enter">
        {header}
        <ConfigSkeleton />
      </div>
    );
  }

  if (!data && error) {
    return (
      <div className="page-enter">
        {header}
        <div className="card">
          <ErrorState
            error={error}
            title="配置加载失败"
            description={`${describeError(error)} 请确认 BFF 服务与 EADAF 连接正常后重试。`}
            onRetry={reload}
          />
        </div>
      </div>
    );
  }

  if (!data || !form || !baseline) return null;

  const { config, status, runtime } = data;
  const lastModel = config.lastTests.model;
  const lastFeishu = config.lastTests.feishu;

  const modelDirtyInput = Boolean(
    form.modelName.trim() !== baseline.modelName.trim() ||
      form.modelBaseUrl.trim() !== baseline.modelBaseUrl.trim() ||
      form.modelApiKey.trim() !== '',
  );
  const modelCurrentFp = JSON.stringify([
    form.modelName.trim(),
    form.modelBaseUrl.trim(),
    form.modelApiKey.trim() ? 'new-key' : 'saved-key',
  ]);
  const modelTestStale = Boolean(modelTest && modelTestFp && modelTestFp !== modelCurrentFp);

  const feishuDirtyInput = Boolean(
    form.feishuAppId.trim() !== baseline.feishuAppId.trim() || form.feishuAppSecret.trim() !== '',
  );
  const feishuCurrentFp = JSON.stringify([
    form.feishuAppId.trim(),
    form.feishuAppSecret.trim() ? 'new-secret' : 'saved-secret',
  ]);
  const feishuTestStale = Boolean(feishuTest && feishuTestFp && feishuTestFp !== feishuCurrentFp);

  const modelKeyPlaceholder = config.model.hasApiKey
    ? `${config.model.apiKeyMask || '••••••••'}（留空保持不变）`
    : '尚未配置，请输入 API Key';
  const appSecretPlaceholder = config.feishu.hasAppSecret
    ? `${config.feishu.appSecretMask || '••••••••'}（留空保持不变）`
    : '尚未配置，请输入 App Secret';
  const verificationPlaceholder = config.feishu.hasVerificationToken
    ? `${config.feishu.verificationTokenMask || '••••••••'}（留空保持不变）`
    : '未填写（使用长连接时无需）';
  const encryptKeyPlaceholder = config.feishu.hasEncryptKey
    ? `${config.feishu.encryptKeyMask || '••••••••'}（留空保持不变）`
    : '未填写（使用长连接时无需）';

  const weeklyLabel = runtime.weeklyBriefLabel || WEEKLY_BRIEF_LABEL;
  const archiveScheduleLabel =
    runtime.schedules.find((schedule) => schedule.key === 'archive_completed')?.cadence ?? '每日 03:00 扫描';
  const reminderScheduleLabel =
    runtime.schedules.find((schedule) => schedule.key === 'expiry_reminder')?.cadence ?? '每 30 分钟扫描';
  const bitableScheduleLabel =
    runtime.schedules.find((schedule) => schedule.key === 'bitable_sync')?.cadence ?? '每 1 分钟';

  const timezoneOptions = TIMEZONE_OPTIONS.some((item) => item.value === form.timezone)
    ? TIMEZONE_OPTIONS
    : [...TIMEZONE_OPTIONS, { value: form.timezone, label: form.timezone }];

  const feishuUsers: FeishuUserCandidate[] = feishuUsersState.data ?? [];
  const feishuUserOptions = (() => {
    const nameCounts = new Map<string, number>();
    for (const candidate of feishuUsers) {
      nameCounts.set(candidate.name, (nameCounts.get(candidate.name) || 0) + 1);
    }
    const byId = new Map<string, { value: string; label: string }>();
    for (const candidate of feishuUsers) {
      const duplicate = (nameCounts.get(candidate.name) || 0) > 1;
      const label = duplicate
        ? `${candidate.name} · ${candidate.groupNames.join('/') || candidate.openId.slice(-8)}`
        : candidate.name;
      byId.set(candidate.openId, { value: candidate.openId, label });
    }
    for (const saved of form.taskDeleteAuthorizedUsers) {
      if (!byId.has(saved.openId)) byId.set(saved.openId, { value: saved.openId, label: `${saved.name}（已保存）` });
    }
    return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh-Hans-CN'));
  })();

  const handleTestModel = async () => {
    if (!form || modelTesting) return;
    const nextErrors: Record<string, string> = {};
    if (!form.modelName.trim()) nextErrors.modelName = '请选择或输入模型名称';
    if (!form.modelBaseUrl.trim()) nextErrors.modelBaseUrl = '请输入模型 API Base URL';
    else if (!isHttpUrl(form.modelBaseUrl.trim())) nextErrors.modelBaseUrl = 'API Base URL 必须是 http(s):// 开头的有效地址';
    if (Object.keys(nextErrors).length) {
      setErrors((prev) => ({ ...prev, ...nextErrors }));
      setModelTestError('请先修正模型名称与 API Base URL，再进行连接测试。');
      focusFirstError(nextErrors);
      return;
    }
    setModelTesting(true);
    setModelTestError(null);
    try {
      const baseUrl = form.modelBaseUrl.trim();
      const modelName = form.modelName.trim();
      const apiKey = form.modelApiKey.trim();
      const result = await testModel({ model: modelName, baseUrl, ...(apiKey ? { apiKey } : {}) });
      setModelTest(result);
      setModelTestFp(JSON.stringify([modelName, baseUrl, apiKey ? 'new-key' : 'saved-key']));
      if (result.ok) message.success('模型连接测试通过');
      else message.warning('模型连接测试未通过，请查看下方结果');
    } catch (err) {
      const text = describeError(err);
      setModelTestError(text);
      message.error(`模型测试请求失败：${text}`);
    } finally {
      setModelTesting(false);
    }
  };

  const handleTestFeishu = async () => {
    if (!form || feishuTesting) return;
    const nextErrors: Record<string, string> = {};
    if (!form.feishuAppId.trim()) nextErrors.feishuAppId = '请先填写飞书 App ID';
    if (!form.feishuAppSecret.trim() && !config.feishu.hasAppSecret) {
      nextErrors.feishuAppSecret = '请填写飞书 App Secret（或先保存已配置的 App Secret）';
    }
    if (Object.keys(nextErrors).length) {
      setErrors((prev) => ({ ...prev, ...nextErrors }));
      setFeishuTestError('请先填写飞书 App ID 与 App Secret，再测试凭据。');
      focusFirstError(nextErrors);
      return;
    }
    setFeishuTesting(true);
    setFeishuTestError(null);
    try {
      const appId = form.feishuAppId.trim();
      const appSecret = form.feishuAppSecret.trim();
      const result = await testFeishu({ appId, ...(appSecret ? { appSecret } : {}) });
      setFeishuTest(result);
      setFeishuTestFp(JSON.stringify([appId, appSecret ? 'new-secret' : 'saved-secret']));
      if (result.ok) message.success('飞书凭据测试通过');
      else message.warning('飞书凭据测试未通过，请查看下方结果');
    } catch (err) {
      const text = describeError(err);
      setFeishuTestError(text);
      message.error(`飞书凭据测试请求失败：${text}`);
    } finally {
      setFeishuTesting(false);
    }
  };

  return (
    <div className="page-enter config-page">
      {header}

      {error ? (
        <Notice
          tone="warn"
          title="配置刷新失败，当前展示上一次加载的数据"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={reload}>
              重试
            </Button>
          }
        >
          {describeError(error)}
        </Notice>
      ) : null}

      {/* 顶部保存条：未保存提示 + 保存/还原/重载 */}
      <div className={cn('config-savebar', dirty && 'is-dirty', saving && 'is-saving')}>
        <div className="config-savebar__state">
          {saveError ? (
            <span className="config-savebar__error" role="alert">
              <ExclamationCircleFilled aria-hidden="true" /> {saveError}
            </span>
          ) : dirty ? (
            <span className="dirty-pill">
              <span className="dirty-pill__dot" aria-hidden="true" />
              有未保存修改
            </span>
          ) : (
            <span className="saved-pill">
              <CheckCircleFilled aria-hidden="true" /> 所有修改已保存
            </span>
          )}
          <span className="config-savebar__meta">
            {config.updatedAt
              ? `上次保存：${formatDateTime(config.updatedAt)}${config.updatedBy ? ` · ${config.updatedBy}` : ''}`
              : '尚未保存过配置'}
            {dirty ? ' · 修改尚未写入服务端' : ''}
          </span>
        </div>
        <div className="config-savebar__actions">
          {dirty ? (
            <Button icon={<UndoOutlined />} onClick={handleReset} disabled={saving}>
              还原修改
            </Button>
          ) : null}
          <Button
            icon={<ReloadOutlined spin={loading} />}
            onClick={requestReload}
            disabled={saving || loading}
            title="从服务端重新读取配置"
          >
            {loading ? '读取中…' : '重新加载'}
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={saving}
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
            title={dirty ? '保存配置（仅提交非密钥字段与新输入的密钥）' : '当前没有需要保存的修改'}
          >
            {saving ? '保存中…' : '保存配置'}
          </Button>
        </div>
      </div>

      {saveError ? (
        <Notice
          tone="danger"
          title="配置保存失败"
          action={
            <Button size="small" type="text" onClick={() => setSaveError(null)}>
              关闭
            </Button>
          }
        >
          {saveError}
          {Object.keys(errors).length > 0 ? ' 已定位到第一个校验未通过的字段，请修正后重试。' : ' 请检查网络连接或根据提示修改后重试。'}
        </Notice>
      ) : null}

      <div className="config-layout">
        <aside className="config-nav" aria-label="配置小节导航">
          <div className="config-nav__stick">
            <div className="config-nav__label">配置小节</div>
            <nav className="config-nav__list" aria-label="配置小节">
              {NAV_ITEMS.map((item) => {
                const ready =
                  item.key === 'model' ? status.modelReady : item.key === 'feishu' ? status.feishuReady && status.webhookReady : null;
                const active = activeSection === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={cn('config-nav__item', active && 'is-active')}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => goSection(item.key)}
                  >
                    <span className="config-nav__icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="config-nav__text">
                      <span className="config-nav__heading">
                        <span className="config-nav__num">{item.num}</span>
                        {item.title}
                      </span>
                      <span className="config-nav__desc">{item.desc}</span>
                    </span>
                    {ready === null ? (
                      <span className="config-nav__state config-nav__state--neutral">
                        {item.key === 'authorization' ? '权限' : '规则'}
                      </span>
                    ) : ready ? (
                      <span className="config-nav__state config-nav__state--ok" title="已就绪">
                        <CheckCircleFilled aria-hidden="true" /> 就绪
                      </span>
                    ) : (
                      <span className="config-nav__state config-nav__state--pending" title="待配置">
                        <ExclamationCircleFilled aria-hidden="true" /> 待配置
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="config-nav__security">
              <span className="config-nav__security-icon" aria-hidden="true">
                <SafetyCertificateOutlined />
              </span>
              <div>
                <strong>密钥只写不读</strong>
                <p>API Key、App Secret 等由服务端加密存储，界面仅显示掩码；不在浏览器本地存储，也不回显完整值。</p>
              </div>
            </div>

            <div className="config-nav__tip">
              <InfoCircleOutlined aria-hidden="true" />
              <p>修改不会自动生效，请点击「保存配置」。测试连接使用当前输入，不保存也能测。</p>
            </div>
          </div>
        </aside>

        <div className="config-main">
          {/* ------------------------------ 01 模型服务 ------------------------------ */}
          <section id="section-model" className="card config-section" aria-labelledby="cfg-model-title">
            <SectionHead
              num="01"
              code="MODEL SERVICE"
              id="cfg-model-title"
              title="模型服务"
              description="配置 DeepSeek 模型与 API Key，用于群内问答、任务抽取与周报生成。密钥只写不读，界面仅展示掩码。"
              status={
                status.modelReady ? (
                  <span className="section-status section-status--ok">
                    <CheckCircleFilled aria-hidden="true" /> 模型已就绪
                  </span>
                ) : (
                  <span className="section-status section-status--pending">
                    <ExclamationCircleFilled aria-hidden="true" /> 待配置
                  </span>
                )
              }
            />

            <div className="config-grid">
              <div className="config-col">
                <div className="field">
                  <div className="field__head">
                    <span className="field__label">模型提供方 · Provider</span>
                    <span className="field__aside">只读</span>
                  </div>
                  <div className="readonly-card" aria-label="模型提供方：DeepSeek（只读）">
                    <span className="readonly-card__logo" aria-hidden="true">
                      <ThunderboltOutlined />
                    </span>
                    <div className="readonly-card__text">
                      <span className="readonly-card__name">DeepSeek</span>
                      <span className="readonly-card__meta">兼容 OpenAI Chat Completions 协议 · 由服务端统一调用</span>
                    </div>
                    <Badge tone="primary" size="sm">
                      只读
                    </Badge>
                  </div>
                  <div className="field__hint">当前阶段固定使用 DeepSeek 兼容接口；如需切换网关，请修改 API Base URL 与模型名称。</div>
                </div>
              </div>

              <div className="config-col">
                <Field
                  id="cfg-model-name"
                  label="模型名称"
                  required
                  aside="可选 deepseek-flash / deepseek-v4-pro"
                  error={errors.modelName}
                  hint="推荐 deepseek-flash（快速、低延迟）；深度任务可选 deepseek-v4-pro。下拉中只列当前可用的两款 DeepSeek 模型，也支持输入兼容 OpenAI 协议的自定义模型 ID。"
                >
                  <AutoComplete
                    id="cfg-model-name"
                    className="cfg-autocomplete"
                    value={form.modelName}
                    onChange={(value) => setField('modelName', String(value ?? ''))}
                    options={MODEL_OPTIONS}
                    placeholder="例如：deepseek-flash"
                    status={errors.modelName ? 'error' : undefined}
                    allowClear
                    style={{ width: '100%' }}
                  />
                </Field>
              </div>
            </div>

            <Field
              id="cfg-model-base-url"
              label="API Base URL"
              required
              error={errors.modelBaseUrl}
              hint="默认 https://api.deepseek.com；使用兼容网关时填写其 Base URL，需以 http(s):// 开头。"
            >
              <Input
                id="cfg-model-base-url"
                value={form.modelBaseUrl}
                onChange={(event) => setField('modelBaseUrl', event.target.value)}
                placeholder="https://api.deepseek.com"
                autoComplete="off"
                spellCheck={false}
                prefix={<span className="input-prefix-tag">URL</span>}
                status={errors.modelBaseUrl ? 'error' : undefined}
              />
            </Field>

            <Field
              id="cfg-model-api-key"
              label="模型 API Key"
              aside={
                config.model.hasApiKey ? (
                  <span className="secret-status secret-status--ok">
                    <CheckCircleFilled aria-hidden="true" /> 已配置
                  </span>
                ) : (
                  <span className="secret-status secret-status--pending">
                    <ExclamationCircleFilled aria-hidden="true" /> 未配置
                  </span>
                )
              }
              error={errors.modelApiKey}
              hint={
                config.model.hasApiKey ? (
                  <>
                    当前已配置：<code className="mono secret-mask">{config.model.apiKeyMask || '••••••••'}</code> · 留空保持不变；输入新的 Key
                    将覆盖已保存的值，保存后生效。
                  </>
                ) : (
                  '尚未配置模型 API Key。请输入 DeepSeek API Key；保存后仅以掩码展示。'
                )
              }
            >
              <SecretInput
                id="cfg-model-api-key"
                value={form.modelApiKey}
                onChange={(value) => setField('modelApiKey', value)}
                placeholder={modelKeyPlaceholder}
                visible={Boolean(visibleSecrets.modelApiKey)}
                onToggle={() => toggleSecret('modelApiKey')}
                ariaLabel="模型 API Key"
                error={Boolean(errors.modelApiKey)}
              />
            </Field>

            <div className="config-grid config-grid--params">
              <div className="config-col">
                <Field
                  id="cfg-model-temperature"
                  label="Temperature · 采样温度"
                  error={errors.modelTemperature}
                  hint="0–2 之间；越高越发散。任务抽取建议 0.1–0.3，默认 0.2。"
                >
                  <div className="range-row">
                    <Slider
                      className="range-row__slider"
                      min={0}
                      max={2}
                      step={0.05}
                      value={Number.isFinite(form.modelTemperature) ? Math.min(2, Math.max(0, form.modelTemperature)) : 0.2}
                      onChange={(value) => setField('modelTemperature', typeof value === 'number' ? value : 0.2)}
                      disabled={saving}
                    />
                    <InputNumber
                      id="cfg-model-temperature"
                      className="range-row__number"
                      min={0}
                      max={2}
                      step={0.1}
                      value={form.modelTemperature}
                      onChange={(value) => setField('modelTemperature', typeof value === 'number' ? value : 0)}
                      status={errors.modelTemperature ? 'error' : undefined}
                      aria-label="Temperature 温度数值"
                      disabled={saving}
                    />
                  </div>
                </Field>
              </div>
              <div className="config-col">
                <Field
                  id="cfg-model-max-tokens"
                  label="最大输出 Token"
                  error={errors.modelMaxTokens}
                  hint="单次回复的最大输出长度，128–32768；建议 2048–4096。"
                >
                  <div className="number-preset-row">
                    <InputNumber
                      id="cfg-model-max-tokens"
                      className="number-preset-row__number"
                      min={128}
                      max={32768}
                      step={128}
                      precision={0}
                      value={form.modelMaxTokens}
                      onChange={(value) => setField('modelMaxTokens', typeof value === 'number' ? value : 0)}
                      status={errors.modelMaxTokens ? 'error' : undefined}
                      style={{ width: 132 }}
                      aria-label="最大输出 Token"
                      disabled={saving}
                    />
                    <div className="preset-chips" role="group" aria-label="常用 Token 预设">
                      {TOKEN_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={cn('preset-chip', form.modelMaxTokens === preset && 'is-active')}
                          onClick={() => setField('modelMaxTokens', preset)}
                          aria-pressed={form.modelMaxTokens === preset}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </Field>
              </div>
            </div>

            <div className="test-panel">
              <div className="test-panel__head">
                <div className="test-panel__lead">
                  <span className="test-panel__icon" aria-hidden="true">
                    <ThunderboltOutlined />
                  </span>
                  <div>
                    <h3 className="test-panel__title">测试模型连接</h3>
                    <p>
                      使用当前表单里的模型、Base URL 与 API Key 发起一次轻量对话；<strong>不会保存配置</strong>。成功后再保存即可生效。
                    </p>
                  </div>
                </div>
                <Button
                  icon={<ThunderboltOutlined />}
                  loading={modelTesting}
                  onClick={() => void handleTestModel()}
                  disabled={saving}
                >
                  {modelTesting ? '测试中…' : '测试模型连接'}
                </Button>
              </div>

              {modelDirtyInput && !modelTest ? (
                <div className="test-dirty-hint">
                  <InfoCircleOutlined aria-hidden="true" /> 当前模型输入尚未保存：测试使用当前输入，保存后才会生效。
                </div>
              ) : null}

              {modelTestError ? (
                <Notice
                  tone="danger"
                  title="模型测试请求失败"
                  action={
                    <Button size="small" icon={<ReloadOutlined />} loading={modelTesting} onClick={() => void handleTestModel()}>
                      重试
                    </Button>
                  }
                >
                  {modelTestError}
                </Notice>
              ) : null}

              {modelTest ? (
                <TestResultPanel
                  scope="model"
                  result={modelTest}
                  stale={modelTestStale}
                  dirtyInput={modelDirtyInput}
                  onRetry={() => void handleTestModel()}
                />
              ) : (
                <LastTestSnapshot scope="model" snapshot={lastModel} />
              )}
            </div>
          </section>

          {/* ------------------------------ 02 飞书应用与事件接入 ------------------------------ */}
          <section id="section-feishu" className="card config-section" aria-labelledby="cfg-feishu-title">
            <SectionHead
              num="02"
              code="FEISHU APP & EVENT ACCESS"
              id="cfg-feishu-title"
              title="飞书应用与事件接入"
              description="填写自建应用的 App ID 与 App Secret，让系统能代表机器人调用飞书。飞书长连接已启用：通过飞书官方 SDK 长连接接收群内 @ 消息与事件，无需公网回调地址；Verification Token 与 Encrypt Key 为可选的 Webhook 兼容参数。"
              status={
                status.feishuReady && status.webhookReady ? (
                  <span className="section-status section-status--ok">
                    <CheckCircleFilled aria-hidden="true" /> 应用与事件接入已就绪
                  </span>
                ) : (
                  <span className="section-status section-status--pending">
                    <ExclamationCircleFilled aria-hidden="true" /> 待配置
                  </span>
                )
              }
            />

            <div className="config-grid">
              <div className="config-col">
                <Field
                  id="cfg-feishu-app-id"
                  label="App ID"
                  required
                  error={errors.feishuAppId}
                  hint="在飞书开放平台 → 凭证与基础信息中获取，形如 cli_xxxxxxxxxxxx。"
                >
                  <Input
                    id="cfg-feishu-app-id"
                    value={form.feishuAppId}
                    onChange={(event) => setField('feishuAppId', event.target.value)}
                    placeholder="cli_xxxxxxxxxxxxxxxx"
                    autoComplete="off"
                    spellCheck={false}
                    prefix={<span className="input-prefix-tag">ID</span>}
                    status={errors.feishuAppId ? 'error' : undefined}
                  />
                </Field>
              </div>
              <div className="config-col">
                <Field
                  id="cfg-feishu-app-secret"
                  label="App Secret"
                  required
                  error={errors.feishuAppSecret}
                  aside={
                    config.feishu.hasAppSecret ? (
                      <span className="secret-status secret-status--ok">
                        <CheckCircleFilled aria-hidden="true" /> 已配置
                      </span>
                    ) : (
                      <span className="secret-status secret-status--pending">
                        <ExclamationCircleFilled aria-hidden="true" /> 未配置
                      </span>
                    )
                  }
                  hint={
                    config.feishu.hasAppSecret ? (
                      <>
                        当前已配置：<code className="mono secret-mask">{config.feishu.appSecretMask || '••••••••'}</code> · 留空保持不变；输入新值将覆盖。
                      </>
                    ) : (
                      '尚未配置 App Secret。它与 App ID 都是事件接入的必填项，请妥善保管。'
                    )
                  }
                >
                  <SecretInput
                    id="cfg-feishu-app-secret"
                    value={form.feishuAppSecret}
                    onChange={(value) => setField('feishuAppSecret', value)}
                    placeholder={appSecretPlaceholder}
                    visible={Boolean(visibleSecrets.feishuAppSecret)}
                    onToggle={() => toggleSecret('feishuAppSecret')}
                    ariaLabel="飞书 App Secret"
                    error={Boolean(errors.feishuAppSecret)}
                  />
                </Field>
              </div>
            </div>

            <div className="event-card">
              <div className="event-card__head">
                <div className="event-card__title-row">
                  <span className="event-card__icon" aria-hidden="true">
                    <SyncOutlined />
                  </span>
                  <h3>事件接入 · 长连接模式</h3>
                  <Badge tone="primary" icon={<SyncOutlined />} size="sm">
                    长连接
                  </Badge>
                  <Badge tone="mint" icon={<CheckCircleFilled />} size="sm">
                    已启用
                  </Badge>
                </div>
                <p className="event-card__desc">
                  已启用飞书官方 SDK <strong>长连接</strong>接收群消息与 @ 事件，无需公网域名、无需回调地址；配置 App ID 与 App Secret，并按下方清单完成权限与事件订阅后，即可在群里 @来报 提问并收到回复。
                </p>
                <div className={cn('event-card__status', status.webhookReady ? 'is-ok' : 'is-pending')}>
                  {status.webhookReady ? (
                    <>
                      <CheckCircleFilled aria-hidden="true" /> 事件接入已就绪：App ID 与 App Secret 已配置，长连接已启用
                    </>
                  ) : (
                    <>
                      <ExclamationCircleFilled aria-hidden="true" /> 填写 App ID 与 App Secret 后，长连接即可启用
                    </>
                  )}
                  {runtime.webhookParamsReady ? (
                    <span className="event-card__extra">
                      <CheckCircleOutlined aria-hidden="true" /> Webhook 兼容参数已填写（可选）
                    </span>
                  ) : (
                    <span className="event-card__extra event-card__extra--muted">
                      Webhook 兼容参数未填写（可选，不影响就绪）
                    </span>
                  )}
                </div>
              </div>

              <div className="event-perms">
                <div className="event-perms__head">
                  <span className="event-perms__icon" aria-hidden="true">
                    <SafetyCertificateOutlined />
                  </span>
                  <div>
                    <div className="event-perms__title">已启用 · 当前所需权限与事件订阅</div>
                    <p>长连接已上线：按下列清单在飞书开放平台开通权限并发布版本后，即可在群里 @来报 提问并收到回复。</p>
                  </div>
                </div>
                <div className="event-perms__grid">
                  <div className="event-perms__item event-perms__item--required">
                    <span className="event-perms__tag event-perms__tag--required">必需</span>
                    <div>
                      <code className="mono">im:message:send_as_bot</code>
                      <p>以机器人身份发送消息与回复</p>
                    </div>
                  </div>
                  <div className="event-perms__item event-perms__item--required">
                    <span className="event-perms__tag event-perms__tag--required">必需</span>
                    <div>
                      <code className="mono">im:message.group_at_msg:readonly</code>
                      <p>读取群内 @来报 的消息，记录历史对话</p>
                    </div>
                  </div>
                  <div className="event-perms__item">
                    <span className="event-perms__tag event-perms__tag--soft">建议</span>
                    <div>
                      <code className="mono">im:chat:readonly</code>
                      <p>读取群信息，用于显示群成员姓名</p>
                    </div>
                  </div>
                  <div className="event-perms__item">
                    <span className="event-perms__tag event-perms__tag--soft">建议</span>
                    <div>
                      <code className="mono">bitable:app</code>
                      <p>读写群多维表格任务表：建任务同步、回读人工修改与回写状态</p>
                    </div>
                  </div>
                </div>
                <div className="event-perms__event">
                  <span className="event-perms__tag event-perms__tag--event">事件订阅</span>
                  <span>
                    飞书开放平台 → 事件与回调 → 使用长连接接收事件 → 添加 <code className="mono">im.message.receive_v1</code> →
                    创建并发布应用版本；<strong>无需公网回调地址</strong>。
                  </span>
                </div>
              </div>

              <div className="webhook-params">
                <div className="webhook-params__head">
                  <div className="webhook-params__title">
                    <KeyOutlined aria-hidden="true" />
                    <span>Webhook 兼容参数</span>
                    <Badge tone="neutral" size="sm">
                      可选 · Webhook 兼容
                    </Badge>
                  </div>
                  <p>
                    使用长连接时<strong>无需填写</strong>；仅当后续改用 Webhook 事件回调时，才需要补齐 Verification Token 与 Encrypt Key。留空不会影响配置就绪，也不会覆盖已保存的值。
                  </p>
                </div>
                <div className="config-grid">
                  <div className="config-col">
                    <Field
                      id="cfg-feishu-verification-token"
                      label="Verification Token"
                      aside={<span className="optional-tag">可选 · Webhook 兼容</span>}
                      error={errors.feishuVerificationToken}
                      hint={
                        config.feishu.hasVerificationToken ? (
                          <>
                            当前已配置：<code className="mono secret-mask">{config.feishu.verificationTokenMask || '••••••••'}</code> · 留空保持不变。
                          </>
                        ) : (
                          '使用长连接时无需填写；改用 Webhook 事件回调时再补。'
                        )
                      }
                    >
                      <SecretInput
                        id="cfg-feishu-verification-token"
                        value={form.feishuVerificationToken}
                        onChange={(value) => setField('feishuVerificationToken', value)}
                        placeholder={verificationPlaceholder}
                        visible={Boolean(visibleSecrets.feishuVerificationToken)}
                        onToggle={() => toggleSecret('feishuVerificationToken')}
                        ariaLabel="飞书 Verification Token"
                        error={Boolean(errors.feishuVerificationToken)}
                      />
                    </Field>
                  </div>
                  <div className="config-col">
                    <Field
                      id="cfg-feishu-encrypt-key"
                      label="Encrypt Key"
                      aside={<span className="optional-tag">可选 · Webhook 兼容</span>}
                      error={errors.feishuEncryptKey}
                      hint={
                        config.feishu.hasEncryptKey ? (
                          <>
                            当前已配置：<code className="mono secret-mask">{config.feishu.encryptKeyMask || '••••••••'}</code> · 留空保持不变。
                          </>
                        ) : (
                          '使用长连接时无需填写；改用 Webhook 事件回调时再补。'
                        )
                      }
                    >
                      <SecretInput
                        id="cfg-feishu-encrypt-key"
                        value={form.feishuEncryptKey}
                        onChange={(value) => setField('feishuEncryptKey', value)}
                        placeholder={encryptKeyPlaceholder}
                        visible={Boolean(visibleSecrets.feishuEncryptKey)}
                        onToggle={() => toggleSecret('feishuEncryptKey')}
                        ariaLabel="飞书 Encrypt Key"
                        error={Boolean(errors.feishuEncryptKey)}
                      />
                    </Field>
                  </div>
                </div>
              </div>

              <div className="callback-box">
                <div className="callback-box__head">
                  <div className="callback-box__title">
                    <LinkOutlined aria-hidden="true" />
                    <span>Webhook 备用地址（可选；长连接模式无需）</span>
                    <Badge tone="neutral" size="sm">
                      仅 Webhook 模式使用
                    </Badge>
                  </div>
                </div>
                {runtime.eventCallbackUrl ? (
                  <div className="callback-url">
                    <code className="mono callback-url__value">{runtime.eventCallbackUrl}</code>
                    <CopyButton
                      text={runtime.eventCallbackUrl}
                      showLabel
                      label="复制备用地址"
                      successText="已复制 Webhook 备用地址"
                    />
                  </div>
                ) : (
                  <div className="callback-box__missing">
                    <InfoCircleOutlined aria-hidden="true" />
                    尚未配置 PUBLIC_BASE_URL，无法生成公网备用地址。<strong>长连接模式不需要该地址</strong>；如改用 Webhook，请在部署环境中配置 PUBLIC_BASE_URL 后重启服务。
                  </div>
                )}
                <div className="callback-box__path">
                  <span className="callback-box__path-label">回调路径</span>
                  <code className="mono">/api/feishu/events</code>
                  <CopyButton text={runtime.eventCallbackPath || '/api/feishu/events'} label="复制回调路径" />
                  <span className="callback-box__path-note">仅改用 Webhook 时，在飞书开放平台「事件与回调」中填写；需公网 HTTPS 可达。</span>
                </div>
              </div>

              <div className="feishu-hint">
                <div className="feishu-hint__title">
                  <InfoCircleOutlined aria-hidden="true" /> 飞书侧需要准备的凭据（简短提示）
                </div>
                <ul>
                  <li>
                    <strong>App ID / App Secret</strong>：飞书开放平台 → 应用 → 凭证与基础信息；两者均为必填，用于获取租户访问令牌与调用机器人接口。
                  </li>
                  <li>
                    <strong>必需权限</strong>：<code className="mono">im:message:send_as_bot</code>（以机器人身份发消息）、
                    <code className="mono">im:message.group_at_msg:readonly</code>（读取群内 @ 消息）。
                  </li>
                  <li>
                    <strong>建议权限</strong>：<code className="mono">im:chat:readonly</code>（显示群成员姓名）、
                    <code className="mono">bitable:app</code>（后续多维表格）。
                  </li>
                  <li>
                    <strong>事件订阅（已启用）</strong>：事件与回调 → 使用长连接接收事件 → 添加{' '}
                    <code className="mono">im.message.receive_v1</code> → 创建并发布应用版本；无需公网回调地址。请把机器人拉进目标群。
                  </li>
                  <li>
                    <strong>Webhook 兼容参数</strong>：Verification Token / Encrypt Key 为可选项，仅改用 Webhook 事件回调时需要。
                  </li>
                </ul>
                {config.feishu.botName || config.feishu.botOpenId ? (
                  <div className="feishu-hint__bot">
                    <RobotOutlined aria-hidden="true" /> 最近测试识别到的机器人：
                    <strong>{config.feishu.botName || '未命名机器人'}</strong>
                    {config.feishu.botOpenId ? (
                      <span className="mono-inline">
                        <code className="mono">{config.feishu.botOpenId}</code>
                        <CopyButton text={config.feishu.botOpenId} label="复制 Bot Open ID" />
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="advanced-toggle-row">
              <button
                type="button"
                className="advanced-toggle"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((prev) => !prev)}
              >
                <GlobalOutlined aria-hidden="true" />
                高级设置 · 开放平台地址
                <span className="advanced-toggle__hint">默认 https://open.feishu.cn，通常无需修改</span>
                {advancedOpen ? <UpOutlined aria-hidden="true" /> : <DownOutlined aria-hidden="true" />}
              </button>
            </div>
            {advancedOpen ? (
              <div className="advanced-panel">
                <Field
                  id="cfg-feishu-domain"
                  label="飞书开放平台地址"
                  error={errors.feishuDomain}
                  hint="默认 https://open.feishu.cn；仅私有化部署或测试代理时修改。留空会恢复默认地址。"
                >
                  <Input
                    id="cfg-feishu-domain"
                    value={form.feishuDomain}
                    onChange={(event) => setField('feishuDomain', event.target.value)}
                    placeholder="https://open.feishu.cn"
                    autoComplete="off"
                    spellCheck={false}
                    prefix={<span className="input-prefix-tag">URL</span>}
                    status={errors.feishuDomain ? 'error' : undefined}
                  />
                </Field>
                <div className="advanced-panel__note">
                  <InfoCircleOutlined aria-hidden="true" />
                  修改开放平台地址会影响飞书凭据测试与所有飞书 API 调用，请确认网关兼容后再保存。
                </div>
              </div>
            ) : null}

            <div className="test-panel">
              <div className="test-panel__head">
                <div className="test-panel__lead">
                  <span className="test-panel__icon test-panel__icon--feishu" aria-hidden="true">
                    <ApiOutlined />
                  </span>
                  <div>
                    <h3 className="test-panel__title">测试飞书凭据</h3>
                    <p>
                      使用当前表单里的 App ID 与 App Secret 向飞书换取 <code className="mono">tenant_access_token</code> 并读取机器人信息；
                      <strong>不会保存配置</strong>。App Secret 留空时会使用已保存的密钥（如已配置）。
                    </p>
                  </div>
                </div>
                <Button
                  icon={<ApiOutlined />}
                  loading={feishuTesting}
                  onClick={() => void handleTestFeishu()}
                  disabled={saving}
                >
                  {feishuTesting ? '测试中…' : '测试飞书凭据'}
                </Button>
              </div>

              {feishuDirtyInput && !feishuTest ? (
                <div className="test-dirty-hint">
                  <InfoCircleOutlined aria-hidden="true" /> 当前飞书输入尚未保存：测试使用当前输入，保存后才会生效。
                </div>
              ) : null}

              {feishuTestError ? (
                <Notice
                  tone="danger"
                  title="飞书凭据测试请求失败"
                  action={
                    <Button size="small" icon={<ReloadOutlined />} loading={feishuTesting} onClick={() => void handleTestFeishu()}>
                      重试
                    </Button>
                  }
                >
                  {feishuTestError}
                </Notice>
              ) : null}

              {feishuTest ? (
                <TestResultPanel
                  scope="feishu"
                  result={feishuTest}
                  stale={feishuTestStale}
                  dirtyInput={feishuDirtyInput}
                  onRetry={() => void handleTestFeishu()}
                />
              ) : (
                <LastTestSnapshot scope="feishu" snapshot={lastFeishu} />
              )}
            </div>
          </section>

          {/* ------------------------------ 03 运行规则 ------------------------------ */}
          <section id="section-rules" className="card config-section" aria-labelledby="cfg-rules-title">
            <SectionHead
              num="03"
              code="OPERATING RULES"
              id="cfg-rules-title"
              title="运行规则"
              description="定义虚拟项目经理的名字、补充指令与自动化节奏。这些规则会进入 Agent 系统提示或调度策略，保存后立即生效；定时任务的执行在阶段二启用。"
              status={
                <span className="section-status section-status--planned">
                  <ClockCircleOutlined aria-hidden="true" /> 阶段二启用调度
                </span>
              }
            />

            <div className="config-grid">
              <div className="config-col">
                <Field
                  id="cfg-bot-name"
                  label="虚拟项目经理名称 · botName"
                  required
                  error={errors.botName}
                  hint="用于群内 @ 称呼、周报落款与后台展示，例如「AI 项目经理」「小飞 PM」。最多 60 个字符。"
                >
                  <Input
                    id="cfg-bot-name"
                    value={form.botName}
                    onChange={(event) => setField('botName', event.target.value)}
                    placeholder="例如：AI 项目经理"
                    maxLength={60}
                    showCount
                    status={errors.botName ? 'error' : undefined}
                  />
                </Field>
              </div>
              <div className="config-col">
                <Field
                  id="cfg-timezone"
                  label="时区"
                  error={errors.timezone}
                  hint="默认 Asia/Shanghai。影响周报时间、到期提醒与完成日期筛选的边界。"
                >
                  <Select
                    id="cfg-timezone"
                    value={form.timezone}
                    onChange={(value) => setField('timezone', value)}
                    options={timezoneOptions}
                    showSearch
                    optionFilterProp="label"
                    style={{ width: '100%' }}
                    status={errors.timezone ? 'error' : undefined}
                    aria-label="时区"
                  />
                </Field>
              </div>
            </div>

            <Field
              id="cfg-bot-persona"
              label="人格设定 · botPersona"
              aside={
                <>
                  <span className="optional-tag">
                    <RobotOutlined aria-hidden="true" /> 影响小董的说话风格
                  </span>
                  <span className="field__counter" aria-live="polite">
                    {form.botPersona.length} / 1000
                  </span>
                </>
              }
              error={errors.botPersona}
              hint="决定小董的性格、语气与称呼，例如“女性化，软妹，项目经理，喜欢央求人”。只影响 AI 生成的群内回复与周报文案，不改变任务事实、流程规则、权限或安全限制；留空 = 默认专业项目经理风格。"
            >
              <Input.TextArea
                id="cfg-bot-persona"
                value={form.botPersona}
                onChange={(event) => setField('botPersona', event.target.value)}
                placeholder="例如：女性化，软妹，项目经理，喜欢央求人；语气温柔、爱用请求口吻，但汇报事实和截止时间时依然清楚直接。"
                autoSize={{ minRows: 3, maxRows: 8 }}
                maxLength={1000}
                status={errors.botPersona ? 'error' : undefined}
              />
            </Field>

            <Field
              id="cfg-prompt-guidance"
              label="补充指令 · promptGuidance"
              aside={
                <>
                  <span className="optional-tag">
                    <RobotOutlined aria-hidden="true" /> 会进入 Agent 系统提示
                  </span>
                  <span className="field__counter" aria-live="polite">
                    {form.promptGuidance.length} / 4000
                  </span>
                </>
              }
              error={errors.promptGuidance}
              hint="可写下管理风格、汇报偏好与边界（例如先结论后细节、风险要给出建议、不要虚构进展）；性格/语气请填上方「人格设定」，不要混在这里。留空则使用默认系统提示。"
            >
              <Input.TextArea
                id="cfg-prompt-guidance"
                value={form.promptGuidance}
                onChange={(event) => setField('promptGuidance', event.target.value)}
                placeholder="例如：汇报先给结论，再列风险与待决事项；风险要给出建议；催办时 @ 责任人并给出明确的截止时间；不虚构进展。"
                autoSize={{ minRows: 4, maxRows: 10 }}
                maxLength={4000}
                status={errors.promptGuidance ? 'error' : undefined}
              />
            </Field>

            <div className="rules-note">
              <InfoCircleOutlined aria-hidden="true" />
              定时任务将在<strong>阶段二</strong>随调度器启用；这里的开关与阈值会立即保存，并在启用后生效。当前可在「自动化」页查看运行策略与历史记录。
              <Link to="/automation" className="text-link">
                查看自动化策略 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            </div>

            <div className="rule-list">
              {/* 每周简报 */}
              <div className="rule-row">
                <div className="rule-row__main">
                  <span className="rule-row__icon tone-bg-indigo" aria-hidden="true">
                    <CalendarOutlined />
                  </span>
                  <div className="rule-row__text">
                    <div className="rule-row__title-line">
                      <h3>每周简报</h3>
                      <Badge tone="amber" icon={<ClockCircleOutlined />} size="sm">
                        阶段二启用
                      </Badge>
                    </div>
                    <p>汇总本周完成、进行中、逾期与风险，并生成下周计划，发送到每个启用的项目群。</p>
                    <div className="rule-row__fixed">
                      <LockOutlined aria-hidden="true" /> 固定节奏：{weeklyLabel} · {form.timezone || 'Asia/Shanghai'}（不可修改）
                    </div>
                  </div>
                </div>
                <div className="rule-row__control">
                  <div className="rule-switch">
                    <Switch
                      checked={form.weeklyBriefEnabled}
                      onChange={(checked) => setField('weeklyBriefEnabled', checked)}
                      aria-label="启用每周简报"
                      disabled={saving}
                    />
                    <span className={cn('rule-switch__label', form.weeklyBriefEnabled ? 'is-on' : 'is-off')}>
                      {form.weeklyBriefEnabled ? '已启用' : '已停用'}
                    </span>
                  </div>
                  <div className="rule-row__hint">
                    {form.weeklyBriefEnabled ? '每周六定时生成并发送周报' : '停用后不会安排周报任务'}
                  </div>
                </div>
              </div>

              {/* 到期提醒 */}
              <div className={cn('rule-row', !form.reminderEnabled && 'rule-row--disabled')}>
                <div className="rule-row__main">
                  <span className="rule-row__icon tone-bg-amber" aria-hidden="true">
                    <BellOutlined />
                  </span>
                  <div className="rule-row__text">
                    <div className="rule-row__title-line">
                      <h3>到期提醒</h3>
                      <Badge tone="amber" icon={<ClockCircleOutlined />} size="sm">
                        阶段二启用
                      </Badge>
                    </div>
                    <p>对即将到期及已逾期且未完成的任务，在群内 @ 责任人催办；同一提醒阶段只提醒一次，避免重复打扰。</p>
                    <div className="rule-row__fixed">
                      <ClockCircleOutlined aria-hidden="true" /> 扫描节奏：{reminderScheduleLabel} · {form.timezone || 'Asia/Shanghai'}
                    </div>
                    <div className="rule-row__inline-controls">
                      <label className="inline-field" htmlFor="cfg-reminder-lead-hours">
                        提前
                        <InputNumber
                          id="cfg-reminder-lead-hours"
                          min={1}
                          max={168}
                          step={1}
                          precision={0}
                          value={form.reminderLeadHours}
                          onChange={(value) => setField('reminderLeadHours', typeof value === 'number' ? value : 0)}
                          disabled={!form.reminderEnabled || saving}
                          status={errors.reminderLeadHours ? 'error' : undefined}
                          style={{ width: 88 }}
                          aria-label="提前提醒小时数"
                        />
                        小时提醒
                      </label>
                      <div className="preset-chips" role="group" aria-label="提前提醒小时预设">
                        {LEAD_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={cn('preset-chip', form.reminderLeadHours === preset && 'is-active')}
                            onClick={() => setField('reminderLeadHours', preset)}
                            aria-pressed={form.reminderLeadHours === preset}
                            disabled={!form.reminderEnabled || saving}
                          >
                            {preset}h
                          </button>
                        ))}
                      </div>
                    </div>
                    {errors.reminderLeadHours ? (
                      <div className="field__error" role="alert">
                        <ExclamationCircleFilled aria-hidden="true" /> {errors.reminderLeadHours}
                      </div>
                    ) : null}
                    <div className="rule-row__hint rule-row__hint--below">
                      到达截止前 N 小时开始提醒（1–168）；已逾期任务也会被提醒。{!form.reminderEnabled ? '当前已停用，提前小时数暂不生效。' : ''}
                    </div>
                  </div>
                </div>
                <div className="rule-row__control">
                  <div className="rule-switch">
                    <Switch
                      checked={form.reminderEnabled}
                      onChange={(checked) => setField('reminderEnabled', checked)}
                      aria-label="启用到期提醒"
                      disabled={saving}
                    />
                    <span className={cn('rule-switch__label', form.reminderEnabled ? 'is-on' : 'is-off')}>
                      {form.reminderEnabled ? '已启用' : '已停用'}
                    </span>
                  </div>
                  <div className="rule-row__hint">
                    {form.reminderEnabled ? `提前 ${form.reminderLeadHours} 小时开始提醒` : '停用后不会发送催办提醒'}
                  </div>
                </div>
              </div>

              {/* 30 天归档 */}
              <div className={cn('rule-row', !form.archiveEnabled && 'rule-row--disabled')}>
                <div className="rule-row__main">
                  <span className="rule-row__icon tone-bg-mint" aria-hidden="true">
                    <HistoryOutlined />
                  </span>
                  <div className="rule-row__text">
                    <div className="rule-row__title-line">
                      <h3>30 天归档</h3>
                      <Badge tone="amber" icon={<ClockCircleOutlined />} size="sm">
                        阶段二启用
                      </Badge>
                      <span className="rule-row__baseline">需求基线 30 天</span>
                    </div>
                    <p>
                      已完成任务在多维表格中保留 N 天（保留期从完成时间起算）；到期后调度器直接从多维表格删除该任务记录。EADAF 长期保留全部任务，不写本地备份、不做 SHA-256 校验。
                    </p>
                    <div className="rule-row__fixed">
                      <HistoryOutlined aria-hidden="true" /> 扫描节奏：{archiveScheduleLabel} · {form.timezone || 'Asia/Shanghai'}
                    </div>
                    <div className="rule-row__inline-controls">
                      <label className="inline-field" htmlFor="cfg-archive-retention-days">
                        完成任务后保留
                        <InputNumber
                          id="cfg-archive-retention-days"
                          min={1}
                          max={MAX_ARCHIVE_RETENTION_DAYS}
                          step={1}
                          precision={0}
                          value={form.archiveRetentionDays}
                          onChange={(value) => setField('archiveRetentionDays', typeof value === 'number' ? value : 0)}
                          disabled={!form.archiveEnabled || saving}
                          status={errors.archiveRetentionDays ? 'error' : undefined}
                          style={{ width: 88 }}
                          aria-label="归档保留天数"
                        />
                        天
                      </label>
                      <div className="preset-chips" role="group" aria-label="归档保留天数预设">
                        {RETENTION_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={cn('preset-chip', form.archiveRetentionDays === preset && 'is-active')}
                            onClick={() => setField('archiveRetentionDays', preset)}
                            aria-pressed={form.archiveRetentionDays === preset}
                            disabled={!form.archiveEnabled || saving}
                          >
                            {preset} 天
                          </button>
                        ))}
                      </div>
                      {form.archiveRetentionDays !== 30 ? (
                        <button
                          type="button"
                          className="link-inline"
                          onClick={() => setField('archiveRetentionDays', 30)}
                          disabled={!form.archiveEnabled || saving}
                        >
                          恢复 30 天
                        </button>
                      ) : null}
                    </div>
                    {errors.archiveRetentionDays ? (
                      <div className="field__error" role="alert">
                        <ExclamationCircleFilled aria-hidden="true" /> {errors.archiveRetentionDays}
                      </div>
                    ) : null}
                    <div className="rule-row__hint rule-row__hint--below">
                      可调整 1–{MAX_ARCHIVE_RETENTION_DAYS} 天，默认 30 天（需求基线）。调整后仅影响之后新完成的任务；{!form.archiveEnabled ? '当前归档已停用，保留天数暂不生效。' : ''}
                    </div>
                  </div>
                </div>
                <div className="rule-row__control">
                  <div className="rule-switch">
                    <Switch
                      checked={form.archiveEnabled}
                      onChange={(checked) => setField('archiveEnabled', checked)}
                      aria-label="启用 30 天归档"
                      disabled={saving}
                    />
                    <span className={cn('rule-switch__label', form.archiveEnabled ? 'is-on' : 'is-off')}>
                      {form.archiveEnabled ? '已启用' : '已停用'}
                    </span>
                  </div>
                  <div className="rule-row__hint">
                    {form.archiveEnabled ? `保留 ${form.archiveRetentionDays} 天后自动归档` : '停用后不会自动备份与删除'}
                  </div>
                </div>
              </div>
            </div>

            <div className="rule-footnote">
              <InfoCircleOutlined aria-hidden="true" />
              另有多维表格同步（{bitableScheduleLabel}）为固定策略，无需配置；状态变更、负责人、进度与日期会从多维表格同步回 EADAF，并在每轮提醒前先刷新。
            </div>
          </section>

          {/* ------------------------------ 04 任务授权 ------------------------------ */}
          <section id="section-authorization" className="card config-section" aria-labelledby="cfg-authorization-title">
            <SectionHead
              num="04"
              code="TASK AUTHORIZATION"
              id="cfg-authorization-title"
              title="任务授权设置"
              description="控制谁可以在飞书多维表格里真正删除任务记录。只有名单中的飞书用户可以删除；其他人删除的记录会被「来报」自动恢复（当前租户不支持飞书原生行列级权限，采用事件识别操作者 + 自动恢复）。"
              status={
                form.taskDeleteAuthorizedUsers.length ? (
                  <span className="section-status section-status--ok">
                    <CheckCircleFilled aria-hidden="true" /> 已授权 {form.taskDeleteAuthorizedUsers.length} 名飞书用户
                  </span>
                ) : (
                  <span className="section-status section-status--pending">
                    <LockOutlined aria-hidden="true" /> 尚未授权飞书用户
                  </span>
                )
              }
            />

            <Field
              id="cfg-task-delete-users"
              label="允许删除多维表格任务记录的飞书用户"
              aside={
                <span className="field__counter" aria-live="polite">
                  {form.taskDeleteAuthorizedUsers.length} / {TASK_DELETE_USER_LIMIT}
                </span>
              }
              error={errors.taskDeleteAuthorizedUsers}
              hint={
                <>
                  从已接入项目群的飞书成员中选择（按飞书 open_id 精确匹配），支持多选，最多 {TASK_DELETE_USER_LIMIT} 人。被选中的飞书用户在多维表格里删除任务记录时才会真正生效；未授权用户删除的记录会被「来报」自动恢复。
                  {feishuUsersState.error
                    ? ` 飞书群成员加载失败：${describeError(feishuUsersState.error)}。请点击「刷新飞书成员」重试。`
                    : ''}
                </>
              }
            >
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Select
                  id="cfg-task-delete-users"
                  mode="multiple"
                  value={form.taskDeleteAuthorizedUsers.map((item) => item.openId)}
                  onChange={(openIds: string[]) => {
                    const selected = new Set(openIds);
                    const next = form.taskDeleteAuthorizedUsers.filter((item) => selected.has(item.openId));
                    for (const openId of openIds) {
                      if (next.some((item) => item.openId === openId)) continue;
                      const candidate = feishuUsers.find((item) => item.openId === openId);
                      if (candidate) next.push({ openId: candidate.openId, name: candidate.name });
                    }
                    setField('taskDeleteAuthorizedUsers', normalizeTaskDeleteAuthorizedUsersInput(next));
                  }}
                  options={feishuUserOptions}
                  optionFilterProp="label"
                  showSearch
                  allowClear
                  placeholder="选择允许删除多维表格任务的飞书用户（可多选）"
                  style={{ flex: '1 1 360px', minWidth: 0 }}
                  status={errors.taskDeleteAuthorizedUsers ? 'error' : undefined}
                  aria-label="允许删除多维表格任务记录的飞书用户"
                  disabled={saving}
                  notFoundContent={feishuUsersState.loading ? '正在读取飞书群成员…' : '没有匹配的飞书群成员'}
                />
                <Button
                  icon={<ReloadOutlined spin={feishuUsersState.loading} />}
                  onClick={() => feishuUsersState.reload()}
                  loading={feishuUsersState.loading}
                  disabled={saving}
                >
                  刷新飞书成员
                </Button>
              </div>
            </Field>

            {form.taskDeleteAuthorizedUsers.length === 0 ? (
              <Notice tone="warn" title="尚未授权飞书用户">
                当前名单为空：所有人在多维表格里删除任务记录都会被「来报」自动恢复。请选择授权用户并点击顶部「保存配置」。
              </Notice>
            ) : (
              <Notice tone="info" title="授权范围">
                仅上述飞书用户可以真实删除多维表格任务记录：删除后 EADAF 中的任务也会同步删除。其他用户（或无法识别操作者）删除记录后，来报会用 EADAF 最新任务快照自动重建该记录（生成新的 record_id）并写审计；已归档任务不受影响。
              </Notice>
            )}
          </section>

          {/* ------------------------------ 上线前检查 ------------------------------ */}
          <section id="section-guide" className="card config-section config-guide" aria-labelledby="cfg-guide-title">
            <div className="config-guide__head">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow__mark" aria-hidden="true" />
                  GO-LIVE CHECKLIST
                </div>
                <h2 className="config-section__title" id="cfg-guide-title">
                  上线前检查
                </h2>
                <p className="config-section__desc">
                  由服务端根据已保存的配置实时计算：模型、飞书应用凭据、事件接入与项目群四项全部就绪后，即可在飞书群内 @来报 使用；周报、提醒与归档等定时能力将在后续启用。这里没有「手动标记完成」按钮，请按实际配置补齐。
                </p>
              </div>
              <div className={cn('config-guide__score', doneCount === totalSteps && 'is-complete')}>
                <span className="config-guide__score-num">
                  {doneCount}
                  <small> / {totalSteps}</small>
                </span>
                <span className="config-guide__score-label">{doneCount === totalSteps ? '全部就绪' : '已就绪'}</span>
                <div className="config-guide__score-bar" aria-hidden="true">
                  <span style={{ width: `${totalSteps ? Math.round((doneCount / totalSteps) * 100) : 0}%` }} />
                </div>
              </div>
            </div>

            {doneCount === totalSteps ? (
              <Notice tone="success" title="配置已全部就绪">
                模型、飞书应用与事件接入、项目群均已配置完成。现在可以在飞书群内 @来报 提问并收到回复；周报、提醒与归档等定时能力将在后续启用。
              </Notice>
            ) : (
              <div className="config-guide__pending-note">
                <InfoCircleOutlined aria-hidden="true" /> 还差 {totalSteps - doneCount} 项：{pendingSteps.map((step) => step.title).join('、')}
              </div>
            )}

            <ul className="readiness-list">
              {status.steps.map((step, index) => (
                <li key={step.key} className={cn('readiness-item', step.done && 'is-done')}>
                  <span className={cn('readiness-item__icon', step.done ? 'is-done' : 'is-pending')} aria-hidden="true">
                    {step.done ? <CheckCircleFilled /> : STEP_ICON[step.key] ?? <InfoCircleOutlined />}
                  </span>
                  <div className="readiness-item__body">
                    <div className="readiness-item__head">
                      <span className="readiness-item__num">{String(index + 1).padStart(2, '0')}</span>
                      <span className="readiness-item__title">{step.title}</span>
                      <Badge tone={step.done ? 'mint' : 'amber'} size="sm">
                        {step.done ? '已完成' : '待配置'}
                      </Badge>
                    </div>
                    <p className="readiness-item__desc">{step.description}</p>
                    <div className="readiness-item__detail">
                      {step.detail}
                      {step.key === 'webhook' && runtime.eventTransport === 'long_connection' ? (
                        <span className="readiness-item__tag">长连接已启用 · 无需公网回调</span>
                      ) : null}
                    </div>
                  </div>
                  <Link
                    to={step.href}
                    className={cn('readiness-item__action', step.done ? 'is-done' : 'is-primary')}
                    onClick={(event) => {
                      // 本页内的小节锚点不触发离开拦截；直接滚动体验更顺滑。
                      const url = new URL(step.href, window.location.origin);
                      if (url.pathname === '/config' && isSectionKey(url.searchParams.get('section'))) {
                        event.preventDefault();
                        goSection(url.searchParams.get('section') as SectionKey);
                      }
                    }}
                  >
                    {step.actionLabel}
                    <ArrowRightOutlined aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>

            <div className="config-guide__foot">
              <span>
                <SafetyCertificateOutlined aria-hidden="true" /> 就绪状态实时来自服务端配置；保存后自动刷新。
              </span>
              <Link to="/groups" className="text-link">
                前往项目群组 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            </div>
          </section>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(pendingHref)}
        title="放弃未保存的修改并离开？"
        description="当前配置有未保存的修改。离开本页后，这些修改将会丢失；你也可以留在这里先保存。"
        confirmText="放弃修改并离开"
        cancelText="继续编辑"
        tone="warning"
        icon={<ExclamationCircleFilled />}
        onConfirm={() => {
          const href = pendingHref;
          setPendingHref(null);
          if (href) navigate(href);
        }}
        onCancel={() => setPendingHref(null)}
      />

      <ConfirmModal
        open={reloadConfirmOpen}
        title="重新加载配置？"
        description="当前有未保存的修改，重新加载会丢弃这些修改并读取服务端最新配置。"
        confirmText="丢弃修改并重新加载"
        cancelText="取消"
        tone="warning"
        icon={<ReloadOutlined />}
        onConfirm={confirmReload}
        onCancel={() => setReloadConfirmOpen(false)}
      />
    </div>
  );
}
