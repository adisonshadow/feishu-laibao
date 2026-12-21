import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Modal } from 'antd';
import {
  ArrowRightOutlined,
  CheckCircleFilled,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleFilled,
  CopyOutlined,
  ExclamationCircleFilled,
  FlagFilled,
  InfoCircleOutlined,
  MinusCircleOutlined,
  ReloadOutlined,
  StopOutlined,
  SyncOutlined,
  WarningFilled,
  WarningOutlined,
} from '@ant-design/icons';
import {
  ARCHIVE_STATUS_LABELS,
  DUE_STATE_LABELS,
  GROUP_STATUS_LABELS,
  JOB_STATUS_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '@shared/constants';
import type { ArchiveStatus, DueState, GroupStatus, TaskPriority, TaskStatus } from '@shared/types';
import { describeError } from '@/api';
import { avatarTone, cn, copyText, initialOf } from '@/utils/misc';
import { EmptyArt } from '@/components/illustrations';
import type { EmptyVariant } from '@/components/illustrations';

/* -------------------------------------------------------------------------- */
/* 基础 Badge                                                                  */
/* -------------------------------------------------------------------------- */

export type Tone = 'neutral' | 'primary' | 'mint' | 'amber' | 'coral' | 'violet' | 'sky' | 'slate';

export function Badge({
  tone = 'neutral',
  icon,
  dot = false,
  size = 'md',
  className,
  children,
}: {
  tone?: Tone;
  icon?: ReactNode;
  dot?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn('badge', `badge--${tone}`, size === 'sm' && 'badge--sm', className)}>
      {dot ? <span className="badge__dot" aria-hidden="true" /> : icon ? <span className="badge__icon" aria-hidden="true">{icon}</span> : null}
      <span>{children}</span>
    </span>
  );
}

const TASK_STATUS_TONE: Record<TaskStatus, Tone> = {
  todo: 'slate',
  in_progress: 'primary',
  blocked: 'coral',
  done: 'mint',
  cancelled: 'neutral',
};

const TASK_STATUS_ICON: Record<TaskStatus, ReactNode> = {
  todo: <ClockCircleOutlined />,
  in_progress: <SyncOutlined />,
  blocked: <StopOutlined />,
  done: <CheckCircleFilled />,
  cancelled: <MinusCircleOutlined />,
};

