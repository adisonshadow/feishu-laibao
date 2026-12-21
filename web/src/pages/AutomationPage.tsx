import { Link, useNavigate } from 'react-router-dom';
import { App, Button, Dropdown, Table } from 'antd';
import type { TableColumnsType } from 'antd';
import {
  ArrowRightOutlined,
  AuditOutlined,
  BellOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SettingOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useState, type ReactNode } from 'react';
import type { ArchiveBatchItem, AuditLogItem, JobRunItem, ScheduleInfo } from '@shared/types';
import { JOB_TYPE_LABELS } from '@shared/constants';
import { describeError, getAuditLogs, getAutomation, runAutomationJob, type AutomationJobKind } from '@/api';
import { useApi } from '@/hooks/useApi';
import { PageHeader } from '@/components/PageHeader';
import { BriefCard } from '@/components/BriefCard';
import {
  Badge,
  CopyButton,
  EmptyState,
  ErrorState,
  JobStatusBadge,
  Notice,
  Panel,
  Sk,
  StageBadge,
  StatCard,
  StatSkeleton,
  TableSkeleton,
} from '@/components/ui';
import type { Tone } from '@/components/ui';
import { cn, truncateMiddle, truncateText } from '@/utils/misc';
import {
  formatBytes,
  formatCompactDateTime,
  formatDateTime,
  formatDuration,
  formatRecentRelative,
  formatRelative,
  shortHash,
} from '@/utils/time';

const SCHEDULE_ICON: Record<string, ReactNode> = {
  weekly_brief: <CalendarOutlined />,
  expiry_reminder: <BellOutlined />,
  archive_completed: <HistoryOutlined />,
  bitable_sync: <SyncOutlined />,
};

const SCHEDULE_TONE: Record<string, string> = {
  weekly_brief: 'indigo',
  expiry_reminder: 'amber',
  archive_completed: 'mint',
  bitable_sync: 'violet',
};

const SCHEDULE_FALLBACK: Record<string, { title: string; cadence: string; description: string }> = {
  weekly_brief: {
    title: '每周简报',
    cadence: '每周六 11:00',
    description: '汇总本周完成、进行中、逾期与风险，并生成下周计划，发送到每个启用的群。',
  },
  expiry_reminder: {
    title: '到期提醒',
    cadence: '每 30 分钟扫描',
    description: '对即将到期及已逾期任务，在群内 @ 责任人；同一阶段只提醒一次。',
  },
  archive_completed: {
    title: '30 天归档',
    cadence: '每日 03:00 扫描',
    description: '已完成任务在多维表格保留 30 天；到期后先备份本地并校验，再删除多维表格记录。',
  },
  bitable_sync: {
    title: '多维表格同步',
    cadence: '每 5 分钟',
    description: '把群成员在多维表格里的状态、负责人、日期等变更同步回 EADAF。',
  },
};

const BATCH_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  completed: { label: '已完成', tone: 'mint' },
  succeeded: { label: '已完成', tone: 'mint' },
  failed: { label: '失败', tone: 'coral' },
  running: { label: '处理中', tone: 'primary' },
  partial: { label: '部分成功', tone: 'amber' },
  pending: { label: '待处理', tone: 'slate' },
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

interface AutomationBundle {
  automation: Awaited<ReturnType<typeof getAutomation>>;
  audit: { items: AuditLogItem[]; pagination: unknown } | null;
}

