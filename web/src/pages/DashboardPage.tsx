import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from 'antd';
import {
  ApiOutlined,
  ArrowRightOutlined,
  AuditOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  CheckSquareOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  LinkOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import {
  JOB_STATUS_LABELS,
  JOB_TYPE_LABELS,
  TASK_STATUS_LABELS,
} from '@shared/constants';
import type { AuditLogItem, DashboardData, JobRunItem, SetupStep, TaskItem, TaskStatus } from '@shared/types';
import { describeError, getDashboard } from '@/api';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/auth';
import { PageHeader } from '@/components/PageHeader';
import { TaskDrawer } from '@/components/TaskDrawer';
import { ArchiveDrawer } from '@/components/ArchiveDrawer';
import {
  ArchiveStatusBadge,
  Avatar,
  Badge,
  DueBadge,
  EmptyState,
  ErrorState,
  GroupStatusBadge,
  Notice,
  Panel,
  Sk,
  StatCard,
  StatSkeleton,
} from '@/components/ui';
import type { Tone } from '@/components/ui';
import { cn } from '@/utils/misc';
import { userDisplayName } from '@/utils/user';
import {
  formatCompactDateTime,
  formatDateTime,
  formatMonthDayTime,
  formatRelative,
  formatTime,
  formatTodayLine,
  getGreeting,
  percentOf,
} from '@/utils/time';

const PULSE_COLORS: Record<TaskStatus, string> = {
  todo: '#94A3B8',
  in_progress: '#335CFF',
  blocked: '#F26B5B',
  done: '#12B76A',
  cancelled: '#CBD5E1',
};

const PULSE_ORDER: TaskStatus[] = ['in_progress', 'todo', 'blocked', 'done', 'cancelled'];

const STEP_ICON: Record<SetupStep['key'], ReactNode> = {
  model: <RobotOutlined />,
  feishu: <ApiOutlined />,
  webhook: <LinkOutlined />,
  group: <TeamOutlined />,
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.login': '管理员登录',
  'config.update': '更新系统配置',
  'config.test_model': '测试模型连接',
  'config.test_feishu': '测试飞书凭据',
  'group.create': '接入项目群',
  'group.update': '更新项目群',
  'group.ping': '发送测试消息',
  'archive.export': '导出历史存档',
  'archive.download': '下载归档文件',
};

const RUN_TONE: Record<string, Tone> = {
  succeeded: 'mint',
  failed: 'coral',
  running: 'primary',
  queued: 'amber',
  partial: 'amber',
  skipped: 'neutral',
};

interface ActivityItem {
  key: string;
  time: string;
  kind: 'run' | 'audit';
  title: string;
  description: string;
  tone: Tone;
  icon: ReactNode;
  meta: string;
}

function runActivity(run: JobRunItem): ActivityItem {
  const typeLabel = JOB_TYPE_LABELS[run.jobType] ?? run.jobType ?? '自动化任务';
  const statusLabel = JOB_STATUS_LABELS[run.status] ?? run.status ?? '';
  return {
    key: `run-${run.id}`,
    time: run.startedAt || run.createdAt,
    kind: 'run',
    title: `${typeLabel}${statusLabel ? ` · ${statusLabel}` : ''}`,
    description: run.errorMessage || run.summary || '调度任务已记录，暂无摘要。',
    tone: RUN_TONE[run.status] ?? 'neutral',
    icon: run.jobType === 'weekly_brief' ? <CalendarOutlined /> : run.jobType === 'expiry_reminder' ? <ClockCircleOutlined /> : run.jobType === 'archive_completed' || run.jobType === 'archive' ? <HistoryOutlined /> : <ThunderboltOutlined />,
    meta: ['自动化', typeLabel, run.groupName].filter(Boolean).join(' · '),
  };
}

function auditActivity(audit: AuditLogItem): ActivityItem {
  return {
    key: `audit-${audit.id}`,
    time: audit.createdAt,
    kind: 'audit',
    title: AUDIT_ACTION_LABELS[audit.action] ?? audit.action ?? '管理操作',
    description: audit.summary || audit.targetLabel || '—',
    tone: audit.action.startsWith('auth.') ? 'sky' : audit.action.startsWith('config.') ? 'violet' : audit.action.startsWith('group.') ? 'primary' : 'slate',
    icon: <AuditOutlined />,
    meta: ['管理操作', audit.actorName].filter(Boolean).join(' · '),
  };
}

/* -------------------------------------------------------------------------- */
/* 项目脉搏环形图                                                               */
/* -------------------------------------------------------------------------- */

function PulseChart({ distribution }: { distribution: DashboardData['distribution'] }) {
  const counts = new Map<TaskStatus, number>();
  for (const item of distribution) counts.set(item.status, item.count);
  const total = distribution.reduce((sum, item) => sum + item.count, 0);
  const ordered = PULSE_ORDER.map((status) => ({ status, count: counts.get(status) ?? 0 }));
  const segments = ordered.filter((item) => item.count > 0);
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let cursor = 0;

  return (
    <div className="pulse">
      <div className="pulse__chart">
        <div className="pulse__donut" role="img" aria-label={`任务状态分布：共 ${total} 个任务`}>
          <svg viewBox="0 0 160 160" fill="none">
            <circle cx="80" cy="80" r={radius} stroke="#EEF2FF" strokeWidth="16" />
            <g transform="rotate(-90 80 80)">
              {segments.map((segment) => {
                const fraction = segment.count / total;
                const raw = fraction * circumference;
                const gap = segments.length > 1 ? Math.min(5, raw * 0.35) : 0;
                const visible = Math.max(raw - gap, 0.8);
                const offset = cursor + gap / 2;
                cursor += raw;
                return (
                  <circle
                    key={segment.status}
                    cx="80"
                    cy="80"
                    r={radius}
                    stroke={PULSE_COLORS[segment.status]}
                    strokeWidth="16"
                    strokeDasharray={`${visible} ${circumference - visible}`}
                    strokeDashoffset={-offset}
                    strokeLinecap="butt"
                  />
                );
              })}
            </g>
          </svg>
          <div className="pulse__center">
            <span className="pulse__total">{total}</span>
            <span className="pulse__total-label">全部任务</span>
          </div>
        </div>
        <div className="pulse__caption">
          <span className="pulse__caption-dot" aria-hidden="true" />
          已完成占比 <strong>{percentOf(counts.get('done') ?? 0, total)}%</strong>
        </div>
      </div>

      <ul className="pulse__legend" aria-label="任务状态图例">
        {ordered.map((item) => {
          const percent = percentOf(item.count, total);
          return (
            <li key={item.status}>
              <Link
                to={`/tasks?status=${item.status}`}
                className={cn('legend-row', item.count === 0 && 'legend-row--zero')}
                title={`查看${TASK_STATUS_LABELS[item.status]}任务`}
              >
                <span className="legend-row__dot" style={{ background: PULSE_COLORS[item.status] }} aria-hidden="true" />
                <span className="legend-row__label">{TASK_STATUS_LABELS[item.status]}</span>
                <span className="legend-row__count">{item.count}</span>
                <span className="legend-row__percent">{percent}%</span>
                <span className="legend-row__bar" aria-hidden="true">
                  <span style={{ width: `${percent}%`, background: PULSE_COLORS[item.status] }} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 配置就绪度                                                                   */
/* -------------------------------------------------------------------------- */

function SetupGuide({ steps }: { steps: SetupStep[] }) {
  const total = steps.length;
  const done = steps.filter((step) => step.done).length;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const nextKey = steps.find((step) => !step.done)?.key;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;

  return (
    <section className="setup-guide" aria-labelledby="setup-guide-title">
      <div className="setup-guide__glow" aria-hidden="true" />
      <div className="setup-guide__head">
        <div className="setup-guide__heading">
          <div className="eyebrow eyebrow--light">
            <span className="eyebrow__mark" aria-hidden="true" />
            GETTING STARTED · 配置就绪度
          </div>
          <h2 id="setup-guide-title">
            还差 <span className="setup-guide__accent">{total - done}</span> 步，让 AI 项目经理正式上线
          </h2>
          <p>按顺序完成以下配置后，机器人即可在飞书群内接收消息、整理任务、发送周报并按时归档。</p>
        </div>
        <div className="setup-guide__ring" aria-label={`配置完成度 ${done}/${total}`}>
          <svg viewBox="0 0 72 72" fill="none" aria-hidden="true">
            <circle cx="36" cy="36" r={radius} stroke="rgba(255,255,255,.16)" strokeWidth="6" />
            <circle
              cx="36"
              cy="36"
              r={radius}
              stroke="#FFD98A"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={`${(percent / 100) * circumference} ${circumference}`}
              transform="rotate(-90 36 36)"
            />
          </svg>
          <div className="setup-guide__ring-text">
            <strong>{percent}%</strong>
            <span>
              {done}/{total} 步
            </span>
          </div>
        </div>
      </div>

      <ol className="setup-steps">
        {steps.map((step, index) => {
          const current = !step.done && step.key === nextKey;
          return (
            <li key={step.key} className={cn('setup-step', step.done && 'is-done', current && 'is-current')}>
              <div className="setup-step__top">
                <span className={cn('setup-step__icon', step.done && 'is-done')} aria-hidden="true">
                  {step.done ? <CheckCircleOutlined /> : STEP_ICON[step.key] ?? <InfoCircleOutlined />}
                </span>
                <span className="setup-step__index">STEP {String(index + 1).padStart(2, '0')}</span>
                <span className={cn('setup-step__state', step.done ? 'is-done' : current ? 'is-current' : 'is-todo')}>
                  {step.done ? '已完成' : current ? '建议下一步' : '待配置'}
                </span>
              </div>
              <h3 className="setup-step__title">{step.title}</h3>
              <p className="setup-step__desc">{step.description}</p>
              <div className="setup-step__detail">{step.detail}</div>
              <Link to={step.href} className={cn('setup-step__action', !step.done && 'is-primary')}>
                {step.actionLabel}
                <ArrowRightOutlined aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function SetupReadyStrip({ steps }: { steps: SetupStep[] }) {
  return (
    <div className="setup-ready">
      <div className="setup-ready__lead">
        <span className="setup-ready__icon" aria-hidden="true">
          <SafetyCertificateOutlined />
        </span>
        <div>
          <div className="setup-ready__title">配置已就绪，来报工作台准备完毕</div>
          <div className="setup-ready__sub">模型、飞书应用与事件接入、项目群均已配置完成；群内 @来报 已可用，周报、提醒与归档等定时能力待调度器启用后自动运行。</div>
        </div>
      </div>
      <div className="setup-ready__steps">
        {steps.map((step) => (
          <Link key={step.key} to={step.href} className="setup-ready__chip" title={step.detail}>
            <CheckCircleOutlined aria-hidden="true" />
            {step.title}
          </Link>
        ))}
      </div>
      <Link to="/config" className="text-link setup-ready__link">
        查看配置 <ArrowRightOutlined aria-hidden="true" />
      </Link>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="dash-skeleton" role="status" aria-label="正在加载总览数据">
      <div className="card" style={{ padding: 24 }}>
        <div className="dash-skeleton__setup">
          <div style={{ flex: 1 }}>
            <Sk w={180} h={11} />
            <Sk w="58%" h={26} style={{ marginTop: 18 }} />
            <Sk w="76%" h={12} style={{ marginTop: 14 }} />
          </div>
          <Sk w={72} h={72} r={36} />
        </div>
        <div className="dash-skeleton__steps">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="dash-skeleton__step">
              <Sk w={36} h={36} r={11} />
              <Sk w="46%" h={13} style={{ marginTop: 16 }} />
              <Sk w="92%" h={10} style={{ marginTop: 10 }} />
              <Sk w="72%" h={10} style={{ marginTop: 7 }} />
              <Sk w={88} h={28} r={9} style={{ marginTop: 18 }} />
            </div>
          ))}
        </div>
      </div>
      <StatSkeleton count={5} />
      <div className="dash-grid">
        <div className="dash-col dash-col--main">
          <div className="card" style={{ padding: 24 }}>
            <Sk w={120} h={16} />
            <div className="dash-skeleton__pulse">
              <Sk w={190} h={190} r={95} />
              <div style={{ flex: 1 }}>
                {Array.from({ length: 5 }, (_, index) => (
                  <Sk key={index} w={`${70 + ((index * 9) % 22)}%`} h={26} style={{ marginBottom: 12 }} />
                ))}
              </div>
            </div>
          </div>
          <div className="card" style={{ padding: 24 }}>
            <Sk w={120} h={16} />
            {Array.from({ length: 4 }, (_, index) => (
              <Sk key={index} w="100%" h={56} r={12} style={{ marginTop: 14 }} />
            ))}
          </div>
        </div>
        <div className="dash-col dash-col--side">
          <div className="card" style={{ padding: 24 }}>
            <Sk w={120} h={16} />
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="dash-skeleton__activity">
                <Sk w={30} h={30} r={15} />
                <div style={{ flex: 1 }}>
                  <Sk w="58%" h={12} />
                  <Sk w="86%" h={10} style={{ marginTop: 8 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 页面                                                                         */
/* -------------------------------------------------------------------------- */

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi(getDashboard, []);
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [activeArchive, setActiveArchive] = useState<TaskItem | null>(null);

  const greeting = getGreeting();
  const todayLine = formatTodayLine();
  const displayName = userDisplayName(user);

  const activity = useMemo<ActivityItem[]>(() => {
    if (!data) return [];
    const items: ActivityItem[] = [
      ...data.recentRuns.map(runActivity),
      ...data.recentAudit.map(auditActivity),
    ];
    items.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
    return items.slice(0, 8);
  }, [data]);

  const totalTasks = data ? data.distribution.reduce((sum, item) => sum + item.count, 0) : 0;
  const attentionCount = data ? data.stats.overdueTasks + data.stats.dueSoonTasks : 0;
  const steps = data?.config.steps ?? [];
  const setupReady = Boolean(data?.config.setupReady);

  const pageHeader = (
    <PageHeader
      eyebrow="OVERVIEW · 来报工作台"
      title={
        <>
          {greeting}，{displayName}
          <span className="page-head__title-dot" aria-hidden="true">
            .
          </span>
        </>
      }
      description={
        data
          ? `这里是来报与你的项目全景。${attentionCount > 0 ? `今天有 ${attentionCount} 项任务需要关注，` : '今天暂无到期风险，'}先看看最需要处理的事项。`
          : '这里是来报与你的项目全景，聚合配置就绪度、任务脉搏与自动化状态。'
      }
      meta={
        <>
          <span className="head-meta">
            <CalendarOutlined aria-hidden="true" /> {todayLine}
          </span>
          <span className="head-meta head-meta--muted">Asia/Shanghai</span>
          {data ? (
            <span className="head-meta head-meta--muted">
              数据更新于 {formatTime(data.generatedAt)}
            </span>
          ) : null}
        </>
      }
      actions={
        <>
          <Button
            icon={<ReloadOutlined spin={loading && Boolean(data)} />}
            onClick={reload}
            disabled={loading}
          >
            {loading && data ? '刷新中…' : '刷新数据'}
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/groups?new=1')}>
            接入群组
          </Button>
        </>
      }
    />
  );

  if (!data && loading) {
    return (
      <div className="page-enter">
        {pageHeader}
        <DashboardSkeleton />
      </div>
    );
  }

  if (!data && error) {
    return (
      <div className="page-enter">
        {pageHeader}
        <div className="card">
          <ErrorState
            error={error}
            title="总览数据加载失败"
            description={`${describeError(error)} 请确认 BFF 服务与 EADAF 连接正常后重试。`}
            onRetry={reload}
          />
        </div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="page-enter">
      {pageHeader}

      {error ? (
        <Notice
          tone="warn"
          title="刷新失败，当前展示上一次加载的数据"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={reload}>
              重试
            </Button>
          }
        >
          {describeError(error)}
        </Notice>
      ) : null}

      {!setupReady && steps.length > 0 ? (
        <SetupGuide steps={steps} />
      ) : setupReady ? (
        <SetupReadyStrip steps={steps} />
      ) : null}

      <div className="stat-grid stat-grid--5">
        <StatCard
          label="已接入群组"
          value={data.stats.groups}
          icon={<TeamOutlined />}
          tone="primary"
          hint={`运行中 ${data.stats.activeGroups} 个${data.stats.groups - data.stats.activeGroups > 0 ? ` · 其他 ${data.stats.groups - data.stats.activeGroups} 个` : ' · 全部在线'}`}
          to="/groups"
          ariaLabel={`已接入群组 ${data.stats.groups} 个，点击查看`}
        />
        <StatCard
          label="进行中任务"
          value={data.stats.activeTasks}
          icon={<CheckSquareOutlined />}
          tone="violet"
          hint="含待开始、进行中与已阻塞"
          to="/tasks"
          ariaLabel={`进行中任务 ${data.stats.activeTasks} 个，点击查看`}
        />
        <StatCard
          label="待关注"
          value={attentionCount}
          icon={<ExclamationCircleOutlined />}
          tone={attentionCount > 0 ? 'amber' : 'mint'}
          hint={
            <span className="stat-split">
              <span className={data.stats.overdueTasks > 0 ? 'tone-coral' : undefined}>逾期 {data.stats.overdueTasks}</span>
              <span className="stat-split__sep" aria-hidden="true" />
              <span className={data.stats.dueSoonTasks > 0 ? 'tone-amber' : undefined}>即将到期 {data.stats.dueSoonTasks}</span>
            </span>
          }
          to="/tasks?sort=due_asc"
          ariaLabel={`待关注任务 ${attentionCount} 个，其中逾期 ${data.stats.overdueTasks} 个，即将到期 ${data.stats.dueSoonTasks} 个`}
        />
        <StatCard
          label="已归档任务"
          value={data.stats.archivedTasks}
          icon={<HistoryOutlined />}
          tone="mint"
          hint={`保留期中 ${data.stats.retainedTasks} 条 · 已从表格删除`}
          to="/archives?status=archived"
          ariaLabel={`已归档任务 ${data.stats.archivedTasks} 个，点击查看`}
        />
        <StatCard
          label="本周完成"
          value={data.stats.completedThisWeek}
          icon={<CheckCircleOutlined />}
          tone="sky"
          hint="按 Asia/Shanghai 周起始统计"
          to="/archives?sort=completed_desc"
          ariaLabel={`本周完成 ${data.stats.completedThisWeek} 个任务，点击查看历史存档`}
        />
      </div>

      <div className="dash-grid">
        <div className="dash-col dash-col--main">
          <Panel
            title="项目脉搏"
            subtitle={`全部 ${totalTasks} 个任务的状态分布 · 点击图例可查看对应任务`}
            extra={
              <Link to="/tasks" className="panel-link">
                全部任务 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          >
            {totalTasks > 0 ? (
              <PulseChart distribution={data.distribution} />
            ) : (
              <EmptyState
                variant="tasks"
                compact
                title="还没有任务数据"
                description="接入项目群并完成配置后，群里的讨论会被整理成任务，状态分布会在这里实时呈现。"
                actions={
                  <Link to="/groups" className="btn btn--soft btn--sm">
                    <PlusOutlined aria-hidden="true" /> 接入项目群
                  </Link>
                }
              />
            )}
          </Panel>

          <Panel
            title="即将到期"
            subtitle="按截止时间排序的进行中任务，逾期与即将到期会高亮提示"
            extra={
              <Link to="/tasks?sort=due_asc" className="panel-link">
                查看全部 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          >
            {data.upcoming.length > 0 ? (
              <ul className="task-list">
                {data.upcoming.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      className={cn('task-row', `task-row--${task.dueState}`)}
                      onClick={() => setActiveTask(task)}
                      aria-label={`查看任务：${task.title}`}
                    >
                      <span className="task-row__accent" aria-hidden="true" />
                      <div className="task-row__main">
                        <div className="task-row__top">
                          <span className="task-row__no">{task.taskNo}</span>
                          <span className="task-row__title">{task.title}</span>
                        </div>
                        <div className="task-row__meta">
                          <span className="task-row__project">{task.projectName || '未命名项目'}</span>
                          <span className="task-row__sep" aria-hidden="true" />
                          <span className="task-row__owner">
                            <Avatar name={task.ownerName} size={20} />
                            {task.ownerName || '未分配'}
                          </span>
                          {task.sourceType ? (
                            <>
                              <span className="task-row__sep" aria-hidden="true" />
                              <span className="task-row__tags">
                                {task.tags?.slice(0, 2).map((tag) => (
                                  <span className="tag tag--xs" key={tag}>
                                    #{tag}
                                  </span>
                                ))}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>
                      <div className="task-row__side">
                        <DueBadge state={task.dueState} size="sm" />
                        <span className="task-row__due">
                          <ClockCircleOutlined aria-hidden="true" /> {formatCompactDateTime(task.dueAt)}
                        </span>
                      </div>
                      <span className="task-row__chevron" aria-hidden="true">
                        <ArrowRightOutlined />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                variant="tasks"
                compact
                title="暂无即将到期的任务"
                description="为任务设置截止时间后，临近到期与已逾期的任务会在这里集中显示，方便你优先处理。"
                actions={
                  <Link to="/tasks" className="btn btn--soft btn--sm">
                    查看全部任务 <ArrowRightOutlined aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </Panel>

          <Panel
            title="最近归档"
            subtitle="最近完成并进入保留期 / 归档流程的任务"
            extra={
              <Link to="/archives" className="panel-link">
                历史任务存档 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          >
            {data.recentArchives.length > 0 ? (
              <ul className="archive-mini-list">
                {data.recentArchives.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      className="archive-mini"
                      onClick={() => setActiveArchive(task)}
                      aria-label={`查看归档详情：${task.title}`}
                    >
                      <div className="archive-mini__main">
                        <div className="archive-mini__top">
                          <span className="task-row__no">{task.taskNo}</span>
                          <span className="archive-mini__title">{task.title}</span>
                        </div>
                        <div className="archive-mini__meta">
                          <span>{task.projectName || '未命名项目'}</span>
                          <span className="task-row__sep" aria-hidden="true" />
                          <span className="archive-mini__owner">
                            <Avatar name={task.ownerName} size={19} />
                            {task.ownerName || '未分配'}
                          </span>
                          <span className="task-row__sep" aria-hidden="true" />
                          <span>完成于 {formatCompactDateTime(task.completedAt)}</span>
                        </div>
                      </div>
                      <div className="archive-mini__side">
                        <ArchiveStatusBadge status={task.archiveStatus} size="sm" />
                        <span className="archive-mini__hint">
                          {task.archiveStatus === 'retained' && typeof task.daysRemaining === 'number'
                            ? task.daysRemaining > 0
                              ? `保留剩余 ${task.daysRemaining} 天`
                              : '已到期待归档'
                            : task.archiveStatus === 'archived' && task.archivedAt
                              ? `归档于 ${formatCompactDateTime(task.archivedAt)}`
                              : task.archiveStatus === 'archive_failed'
                                ? '请查看失败原因'
                                : '尚未进入归档'}
                        </span>
                      </div>
                      <span className="task-row__chevron" aria-hidden="true">
                        <ArrowRightOutlined />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                variant="archives"
                compact
                title="还没有完成的归档记录"
                description="任务完成后在 EADAF 长期保留；多维表格只保留 30 天，到期后调度器直接删除其中的已完成记录。完成后可在这里快速回看。"
                actions={
                  <Link to="/archives" className="btn btn--soft btn--sm">
                    打开历史存档 <ArrowRightOutlined aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </Panel>
        </div>

        <div className="dash-col dash-col--side">
          <Panel
            title="最近动态"
            subtitle="自动化运行与管理操作合并时间线"
            extra={<span className="panel-count">{activity.length} 条</span>}
          >
            {activity.length > 0 ? (
              <ol className="activity">
                {activity.map((item) => (
                  <li key={item.key} className="activity__item">
                    <span className={cn('activity__dot', `tone-bg-${item.tone}`)} aria-hidden="true">
                      {item.icon}
                    </span>
                    <div className="activity__body">
                      <div className="activity__head">
                        <span className="activity__title">{item.title}</span>
                        <time className="activity__time" dateTime={item.time} title={formatDateTime(item.time)}>
                          {formatRelative(item.time)}
                        </time>
                      </div>
                      <p className="activity__desc">{item.description}</p>
                      <div className="activity__meta">{item.meta}</div>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState
                variant="activity"
                compact
                title="暂无动态"
                description="配置修改、模型与飞书测试、群组变更及自动化运行记录会汇聚在这里。"
              />
            )}
          </Panel>

          <Panel
            title="项目群速览"
            subtitle={`已接入 ${data.stats.groups} 个群组 · 展示最近更新的 ${Math.min(data.groups.length, 6)} 个`}
            extra={
              <Link to="/groups" className="panel-link">
                管理群组 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          >
            {data.groups.length > 0 ? (
              <ul className="group-mini-list">
                {data.groups.map((group, index) => (
                  <li key={group.id}>
                    <Link to={`/groups/${group.id}`} className="group-mini">
                      <span className={cn('group-mini__icon', `group-mini__icon--${index % 4}`)} aria-hidden="true">
                        {(group.projectName || group.name || '项').trim().slice(0, 1)}
                      </span>
                      <span className="group-mini__main">
                        <span className="group-mini__top">
                          <span className="group-mini__name">{group.projectName || group.name || '未命名项目'}</span>
                          <GroupStatusBadge status={group.status} size="sm" />
                        </span>
                        <span className="group-mini__meta">
                          {group.name || '未命名群组'}
                          <span className="task-row__sep" aria-hidden="true" />
                          进行中 {group.stats.activeTasks}
                          {group.stats.overdueTasks > 0 ? (
                            <span className="tone-coral"> · 逾期 {group.stats.overdueTasks}</span>
                          ) : null}
                        </span>
                      </span>
                      <ArrowRightOutlined className="group-mini__arrow" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                variant="groups"
                compact
                title="还没有接入项目群"
                description="用飞书会话 ID（oc_…）唯一识别项目群，接入后即可在后台查看任务与归档。"
                actions={
                  <Link to="/groups?new=1" className="btn btn--primary btn--sm">
                    <PlusOutlined aria-hidden="true" /> 接入第一个群组
                  </Link>
                }
              />
            )}
          </Panel>

          <Panel
            title="自动化策略"
            subtitle="阶段二启用 · 当前仅展示策略"
            extra={
              <Link to="/automation" className="panel-link">
                运行记录 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          >
            <ul className="auto-mini">
              <li>
                <span className="auto-mini__icon tone-bg-indigo" aria-hidden="true">
                  <CalendarOutlined />
                </span>
                <div className="auto-mini__text">
                  <div className="auto-mini__title">
                    每周简报
                    <Badge tone={data.automation.weeklyBriefEnabled ? 'mint' : 'neutral'} dot size="sm">
                      {data.automation.weeklyBriefEnabled ? '已启用' : '已停用'}
                    </Badge>
                  </div>
                  <div className="auto-mini__meta">{data.automation.weeklyBriefLabel} · Asia/Shanghai</div>
                </div>
              </li>
              <li>
                <span className="auto-mini__icon tone-bg-amber" aria-hidden="true">
                  <ClockCircleOutlined />
                </span>
                <div className="auto-mini__text">
                  <div className="auto-mini__title">
                    到期提醒
                    <Badge tone={data.automation.reminderEnabled ? 'mint' : 'neutral'} dot size="sm">
                      {data.automation.reminderEnabled ? '已启用' : '已停用'}
                    </Badge>
                  </div>
                  <div className="auto-mini__meta">提前 {data.automation.reminderLeadHours} 小时 · 每 30 分钟扫描</div>
                </div>
              </li>
              <li>
                <span className="auto-mini__icon tone-bg-mint" aria-hidden="true">
                  <HistoryOutlined />
                </span>
                <div className="auto-mini__text">
                  <div className="auto-mini__title">
                    30 天归档
                    <Badge tone={data.automation.archiveEnabled ? 'mint' : 'neutral'} dot size="sm">
                      {data.automation.archiveEnabled ? '已启用' : '已停用'}
                    </Badge>
                  </div>
                  <div className="auto-mini__meta">保留 {data.automation.archiveRetentionDays} 天 · 每日 03:00 扫描</div>
                </div>
              </li>
            </ul>
            <div className="auto-mini__note">
              <InfoCircleOutlined aria-hidden="true" />
              定时任务将在阶段二启用；当前可在自动化页查看策略与历史运行记录。
            </div>
          </Panel>
        </div>
      </div>

      <TaskDrawer
        taskId={activeTask?.id ?? null}
        initialTask={activeTask}
        open={Boolean(activeTask)}
        onClose={() => setActiveTask(null)}
        onDeleted={() => {
          setActiveTask(null);
          reload();
        }}
      />
      <ArchiveDrawer
        archiveId={activeArchive?.id ?? null}
        initialTask={activeArchive}
        open={Boolean(activeArchive)}
        onClose={() => setActiveArchive(null)}
      />
    </div>
  );
}
