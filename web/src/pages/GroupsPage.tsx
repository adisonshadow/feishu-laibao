import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Input } from 'antd';
import {
  ArrowRightOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  EditOutlined,
  ExportOutlined,
  InfoCircleOutlined,
  PauseOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SendOutlined,
  TableOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import type { GroupItem, GroupStatus } from '@shared/types';
import { describeError, listGroups, updateGroup } from '@/api';
import { useApi } from '@/hooks/useApi';
import { PageHeader } from '@/components/PageHeader';
import { GroupFormModal } from '@/components/GroupFormModal';
import { PingModal } from '@/components/PingModal';
import {
  Avatar,
  CardsSkeleton,
  ConfirmModal,
  CopyButton,
  EmptyState,
  ErrorState,
  GroupStatusBadge,
  Notice,
  PageTabs,
  Panel,
} from '@/components/ui';
import { cn, errorMessage, initialOf, safeExternalUrl, truncateMiddle } from '@/utils/misc';
import { formatCompactDateTime, formatRelative } from '@/utils/time';

const STATUS_VALUES: GroupStatus[] = ['active', 'paused', 'archived'];

function isGroupStatus(value: string | null): value is GroupStatus {
  return Boolean(value && (STATUS_VALUES as string[]).includes(value));
}

interface StatusTarget {
  group: GroupItem;
  next: 'active' | 'paused';
}

export function GroupsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, error, loading, reload } = useApi(listGroups, []);

  const rawStatus = searchParams.get('status');
  const statusFilter: 'all' | GroupStatus = isGroupStatus(rawStatus) ? rawStatus : 'all';
  const searchParam = searchParams.get('search') ?? '';
  const [searchInput, setSearchInput] = useState(searchParam);

  const [createOpen, setCreateOpen] = useState(false);
  const [editGroup, setEditGroup] = useState<GroupItem | null>(null);
  const [pingGroup, setPingGroup] = useState<GroupItem | null>(null);
  const [statusTarget, setStatusTarget] = useState<StatusTarget | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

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

  // 支持从总览 / 空态带 ?new=1 直接打开接入弹窗，打开后清理参数。
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setCreateOpen(true);
    updateParams({ new: null }, { replace: true });
  }, [searchParams, updateParams]);

  // URL → 输入框（外部清除筛选、前进后退时同步）
  useEffect(() => {
    setSearchInput(searchParam);
  }, [searchParam]);

  // 输入框 → URL（防抖，replace 避免污染历史）
  useEffect(() => {
    if (searchInput === searchParam) return;
    const timer = window.setTimeout(() => {
      updateParams({ search: searchInput.trim() || null }, { replace: true });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchInput, searchParam, updateParams]);

  const groups = data?.items ?? [];
  const filtered = useMemo(() => {
    const query = searchParam.trim().toLowerCase();
    return groups.filter((group) => {
      if (statusFilter !== 'all' && group.status !== statusFilter) return false;
      if (!query) return true;
      return [group.projectName, group.name, group.chatId, group.ownerName, group.description]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [groups, statusFilter, searchParam]);

  const summary = data?.summary;
  const tabItems = [
    { key: 'all', label: '全部群组', count: summary?.total },
    { key: 'active', label: '运行中', count: summary?.active },
    { key: 'paused', label: '已暂停', count: summary?.paused },
    { key: 'archived', label: '已归档', count: summary?.archived },
  ];

  const hasFilter = statusFilter !== 'all' || searchParam.trim() !== '';

  const clearFilters = () => {
    setSearchInput('');
    updateParams({ status: null, search: null });
  };

  const openCreate = () => setCreateOpen(true);

  const requestToggle = (group: GroupItem) => {
    setStatusError(null);
    setStatusTarget({ group, next: group.status === 'active' ? 'paused' : 'active' });
  };

  const confirmToggle = async () => {
    if (!statusTarget || statusLoading) return;
    setStatusLoading(true);
    setStatusError(null);
    try {
      const updated = await updateGroup(statusTarget.group.id, { status: statusTarget.next });
      setStatusTarget(null);
      reload();
      setEditGroup((current) => (current && current.id === updated.id ? updated : current));
    } catch (err) {
      setStatusError(errorMessage(err, '更新群组状态失败，请稍后重试'));
    } finally {
      setStatusLoading(false);
    }
  };

  const header = (
    <PageHeader
      eyebrow="PROJECT GROUPS · 项目群组"
      title="项目群组"
      description="用飞书会话 ID（oc_…）唯一识别项目群。接入后可维护项目资料、管理员与多维表格链接，并发送测试消息验证连通性。"
      meta={
        data ? (
          <>
            <span className="head-meta">
              <TeamOutlined aria-hidden="true" /> 共 {data.summary.total} 个项目群
            </span>
            <span className="head-meta head-meta--muted">运行中 {data.summary.active} 个</span>
            <span className="head-meta head-meta--muted">已暂停 {data.summary.paused} 个</span>
            <span className="head-meta head-meta--muted">已归档 {data.summary.archived} 个</span>
          </>
        ) : undefined
      }
      actions={
        <>
          <Button icon={<ReloadOutlined spin={loading && Boolean(data)} />} onClick={reload} disabled={loading}>
            {loading && data ? '刷新中…' : '刷新'}
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            接入群组
          </Button>
        </>
      }
    />
  );

  if (!data && loading) {
    return (
      <div className="page-enter">
        {header}
        <div className="card list-loading-card" role="status" aria-label="正在加载项目群组">
          <div className="list-loading-card__tabs">
            {Array.from({ length: 4 }, (_, index) => (
              <span className="sk" key={index} style={{ width: 92, height: 32, borderRadius: 10 }} />
            ))}
          </div>
          <CardsSkeleton count={2} height={232} />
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
            title="项目群组加载失败"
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
      {header}

      {error ? (
        <Notice
          tone="warn"
          title="刷新失败，当前展示上一次加载的群组列表"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={reload}>
              重试
            </Button>
          }
        >
          {describeError(error)}
        </Notice>
      ) : null}

      {data.summary.total === 0 ? (
        <div className="card groups-empty">
          <EmptyState
            variant="groups"
            title="还没有接入项目群"
            description="用飞书会话 ID（oc_…）接入第一个项目群。接入后，你可以维护项目资料与管理员，并让 AI 项目经理在群内 @ 回复；周报、提醒与归档等定时能力将在后续启用。"
            actions={
              <>
                <Button type="primary" size="large" icon={<PlusOutlined />} onClick={openCreate}>
                  接入第一个群组
                </Button>
                <Link to="/config?section=feishu" className="btn btn--ghost btn--lg">
                  先配置飞书应用
                </Link>
              </>
            }
          />
          <div className="onboarding-steps" aria-label="接入群组三步">
            <div className="onboarding-step">
              <span className="onboarding-step__index">01</span>
              <div>
                <strong>获取飞书会话 ID</strong>
                <p>在飞书群设置、群链接或开放平台调试工具中复制 oc_ 开头的 chat_id。</p>
              </div>
            </div>
            <div className="onboarding-step">
              <span className="onboarding-step__index">02</span>
              <div>
                <strong>填写项目群资料</strong>
                <p>填写项目名称、管理员 Open ID 与多维表格链接，设定群组状态。</p>
              </div>
            </div>
            <div className="onboarding-step">
              <span className="onboarding-step__index">03</span>
              <div>
                <strong>发送测试消息</strong>
                <p>配置好飞书应用凭据后，发送一条测试消息，确认机器人与群会话连通。</p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="list-toolbar">
            <PageTabs
              items={tabItems}
              value={statusFilter}
              onChange={(key) => updateParams({ status: key === 'all' ? null : key })}
              ariaLabel="按状态筛选项目群"
            />
            <div className="list-toolbar__right">
              <Input
                className="search-input"
                prefix={<SearchOutlined aria-hidden="true" />}
                placeholder="搜索项目名、群名或 chatId…"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                allowClear
                aria-label="搜索项目群"
                onPressEnter={() => {
                  if (searchInput !== searchParam) updateParams({ search: searchInput.trim() || null }, { replace: true });
                }}
              />
              {hasFilter ? (
                <Button type="text" icon={<CloseOutlined />} onClick={clearFilters} className="toolbar-clear">
                  清除筛选
                </Button>
              ) : null}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="card">
              <EmptyState
                variant="search"
                title="没有找到符合条件的项目群"
                description={
                  searchParam.trim()
                    ? `没有与「${searchParam.trim()}」匹配的项目群，试试更换关键词，或清除状态筛选。`
                    : '当前状态下还没有项目群，切换其他状态或清除筛选后再看看。'
                }
                actions={
                  <Button icon={<CloseOutlined />} onClick={clearFilters}>
                    清除筛选，查看全部
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="group-list" aria-live="polite">
              {filtered.map((group, index) => {
                const bitableUrl = safeExternalUrl(group.bitableUrl);
                return (
                  <article className="card group-card" key={group.id} style={{ animationDelay: `${Math.min(index, 5) * 60}ms` }}>
                    <div className="group-card__head">
                      <div className="group-card__identity">
                        <span className={cn('group-tile', `group-tile--${index % 4}`)} aria-hidden="true">
                          {initialOf(group.projectName || group.name)}
                        </span>
                        <div className="group-card__identity-text">
                          <div className="group-card__title-row">
                            <h2 className="group-card__title">
                              <Link to={`/groups/${group.id}`}>{group.projectName || group.name || '未命名项目'}</Link>
                            </h2>
                            <GroupStatusBadge status={group.status} />
                            {group.stats.overdueTasks > 0 ? (
                              <span className="group-card__alert">
                                <InfoCircleOutlined aria-hidden="true" /> {group.stats.overdueTasks} 项逾期
                              </span>
                            ) : null}
                          </div>
                          <div className="group-card__sub">
                            <span className="group-card__group-name">
                              <TeamOutlined aria-hidden="true" /> {group.name || '未命名群组'}
                            </span>
                            {group.description ? (
                              <>
                                <span className="dot-sep" aria-hidden="true" />
                                <span className="group-card__desc">{group.description}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="group-card__actions">
                        <Button size="small" icon={<SendOutlined />} onClick={() => setPingGroup(group)}>
                          测试消息
                        </Button>
                        <Button size="small" icon={<EditOutlined />} onClick={() => setEditGroup(group)}>
                          编辑
                        </Button>
                        <Button
                          size="small"
                          icon={group.status === 'active' ? <PauseOutlined /> : <PlayCircleOutlined />}
                          onClick={() => requestToggle(group)}
                        >
                          {group.status === 'active' ? '暂停' : '启用'}
                        </Button>
                        <Link to={`/groups/${group.id}`} className="btn btn--primary btn--sm group-card__view">
                          查看详情 <ArrowRightOutlined aria-hidden="true" />
                        </Link>
                      </div>
                    </div>

                    <div className="group-card__body">
                      <div className="group-block group-block--chat">
                        <div className="group-block__label">飞书会话 ID</div>
                        <div className="chat-id-row">
                          <code className="mono chat-id" title={group.chatId}>
                            {group.chatId}
                          </code>
                          <CopyButton text={group.chatId} label="复制会话 ID" successText="已复制会话 ID" />
                        </div>
                        <div className="group-block__foot">
                          {group.joinedAt ? `接入于 ${formatCompactDateTime(group.joinedAt)}` : '接入时间未记录'}
                        </div>
                      </div>

                      <div className="group-block group-block--metrics">
                        <div className="group-block__label">任务概览</div>
                        <div className="group-metrics">
                          <div className="group-metric">
                            <span className="group-metric__num">{group.stats.activeTasks}</span>
                            <span className="group-metric__label">进行中</span>
                          </div>
                          <div className="group-metric">
                            <span className={cn('group-metric__num', group.stats.dueSoonTasks > 0 && 'tone-amber')}>
                              {group.stats.dueSoonTasks}
                            </span>
                            <span className="group-metric__label">即将到期</span>
                          </div>
                          <div className="group-metric">
                            <span className={cn('group-metric__num', group.stats.overdueTasks > 0 && 'tone-coral')}>
                              {group.stats.overdueTasks}
                            </span>
                            <span className="group-metric__label">已逾期</span>
                          </div>
                          <div className="group-metric">
                            <span className="group-metric__num">{group.stats.archivedTasks}</span>
                            <span className="group-metric__label">已归档</span>
                          </div>
                        </div>
                        <div className="group-block__foot">
                          {group.stats.nextDueAt ? `最近截止 ${formatCompactDateTime(group.stats.nextDueAt)}` : '暂无临近截止任务'}
                        </div>
                      </div>

                      <div className="group-block group-block--people">
                        <div className="group-block__label">群主 / 管理员</div>
                        <div className="group-people">
                          <span className="person-chip" title={group.ownerOpenId || '未记录群主 Open ID'}>
                            <Avatar name={group.ownerName || '群主'} size={22} />
                            <span className="person-chip__name">{group.ownerName || '未记录群主'}</span>
                            <span className="person-chip__role">群主</span>
                          </span>
                          {group.adminOpenIds.length > 0 ? (
                            group.adminOpenIds.map((openId) => (
                              <span className="person-chip person-chip--mono" key={openId} title={`管理员 Open ID：${openId}`}>
                                <span className="person-chip__role">管理员</span>
                                <span className="mono">{truncateMiddle(openId, 18)}</span>
                                <CopyButton text={openId} label="复制管理员 Open ID" />
                              </span>
                            ))
                          ) : (
                            <span className="muted-inline">未配置管理员 Open ID</span>
                          )}
                        </div>
                      </div>

                      <div className="group-block group-block--links">
                        <div className="group-block__label">多维表格 / 最近活动</div>
                        <div className="group-links">
                          {bitableUrl ? (
                            <a className="text-link" href={bitableUrl} target="_blank" rel="noopener noreferrer">
                              <TableOutlined aria-hidden="true" /> 打开多维表格 <ExportOutlined aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="muted-inline">
                              <TableOutlined aria-hidden="true" /> 未绑定多维表格
                            </span>
                          )}
                          <span className="muted-inline group-links__activity">
                            <ClockCircleOutlined aria-hidden="true" />
                            {group.lastActivityAt ? `最近活动 ${formatRelative(group.lastActivityAt)}` : '暂无活动记录'}
                          </span>
                        </div>
                        <div className="group-block__foot">
                          {group.memberCount > 0 ? `${group.memberCount} 位群成员 · ` : ''}
                          {group.lastBriefAt ? `上次周报 ${formatCompactDateTime(group.lastBriefAt)}` : '尚未发送周报'}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {filtered.length > 0 ? (
            <div className="list-footnote">
              <InfoCircleOutlined aria-hidden="true" />
              群主与管理员 Open ID 用于后续任务确认等群内提醒；多维表格链接仅作为快捷入口，不会在后台直接修改表格数据。
            </div>
          ) : null}
        </>
      )}

      {createOpen ? (
        <GroupFormModal
          open
          mode="create"
          onClose={() => setCreateOpen(false)}
          onCreated={(group) => {
            window.dispatchEvent(new Event('fspm:config-refresh'));
            navigate(`/groups/${group.id}`);
          }}
        />
      ) : null}
      {editGroup ? (
        <GroupFormModal
          open
          mode="edit"
          group={editGroup}
          onClose={() => setEditGroup(null)}
          onUpdated={() => {
            reload();
          }}
        />
      ) : null}
      <PingModal
        open={Boolean(pingGroup)}
        group={pingGroup}
        onClose={() => setPingGroup(null)}
        onSent={() => reload()}
      />
      <ConfirmModal
        open={Boolean(statusTarget)}
        title={statusTarget?.next === 'paused' ? '暂停这个项目群？' : '启用这个项目群？'}
        description={
          statusTarget?.next === 'paused' ? (
            <>
              暂停后，「<strong>{statusTarget.group.projectName || statusTarget.group.name}</strong>」将不会参与阶段二的周报、到期提醒与自动归档。
              已接入的任务与归档数据仍会保留，可随时重新启用。
            </>
          ) : statusTarget?.group.status === 'archived' ? (
            <>
              「<strong>{statusTarget?.group.projectName || statusTarget?.group.name}</strong>」当前已归档。启用后将恢复为运行中，并重新参与周报、提醒与归档策略。
            </>
          ) : (
            <>
              启用后，「<strong>{statusTarget?.group.projectName || statusTarget?.group.name}</strong>」将恢复为运行中，重新参与阶段二的周报、提醒与归档策略。
            </>
          )
        }
        confirmText={statusTarget?.next === 'paused' ? '暂停群组' : '启用群组'}
        cancelText="取消"
        tone={statusTarget?.next === 'paused' ? 'warning' : 'primary'}
        loading={statusLoading}
        error={statusError}
        icon={statusTarget?.next === 'paused' ? <PauseOutlined /> : <PlayCircleOutlined />}
        onConfirm={() => void confirmToggle()}
        onCancel={() => {
          if (statusLoading) return;
          setStatusTarget(null);
          setStatusError(null);
        }}
      />
    </div>
  );
}
