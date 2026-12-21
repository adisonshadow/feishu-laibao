import { Link, useNavigate } from 'react-router-dom';
import { Button, Drawer } from 'antd';
import {
  ArrowRightOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  CloseOutlined,
  LinkOutlined,
  LockOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type { TaskItem } from '@shared/types';
import { SOURCE_TYPE_LABELS, TASK_STATUS_LABELS } from '@shared/constants';
import { describeError, getTaskDetail } from '@/api';
import { useApi } from '@/hooks/useApi';
import {
  ArchiveStatusBadge,
  Avatar,
  Badge,
  CopyButton,
  DueBadge,
  ErrorState,
  Kv,
  Notice,
  PriorityBadge,
  ProgressBar,
  Sk,
  TaskStatusBadge,
} from '@/components/ui';
import { formatBytes, formatDateTime, formatFullDate, formatRelative } from '@/utils/time';

interface TaskDrawerProps {
  taskId: string | null;
  open: boolean;
  initialTask?: TaskItem | null;
  onClose: () => void;
}

function sourceLabel(sourceType: string): string {
  return SOURCE_TYPE_LABELS[sourceType] ?? (sourceType || '未知来源');
}

function progressTone(status: TaskItem['status']): 'primary' | 'mint' | 'coral' | 'amber' {
  if (status === 'done') return 'mint';
  if (status === 'blocked') return 'coral';
  if (status === 'cancelled') return 'amber';
  return 'primary';
}

function TaskDrawerSkeleton() {
  return (
    <div className="drawer" role="status" aria-label="正在加载任务详情">
      <div className="drawer-hero drawer-hero--skeleton">
        <div className="drawer-hero__top">
          <Sk w={128} h={12} />
          <Sk w={32} h={32} r={16} />
        </div>
        <Sk w="78%" h={28} r={9} style={{ marginTop: 22 }} />
        <Sk w="46%" h={12} style={{ marginTop: 16 }} />
        <div className="sk-badge-row">
          <Sk w={78} h={24} r={12} />
          <Sk w={62} h={24} r={12} />
          <Sk w={88} h={24} r={12} />
        </div>
      </div>
      <div className="drawer-body">
        <Sk w="100%" h={46} r={12} />
        <div style={{ marginTop: 26 }}>
          <Sk w={92} h={15} />
          <Sk w="100%" h={11} style={{ marginTop: 14 }} />
          <Sk w="82%" h={11} style={{ marginTop: 9 }} />
        </div>
        <div className="sk-kv-grid">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index}>
              <Sk w={52} h={9} />
              <Sk w="72%" h={12} style={{ marginTop: 9 }} />
            </div>
          ))}
        </div>
        <Sk w="100%" h={92} r={14} style={{ marginTop: 24 }} />
      </div>
    </div>
  );
}