function ScheduleCard({ schedule, index }: { schedule: ScheduleInfo; index: number }) {
  const fallback = SCHEDULE_FALLBACK[schedule.key];
  const title = schedule.title || fallback?.title || schedule.key;
  const cadence = schedule.cadence || fallback?.cadence || '—';
  const description = schedule.description || fallback?.description || '';
  const planned = schedule.stage !== 'active';

  return (
    <article className={cn('schedule-card', !schedule.enabled && 'schedule-card--off', planned && 'schedule-card--planned')}>
      <div className="schedule-card__top">
        <span className={cn('schedule-card__icon', `tone-bg-${SCHEDULE_TONE[schedule.key] ?? 'indigo'}`)} aria-hidden="true">
          {SCHEDULE_ICON[schedule.key] ?? <ThunderboltOutlined />}
        </span>
        <div className="schedule-card__title-wrap">
          <div className="schedule-card__title-row">
            <h3>{title}</h3>
            <span className="schedule-card__index">{String(index + 1).padStart(2, '0')}</span>
          </div>
          <div className="schedule-card__cadence">
            <ClockCircleOutlined aria-hidden="true" /> {cadence}
          </div>
        </div>
        <Badge tone={schedule.enabled ? 'mint' : 'neutral'} dot size="sm">
          {schedule.enabled ? '已启用' : '已停用'}
        </Badge>
      </div>

      <p className="schedule-card__desc">{description}</p>

      <div className="schedule-card__meta">
        <div className="schedule-card__next">
          <span className="schedule-card__meta-label">下次计划运行</span>
          {schedule.enabled && schedule.nextRunAt ? (
            <span className="schedule-card__next-time">
              {formatDateTime(schedule.nextRunAt)}
              <span className="schedule-card__rel"> · {formatRelative(schedule.nextRunAt)}</span>
            </span>
          ) : schedule.enabled ? (
            <span className="schedule-card__next-time muted-inline">等待调度器计算</span>
          ) : (
            <span className="schedule-card__next-time muted-inline">已停用，不安排下次运行</span>
          )}
        </div>
        <StageBadge stage={schedule.stage} size="sm" />
      </div>

      {planned ? (
        <div className="schedule-card__stage-note">
          <InfoCircleOutlined aria-hidden="true" />
          阶段二启用 · 当前仅展示策略{schedule.enabled && schedule.nextRunAt ? '；计划时间仅供参考' : ''}
        </div>
      ) : (
        <div className="schedule-card__stage-note schedule-card__stage-note--active">
          <CheckCircleOutlined aria-hidden="true" /> 调度器已启用，按计划自动执行
        </div>
      )}
    </article>
  );
}

