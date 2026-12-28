import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Input, Pagination, Select, Table } from 'antd';
import type { TableColumnsType } from 'antd';
import {
  CheckSquareOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  InfoCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  TableOutlined,
} from '@ant-design/icons';
import type { TaskCounts, TaskItem, TaskStatus } from '@shared/types';
import { SOURCE_TYPE_LABELS, TASK_STATUS_LABELS } from '@shared/constants';
import { describeError, listGroups, listTasks } from '@/api';
import { useApi } from '@/hooks/useApi';
import { PageHeader } from '@/components/PageHeader';
import { TaskDrawer } from '@/components/TaskDrawer';
import {
  Avatar,
  Badge,
  DueBadge,
  EmptyState,
  ErrorState,
  Notice,
  PageTabs,
  PriorityBadge,
  ProgressBar,
  TableSkeleton,
  TaskStatusBadge,
} from '@/components/ui';
import { cn } from '@/utils/misc';
import { formatCompactDateTime } from '@/utils/time';

const STATUS_VALUES: Array<'all' | TaskStatus> = ['all', 'todo', 'in_progress', 'blocked', 'done', 'cancelled'];
const SORT_VALUES = ['updated_desc', 'due_asc', 'priority_desc', 'created_desc'] as const;
const PAGE_SIZES = [10, 20, 50];

const SORT_OPTIONS = [
  { value: 'updated_desc', label: '最近更新' },
  { value: 'due_asc', label: '截止时间升序' },
  { value: 'priority_desc', label: '优先级从高到低' },
  { value: 'created_desc', label: '最新创建' },
];

function parsePositiveInt(raw: string | null, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 ? value : fallback;
}

function validStatus(raw: string | null): 'all' | TaskStatus {
  return raw && (STATUS_VALUES as string[]).includes(raw) ? (raw as 'all' | TaskStatus) : 'all';
}

function validSort(raw: string | null): (typeof SORT_VALUES)[number] {
  return raw && (SORT_VALUES as readonly string[]).includes(raw) ? (raw as (typeof SORT_VALUES)[number]) : 'updated_desc';
}

function validPageSize(raw: string | null): number {
  const value = Number(raw);
  return PAGE_SIZES.includes(value) ? value : 10;
}

function progressTone(status: TaskStatus): 'primary' | 'mint' | 'coral' | 'amber' {
  if (status === 'done') return 'mint';
  if (status === 'blocked') return 'coral';
  if (status === 'cancelled') return 'amber';
  return 'primary';
}

const EMPTY_COUNTS: TaskCounts = { all: 0, todo: 0, in_progress: 0, blocked: 0, done: 0, cancelled: 0 };