export function TaskDrawer({ taskId, open, initialTask, onClose }: TaskDrawerProps) {
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi(() => getTaskDetail(taskId as string), [taskId], {
    enabled: open && Boolean(taskId),
  });
  const task = data?.task ?? initialTask ?? null;
  const localBackup = data?.localBackup ?? null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="right"
      size="min(640px, 100vw)"
      closable={false}
      styles={{ body: { padding: 0 } }}
      className="detail-drawer"
    >
      {!task ? (
        loading ? (
          <TaskDrawerSkeleton />
        ) : error ? (
          <div className="drawer-error">
            <ErrorState
              error={error}
              title="任务详情加载失败"
              onRetry={reload}
              extra={
                <Button onClick={onClose} icon={<CloseOutlined />}>
                  关闭
                </Button>
              }
            />
          </div>
        ) : (
          <TaskDrawerSkeleton />
        )
      ) : (
        <div className="drawer">
          <div className="drawer-hero">
            <div className="drawer-hero__grid" aria-hidden="true" />
            <div className="drawer-hero__glow" aria-hidden="true" />
            <div className="drawer-hero__top">
              <span className="eyebrow eyebrow--light">
                <span className="eyebrow__mark" aria-hidden="true" />
                TASK · {task.taskNo}
              </span>
              <button type="button" className="drawer-close" aria-label="关闭任务详情" onClick={onClose}>
                <CloseOutlined />
              </button>
            </div>
            <h2 className="drawer-hero__title">{task.title}</h2>
            <div className="drawer-hero__meta">
              <Link
                to={`/groups/${task.groupId}`}
                className="drawer-hero__link"
                onClick={onClose}
                title="查看项目群组"
              >
                {task.projectName || '未命名项目'}
              </Link>
              {task.groupName ? (
                <>
                  <span className="drawer-hero__sep" aria-hidden="true" />
                  <span>{task.groupName}</span>
                </>
              ) : null}
            </div>
            <div className="drawer-hero__badges">
              <TaskStatusBadge status={task.status} />
              <PriorityBadge priority={task.priority} />
              <DueBadge state={task.dueState} />
            </div>
            {loading ? (
              <div className="drawer-hero__syncing" role="status">
                <SyncOutlined spin aria-hidden="true" /> 正在刷新完整详情…
              </div>
            ) : null}
          </div>

          <div className="drawer-body">
            {error ? (
              <Notice
                tone="warn"
                title="完整详情未加载成功"
                action={
                  <Button size="small" icon={<SyncOutlined />} onClick={reload}>
                    重试
                  </Button>
                }
              >
                {describeError(error)}
                {!data ? ' 当前展示列表中的任务摘要，归档与备份信息可能不完整。' : ''}
              </Notice>
            ) : null}

            <Notice tone="info">
              任务由 AI 项目经理与多维表格同步写入，管理后台仅提供只读查看，不支持直接修改任务状态。
            </Notice>

            <section className="detail-section" aria-label="任务描述">
              <h3 className="detail-section__title">任务描述</h3>
              {task.description ? (
                <p className="detail-text">{task.description}</p>
              ) : (
                <p className="detail-empty">暂无任务描述。</p>
              )}
            </section>

            {task.resultNote ? (
              <section className="detail-section" aria-label="完成说明">
                <h3 className="detail-section__title">完成说明</h3>
                <div className="result-note">
                  <CheckCircleFilled aria-hidden="true" />
                  <div>
                    <div className="result-note__label">resultNote</div>
                    <p>{task.resultNote}</p>
                  </div>
                </div>
              </section>
            ) : null}

            <section className="detail-section" aria-label="任务信息">
              <h3 className="detail-section__title">任务信息</h3>
              <dl className="kv-grid">
                <Kv label="负责人">
                  <span className="person">
                    <Avatar name={task.ownerName} size={26} />
                    <span>{task.ownerName || '未分配'}</span>
                  </span>
                  {task.ownerOpenId ? <div className="kv__sub mono">{task.ownerOpenId}</div> : null}
                </Kv>
                <Kv label="当前状态">
                  <TaskStatusBadge status={task.status} size="sm" />
                </Kv>
                <Kv label="优先级">
                  <PriorityBadge priority={task.priority} size="sm" />
                </Kv>
                <Kv label="完成进度">
                  <div className="progress-inline">
                    <ProgressBar value={task.progress} tone={progressTone(task.status)} ariaLabel="任务完成进度" />
                    <span className="progress-inline__num">{task.progress}%</span>
                  </div>
                </Kv>
                <Kv label="开始时间">{task.startAt ? formatFullDate(task.startAt) : '未设置'}</Kv>
                <Kv label="截止时间">
                  {task.dueAt ? (
                    <span className="due-line">
                      <span>{formatFullDate(task.dueAt)}</span>
                      {task.dueState !== 'done' && task.dueState !== 'none' ? (
                        <DueBadge state={task.dueState} size="sm" />
                      ) : null}
                    </span>
                  ) : (
                    '未设置'
                  )}
                </Kv>
                <Kv label="完成时间">{task.completedAt ? formatFullDate(task.completedAt) : '—'}</Kv>
                <Kv label="创建时间">{formatFullDate(task.createdAt)}</Kv>
                <Kv label="最近更新">
                  {formatFullDate(task.updatedAt)}
                  <span className="kv__aside"> · {formatRelative(task.updatedAt)}</span>
                </Kv>
                {task.lastSyncedAt ? <Kv label="最近同步">{formatFullDate(task.lastSyncedAt)}</Kv> : null}
                {task.createdByName ? (
                  <Kv label="创建者">
                    {task.createdByName}
                    {task.createdByType ? <span className="kv__aside"> · {task.createdByType === 'ai' ? 'AI 抽取' : task.createdByType}</span> : null}
                  </Kv>
                ) : null}
              </dl>
            </section>

            <section className="detail-section" aria-label="来源与追溯">
              <h3 className="detail-section__title">来源与追溯</h3>
              <dl className="kv-grid">
                <Kv label="来源类型">
                  <Badge tone="neutral" icon={<LinkOutlined />} size="sm">
                    {sourceLabel(task.sourceType)}
                  </Badge>
                </Kv>
                <Kv label="来源引用" mono>
                  {task.sourceRef ? (
                    <span className="mono-inline">
                      <code className="mono">{task.sourceRef}</code>
                      <CopyButton text={task.sourceRef} label="复制来源引用" />
                    </span>
                  ) : (
                    '—'
                  )}
                </Kv>
                <Kv label="多维表格记录 ID" wide mono>
                  {task.bitableRecordId ? (
                    <span className="mono-inline">
                      <code className="mono">{task.bitableRecordId}</code>
                      <CopyButton text={task.bitableRecordId} label="复制多维表格记录 ID" />
                    </span>
                  ) : (
                    '—'
                  )}
                </Kv>
              </dl>
              <div className="quote-block">
                <div className="quote-block__label">来源摘录</div>
                {task.sourceExcerpt ? (
                  <blockquote>{task.sourceExcerpt}</blockquote>
                ) : (
                  <p className="detail-empty">暂无来源摘录。</p>
                )}
              </div>
              {task.tags && task.tags.length ? (
                <div className="tag-row" aria-label="任务标签">
                  {task.tags.map((tag) => (
                    <span className="tag" key={tag}>
                      #{tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>

            <section className="detail-section" aria-label="归档信息">
              <h3 className="detail-section__title">归档信息</h3>
              <dl className="kv-grid">
                <Kv label="归档状态">
                  <ArchiveStatusBadge status={task.archiveStatus} size="sm" />
                </Kv>
                <Kv label="保留到期">{task.retentionUntil ? formatFullDate(task.retentionUntil) : '—'}</Kv>
                <Kv label="剩余天数">
                  {task.daysRemaining === null || task.daysRemaining === undefined
                    ? '—'
                    : task.daysRemaining > 0
                      ? `${task.daysRemaining} 天`
                      : '已到期'}
                </Kv>
                <Kv label="归档时间">{task.archivedAt ? formatFullDate(task.archivedAt) : '—'}</Kv>
                <Kv label="归档批次" wide mono>
                  {task.archiveBatchId ? (
                    <span className="mono-inline">
                      <code className="mono">{task.archiveBatchId}</code>
                      <CopyButton text={task.archiveBatchId} label="复制归档批次" />
                    </span>
                  ) : (
                    '—'
                  )}
                </Kv>
                {task.archiveFilePath ? (
                  <Kv label="归档文件路径" wide mono>
                    <code className="mono mono-wrap">{task.archiveFilePath}</code>
                  </Kv>
                ) : null}
              </dl>

              {localBackup ? (
                <div className="backup-mini">
                  <div className="backup-mini__row">
                    <Badge tone={localBackup.available ? 'mint' : 'coral'} dot size="sm">
                      {localBackup.available ? '本地备份可用' : '本地备份不可用'}
                    </Badge>
                    <Badge tone={localBackup.verified ? 'mint' : 'amber'} size="sm">
                      {localBackup.verified ? 'SHA-256 校验通过' : '校验未通过或未知'}
                    </Badge>
                    <span className="backup-mini__size">{formatBytes(localBackup.size)}</span>
                  </div>
                  <p className="backup-mini__note">{localBackup.note || '暂无备份说明。'}</p>
                </div>
              ) : null}

              {task.status !== 'done' ? (
                <p className="detail-empty">
                  任务完成后进入保留期；保留期到期后先备份到本地并校验 SHA-256，确认无误再删除多维表格记录。
                </p>
              ) : null}

              {task.status === 'done' ? (
                <Link className="text-link detail-inline-link" to={`/archives?search=${encodeURIComponent(task.taskNo)}`} onClick={onClose}>
                  在历史存档中查看完整归档信息与下载
                  <ArrowRightOutlined aria-hidden="true" />
                </Link>
              ) : null}
            </section>

            <div className="drawer-foot">
              <span className="drawer-foot__note">
                <LockOutlined aria-hidden="true" /> 只读视图 · 数据来自 EADAF
                <span className="drawer-foot__updated">
                  <ClockCircleOutlined aria-hidden="true" /> 更新于 {formatDateTime(task.updatedAt)}
                </span>
              </span>
              <div className="drawer-foot__actions">
                <Button
                  onClick={() => {
                    onClose();
                    navigate(`/groups/${task.groupId}`);
                  }}
                >
                  查看项目群组
                </Button>
                <Button type="primary" onClick={onClose}>
                  关闭
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}

export function taskStatusText(status: TaskItem['status']): string {
  return TASK_STATUS_LABELS[status] ?? status;
}