function AutomationSkeleton() {
  return (
    <div className="page-enter" role="status" aria-label="正在加载自动化数据">
      <div className="stage-banner stage-banner--skeleton">
        <Sk w={44} h={44} r={13} />
        <div style={{ flex: 1 }}>
          <Sk w={220} h={14} />
          <Sk w="66%" h={11} style={{ marginTop: 10 }} />
        </div>
      </div>
      <StatSkeleton count={4} />
      <div className="card schedule-section">
        <div className="schedule-section__head">
          <Sk w={110} h={16} />
          <Sk w={150} h={11} />
        </div>
        <div className="schedule-grid">
          {Array.from({ length: 4 }, (_, index) => (
            <div className="schedule-card schedule-card--skeleton" key={index}>
              <div className="schedule-card__top">
                <Sk w={42} h={42} r={12} />
                <div style={{ flex: 1 }}>
                  <Sk w="44%" h={15} />
                  <Sk w="36%" h={10} style={{ marginTop: 9 }} />
                </div>
                <Sk w={64} h={22} r={11} />
              </div>
              <Sk w="94%" h={11} style={{ marginTop: 18 }} />
              <Sk w="70%" h={11} style={{ marginTop: 8 }} />
              <Sk w="100%" h={44} r={10} style={{ marginTop: 22 }} />
            </div>
          ))}
        </div>
      </div>
      <div className="card table-card">
        <div style={{ padding: '22px 24px 4px' }}>
          <Sk w={110} h={16} />
        </div>
        <TableSkeleton rows={5} />
      </div>
      <div className="auto-bottom-grid">
        <div className="card" style={{ padding: 24 }}>
          <Sk w={100} h={16} />
          <Sk w="100%" h={72} r={12} style={{ marginTop: 16 }} />
          <Sk w="100%" h={72} r={12} style={{ marginTop: 12 }} />
        </div>
        <div className="card" style={{ padding: 24 }}>
          <Sk w={100} h={16} />
          {Array.from({ length: 4 }, (_, index) => (
            <Sk key={index} w="100%" h={42} r={10} style={{ marginTop: 12 }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function AutomationPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [runningJob, setRunningJob] = useState<AutomationJobKind | null>(null);
  const { data, error, loading, reload } = useApi<AutomationBundle>(async () => {
    const [automation, audit] = await Promise.all([
      getAutomation(),
      getAuditLogs({ page: 1, pageSize: 8 }).catch(() => null),
    ]);
    return { automation, audit };
  }, []);

  const handleManualRun = async (kind: AutomationJobKind) => {
    setRunningJob(kind);
    try {
      const result = await runAutomationJob(kind);
      const summary = result.summary || {};
      if (kind === 'reminders') message.success(`到期提醒扫描完成：发送 ${summary.sent ?? 0} 条提醒`);
      else if (kind === 'weekly_brief') message.success(`每周简报执行完成：发送 ${summary.sent ?? 0} 份周报`);
      else message.success(`归档扫描完成：归档 ${summary.archivedTasks ?? 0} 条任务`);
      await reload();
    } catch (caught) {
      message.error(describeError(caught));
    } finally {
      setRunningJob(null);
    }
  };

  const header = (
    <PageHeader
      eyebrow="AUTOMATION · 运行策略与记录"
      title="自动化与运行记录"
      description="每周简报、到期提醒、30 天归档由调度器按计划自动执行；运行结果、归档批次与周报记录实时回看。多维表格同步当前为来报 → 表格单向写入（回写同步为后续能力）。"
      meta={
        data ? (
          <>
            <span className="head-meta">
              <ThunderboltOutlined aria-hidden="true" /> {data.automation.schedules.length} 项运行策略
            </span>
            <span className="head-meta head-meta--muted">已发送周报 {data.automation.stats.weeklyBriefsSent}</span>
            <span className="head-meta head-meta--muted">已归档任务 {data.automation.stats.archivedTasks}</span>
            <span className="head-meta head-meta--muted">运行记录 {data.automation.runsTotal} 条</span>
          </>
        ) : undefined
      }
      actions={
        <>
          <Dropdown
            disabled={runningJob !== null}
            menu={{
              items: [
                { key: 'reminders', label: '立即执行到期提醒扫描' },
                { key: 'weekly_brief', label: '立即生成并发送本周周报' },
                { key: 'archive', label: '立即执行 30 天归档扫描' },
              ],
              onClick: ({ key }) => void handleManualRun(key as AutomationJobKind),
            }}
          >
            <Button icon={<PlayCircleOutlined />} loading={runningJob !== null}>
              {runningJob ? '执行中…' : '手动运行'}
            </Button>
          </Dropdown>
          <Button icon={<ReloadOutlined spin={loading && Boolean(data)} />} onClick={reload} disabled={loading}>
            {loading && data ? '刷新中…' : '刷新'}
          </Button>
          <Button type="primary" icon={<SettingOutlined />} onClick={() => navigate('/config?section=rules')}>
            调整运行规则
          </Button>
        </>
      }
    />
  );

  if (!data && loading) {
    return (
      <div className="page-enter">
        {header}
        <AutomationSkeleton />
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
            title="自动化数据加载失败"
            description={`${describeError(error)} 请确认 BFF 服务与 EADAF 连接正常后重试。`}
            onRetry={reload}
          />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { automation, audit } = data;
  const { schedules, runs, runsTotal, batches, briefs, stats } = automation;
  const anyActive = schedules.some((schedule) => schedule.stage === 'active');
  const enabledCount = schedules.filter((schedule) => schedule.enabled).length;

  const runColumns: TableColumnsType<JobRunItem> = [
    {
      title: '状态',
      key: 'status',
      width: 110,
      render: (_, run) => <JobStatusBadge status={run.status} size="sm" />,
    },
    {
      title: '任务类型',
      key: 'type',
      width: 138,
      render: (_, run) => (
        <span className="run-type">
          <ThunderboltOutlined aria-hidden="true" />
          {JOB_TYPE_LABELS[run.jobType] ?? run.jobType ?? '—'}
        </span>
      ),
    },
    {
      title: '项目群',
      key: 'group',
      width: 166,
      ellipsis: true,
      render: (_, run) =>
        run.groupName ? (
          <span title={run.groupName}>{run.groupName}</span>
        ) : run.chatId ? (
          <span className="mono" title={run.chatId}>
            {truncateMiddle(run.chatId, 20)}
          </span>
        ) : (
          <span className="muted-inline">全局任务</span>
        ),
    },
    {
      title: '耗时',
      key: 'duration',
      width: 96,
      render: (_, run) => <span className="tabular">{formatDuration(run.durationMs)}</span>,
    },
    {
      title: '摘要 / 错误',
      key: 'summary',
      render: (_, run) =>
        run.errorMessage ? (
          <span className="tone-coral run-summary" title={run.errorMessage}>
            {run.errorMessage}
          </span>
        ) : (
          <span className="run-summary" title={run.summary || ''}>
            {run.summary || '—'}
          </span>
        ),
    },
    {
      title: '时间',
      key: 'time',
      width: 154,
      render: (_, run) => (
        <div className="tt-date">
          <span className="tt-date__main">{formatCompactDateTime(run.startedAt || run.createdAt)}</span>
          <span className="tt-sub">{formatRecentRelative(run.startedAt || run.createdAt)}</span>
        </div>
      ),
    },
  ];

  const batchColumns: TableColumnsType<ArchiveBatchItem> = [
    {
      title: '归档批次',
      key: 'batch',
      width: 224,
      render: (_, batch) => {
        const meta = BATCH_STATUS_META[batch.status] ?? { label: batch.status || '未知状态', tone: 'neutral' as Tone };
        return (
          <div className="batch-cell">
            <div className="batch-cell__top">
              <span className="mono batch-cell__key" title={batch.batchKey}>
                {truncateMiddle(batch.batchKey, 30)}
              </span>
              <CopyButton text={batch.batchKey} label="复制归档批次" successText="已复制归档批次" />
            </div>
            <div className="batch-cell__badges">
              <Badge tone={meta.tone} size="sm">
                {meta.label}
              </Badge>
              <Badge tone={batch.fileExists ? 'mint' : 'coral'} dot size="sm">
                {batch.fileExists ? '文件存在' : '文件缺失'}
              </Badge>
              {batch.deleteFailedCount > 0 ? (
                <Badge tone="coral" size="sm">
                  删除失败 {batch.deleteFailedCount}
                </Badge>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      title: '项目群 / 范围',
      key: 'group',
      width: 156,
      ellipsis: true,
      render: (_, batch) => (
        <div className="tt-project">
          <span className="tt-project__name" title={batch.groupName || '全部群组'}>
            {batch.groupName || '全部群组'}
          </span>
          <div className="tt-sub">{batch.scope === 'all' ? '全量范围' : batch.scope || '—'}</div>
        </div>
      ),
    },
    {
      title: '归档文件 / SHA-256',
      key: 'file',
      width: 182,
      render: (_, batch) => (
        <div className="batch-file">
          <div className="batch-file__name mono" title={batch.fileName}>
            {batch.fileName ? truncateMiddle(batch.fileName, 28) : '—'}
          </div>
          <div className="batch-file__hash">
            <code className="mono" title={batch.fileSha256}>
              {shortHash(batch.fileSha256, 14)}
            </code>
            {batch.fileSha256 ? (
              <CopyButton text={batch.fileSha256} label="复制 SHA-256" successText="已复制 SHA-256" />
            ) : null}
            <span className="batch-file__size">{formatBytes(batch.fileSize)}</span>
          </div>
        </div>
      ),
    },
    {
      title: '任务 / 删除',
      key: 'counts',
      width: 138,
      render: (_, batch) => (
        <div className="batch-counts">
          <span>
            {batch.taskCount} 条任务 · 已删 {batch.deletedBitableCount} 条
          </span>
          <span className={batch.deleteFailedCount > 0 ? 'tone-coral' : 'muted-inline'}>
            {batch.deleteFailedCount > 0 ? `删除失败 ${batch.deleteFailedCount} 条` : '无删除失败'}
          </span>
        </div>
      ),
    },
    {
      title: '时间',
      key: 'time',
      width: 144,
      render: (_, batch) => (
        <div className="tt-date">
          <span className="tt-date__main">{formatCompactDateTime(batch.startedAt || batch.createdAt)}</span>
          <span className="tt-sub">{batch.finishedAt ? `完成于 ${formatCompactDateTime(batch.finishedAt)}` : '未记录完成时间'}</span>
        </div>
      ),
    },
    {
      title: '错误信息',
      key: 'error',
      width: 104,
      render: (_, batch) =>
        batch.errorMessage ? (
          <span className="tone-coral batch-error" title={batch.errorMessage}>
            {truncateText(batch.errorMessage, 34)}
          </span>
        ) : (
          <span className="muted-inline">—</span>
        ),
    },
  ];

  const auditItems = audit?.items ?? [];

  return (
    <div className="page-enter">
      {header}

      {error ? (
        <Notice
          tone="warn"
          title="刷新失败，当前展示上一次加载的自动化数据"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={reload}>
              重试
            </Button>
          }
        >
          {describeError(error)}
        </Notice>
      ) : null}

      {anyActive ? (
        <Notice tone="success" title="调度器已启用">
          到期提醒、每周简报与 30 天归档已进入运行阶段；运行结果、归档批次与周报记录会持续更新在下方列表。需要立即验证时可用右上角「手动运行」。
        </Notice>
      ) : (
        <div className="stage-banner" role="note">
          <span className="stage-banner__icon" aria-hidden="true">
            <ClockCircleOutlined />
          </span>
          <div className="stage-banner__main">
            <div className="stage-banner__title">
              定时调度尚未启用：策略已配置，当前仅展示策略与记录
              <Badge tone="amber" icon={<ClockCircleOutlined />} size="sm">
                阶段二启用
              </Badge>
            </div>
            <p>
              下方的计划时间用于预览与联调；阶段二启用后，周报、到期提醒、归档与多维表格同步才会按计划自动执行。当前已启用的策略共 {enabledCount} / {schedules.length} 项，可在配置中心调整规则。
            </p>
          </div>
          <Link to="/config?section=rules" className="stage-banner__link">
            查看运行规则 <ArrowRightOutlined aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="stat-grid stat-grid--4">
        <StatCard
          label="周报已发"
          value={stats.weeklyBriefsSent}
          icon={<CalendarOutlined />}
          tone="primary"
          hint="状态为已发送的周报数量"
          ariaLabel={`周报已发 ${stats.weeklyBriefsSent} 份`}
        />
        <StatCard
          label="到期提醒"
          value={stats.remindersSent}
          icon={<BellOutlined />}
          tone="amber"
          hint="成功的到期提醒运行次数"
          ariaLabel={`到期提醒 ${stats.remindersSent} 次`}
        />
        <StatCard
          label="已归档任务"
          value={stats.archivedTasks}
          icon={<HistoryOutlined />}
          tone="mint"
          hint="完成本地归档并删除原记录的任务"
          ariaLabel={`已归档任务 ${stats.archivedTasks} 个`}
        />
        <StatCard
          label="运行记录"
          value={runsTotal}
          icon={<ThunderboltOutlined />}
          tone="violet"
          hint={`最近展示 ${runs.length} 条 · 含所有任务类型`}
          ariaLabel={`运行记录 ${runsTotal} 条`}
        />
      </div>

      <section className="card schedule-section" aria-labelledby="automation-schedules-title">
        <div className="schedule-section__head">
          <div>
            <h2 className="panel__title" id="automation-schedules-title">
              运行策略
            </h2>
            <p className="panel__subtitle">
              固定节奏由服务端调度器统一驱动 · 时区 Asia/Shanghai · 切换开关请前往配置中心
            </p>
          </div>
          <Link to="/config?section=rules" className="panel-link">
            调整运行规则 <ArrowRightOutlined aria-hidden="true" />
          </Link>
        </div>
        <div className="schedule-grid">
          {schedules.map((schedule, index) => (
            <ScheduleCard schedule={schedule} index={index} key={schedule.key} />
          ))}
        </div>
      </section>

      <Panel
        title="运行记录"
        subtitle={`共 ${runsTotal} 条历史运行${runsTotal > runs.length ? `，展示最近 ${runs.length} 条` : ''} · 状态、耗时与摘要`}
        extra={<span className="panel-count">{runs.length} 条</span>}
        flush
        className="table-panel"
      >
        {runs.length > 0 ? (
          <div className="table-card table-card--flush" aria-busy={loading}>
            <Table<JobRunItem>
              className="fspm-table runs-table"
              rowKey="id"
              columns={runColumns}
              dataSource={runs}
              pagination={false}
              tableLayout="fixed"
              scroll={{ x: 940 }}
              locale={{ emptyText: null }}
            />
          </div>
        ) : (
          <EmptyState
            variant="automation"
            compact
            title="暂无运行记录"
            description="阶段二启用调度器后，周报生成、到期提醒、归档与多维表格同步的运行状态、耗时与错误信息会记录在这里。"
            actions={
              <Link to="/config?section=rules" className="btn btn--soft btn--sm">
                查看运行规则 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          />
        )}
      </Panel>

      <Panel
        title="归档批次"
        subtitle={`共 ${batches.length} 个批次 · 归档文件是否存在、SHA-256 短显、任务数与删除结果`}
        extra={
          <Link to="/archives?status=archived" className="panel-link">
            查看已归档任务 <ArrowRightOutlined aria-hidden="true" />
          </Link>
        }
        flush
        className="table-panel"
      >
        {batches.length > 0 ? (
          <div className="table-card table-card--flush">
            <Table<ArchiveBatchItem>
              className="fspm-table batches-table"
              rowKey="id"
              columns={batchColumns}
              dataSource={batches}
              pagination={false}
              tableLayout="fixed"
              scroll={{ x: 940 }}
              locale={{ emptyText: null }}
              rowClassName={(batch) => cn(batch.deleteFailedCount > 0 && 'batches-table__row--warn')}
            />
          </div>
        ) : (
          <EmptyState
            variant="archives"
            compact
            title="尚无归档批次"
            description="当已完成任务满保留期并执行归档后，批次会记录在这里：文件名、SHA-256、文件是否存在、任务数与删除结果。归档失败也会保留错误信息。"
            actions={
              <Link to="/archives" className="btn btn--soft btn--sm">
                查看历史存档 <ArrowRightOutlined aria-hidden="true" />
              </Link>
            }
          />
        )}
      </Panel>

      <div className="auto-bottom-grid">
        <Panel
          title="周报记录"
          subtitle={`最近 ${briefs.length} 份周报 · 点击展开查看正文、发送状态与 messageId`}
          extra={<span className="panel-count">{briefs.length} 份</span>}
        >
          {briefs.length > 0 ? (
            <div className="brief-list">
              {briefs.map((brief) => (
                <BriefCard brief={brief} key={brief.id} />
              ))}
            </div>
          ) : (
            <EmptyState
              variant="briefs"
              compact
              title="尚未生成周报记录"
              description="阶段二启用后，每周六 11:00 会汇总本周完成、进行中、风险与下周计划，生成周报并发送到每个已启用的群。"
              actions={
                <Link to="/config?section=rules" className="btn btn--soft btn--sm">
                  查看周报设置 <ArrowRightOutlined aria-hidden="true" />
                </Link>
              }
            />
          )}
        </Panel>

        <Panel
          title="最近操作"
          subtitle="来自审计日志：配置修改、群组变更、连通性测试与归档操作"
          extra={<span className="panel-count">{audit ? `${auditItems.length} 条` : '—'}</span>}
        >
          {audit === null ? (
            <EmptyState
              variant="activity"
              compact
              title="审计日志暂时不可用"
              description="自动化数据已加载，但最近操作记录获取失败。可点击页面右上角「刷新」重试。"
            />
          ) : auditItems.length > 0 ? (
            <ul className="audit-list">
              {auditItems.map((item) => (
                <li className="audit-item" key={item.id}>
                  <span className={cn('audit-item__icon', `tone-bg-${item.action.startsWith('config.') ? 'violet' : item.action.startsWith('group.') ? 'indigo' : item.action.startsWith('archive.') ? 'mint' : 'slate'}`)} aria-hidden="true">
                    <AuditOutlined />
                  </span>
                  <div className="audit-item__body">
                    <div className="audit-item__head">
                      <span className="audit-item__title">{item.summary || item.targetLabel || '管理操作'}</span>
                      <time className="audit-item__time" dateTime={item.createdAt} title={formatDateTime(item.createdAt)}>
                        {formatRelative(item.createdAt)}
                      </time>
                    </div>
                    <div className="audit-item__meta">
                      <span>{AUDIT_ACTION_LABELS[item.action] ?? item.action}</span>
                      <span className="dot-sep" aria-hidden="true" />
                      <span>操作人 {item.actorName || '管理员'}</span>
                      {item.targetLabel ? (
                        <>
                          <span className="dot-sep" aria-hidden="true" />
                          <span>{item.targetLabel}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              variant="activity"
              compact
              title="暂无管理操作记录"
              description="配置修改、群组变更、连通性测试与归档导出/下载等操作会记录在这里。"
            />
          )}
        </Panel>
      </div>
    </div>
  );
}
