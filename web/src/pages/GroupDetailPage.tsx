import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { App, Button } from 'antd';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  ExportOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  PauseOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ProjectOutlined,
  ReloadOutlined,
  RobotOutlined,
  SendOutlined,
  SyncOutlined,
  TableOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { GroupStatus, TaskItem } from '@shared/types';
import { JOB_TYPE_LABELS } from '@shared/constants';
import { describeError, getGroupDetail, updateGroup } from '@/api';
import { useApi } from '@/hooks/useApi';
import { BriefCard } from '@/components/BriefCard';
import { GroupFormModal } from '@/components/GroupFormModal';
import { PingModal } from '@/components/PingModal';
import { TaskDrawer } from '@/components/TaskDrawer';
import { ArchiveDrawer } from '@/components/ArchiveDrawer';
import {
  ArchiveStatusBadge,
  Avatar,
  Badge,
  ConfirmModal,
  CopyButton,
  DueBadge,
  EmptyState,
  ErrorState,
  GroupStatusBadge,
  JobStatusBadge,
  Notice,
  Panel,
  PriorityBadge,
  ProgressBar,
  Sk,
  StatCard,
  StatSkeleton,
  TaskStatusBadge,
} from '@/components/ui';
import { cn, errorMessage, initialOf, safeExternalUrl, truncateMiddle } from '@/utils/misc';
import {
  formatCompactDateTime,
  formatDate,
  formatDateTime,
  formatDuration,
  formatFullDate,
  formatRelative,
} from '@/utils/time';

