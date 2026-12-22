import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { App, Button, Input, Pagination, Select, Table } from 'antd';
import type { TableColumnsType } from 'antd';
import {
  ArrowRightOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import type { ArchiveStatus, ArchiveSummary, TaskItem } from '@shared/types';
import {
  ARCHIVE_STATUS_LABELS,
  TASK_STATUS_LABELS,
} from '@shared/constants';
import { describeError, exportArchivesCsv, getConfig, listArchives, listGroups } from '@/api';
import { useApi } from '@/hooks/useApi';
import { PageHeader } from '@/components/PageHeader';
import { ArchiveDrawer } from '@/components/ArchiveDrawer';
import {
  ArchiveStatusBadge,
  Avatar,
  Badge,
  CopyButton,
  EmptyState,
  ErrorState,
  Notice,
  PageTabs,
  StatCard,
  StatSkeleton,
  TableSkeleton,
} from '@/components/ui';
import { clamp, cn, errorMessage, truncateMiddle } from '@/utils/misc';
import {
  formatCompactDateTime,
  formatDateTime,
  formatNumber,
  formatRecentRelative,
  toMillis,
} from '@/utils/time';

const STATUS_VALUES: Array<'all' | 'retained' | 'archived' | 'failed'> = ['all', 'retained', 'archived', 'failed'];
const SORT_VALUES = ['completed_desc', 'completed_asc', 'title_asc'] as const;
const PAGE_SIZES = [10, 20, 50];

const SORT_OPTIONS = [
  { value: 'completed_desc', label: '完成时间：最新优先' },
  { value: 'completed_asc', label: '完成时间：最早优先' },
  { value: 'title_asc', label: '任务标题：A → Z' },
];

const EMPTY_SUMMARY: ArchiveSummary = { all: 0, retained: 0, archived: 0, failed: 0, dueForArchive: 0 };

const STATUS_LABELS: Record<'all' | 'retained' | 'archived' | 'failed', string> = {
  all: '全部完成',
  retained: '保留期中',
  archived: '已归档',
  failed: '归档失败',
};

function validStatus(raw: string | null): 'all' | 'retained' | 'archived' | 'failed' {
  return raw && (STATUS_VALUES as string[]).includes(raw) ? (raw as 'all' | 'retained' | 'archived' | 'failed') : 'all';
}

function validSort(raw: string | null): (typeof SORT_VALUES)[number] {
  return raw && (SORT_VALUES as readonly string[]).includes(raw) ? (raw as (typeof SORT_VALUES)[number]) : 'completed_desc';
}

function parsePositiveInt(raw: string | null, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 ? value : fallback;
}

function validPageSize(raw: string | null): number {
  const value = Number(raw);
  return PAGE_SIZES.includes(value) ? value : 10;
}

function statusToTabKey(status: ArchiveStatus): 'retained' | 'archived' | 'failed' | 'all' {
  if (status === 'retained' || status === 'archived' || status === 'archive_failed') {
    return status === 'archive_failed' ? 'failed' : status;
  }
  return 'all';
}

function retentionPercent(task: TaskItem): number {
  const start = toMillis(task.completedAt);
  const end = toMillis(task.retentionUntil);
  if (start === null || end === null || end <= start) return 0;
  return clamp(((Date.now() - start) / (end - start)) * 100, 0, 100);
}

function ArchiveStateCell({ task }: { task: TaskItem }) {
  const archived = task.archiveStatus === 'archived';
  const failed = task.archiveStatus === 'archive_failed';
  const retained = task.archiveStatus === 'retained';
  const due = retained && (typeof task.daysRemaining === 'number' ? task.daysRemaining <= 0 : false);
  const percent = retained ? retentionPercent(task) : 0;

  return (
    <div className="archive-state">
      <div className="archive-state__top">
        <ArchiveStatusBadge status={task.archiveStatus} size="sm" />
        {retained ? (
          <span className={cn('archive-state__hint', due ? 'tone-amber' : 'tone-sky')}>
            {due ? '已到期 · 待删除表格记录' : `剩余 ${task.daysRemaining ?? '—'} 天`}
          </span>
        ) : archived ? (
          <span className="archive-state__hint tone-mint">
            已从多维表格删除 {formatCompactDateTime(task.archivedAt)}
          </span>
        ) : failed ? (
          <span className="archive-state__hint tone-coral">删除失败 · 待重试</span>
        ) : (
          <span className="archive-state__hint">尚未进入归档</span>
        )}
      </div>
      {retained ? (
        <div
          className={cn('retention-bar', due && 'retention-bar--due')}
          role="progressbar"
          aria-label={`保留期进度：剩余 ${task.daysRemaining ?? 0} 天`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      {failed ? <span className="archive-state__error">请打开详情查看删除失败原因</span> : null}
    </div>
  );
}

function ArchivesSkeleton() {
  return (
    <div className="page-enter" role="status" aria-label="正在加载历史存档">
      <div className="archive-policy archive-policy--skeleton">
        <div style={{ flex: 1 }}>
          <div className="sk" style={{ width: 180, height: 12, borderRadius: 7 }} />
          <div className="sk" style={{ width: '56%', height: 26, borderRadius: 8, marginTop: 18 }} />
          <div className="sk" style={{ width: '82%', height: 12, borderRadius: 7, marginTop: 14 }} />
          <div className="sk" style={{ width: '66%', height: 12, borderRadius: 7, marginTop: 8 }} />
        </div>
        <div className="archive-policy__sk-steps">
          <div className="sk" style={{ height: 76, borderRadius: 14 }} />
          <div className="sk" style={{ height: 76, borderRadius: 14 }} />
          <div className="sk" style={{ height: 76, borderRadius: 14 }} />
        </div>
      </div>
      <StatSkeleton count={4} />
      <div className="toolbar-card card">
        <div className="toolbar-card__tabs">
          {Array.from({ length: 4 }, (_, index) => (
            <span className="sk" key={index} style={{ width: 96, height: 32, borderRadius: 10 }} />
          ))}
        </div>
        <div className="toolbar-card__filters">
          <span className="sk" style={{ width: 250, height: 40, borderRadius: 10 }} />
          <span className="sk" style={{ width: 170, height: 40, borderRadius: 10 }} />
          <span className="sk" style={{ width: 268, height: 40, borderRadius: 10 }} />
          <span className="sk" style={{ width: 180, height: 40, borderRadius: 10 }} />
        </div>
      </div>
      <div className="card table-card">
        <TableSkeleton rows={7} />
      </div>
    </div>
  );
}

export function ArchivesPage() {
  const { message } = App.useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const status = validStatus(searchParams.get('status'));
  const groupId = searchParams.get('groupId') ?? '';
  const search = searchParams.get('search') ?? '';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const sort = validSort(searchParams.get('sort'));
  const page = parsePositiveInt(searchParams.get('page'), 1);
  const pageSize = validPageSize(searchParams.get('pageSize'));

  const rangeInvalid = Boolean(from && to && from > to);

  const archivesState = useApi(
    () =>
      listArchives({
        status,
        groupId: groupId || undefined,
        search: search || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        pageSize,
        sort,
      }),
    [status, groupId, search, from, to, sort, page, pageSize],
    { enabled: !rangeInvalid },
  );
  const groupsState = useApi(listGroups, []);
  const configState = useApi(getConfig, []);
  const { data, error, loading, reload } = archivesState;

  const [searchInput, setSearchInput] = useState(search);
  const [activeArchive, setActiveArchive] = useState<TaskItem | null>(null);
  const [lastSummary, setLastSummary] = useState<ArchiveSummary | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (data?.summary) setLastSummary(data.summary);
  }, [data]);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const updateParams = useCallback(
    (patch: Record<string, string | null | undefined>, options?: { replace?: boolean }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === undefined || value === '') next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: options?.replace ?? false },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (searchInput === search) return;
    const timer = window.setTimeout(() => {
      updateParams({ search: searchInput.trim() || null, page: null }, { replace: true });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, updateParams]);

  const summary = data?.summary ?? lastSummary ?? EMPTY_SUMMARY;
  const pagination = data?.pagination;
  const items = data?.items ?? [];
  const groups = groupsState.data?.items ?? [];
  const retentionDays = configState.data?.config.rules.archiveRetentionDays ?? 30;
  const archiveScheduleLabel =
    configState.data?.runtime.schedules.find((schedule) => schedule.key === 'archive_completed')?.cadence ?? '每日 03:00 扫描';
  const archiveEnabled = configState.data?.config.rules.archiveEnabled ?? true;

  const baseFilter = Boolean(groupId || search || from || to);
  const filterActive = status !== 'all' || baseFilter;
  const hasBaseFilter = baseFilter;

  const tabItems = useMemo(
    () => [
      { key: 'all', label: '全部完成', count: summary.all },
      { key: 'retained', label: '保留期中', count: summary.retained },
      { key: 'archived', label: '已归档', count: summary.archived },
      { key: 'failed', label: '归档失败', count: summary.failed, tone: summary.failed > 0 ? ('coral' as const) : undefined },
    ],
    [summary],
  );

  const openArchive = (task: TaskItem) => setActiveArchive(task);

  const clearBaseFilters = () => {
    setSearchInput('');
    updateParams({ groupId: null, search: null, from: null, to: null, page: null });
  };

  const clearAllFilters = () => {
    setSearchInput('');
    updateParams({ status: null, groupId: null, search: null, from: null, to: null, page: null });
  };

  const handleExport = async () => {
    if (exporting) return;
    if (rangeInvalid) {
      setExportError('起始日期不能晚于结束日期，请调整完成日期范围后再导出。');
      message.error('导出失败：起始日期不能晚于结束日期');
      return;
    }
    setExporting(true);
    setExportError(null);
    try {
      const result = await exportArchivesCsv({
        status,
        groupId: groupId || undefined,
        search: search || undefined,
        from: from || undefined,
        to: to || undefined,
        sort,
      });
      message.success(`已开始导出 ${result.fileName}`);
    } catch (err) {
      const text = errorMessage(err, '导出失败，请稍后重试');
      setExportError(text);
      message.error(`导出失败：${text}`);
    } finally {
      setExporting(false);
    }
  };

  const exportDisabled = exporting || rangeInvalid || !data || summary.all === 0;

  const columns: TableColumnsType<TaskItem> = [
    {
      title: '任务',
      key: 'task',
      render: (_, task) => (
        <div className="tt-task">
          <div className="tt-task__top">
            <span className="task-row__no">{task.taskNo}</span>
            <button
              type="button"
              className="tt-task__link"
              onClick={(event) => {
                event.stopPropagation();
                openArchive(task);
              }}
            >
              {task.title}
            </button>
          </div>
          <div className="tt-task__sub">
            {task.tags && task.tags.length > 0 ? (
              task.tags.slice(0, 3).map((tag) => (
                <span className="tag tag--xs" key={tag}>
                  #{tag}
                </span>
              ))
            ) : (
              <span className="tt-task__tags-empty">无标签</span>
            )}
          </div>
        </div>
      ),
    },
    {
      title: '项目 / 群',
      key: 'project',
      width: 164,
      ellipsis: true,
      render: (_, task) => (
        <div className="tt-project">
          <Link
            to={`/groups/${task.groupId}`}
            className="tt-project__name"
            onClick={(event) => event.stopPropagation()}
            title={task.projectName || '未命名项目'}
          >
            {task.projectName || '未命名项目'}
          </Link>
          <div className="tt-sub" title={task.groupName || ''}>
            {task.groupName || '未命名群组'}
          </div>
        </div>
      ),
    },
    {
      title: '负责人',
      key: 'owner',
      width: 96,
      render: (_, task) =>
        task.ownerName || task.ownerOpenId ? (
          <span className="person tt-owner" title={task.ownerOpenId || task.ownerName}>
            <Avatar name={task.ownerName} toneSeed={task.ownerOpenId || task.ownerName} size={26} />
            <span className="tt-owner__name">{task.ownerName || '未命名'}</span>
          </span>
        ) : (
          <span className="muted-inline">未分配</span>
        ),
    },
    {
      title: '完成时间',
      key: 'completedAt',
      width: 142,
      render: (_, task) => (
        <div className="tt-date">
          <span className="tt-date__main">
            <CalendarOutlined aria-hidden="true" />
            {task.completedAt ? formatDateTime(task.completedAt) : '—'}
          </span>
          <span className="tt-sub">{task.completedAt ? formatRecentRelative(task.completedAt) : ''}</span>
        </div>
      ),
    },
    {
      title: '保留 / 归档状态',
      key: 'archive',
      width: 168,
      render: (_, task) => <ArchiveStateCell task={task} />,
    },
    {
      title: '归档批次',
      key: 'batch',
      width: 130,
      render: (_, task) =>
        task.archiveBatchId ? (
          <span className="mono-inline archive-batch-cell">
            <span className="mono archive-batch-cell__text" title={task.archiveBatchId}>
              {truncateMiddle(task.archiveBatchId, 24)}
            </span>
            <CopyButton text={task.archiveBatchId} label="复制归档批次" successText="已复制归档批次" />
          </span>
        ) : (
          <span className="muted-inline">—</span>
        ),
    },
    {
      title: '操作',
      key: 'action',
      width: 82,
      render: (_, task) => (
        <button
          type="button"
          className="table-action"
          onClick={(event) => {
            event.stopPropagation();
            openArchive(task);
          }}
          aria-label={`查看 ${task.taskNo} 归档详情`}
        >
          查看 <ArrowRightOutlined aria-hidden="true" />
        </button>
      ),
    },
  ];

  const header = (
    <PageHeader
      eyebrow="ARCHIVES · 30-DAY RETENTION"
      title="历史任务存档"
      description="来报（EADAF）长期保存全部任务；已完成任务只在多维表格中保留 30 天，到期后由调度器直接删除多维表格里的任务记录。这里可按状态、项目群、完成日期检索并导出 CSV。"
      meta={
        data ? (
          <>
            <span className="head-meta">
              <HistoryOutlined aria-hidden="true" /> 共 {summary.all} 条完成记录
            </span>
            <span className="head-meta head-meta--muted">保留期中 {summary.retained}</span>
            <span className="head-meta head-meta--muted">已从表格删除 {summary.archived}</span>
            {summary.failed > 0 ? <span className="head-meta tone-coral">归档失败 {summary.failed}</span> : null}
          </>
        ) : undefined
      }
      actions={
        <>
          <Button icon={<ReloadOutlined spin={loading && Boolean(data)} />} onClick={reload} disabled={loading || rangeInvalid}>
            {loading && data ? '刷新中…' : '刷新'}
          </Button>
          <Button
            type="primary"
            icon={<DownloadOutlined />}
            loading={exporting}
            onClick={() => void handleExport()}
            disabled={exportDisabled}
            title={
              rangeInvalid
                ? '完成日期范围不合法，暂不能导出'
                : summary.all === 0
                  ? '当前筛选下没有可导出的已完成记录'
                  : '按当前筛选条件导出 CSV（最多 5000 条）'
            }
          >
            {exporting ? '正在导出…' : '导出 CSV'}
          </Button>
        </>
      }
    />
  );

  if (!data && loading) {
    return (
      <div className="page-enter">
        {header}
        <ArchivesSkeleton />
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
            title="历史存档加载失败"
            description={`${describeError(error)} 请确认 BFF 服务与 EADAF 连接正常后重试。`}
            onRetry={reload}
          />
        </div>
      </div>
    );
  }

  const emptyView = (() => {
    if (summary.all === 0) {
      if (hasBaseFilter) {
        return (
          <EmptyState
            variant="search"
            title="没有符合条件的完成记录"
            description="当前搜索、项目群或完成日期范围内没有已完成任务。试试放宽日期范围、更换关键词，或清除全部筛选。"
            actions={
              <>
                <Button type="primary" icon={<CloseOutlined />} onClick={clearAllFilters}>
                  清除全部筛选
                </Button>
                {status !== 'all' ? (
                  <Button onClick={() => updateParams({ status: null, page: null })}>查看全部归档状态</Button>
                ) : null}
              </>
            }
          />
        );
      }
      return (
        <EmptyState
          variant="archives"
          title="还没有完成的任务存档"
          description={`来报（EADAF）长期保存全部任务；任务完成后，多维表格中再保留 ${retentionDays} 天，到期后调度器会直接删除多维表格里的任务记录。完成后可在这里检索、查看归档批次与导出 CSV。`}
          actions={
            <>
              <Link to="/tasks" className="btn btn--primary btn--sm">
                查看项目任务
              </Link>
              <Link to="/groups" className="btn btn--ghost btn--sm">
                查看项目群组
              </Link>
            </>
          }
        >
          <div className="empty-lifecycle" aria-label="归档生命周期">
            <span className="empty-lifecycle__step">
              <CheckCircleOutlined aria-hidden="true" /> 任务完成
            </span>
            <span className="empty-lifecycle__arrow" aria-hidden="true">
              →
            </span>
            <span className="empty-lifecycle__step">
              <ClockCircleOutlined aria-hidden="true" /> 多维表格保留 {retentionDays} 天
            </span>
            <span className="empty-lifecycle__arrow" aria-hidden="true">
              →
            </span>
            <span className="empty-lifecycle__step">
              <HistoryOutlined aria-hidden="true" /> 到期直接删表格记录 · EADAF 长期保留
            </span>
          </div>
        </EmptyState>
      );
    }
    const statusKey = status as 'all' | 'retained' | 'archived' | 'failed';
    return (
      <EmptyState
        variant="search"
        title={`「${STATUS_LABELS[statusKey]}」下暂无记录`}
        description={
          statusKey === 'failed'
            ? '当前筛选范围内没有多维表格删除失败的记录，说明归档流程运行正常。可以查看全部完成记录或保留期中的任务。'
            : `当前筛选范围内「${STATUS_LABELS[statusKey]}」的任务为空。切换其他状态，或清除筛选查看全部完成记录。`
        }
        actions={
          <>
            <Button type="primary" onClick={() => updateParams({ status: null, page: null })}>
              查看全部完成记录
            </Button>
            {hasBaseFilter ? (
              <Button icon={<CloseOutlined />} onClick={clearBaseFilters}>
                清除搜索、群组与日期筛选
              </Button>
            ) : null}
          </>
        }
      />
    );
  })();

  return (
    <div className="page-enter">
      {header}

      {error ? (
        <Notice
          tone="warn"
          title="刷新失败，当前展示上一次加载的存档数据"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={reload}>
              重试
            </Button>
          }
        >
          {describeError(error)}
        </Notice>
      ) : null}

      <section className="archive-policy" aria-labelledby="archive-policy-title">
        <div className="archive-policy__grid" aria-hidden="true" />
        <div className="archive-policy__glow" aria-hidden="true" />
        <div className="archive-policy__head">
          <div className="archive-policy__heading">
            <div className="eyebrow eyebrow--light">
              <span className="eyebrow__mark" aria-hidden="true" />
              ARCHIVE PLAYBOOK · 30 天归档策略
            </div>
            <h2 id="archive-policy-title">
              完成 → 多维表格保留 <span className="archive-policy__accent">{retentionDays}</span> 天 → 到期直接删除
            </h2>
            <p>
              来报（EADAF）长期保存所有任务；已完成任务只会在多维表格中保留 {retentionDays} 天（需求基线 30 天，可在配置中心调整）。到期后调度器直接从多维表格删除该任务记录，不做本地备份文件、不做 SHA-256 校验；EADAF 中的任务记录不受影响，可长期检索。
            </p>
            <div className="archive-policy__chips">
              <span className="policy-chip">
                <HistoryOutlined aria-hidden="true" /> 保留期 {retentionDays} 天
              </span>
              <span className="policy-chip">
                <ClockCircleOutlined aria-hidden="true" /> {archiveScheduleLabel} · 阶段二启用
              </span>
              <span className={cn('policy-chip', !archiveEnabled && 'policy-chip--warn')}>
                <HistoryOutlined aria-hidden="true" /> 自动删表格记录{archiveEnabled ? '已启用' : '已停用'}
              </span>
            </div>
          </div>
          <div className="archive-policy__orbit" aria-hidden="true">
            <svg viewBox="0 0 220 160" fill="none">
              <ellipse cx="110" cy="84" rx="94" ry="38" transform="rotate(-18 110 84)" stroke="#A9BAFF" strokeOpacity="0.35" strokeWidth="1.4" />
              <ellipse cx="110" cy="84" rx="74" ry="26" transform="rotate(22 110 84)" stroke="#A9BAFF" strokeOpacity="0.28" strokeWidth="1.4" strokeDasharray="4 6" />
              <circle cx="110" cy="84" r="30" fill="#335CFF" fillOpacity="0.92" />
              <path d="M110 65l5.6 12.6L128 84l-12.4 6.4L110 103l-5.6-12.6L92 84l12.4-6.4L110 65z" fill="#FFFFFF" />
              <circle cx="190" cy="42" r="6" fill="#FFD98A" />
              <circle cx="34" cy="120" r="4.5" fill="#7DE2B4" />
              <circle cx="170" cy="130" r="3.5" fill="#A9BAFF" />
            </svg>
          </div>
        </div>
        <ol className="policy-steps">
          <li className="policy-step">
            <span className="policy-step__num">01</span>
            <div>
              <strong>任务完成 · EADAF 长期保留</strong>
              <span>完成说明、负责人、来源与进度等记录永久保存在来报（EADAF）。</span>
            </div>
          </li>
          <li className="policy-step">
            <span className="policy-step__num">02</span>
            <div>
              <strong>多维表格保留 {retentionDays} 天</strong>
              <span>从完成时间起算，期间记录可编辑、可追溯；不提前删除。</span>
            </div>
          </li>
          <li className="policy-step">
            <span className="policy-step__num">03</span>
            <div>
              <strong>到期直接删除多维表格记录</strong>
              <span>调度器直接删除表格里的任务记录，仅记录删除批次与时间；失败项在下次扫描重试，EADAF 任务不受影响。</span>
            </div>
          </li>
        </ol>
      </section>

      <div className="stat-grid stat-grid--4">
        <StatCard
          label="全部完成"
          value={summary.all}
          icon={<CheckCircleOutlined />}
          tone="primary"
          hint={hasBaseFilter ? '当前筛选范围内的已完成任务' : '所有已完成任务（EADAF 长期保留）'}
          ariaLabel={`全部完成 ${summary.all} 条`}
        />
        <StatCard
          label="保留期中"
          value={summary.retained}
          icon={<ClockCircleOutlined />}
          tone="sky"
          hint={
            summary.dueForArchive > 0 ? (
                <span className="tone-amber">其中 {summary.dueForArchive} 条已到期待删除表格记录</span>
            ) : summary.retained > 0 ? (
              '暂无到期记录 · 全部在保留期内'
            ) : (
              '没有保留期中的任务'
            )
          }
          ariaLabel={`保留期中 ${summary.retained} 条，其中 ${summary.dueForArchive} 条已到期待归档`}
        />
        <StatCard
          label="已归档"
          value={summary.archived}
          icon={<HistoryOutlined />}
          tone="mint"
          hint={summary.archived > 0 ? '已从多维表格删除记录 · EADAF 任务保留' : '归档扫描完成后会出现在这里'}
          ariaLabel={`已归档 ${summary.archived} 条`}
        />
        <StatCard
          label="归档失败"
          value={summary.failed}
          icon={<ExclamationCircleOutlined />}
          tone={summary.failed > 0 ? 'coral' : 'mint'}
          hint={summary.failed > 0 ? '多维表格记录删除失败 · 下次扫描重试' : '暂无归档失败记录'}
          ariaLabel={`归档失败 ${summary.failed} 条`}
        />
      </div>

      {summary.failed > 0 ? (
        <Notice
          tone="danger"
          title={`有 ${summary.failed} 条归档失败，需要关注`}
          action={
            <Button size="small" onClick={() => updateParams({ status: 'failed', page: null })}>
              查看失败记录
            </Button>
          }
        >
          归档失败表示多维表格记录未能删除，EADAF 中任务仍完整保留；请打开记录查看批次错误，下一次归档扫描会自动重试。
        </Notice>
      ) : null}

      {summary.dueForArchive > 0 ? (
        <Notice
          tone="warn"
          title={`有 ${summary.dueForArchive} 条已到保留期，等待下一次归档扫描`}
          action={
            <Button
              size="small"
              onClick={() => {
                updateParams({ status: 'retained', page: null });
              }}
            >
              查看保留期中记录
            </Button>
          }
        >
          到期任务会在下一次扫描（{archiveScheduleLabel}）时直接从多维表格删除任务记录；EADAF 任务不受影响。当前记录仍在多维表格中。
        </Notice>
      ) : null}

      {exportError ? (
        <Notice
          tone="danger"
          title="导出 CSV 失败"
          action={
            <div className="notice-actions">
              <Button size="small" icon={<DownloadOutlined />} loading={exporting} onClick={() => void handleExport()}>
                重试导出
              </Button>
              <Button size="small" type="text" onClick={() => setExportError(null)}>
                关闭
              </Button>
            </div>
          }
        >
          {exportError}
        </Notice>
      ) : null}

      <div className="toolbar-card card">
        <div className="toolbar-card__tabs">
          <PageTabs
            items={tabItems}
            value={status}
            onChange={(key) => updateParams({ status: key === 'all' ? null : key, page: null })}
            ariaLabel="按归档状态筛选"
          />
          <span className="toolbar-card__hint">
            <InfoCircleOutlined aria-hidden="true" /> 统计数字随搜索、群组、日期筛选实时变化
          </span>
        </div>
        <div className="toolbar-card__filters">
          <Input
            className="search-input"
            prefix={<SearchOutlined aria-hidden="true" />}
            placeholder="搜索任务标题、编号、负责人…"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            allowClear
            aria-label="搜索历史存档"
            onPressEnter={() => {
              if (searchInput !== search) updateParams({ search: searchInput.trim() || null, page: null }, { replace: true });
            }}
          />
          <Select
            className="filter-select filter-select--group"
            value={groupId || 'all'}
            onChange={(value) => updateParams({ groupId: value === 'all' ? null : value, page: null })}
            options={[
              { value: 'all', label: '全部项目群' },
              ...groups.map((group) => ({ value: group.id, label: group.projectName || group.name || '未命名项目' })),
            ]}
            loading={groupsState.loading}
            showSearch
            optionFilterProp="label"
            aria-label="按项目群筛选"
          />
          <div className={cn('date-range', rangeInvalid && 'date-range--invalid')} role="group" aria-label="按完成日期筛选">
            <span className="date-range__label">完成日期</span>
            <span className="date-range__icon" aria-hidden="true">
              <CalendarOutlined />
            </span>
            <label className="date-field">
              <span className="date-field__label">完成日期从</span>
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => updateParams({ from: event.target.value || null, page: null })}
                aria-label="完成日期起始"
                aria-invalid={rangeInvalid}
              />
            </label>
            <span className="date-range__sep" aria-hidden="true">
              至
            </span>
            <label className="date-field">
              <span className="date-field__label">完成日期到</span>
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => updateParams({ to: event.target.value || null, page: null })}
                aria-label="完成日期结束"
                aria-invalid={rangeInvalid}
              />
            </label>
          </div>
          <Select
            className="filter-select filter-select--sort"
            value={sort}
            onChange={(value) => updateParams({ sort: value === 'completed_desc' ? null : value, page: null })}
            options={SORT_OPTIONS}
            aria-label="存档排序方式"
          />
          {filterActive ? (
            <Button type="text" icon={<CloseOutlined />} onClick={clearAllFilters} className="toolbar-clear">
              清除筛选
            </Button>
          ) : null}
          <span className="toolbar-card__spacer" />
          <span className="toolbar-card__count" aria-live="polite">
            {loading && !data ? '加载中…' : `共 ${formatNumber(summary.all)} 条完成记录`}
            {filterActive ? ' · 已筛选' : ''}
          </span>
        </div>
      </div>

      {rangeInvalid ? (
        <div className="card">
          <Notice
            tone="danger"
            title="完成日期范围不合法"
            action={
              <Button size="small" icon={<CloseOutlined />} onClick={() => updateParams({ from: null, to: null, page: null })}>
                清除日期筛选
              </Button>
            }
          >
            起始日期（{from}）不能晚于结束日期（{to}）。请调整完成日期范围后查看存档数据；当前未发起查询，避免展示错误结果。
          </Notice>
        </div>
      ) : items.length === 0 ? (
        <div className="card">{emptyView}</div>
      ) : (
        <>
          <div className="card table-card archive-table-card" aria-busy={loading}>
            <Table<TaskItem>
              className="fspm-table archive-table"
              rowKey="id"
              columns={columns}
              dataSource={items}
              pagination={false}
              tableLayout="fixed"
              scroll={{ x: 950 }}
              locale={{ emptyText: null }}
              rowClassName={() => 'archive-table__row'}
              onRow={(record) => ({
                onClick: () => openArchive(record),
                style: { cursor: 'pointer' },
              })}
            />
          </div>
          <div className="pagination-bar">
            <div className="pagination-bar__summary">
              {pagination
                ? `第 ${pagination.page} / ${pagination.totalPages || 1} 页 · 共 ${pagination.total} 条完成记录 · 每页 ${pagination.pageSize} 条`
                : ''}
              <span className="pagination-bar__note"> · 点击任意一行查看归档详情</span>
            </div>
            <Pagination
              current={pagination?.page ?? page}
              pageSize={pagination?.pageSize ?? pageSize}
              total={pagination?.total ?? 0}
              showSizeChanger
              pageSizeOptions={[10, 20, 50]}
              showTotal={(total) => `共 ${total} 条`}
              onChange={(nextPage, nextPageSize) => {
                if (nextPageSize !== pageSize) {
                  updateParams({ pageSize: nextPageSize === 10 ? null : String(nextPageSize), page: null });
                } else {
                  updateParams({ page: nextPage <= 1 ? null : String(nextPage) });
                }
              }}
              disabled={loading}
            />
          </div>
          <div className="list-footnote">
            <InfoCircleOutlined aria-hidden="true" />
            「导出 CSV」使用当前状态、群组、搜索、完成日期与排序条件（不含分页，最多 5000 条）；导出会记录审计日志。EADAF 长期保留全部任务，归档只删除多维表格中的已完成记录。
          </div>
        </>
      )}

      <ArchiveDrawer
        archiveId={activeArchive?.id ?? null}
        initialTask={activeArchive}
        open={Boolean(activeArchive)}
        onClose={() => setActiveArchive(null)}
      />
    </div>
  );
}