export function TasksPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const status = validStatus(searchParams.get('status'));
  const groupId = searchParams.get('groupId') ?? '';
  const search = searchParams.get('search') ?? '';
  const sort = validSort(searchParams.get('sort'));
  const page = parsePositiveInt(searchParams.get('page'), 1);
  const pageSize = validPageSize(searchParams.get('pageSize'));

  const tasksState = useApi(
    () =>
      listTasks({
        status,
        groupId: groupId || undefined,
        search: search || undefined,
        page,
        pageSize,
        sort,
      }),
    [status, groupId, search, sort, page, pageSize],
  );
  const groupsState = useApi(listGroups, []);
  const { data, error, loading, reload } = tasksState;

  const [searchInput, setSearchInput] = useState(search);
  const [lastCounts, setLastCounts] = useState<TaskCounts | null>(null);
  const taskIdParam = searchParams.get('task') ?? '';
  const activeTask = useMemo(
    () => (taskIdParam ? data?.items.find((task) => task.id === taskIdParam) ?? null : null),
    [taskIdParam, data],
  );

  useEffect(() => {
    if (data?.counts) setLastCounts(data.counts);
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

  const counts = data?.counts ?? lastCounts ?? EMPTY_COUNTS;
  const pagination = data?.pagination;
  const items = data?.items ?? [];
  const groups = groupsState.data?.items ?? [];
  const scopedGroup = groupId ? groups.find((group) => group.id === groupId) : undefined;
  const bitableUrl = (scopedGroup?.bitableUrl || groups.find((group) => group.bitableUrl)?.bitableUrl || '').trim();

  const tabItems = useMemo(
    () => [
      { key: 'all', label: '全部', count: counts.all },
      { key: 'todo', label: '待开始', count: counts.todo },
      { key: 'in_progress', label: '进行中', count: counts.in_progress },
      { key: 'blocked', label: '已阻塞', count: counts.blocked, tone: counts.blocked > 0 ? ('coral' as const) : undefined },
      { key: 'done', label: '已完成', count: counts.done },
      { key: 'cancelled', label: '已取消', count: counts.cancelled },
    ],
    [counts],
  );

  const filterActive = status !== 'all' || Boolean(groupId) || Boolean(search);
  const hasScopeFilter = Boolean(groupId) || Boolean(search);

  const clearAllFilters = () => {
    setSearchInput('');
    updateParams({ status: null, groupId: null, search: null, page: null });
  };

  const clearScopeFilters = () => {
    setSearchInput('');
    updateParams({ groupId: null, search: null, page: null });
  };

  // 任务详情抽屉与 URL 同步：/tasks?task=<id> 可直接分享，打开后自动加载该任务并展开抽屉。
  const openTask = (task: TaskItem) => updateParams({ task: task.id });
  const closeTask = () => updateParams({ task: null }, { replace: true });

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
                openTask(task);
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
      width: 168,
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
      width: 112,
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
      title: '状态 / 优先级',
      key: 'status',
      width: 134,
      render: (_, task) => (
        <div className="tt-badges">
          <TaskStatusBadge status={task.status} size="sm" />
          <PriorityBadge priority={task.priority} size="sm" />
        </div>
      ),
    },
    {
      title: '进度',
      key: 'progress',
      width: 114,
      render: (_, task) => (
        <div className="tt-progress">
          <ProgressBar value={task.progress} tone={progressTone(task.status)} ariaLabel={`${task.title} 完成进度`} />
          <span className="tt-progress__num">{task.progress}%</span>
        </div>
      ),
    },
    {
      title: '截止时间',
      key: 'due',
      width: 148,
      render: (_, task) => (
        <div className="tt-due">
          <span className={cn('tt-due__date', task.dueState === 'overdue' && 'tone-coral', task.dueState === 'due_soon' && 'tone-amber')}>
            <ClockCircleOutlined aria-hidden="true" />
            {task.dueAt ? formatCompactDateTime(task.dueAt) : '未设置'}
          </span>
          {task.dueAt && task.dueState !== 'done' && task.dueState !== 'none' ? (
            <DueBadge state={task.dueState} size="sm" />
          ) : task.status === 'done' ? (
            <span className="tt-due__done">已完成</span>
          ) : null}
        </div>
      ),
    },
    {
      title: '来源',
      key: 'source',
      width: 90,
      render: (_, task) => (
        <Badge tone="neutral" size="sm">
          {SOURCE_TYPE_LABELS[task.sourceType] ?? task.sourceType ?? '未知'}
        </Badge>
      ),
    },
  ];

  const header = (
    <PageHeader
      eyebrow="PROJECT TASKS · 项目任务"
      title="项目任务"
      description="跨项目群查看任务状态、负责人、进度与到期风险。任务由机器人、AI 与多维表格同步写入，管理后台只读查看。"
      meta={
        data ? (
          <>
            <span className="head-meta">
              <CheckSquareOutlined aria-hidden="true" /> 共 {counts.all} 个任务
            </span>
            <span className="head-meta head-meta--muted">待开始 {counts.todo}</span>
            <span className="head-meta head-meta--muted">进行中 {counts.in_progress}</span>
            <span className="head-meta head-meta--muted">已阻塞 {counts.blocked}</span>
            <span className="head-meta head-meta--muted">已完成 {counts.done}</span>
          </>
        ) : undefined
      }
      actions={
        <>
          {bitableUrl ? (
            <Button icon={<TableOutlined />} href={bitableUrl} target="_blank" rel="noopener noreferrer">
              打开多维表格
            </Button>
          ) : null}
          <Button icon={<ReloadOutlined spin={loading && Boolean(data)} />} onClick={reload} disabled={loading}>
            {loading && data ? '刷新中…' : '刷新'}
          </Button>
        </>
      }
    />
  );

  if (!data && loading) {
    return (
      <div className="page-enter">
        {header}
        <div className="toolbar-card card">
          <div className="toolbar-card__tabs">
            {Array.from({ length: 6 }, (_, index) => (
              <span className="sk" key={index} style={{ width: 84, height: 32, borderRadius: 10 }} />
            ))}
          </div>
          <div className="toolbar-card__filters">
            <span className="sk" style={{ width: 280, height: 40, borderRadius: 10 }} />
            <span className="sk" style={{ width: 170, height: 40, borderRadius: 10 }} />
            <span className="sk" style={{ width: 160, height: 40, borderRadius: 10 }} />
          </div>
        </div>
        <div className="card table-card">
          <TableSkeleton rows={7} />
        </div>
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
            title="任务列表加载失败"
            description={`${describeError(error)} 请确认 BFF 服务与 EADAF 连接正常后重试。`}
            onRetry={reload}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="page-enter">
      {header}

      {error ? (
        <Notice
          tone="warn"
          title="刷新失败，当前展示上一次加载的任务列表"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={reload}>
              重试
            </Button>
          }
        >
          {describeError(error)}
        </Notice>
      ) : null}

      <div className="toolbar-card card">
        <div className="toolbar-card__tabs">
          <PageTabs
            items={tabItems}
            value={status}
            onChange={(key) => updateParams({ status: key === 'all' ? null : key, page: null })}
            ariaLabel="按任务状态筛选"
          />
          <span className="toolbar-card__hint">
            <InfoCircleOutlined aria-hidden="true" /> 点击任务行查看只读详情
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
            aria-label="搜索任务"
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
          <Select
            className="filter-select filter-select--sort"
            value={sort}
            onChange={(value) => updateParams({ sort: value === 'updated_desc' ? null : value, page: null })}
            options={SORT_OPTIONS}
            aria-label="任务排序方式"
          />
          {filterActive ? (
            <Button type="text" icon={<CloseOutlined />} onClick={clearAllFilters} className="toolbar-clear">
              清除筛选
            </Button>
          ) : null}
          <span className="toolbar-card__spacer" />
          <span className="toolbar-card__count" aria-live="polite">
            {pagination ? `共 ${pagination.total} 条` : loading ? '加载中…' : '共 0 条'}
            {filterActive ? ' · 已筛选' : ''}
          </span>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card">
          {counts.all === 0 ? (
            hasScopeFilter ? (
              <EmptyState
                variant="search"
                title="没有符合条件的任务"
                description="当前搜索或项目群筛选下没有任务，试试更换关键词，或清除筛选查看全部任务。"
                actions={
                  <Button icon={<CloseOutlined />} onClick={clearScopeFilters}>
                    清除搜索与项目群筛选
                  </Button>
                }
              />
            ) : (
              <EmptyState
                variant="tasks"
                title="还没有任务记录"
                description="接入项目群并完成配置后，AI 项目经理会把群里的讨论与会议纪要整理成任务，同步到多维表格与 EADAF；届时任务会出现在这里。"
                actions={
                  <>
                    <Link to="/groups" className="btn btn--primary btn--sm">
                      <PlusOutlined aria-hidden="true" /> 查看项目群组
                    </Link>
                    <Link to="/config?section=feishu" className="btn btn--ghost btn--sm">
                      配置飞书应用
                    </Link>
                  </>
                }
              />
            )
          ) : (
            <EmptyState
              variant="search"
              title={`「${TASK_STATUS_LABELS[status as TaskStatus] ?? ''}」状态下暂无任务`}
              description={`当前项目群与搜索范围内共有 ${counts.all} 个任务，但该状态下的任务为空。切换其他状态标签，或查看全部任务。`}
              actions={
                <>
                  <Button type="primary" onClick={() => updateParams({ status: null, page: null })}>
                    查看全部任务
                  </Button>
                  {hasScopeFilter ? (
                    <Button icon={<CloseOutlined />} onClick={clearScopeFilters}>
                      清除搜索与项目群筛选
                    </Button>
                  ) : null}
                </>
              }
            />
          )}
        </div>
      ) : (
        <>
          <div className="card table-card" aria-busy={loading}>
            <Table<TaskItem>
              className="fspm-table task-table"
              rowKey="id"
              columns={columns}
              dataSource={items}
              pagination={false}
              tableLayout="fixed"
              scroll={{ x: 950 }}
              locale={{ emptyText: null }}
              rowClassName={(record) => cn('task-table__row', (record.status === 'done' || record.status === 'cancelled') && 'task-table__row--muted')}
              onRow={(record) => ({
                onClick: () => openTask(record),
                style: { cursor: 'pointer' },
              })}
            />
          </div>
          <div className="pagination-bar">
            <div className="pagination-bar__summary">
              {pagination
                ? `第 ${pagination.page} / ${pagination.totalPages || 1} 页 · 共 ${pagination.total} 条 · 每页 ${pagination.pageSize} 条`
                : ''}
              <span className="pagination-bar__note"> · 只读视图，数据来自 EADAF</span>
            </div>
            <Pagination
              current={pagination?.page ?? page}
              pageSize={pagination?.pageSize ?? pageSize}
              total={pagination?.total ?? 0}
              showSizeChanger
              pageSizeOptions={[10, 20, 50]}
              showQuickJumper={false}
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
            任务写入由 AI 项目经理与多维表格同步完成，管理后台不直接修改任务；如需更新状态、负责人或截止时间，请在飞书群或多维表格中操作。
          </div>
        </>
      )}

      <TaskDrawer
        taskId={taskIdParam || null}
        initialTask={activeTask}
        open={Boolean(taskIdParam)}
        onClose={closeTask}
        onDeleted={() => {
          closeTask();
          reload();
        }}
      />
    </div>
  );
}