export function TaskStatusBadge({ status, size = 'md' }: { status: TaskStatus; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={TASK_STATUS_TONE[status] ?? 'neutral'} icon={TASK_STATUS_ICON[status]} size={size}>
      {TASK_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

const PRIORITY_TONE: Record<TaskPriority, Tone> = {
  low: 'neutral',
  medium: 'sky',
  high: 'amber',
  urgent: 'coral',
};

export function PriorityBadge({ priority, size = 'md' }: { priority: TaskPriority; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={PRIORITY_TONE[priority] ?? 'neutral'} icon={<FlagFilled />} size={size}>
      {TASK_PRIORITY_LABELS[priority] ?? priority}
    </Badge>
  );
}

const GROUP_STATUS_TONE: Record<GroupStatus, Tone> = {
  active: 'mint',
  paused: 'amber',
  archived: 'neutral',
};

export function GroupStatusBadge({ status, size = 'md' }: { status: GroupStatus; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={GROUP_STATUS_TONE[status] ?? 'neutral'} dot size={size}>
      {GROUP_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

const ARCHIVE_STATUS_TONE: Record<ArchiveStatus, Tone> = {
  none: 'neutral',
  retained: 'sky',
  archived: 'mint',
  archive_failed: 'coral',
};

const ARCHIVE_STATUS_ICON: Record<ArchiveStatus, ReactNode> = {
  none: <MinusCircleOutlined />,
  retained: <ClockCircleOutlined />,
  archived: <CheckCircleFilled />,
  archive_failed: <ExclamationCircleFilled />,
};

export function ArchiveStatusBadge({ status, size = 'md' }: { status: ArchiveStatus; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={ARCHIVE_STATUS_TONE[status] ?? 'neutral'} icon={ARCHIVE_STATUS_ICON[status]} size={size}>
      {ARCHIVE_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

const JOB_STATUS_TONE: Record<string, Tone> = {
  queued: 'amber',
  running: 'primary',
  succeeded: 'mint',
  failed: 'coral',
  skipped: 'neutral',
  partial: 'amber',
};

const JOB_STATUS_ICON: Record<string, ReactNode> = {
  queued: <ClockCircleOutlined />,
  running: <SyncOutlined />,
  succeeded: <CheckCircleFilled />,
  failed: <CloseCircleFilled />,
  skipped: <MinusCircleOutlined />,
  partial: <ExclamationCircleFilled />,
};

export function JobStatusBadge({ status, size = 'md' }: { status: string; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={JOB_STATUS_TONE[status] ?? 'neutral'} icon={JOB_STATUS_ICON[status] ?? <InfoCircleOutlined />} size={size}>
      {JOB_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

const DUE_TONE: Record<DueState, Tone> = {
  overdue: 'coral',
  due_soon: 'amber',
  normal: 'slate',
  none: 'neutral',
  done: 'neutral',
};

const DUE_ICON: Record<DueState, ReactNode> = {
  overdue: <ExclamationCircleFilled />,
  due_soon: <ClockCircleOutlined />,
  normal: <ClockCircleOutlined />,
  none: <MinusCircleOutlined />,
  done: <CheckCircleFilled />,
};

export function DueBadge({ state, size = 'md' }: { state: DueState; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={DUE_TONE[state] ?? 'neutral'} icon={DUE_ICON[state]} size={size}>
      {DUE_STATE_LABELS[state] ?? state}
    </Badge>
  );
}

export function StageBadge({ stage, size = 'sm' }: { stage: 'planned' | 'active'; size?: 'sm' | 'md' }) {
  if (stage === 'active') {
    return (
      <Badge tone="mint" dot size={size}>
        运行中
      </Badge>
    );
  }
  return (
    <Badge tone="amber" icon={<ClockCircleOutlined />} size={size}>
      阶段二启用
    </Badge>
  );
}

/* -------------------------------------------------------------------------- */
/* 头像 / 进度条                                                               */
/* -------------------------------------------------------------------------- */

export function Avatar({
  name,
  size = 28,
  className,
  toneSeed,
}: {
  name?: string | null;
  size?: number;
  className?: string;
  toneSeed?: string;
}) {
  const label = (name ?? '').trim();
  const tone = avatarTone(toneSeed ?? label);
  return (
    <span
      className={cn('avatar', `avatar--tone-${tone}`, !label && 'avatar--empty', className)}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.42)) }}
      aria-hidden="true"
    >
      {initialOf(label)}
    </span>
  );
}

export function ProgressBar({
  value,
  tone = 'primary',
  ariaLabel = '进度',
  className,
}: {
  value: number;
  tone?: 'primary' | 'mint' | 'coral' | 'amber' | 'slate';
  ariaLabel?: string;
  className?: string;
}) {
  const safe = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={cn('progress', `progress--${tone}`, className)}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(safe)}
    >
      <span className="progress__fill" style={{ width: `${safe}%` }} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 统计卡                                                                       */
/* -------------------------------------------------------------------------- */

const STAT_ICON_TONE: Record<string, string> = {
  primary: 'indigo',
  mint: 'mint',
  amber: 'amber',
  coral: 'coral',
  violet: 'violet',
  sky: 'sky',
  neutral: 'slate',
  slate: 'slate',
};

interface StatCardProps {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  tone?: Tone;
  hint?: ReactNode;
  to?: string;
  suffix?: string;
  ariaLabel?: string;
}

export function StatCard({ label, value, icon, tone = 'primary', hint, to, suffix, ariaLabel }: StatCardProps) {
  const body = (
    <>
      <div className="stat-card__top">
        <span className={cn('stat-card__icon', `tone-bg-${STAT_ICON_TONE[tone] ?? 'indigo'}`)}>{icon}</span>
        <span className="stat-card__label">{label}</span>
        {to ? <ArrowRightOutlined className="stat-card__arrow" aria-hidden="true" /> : null}
      </div>
      <div className="stat-card__value-row">
        <span className="stat-card__value">{value}</span>
        {suffix ? <span className="stat-card__suffix">{suffix}</span> : null}
      </div>
      {hint ? <div className="stat-card__hint">{hint}</div> : null}
    </>
  );
  if (to) {
    return (
      <Link to={to} className={cn('stat-card', `stat-card--${tone}`, 'stat-card--link')} aria-label={ariaLabel ?? label}>
        {body}
      </Link>
    );
  }
  return (
    <div className={cn('stat-card', `stat-card--${tone}`)} aria-label={ariaLabel ?? label}>
      {body}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 面板                                                                         */
/* -------------------------------------------------------------------------- */

interface PanelProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  flush?: boolean;
}

export function Panel({ title, subtitle, icon, extra, children, className, bodyClassName, flush = false }: PanelProps) {
  const headingId = useId();
  const hasHead = Boolean(title || extra);
  return (
    <section className={cn('panel card', className)} aria-labelledby={title ? headingId : undefined}>
      {hasHead ? (
        <header className="panel__head">
          <div className="panel__heading">
            {icon ? <span className="panel__icon">{icon}</span> : null}
            {title ? (
              <div className="panel__heading-text">
                <h2 className="panel__title" id={headingId}>
                  {title}
                </h2>
                {subtitle ? <p className="panel__subtitle">{subtitle}</p> : null}
              </div>
            ) : null}
          </div>
          {extra ? <div className="panel__extra">{extra}</div> : null}
        </header>
      ) : null}
      <div className={cn('panel__body', flush && 'panel__body--flush', bodyClassName)}>{children}</div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 提示条                                                                       */
/* -------------------------------------------------------------------------- */

export type NoticeTone = 'info' | 'success' | 'warn' | 'danger' | 'neutral';

const NOTICE_ICON: Record<NoticeTone, ReactNode> = {
  info: <InfoCircleOutlined />,
  success: <CheckCircleFilled />,
  warn: <WarningFilled />,
  danger: <CloseCircleFilled />,
  neutral: <InfoCircleOutlined />,
};

export function Notice({
  tone = 'info',
  title,
  children,
  action,
  icon,
  className,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  const role = tone === 'danger' || tone === 'warn' ? 'alert' : undefined;
  return (
    <div className={cn('notice', `notice--${tone}`, className)} role={role}>
      <span className="notice__icon" aria-hidden="true">
        {icon ?? NOTICE_ICON[tone]}
      </span>
      <div className="notice__content">
        {title ? <div className="notice__title">{title}</div> : null}
        {children ? <div className="notice__text">{children}</div> : null}
      </div>
      {action ? <div className="notice__action">{action}</div> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 空态 / 错误态                                                                */
/* -------------------------------------------------------------------------- */

export function EmptyState({
  variant = 'default',
  title,
  description,
  actions,
  compact = false,
  className,
  children,
}: {
  variant?: EmptyVariant;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn('empty-state', compact && 'empty-state--compact', className)}>
      <EmptyArt variant={variant} />
      <h3 className="empty-state__title">{title}</h3>
      {description ? <p className="empty-state__desc">{description}</p> : null}
      {actions ? <div className="empty-state__actions">{actions}</div> : null}
      {children}
    </div>
  );
}

export function ErrorState({
  error,
  title = '加载失败',
  description,
  onRetry,
  retryText = '重新加载',
  extra,
  compact = false,
  className,
}: {
  error?: unknown;
  title?: string;
  description?: ReactNode;
  onRetry?: () => void;
  retryText?: string;
  extra?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  const text = description ?? (error ? describeError(error) : '暂时无法加载数据，请稍后重试。');
  return (
    <div className={cn('error-state', compact && 'error-state--compact', className)} role="alert">
      <div className="error-state__icon" aria-hidden="true">
        <WarningOutlined />
      </div>
      <h3 className="error-state__title">{title}</h3>
      <p className="error-state__desc">{text}</p>
      {onRetry || extra ? (
        <div className="error-state__actions">
          {onRetry ? (
            <Button icon={<ReloadOutlined />} onClick={onRetry}>
              {retryText}
            </Button>
          ) : null}
          {extra}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 骨架屏                                                                       */
/* -------------------------------------------------------------------------- */

export function Sk({
  w = '100%',
  h = 12,
  r = 7,
  className,
  style,
}: {
  w?: number | string;
  h?: number;
  r?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={cn('sk', className)}
      style={{ width: typeof w === 'number' ? `${w}px` : w, height: h, borderRadius: r, ...style }}
      aria-hidden="true"
    />
  );
}

export function StatSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="stat-grid" role="status" aria-label="正在加载统计指标">
      {Array.from({ length: count }, (_, index) => (
        <div className="stat-card stat-card--skeleton" key={index}>
          <div className="stat-card__top">
            <Sk w={34} h={34} r={10} />
            <Sk w="46%" h={11} />
          </div>
          <Sk w="42%" h={30} r={9} style={{ marginTop: 16 }} />
          <Sk w="68%" h={10} style={{ marginTop: 14 }} />
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('list-skeleton', className)} role="status" aria-label="正在加载列表">
      {Array.from({ length: rows }, (_, index) => (
        <div className="list-skeleton__row" key={index}>
          <Sk w={38} h={38} r={12} />
          <div className="list-skeleton__lines">
            <Sk w={`${44 + ((index * 13) % 28)}%`} h={13} />
            <Sk w={`${58 + ((index * 9) % 24)}%`} h={10} />
          </div>
          <Sk w={68} h={26} r={9} />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('table-skeleton', className)} role="status" aria-label="正在加载数据表格">
      <div className="table-skeleton__row table-skeleton__row--head">
        <Sk w="26%" h={10} />
        <Sk w="14%" h={10} />
        <Sk w="10%" h={10} />
        <Sk w="12%" h={10} />
        <Sk w="16%" h={10} />
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div className="table-skeleton__row" key={index}>
          <div className="table-skeleton__main">
            <Sk w={`${54 + ((index * 11) % 26)}%`} h={13} />
            <Sk w="30%" h={9} />
          </div>
          <Sk w="68%" h={11} />
          <Sk w={62} h={24} r={12} />
          <Sk w="76%" h={11} />
          <Sk w={74} h={28} r={9} />
        </div>
      ))}
    </div>
  );
}

export function CardsSkeleton({ count = 2, height = 196 }: { count?: number; height?: number }) {
  return (
    <div className="cards-skeleton" role="status" aria-label="正在加载卡片列表">
      {Array.from({ length: count }, (_, index) => (
        <div className="card cards-skeleton__card" key={index} style={{ minHeight: height }}>
          <div className="cards-skeleton__head">
            <Sk w={46} h={46} r={14} />
            <div className="cards-skeleton__lines">
              <Sk w="42%" h={16} />
              <Sk w="30%" h={10} />
            </div>
          </div>
          <div className="cards-skeleton__body">
            <Sk w="86%" h={11} />
            <Sk w="64%" h={11} />
          </div>
          <div className="cards-skeleton__foot">
            <Sk w={110} h={30} r={9} />
            <Sk w={150} h={30} r={9} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 复制按钮                                                                     */
/* -------------------------------------------------------------------------- */

export function CopyButton({
  text,
  label = '复制',
  successText = '已复制',
  showLabel = false,
  className,
  ariaLabel,
}: {
  text: string;
  label?: string;
  successText?: string;
  showLabel?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const { message } = App.useApp();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.preventDefault();
    if (!text) return;
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      message.success(successText);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } else {
      message.error('复制失败，请手动选择文本复制');
    }
  };

  return (
    <button
      type="button"
      className={cn('copy-btn', copied && 'is-copied', showLabel && 'copy-btn--labeled', className)}
      aria-label={ariaLabel ?? `${label}${copied ? '（已复制）' : ''}`}
      title={copied ? successText : label}
      onClick={handleClick}
    >
      {copied ? <CheckOutlined /> : <CopyOutlined />}
      {showLabel ? <span>{copied ? '已复制' : label}</span> : null}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* 状态标签页                                                                   */
/* -------------------------------------------------------------------------- */

export interface PageTabItem {
  key: string;
  label: string;
  count?: number;
  tone?: 'default' | 'coral' | 'amber' | 'mint';
}

export function PageTabs({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: PageTabItem[];
  value: string;
  onChange: (key: string) => void;
  ariaLabel: string;
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    if (!tabs.length) return;
    const currentIndex = tabs.findIndex((tab) => tab === document.activeElement);
    const activeIndex = Math.max(0, currentIndex);
    let nextIndex = activeIndex;
    if (event.key === 'ArrowRight') nextIndex = (activeIndex + 1) % tabs.length;
    if (event.key === 'ArrowLeft') nextIndex = (activeIndex - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabs.length - 1;
    event.preventDefault();
    tabs[nextIndex]?.focus();
    tabs[nextIndex]?.click();
  };

  return (
    <div className="page-tabs" role="tablist" aria-label={ariaLabel} onKeyDown={handleKeyDown}>
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={cn('page-tab', active && 'is-active', item.tone && `page-tab--${item.tone}`)}
            onClick={() => onChange(item.key)}
          >
            <span className="page-tab__label">{item.label}</span>
            {typeof item.count === 'number' ? <span className="page-tab__count">{item.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 确认弹窗                                                                     */
/* -------------------------------------------------------------------------- */

export function ConfirmModal({
  open,
  title,
  description,
  confirmText = '确认',
  cancelText = '取消',
  tone = 'primary',
  loading = false,
  error,
  icon,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: 'primary' | 'warning' | 'danger';
  loading?: boolean;
  error?: ReactNode;
  icon?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onCancel={() => {
        if (!loading) onCancel();
      }}
      footer={null}
      centered
      width={470}
      maskClosable={!loading}
      closable={!loading}
      className="fspm-modal confirm-modal"
      destroyOnHidden
    >
      <div className="confirm">
        <div className={cn('confirm__icon', `confirm__icon--${tone}`)} aria-hidden="true">
          {icon ?? (tone === 'danger' ? <WarningFilled /> : <ExclamationCircleFilled />)}
        </div>
        <h3 className="confirm__title">{title}</h3>
        {description ? <div className="confirm__desc">{description}</div> : null}
        {children}
        {error ? (
          <div className="confirm__error" role="alert">
            {error}
          </div>
        ) : null}
        <div className="confirm__actions">
          <Button onClick={onCancel} disabled={loading}>
            {cancelText}
          </Button>
          <Button type="primary" danger={tone === 'danger'} loading={loading} onClick={onConfirm}>
            {confirmText}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 键值信息                                                                     */
/* -------------------------------------------------------------------------- */

export function Kv({
  label,
  children,
  wide = false,
  mono = false,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  wide?: boolean;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('kv', wide && 'kv--wide', className)}>
      <dt className="kv__label">{label}</dt>
      <dd className={cn('kv__value', mono && 'mono')}>{children}</dd>
    </div>
  );
}