function GroupDetailSkeleton() {
  return (
    <div className="page-enter" role="status" aria-label="正在加载群组详情">
      <div className="detail-topbar">
        <Sk w={120} h={14} />
        <Sk w={72} h={32} r={9} />
      </div>
      <div className="project-hero project-hero--skeleton">
        <Sk w={160} h={11} />
        <div className="project-hero__sk-identity">
          <Sk w={58} h={58} r={16} />
          <div style={{ flex: 1 }}>
            <Sk w="46%" h={28} />
            <Sk w="32%" h={12} style={{ marginTop: 12 }} />
          </div>
        </div>
        <Sk w="72%" h={12} style={{ marginTop: 20 }} />
        <div className="project-hero__sk-meta">
          <Sk w="32%" h={38} r={10} />
          <Sk w="24%" h={38} r={10} />
          <Sk w="24%" h={38} r={10} />
        </div>
      </div>
      <StatSkeleton count={6} />
      <div className="detail-grid">
        <div className="card" style={{ padding: 24 }}>
          <Sk w={120} h={16} />
          {Array.from({ length: 5 }, (_, index) => (
            <Sk key={index} w="100%" h={64} r={12} style={{ marginTop: 12 }} />
          ))}
        </div>
        <div className="card" style={{ padding: 24 }}>
          <Sk w={110} h={16} />
          {Array.from({ length: 4 }, (_, index) => (
            <Sk key={index} w="100%" h={52} r={12} style={{ marginTop: 12 }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function GroupDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { data, error, loading, reload } = useApi(() => getGroupDetail(id as string), [id], {
    enabled: Boolean(id),
  });

  const [editOpen, setEditOpen] = useState(false);
  const [pingOpen, setPingOpen] = useState(false);
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [activeArchive, setActiveArchive] = useState<TaskItem | null>(null);
  const [toggleOpen, setToggleOpen] = useState(false);
  const [toggleLoading, setToggleLoading] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const group = data?.group ?? null;

  if (!data && loading) {
    return (
      <div className="page-enter">
        <GroupDetailSkeleton />
      </div>
    );
  }

  if (!data && error) {
    const notFound = error.status === 404;
    return (
      <div className="page-enter">
        <div className="detail-topbar">
          <Link to="/groups" className="back-link">
            <ArrowLeftOutlined aria-hidden="true" /> 返回项目群组
          </Link>
        </div>
        <div className="card">
          <ErrorState
            error={error}
            title={notFound ? '没有找到这个项目群' : '群组详情加载失败'}
            description={
              notFound
                ? '这个群组可能已被移除，或链接中的群组 ID 不正确。返回列表查看已接入的项目群。'
                : `${describeError(error)} 请确认 BFF 服务与 EADAF 连接正常后重试。`
            }
            onRetry={notFound ? undefined : reload}
            extra={
              <Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate('/groups')}>
                返回项目群组
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  if (!data || !group) return null;

  const nextStatus: 'active' | 'paused' = group.status === 'active' ? 'paused' : 'active';
  const bitableUrl = safeExternalUrl(group.bitableUrl);
  const tasks = data.tasks;
  const shownTasks = tasks.slice(0, 8);
  const recentRuns = data.recentRuns;
  const recentBriefs = data.recentBriefs;

  const requestToggle = () => {
    setToggleError(null);
    setToggleOpen(true);
  };

  const confirmToggle = async () => {
    if (toggleLoading) return;
    setToggleLoading(true);
    setToggleError(null);
    try {
      await updateGroup(group.id, { status: nextStatus as GroupStatus });
      message.success(nextStatus === 'paused' ? '项目群已暂停' : '项目群已启用');
      setToggleOpen(false);
      reload();
    } catch (err) {
      setToggleError(errorMessage(err, '更新群组状态失败，请稍后重试'));
    } finally {
      setToggleLoading(false);
    }
  };

  return (
    <div className="page-enter">
      <div className="detail-topbar">
        <Link to="/groups" className="back-link">
          <ArrowLeftOutlined aria-hidden="true" /> 返回项目群组
        </Link>
        <div className="detail-topbar__right">
          <Button
            icon={<ReloadOutlined spin={loading} />}
            onClick={reload}
            disabled={loading}
            size="small"
          >
            {loading ? '刷新中…' : '刷新详情'}
          </Button>
        </div>
      </div>

      {error ? (
        <Notice
          tone="warn"
          title="刷新失败，当前展示上一次加载的群组详情"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={reload}>
              重试
            </Button>
          }
        >
          {describeError(error)}
        </Notice>
      ) : null}

      <section className="project-hero" aria-labelledby="group-title">
        <div className="project-hero__grid" aria-hidden="true" />
        <div className="project-hero__glow" aria-hidden="true" />

        <div className="project-hero__top">
          <span className="eyebrow eyebrow--light">
            <span className="eyebrow__mark" aria-hidden="true" />
            PROJECT GROUP · 项目群
          </span>
          <div className="project-hero__actions">
            <Button className="hero-action" icon={<EditOutlined />} onClick={() => setEditOpen(true)}>
              编辑
            </Button>
            <Button
              type="primary"
              className="hero-action hero-action--primary"
              icon={<SendOutlined />}
              onClick={() => setPingOpen(true)}
            >
              发送测试消息
            </Button>
            <Button
              className="hero-action"
              icon={group.status === 'active' ? <PauseOutlined /> : <PlayCircleOutlined />}
              onClick={requestToggle}
            >
              {group.status === 'active' ? '暂停群组' : '启用群组'}
            </Button>
          </div>
        </div>

        <div className="project-hero__identity">
          <span className="project-hero__tile" aria-hidden="true">
            {initialOf(group.projectName || group.name)}
          </span>
          <div className="project-hero__title-wrap">
            <div className="project-hero__title-row">
              <h1 id="group-title">{group.projectName || group.name || '未命名项目'}</h1>
              <GroupStatusBadge status={group.status} />
            </div>
            <div className="project-hero__sub">
              <TeamOutlined aria-hidden="true" />
              <span>{group.name || '未命名群组'}</span>
              {group.memberCount > 0 ? (
                <>
                  <span className="dot-sep" aria-hidden="true" />
                  <span>{group.memberCount} 位群成员</span>
                </>
              ) : null}
              {group.joinedAt ? (
                <>
                  <span className="dot-sep" aria-hidden="true" />
                  <span>接入于 {formatDate(group.joinedAt)}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {group.description ? (
          <p className="project-hero__desc">{group.description}</p>
        ) : (
          <p className="project-hero__desc project-hero__desc--muted">
            这个项目群还没有项目说明，可点击右上角「编辑」补充项目目标与范围。
          </p>
        )}

        <div className="project-hero__meta">
          <div className="hero-meta-item hero-meta-item--chat">
            <span className="hero-meta-label">飞书会话 ID</span>
            <code className="mono hero-chat-id">{group.chatId}</code>
            <CopyButton text={group.chatId} label="复制会话 ID" successText="已复制会话 ID" className="copy-btn--onDark" />
          </div>

          <div className="hero-meta-item">
            <span className="hero-meta-label">群主</span>
            <Avatar name={group.ownerName || '群主'} size={22} />
            <span className="hero-meta-value">{group.ownerName || '未记录'}</span>
            {group.ownerOpenId ? (
              <span className="mono hero-meta-openid" title={group.ownerOpenId}>
                {truncateMiddle(group.ownerOpenId, 18)}
              </span>
            ) : null}
          </div>

          <div className="hero-meta-item">
            <span className="hero-meta-label">管理员</span>
            {group.adminOpenIds.length > 0 ? (
              <>
                <span className="hero-meta-value">{group.adminOpenIds.length} 位</span>
                <span className="hero-admin-ids">
                  {group.adminOpenIds.map((openId) => (
                    <span key={openId} className="hero-admin-chip mono" title={`管理员 Open ID：${openId}`}>
                      {truncateMiddle(openId, 14)}
                    </span>
                  ))}
                </span>
                <CopyButton
                  text={group.adminOpenIds.join('\n')}
                  label="复制全部管理员 Open ID"
                  successText="已复制管理员 Open ID"
                  className="copy-btn--onDark"
                />
              </>
            ) : (
              <span className="hero-meta-muted">未配置管理员 Open ID</span>
            )}
          </div>

          <div className="hero-meta-item">
            <span className="hero-meta-label">多维表格</span>
            {bitableUrl ? (
              <a className="hero-link" href={bitableUrl} target="_blank" rel="noopener noreferrer">
                <TableOutlined aria-hidden="true" /> 打开多维表格 <ExportOutlined aria-hidden="true" />
              </a>
            ) : (
              <span className="hero-meta-muted">未绑定多维表格</span>
            )}
          </div>

          <div className="hero-meta-item">
            <span className="hero-meta-label">最近活动</span>
            <span className="hero-meta-value">
              <ClockCircleOutlined aria-hidden="true" />{' '}
              {group.lastActivityAt ? formatRelative(group.lastActivityAt) : '暂无活动'}
            </span>
            {group.lastBriefAt ? (
              <span className="hero-meta-muted"> · 上次周报 {formatCompactDateTime(group.lastBriefAt)}</span>
            ) : null}
          </div>
        </div>
      </section>

      <div className="stat-grid stat-grid--6">
        <StatCard
          label="全部任务"
          value={group.stats.totalTasks}
          icon={<ProjectOutlined />}
          tone="primary"
          hint={`保留期中 ${group.stats.completedRetained} · 已归档 ${group.stats.archivedTasks}`}
          to={`/tasks?groupId=${group.id}`}
        />
        <StatCard
          label="进行中"
          value={group.stats.activeTasks}
          icon={<SyncOutlined />}
          tone="violet"
          hint="含待开始、进行中与已阻塞"
          to={`/tasks?groupId=${group.id}`}
        />
        <StatCard
          label="即将到期"
          value={group.stats.dueSoonTasks}
          icon={<ClockCircleOutlined />}
          tone={group.stats.dueSoonTasks > 0 ? 'amber' : 'slate'}
          hint={group.stats.nextDueAt ? `最近截止 ${formatCompactDateTime(group.stats.nextDueAt)}` : '暂无临近截止'}
          to={`/tasks?groupId=${group.id}&sort=due_asc`}
        />
        <StatCard
          label="已逾期"
          value={group.stats.overdueTasks}
          icon={<ExclamationCircleOutlined />}
          tone={group.stats.overdueTasks > 0 ? 'coral' : 'mint'}
          hint={group.stats.overdueTasks > 0 ? '请尽快在群内跟进' : '没有逾期任务'}
          to={`/tasks?groupId=${group.id}&sort=due_asc`}
        />
        <StatCard
          label="保留期中"
          value={group.stats.completedRetained}
          icon={<HistoryOutlined />}
          tone="sky"
          hint="完成后在多维表格保留 30 天"
          to="/archives?status=retained"
        />
        <StatCard
          label="已归档"
          value={group.stats.archivedTasks}
          icon={<CheckCircleOutlined />}
          tone="mint"
          hint="已从多维表格删除 · EADAF 保留"
          to="/archives?status=archived"
        />
      </div>

      <section className="usage-tip" aria-label="在群里 @来报 使用提示">
        <div className="usage-tip__icon" aria-hidden="true">
          <RobotOutlined />
        </div>
        <div className="usage-tip__main">
          <div className="usage-tip__head">
            <h2>在飞书群里 @来报，让项目自己运转起来</h2>
            <Badge tone="mint" icon={<CheckCircleOutlined />} size="sm">
              已上线
            </Badge>
          </div>
          <p>
            把机器人拉进这个群，群成员直接 @来报 提问即可收到回复，对话会记录在「历史对话」中。试试这样说：
          </p>
          <div className="usage-tip__examples">
            <span className="usage-chip">@来报 这个项目现在进展如何？</span>
            <span className="usage-chip">@来报 有哪些逾期风险？</span>
            <span className="usage-chip">@来报 整理讨论并创建任务</span>
          </div>
        </div>
        <div className="usage-tip__side">
          <p>发送测试消息可确认应用凭据与群会话连通；@来报 无回复时请到配置中心检查权限与事件订阅。</p>
          <Button type="primary" ghost icon={<SendOutlined />} onClick={() => setPingOpen(true)}>
            发送测试消息
          </Button>
        </div>
      </section>

      <div className="detail-grid">
        <div className="detail-col detail-col--main">
          <Panel
            title="近期任务"
            subtitle={`共 ${tasks.length} 个任务 · 按最近更新排序${tasks.length > shownTasks.length ? `，展示前 ${shownTasks.length} 个` : ''}`}
            extra={
              <Link to={`/tasks?groupId=${group.id}`} className="panel-link">
                查看全部任务 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          >
            {shownTasks.length > 0 ? (
              <>
                <ul className="gd-task-list">
                  {shownTasks.map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        className="gd-task"
                        onClick={() => setActiveTask(task)}
                        aria-label={`查看任务详情：${task.title}`}
                      >
                        <span className="gd-task__status-bar" aria-hidden="true" />
                        <div className="gd-task__main">
                          <div className="gd-task__top">
                            <span className="task-row__no">{task.taskNo}</span>
                            <span className="gd-task__title">{task.title}</span>
                          </div>
                          <div className="gd-task__meta">
                            <span className="task-row__owner">
                              <Avatar name={task.ownerName} size={20} />
                              {task.ownerName || '未分配'}
                            </span>
                            <span className="task-row__sep" aria-hidden="true" />
                            <span className="gd-task__due">
                              <ClockCircleOutlined aria-hidden="true" />
                              {task.dueAt ? formatCompactDateTime(task.dueAt) : '无截止时间'}
                            </span>
                            <span className="task-row__sep" aria-hidden="true" />
                            <span className="gd-task__progress">
                              <ProgressBar value={task.progress} tone={task.status === 'done' ? 'mint' : task.status === 'blocked' ? 'coral' : 'primary'} ariaLabel={`${task.title} 进度`} />
                              <span>{task.progress}%</span>
                            </span>
                          </div>
                        </div>
                        <div className="gd-task__side">
                          <TaskStatusBadge status={task.status} size="sm" />
                          <PriorityBadge priority={task.priority} size="sm" />
                          {task.dueState === 'overdue' || task.dueState === 'due_soon' ? (
                            <DueBadge state={task.dueState} size="sm" />
                          ) : null}
                        </div>
                        <span className="task-row__chevron" aria-hidden="true">
                          <ArrowRightOutlined />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {tasks.length > shownTasks.length ? (
                  <div className="panel-foot-link">
                    <Link to={`/tasks?groupId=${group.id}`} className="text-link">
                      还有 {tasks.length - shownTasks.length} 个任务，前往项目任务查看全部 <ArrowRightOutlined aria-hidden="true" />
                    </Link>
                  </div>
                ) : null}
              </>
            ) : (
              <EmptyState
                variant="tasks"
                compact
                title="这个项目还没有任务"
                description="群内 @来报 的提问与回复已记录在「历史对话」中；通过群聊、会议纪要或多维表格同步创建的任务会出现在这里。"
                actions={
                  <>
                    <Button icon={<SendOutlined />} onClick={() => setPingOpen(true)}>
                      发送测试消息
                    </Button>
                    <Link to="/config?section=rules" className="btn btn--soft btn--sm">
                      查看运行规则
                    </Link>
                  </>
                }
              />
            )}
          </Panel>

          <Panel
            title="最近归档"
            subtitle="最近完成并进入保留 / 归档流程的任务"
            extra={
              <Link to={`/archives?groupId=${group.id}`} className="panel-link">
                该群组的历史存档 <ArrowRightOutlined aria-hidden="true" />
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
                          <span className="task-row__owner">
                            <Avatar name={task.ownerName} size={19} />
                            {task.ownerName || '未分配'}
                          </span>
                          <span className="task-row__sep" aria-hidden="true" />
                          <span>完成于 {formatCompactDateTime(task.completedAt)}</span>
                          {task.archiveBatchId ? (
                            <>
                              <span className="task-row__sep" aria-hidden="true" />
                              <span className="mono archive-mini__batch">{truncateMiddle(task.archiveBatchId, 26)}</span>
                            </>
                          ) : null}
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
                title="还没有完成的任务"
                description="任务完成后在 EADAF 长期保留；多维表格中保留 30 天，到期后直接删除表格里的已完成记录。"
                actions={
                  <Link to={`/tasks?groupId=${group.id}`} className="btn btn--soft btn--sm">
                    查看该项目任务 <ArrowRightOutlined aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </Panel>
        </div>

        <div className="detail-col detail-col--side">
          {recentRuns.length > 0 ? (
            <Panel
              title="最近运行"
              subtitle="该群组相关的自动化任务记录"
              extra={<span className="panel-count">{recentRuns.length} 条</span>}
            >
              <ul className="run-mini-list">
                {recentRuns.map((run) => (
                  <li key={run.id} className="run-mini">
                    <div className="run-mini__head">
                      <span className="run-mini__type">
                        <ThunderboltOutlined aria-hidden="true" />
                        {JOB_TYPE_LABELS[run.jobType] ?? run.jobType}
                      </span>
                      <JobStatusBadge status={run.status} size="sm" />
                    </div>
                    <p className={cn('run-mini__summary', run.errorMessage && 'tone-coral')}>
                      {run.errorMessage || run.summary || '暂无运行摘要。'}
                    </p>
                    <div className="run-mini__meta">
                      <span>{formatCompactDateTime(run.startedAt || run.createdAt)}</span>
                      <span className="dot-sep" aria-hidden="true" />
                      <span>耗时 {formatDuration(run.durationMs)}</span>
                      {run.attempt > 1 ? (
                        <>
                          <span className="dot-sep" aria-hidden="true" />
                          <span>第 {run.attempt} 次尝试</span>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="panel-foot-link">
                <Link to="/automation" className="text-link">
                  查看全部运行记录 <ArrowRightOutlined aria-hidden="true" />
                </Link>
              </div>
            </Panel>
          ) : null}

          {recentBriefs.length > 0 ? (
            <Panel
              title="周报记录"
              subtitle="每周六 11:00 生成并发送到该群组"
              extra={<span className="panel-count">{recentBriefs.length} 份</span>}
            >
              <div className="brief-list">
                {recentBriefs.map((brief) => (
                  <BriefCard brief={brief} key={brief.id} />
                ))}
              </div>
            </Panel>
          ) : null}

          {recentRuns.length === 0 && recentBriefs.length === 0 ? (
            <Panel title="自动化记录" subtitle="该群组还没有运行记录或周报">
              <EmptyState
                variant="automation"
                compact
                title="暂无自动化运行记录"
                description="阶段二启用调度器后，周报生成、到期提醒与归档扫描的运行结果会显示在这里。"
                actions={
                  <Link to="/automation" className="btn btn--soft btn--sm">
                    查看自动化策略 <ArrowRightOutlined aria-hidden="true" />
                  </Link>
                }
              />
            </Panel>
          ) : null}

          <Panel title="群组信息" subtitle="接入与维护记录">
            <dl className="kv-grid kv-grid--single">
              <div className="kv">
                <dt className="kv__label">群组状态</dt>
                <dd className="kv__value">
                  <GroupStatusBadge status={group.status} size="sm" />
                </dd>
              </div>
              <div className="kv">
                <dt className="kv__label">接入时间</dt>
                <dd className="kv__value">{group.joinedAt ? formatFullDate(group.joinedAt) : '—'}</dd>
              </div>
              <div className="kv">
                <dt className="kv__label">最近更新</dt>
                <dd className="kv__value">
                  {formatFullDate(group.updatedAt)}
                  <span className="kv__aside"> · {formatRelative(group.updatedAt)}</span>
                </dd>
              </div>
              <div className="kv">
                <dt className="kv__label">最近同步</dt>
                <dd className="kv__value">{group.lastSyncedAt ? formatFullDate(group.lastSyncedAt) : '尚未同步'}</dd>
              </div>
              <div className="kv">
                <dt className="kv__label">接入来源</dt>
                <dd className="kv__value">{group.source === 'admin' ? '管理后台手工接入' : group.source || '—'}</dd>
              </div>
            </dl>
            <div className="group-info-note">
              <InfoCircleOutlined aria-hidden="true" />
              若要下线项目，请先将群组状态改为「已归档」；归档不会删除任务、历史存档与审计记录。
            </div>
          </Panel>
        </div>
      </div>

      {editOpen ? (
        <GroupFormModal
          open
          mode="edit"
          group={group}
          onClose={() => setEditOpen(false)}
          onUpdated={() => {
            reload();
          }}
        />
      ) : null}
      <PingModal
        open={pingOpen}
        group={group}
        onClose={() => setPingOpen(false)}
        onSent={() => reload()}
      />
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
      <ConfirmModal
        open={toggleOpen}
        title={nextStatus === 'paused' ? '暂停这个项目群？' : '启用这个项目群？'}
        description={
          nextStatus === 'paused' ? (
            <>
              暂停后，「<strong>{group.projectName || group.name}</strong>」将不会参与阶段二的周报、到期提醒与自动归档。
              已接入的任务与归档数据仍会保留，可随时重新启用。
            </>
          ) : (
            <>
              启用后，「<strong>{group.projectName || group.name}</strong>」将恢复为运行中，重新参与阶段二的周报、提醒与归档策略。
            </>
          )
        }
        confirmText={nextStatus === 'paused' ? '暂停群组' : '启用群组'}
        cancelText="取消"
        tone={nextStatus === 'paused' ? 'warning' : 'primary'}
        loading={toggleLoading}
        error={toggleError}
        icon={nextStatus === 'paused' ? <PauseOutlined /> : <PlayCircleOutlined />}
        onConfirm={() => void confirmToggle()}
        onCancel={() => {
          if (toggleLoading) return;
          setToggleOpen(false);
          setToggleError(null);
        }}
      />
    </div>
  );
}
