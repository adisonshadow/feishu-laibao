import { Button, Drawer } from 'antd';
import {
  CheckCircleFilled,
  ClockCircleOutlined,
  CloseCircleFilled,
  CloseOutlined,
  ExclamationCircleFilled,
  InboxOutlined,
  LinkOutlined,
  LockOutlined,
  SyncOutlined,
  WarningFilled,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import type { ArchiveBatchItem, TaskItem } from '@shared/types';
import { SOURCE_TYPE_LABELS } from '@shared/constants';
import { describeError, getArchiveDetail } from '@/api';
import { useApi } from '@/hooks/useApi';
import {
  ArchiveStatusBadge,
  Avatar,
  Badge,
  CopyButton,
  ErrorState,
  Kv,
  Notice,
  PriorityBadge,
  ProgressBar,
  Sk,
  TaskStatusBadge,
} from '@/components/ui';
import type { NoticeTone, Tone } from '@/components/ui';
import { cn } from '@/utils/misc';
import {
  formatDateTime,
  formatFullDate,
  formatRecentRelative,
  toMillis,
  truncateMiddle,
} from '@/utils/time';

interface ArchiveDrawerProps {
  archiveId: string | null;
  open: boolean;
  initialTask?: TaskItem | null;
  onClose: () => void;
}

interface TimelineEvent {
  key: string;
  tone: 'done' | 'pending' | 'warn' | 'danger';
  title: string;
  time?: string | null;
  description?: string;
}

interface StatusCallout {
  tone: NoticeTone;
  title: string;
  text: string;
}

const BATCH_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  completed: { label: '批次已完成', tone: 'mint' },
  succeeded: { label: '批次已完成', tone: 'mint' },
  failed: { label: '批次失败', tone: 'coral' },
  running: { label: '批次处理中', tone: 'primary' },
  partial: { label: '部分成功', tone: 'amber' },
  pending: { label: '待处理', tone: 'slate' },
};

function batchStatusMeta(status: string): { label: string; tone: Tone } {
  return BATCH_STATUS_META[status] ?? { label: status ? `批次状态：${status}` : '状态未知', tone: 'neutral' };
}

function triggerLabel(value: string): string {
  if (value === 'schedule') return '定时调度';
  if (value === 'manual') return '手动触发';
  if (value === 'admin') return '管理员触发';
  return value || '—';
}

function sourceLabel(sourceType: string): string {
  return SOURCE_TYPE_LABELS[sourceType] ?? (sourceType || '未知来源');
}

function buildStatusCallout(task: TaskItem, batch: ArchiveBatchItem | null, nowMs: number): StatusCallout {
  const due = task.retentionUntil ? (toMillis(task.retentionUntil) ?? Number.POSITIVE_INFINITY) <= nowMs : false;

  if (task.archiveStatus === 'archive_failed') {
    return {
      tone: 'danger',
      title: '从多维表格删除失败，等待下次重试',
      text: batch?.errorMessage
        ? `归档批次错误：${batch.errorMessage}。EADAF 中的任务记录完整保留，下一次归档扫描会自动重试删除。`
        : '未找到成功的归档批次记录。EADAF 中的任务记录完整保留，下一次归档扫描会自动重试；也可在自动化页手动运行归档扫描。',
    };
  }

  if (task.archiveStatus === 'archived') {
    if (batch && batch.deleteFailedCount > 0) {
      return {
        tone: 'warn',
        title: '已归档，但有多维表格记录未删除',
        text: `归档批次显示：成功删除 ${batch.deletedBitableCount} 条，失败 ${batch.deleteFailedCount} 条。失败的记录已标记为「归档失败」，下次扫描会重试；EADAF 中任务记录不受影响。`,
      };
    }
    return {
      tone: 'success',
      title: '已从多维表格删除任务记录',
      text: batch
        ? `归档批次 ${batch.batchKey}：成功删除 ${batch.deletedBitableCount} 条多维表格记录。EADAF（来报）长期保留该任务，可随时检索与导出。`
        : '该任务已从多维表格删除；EADAF（来报）长期保留该任务，可随时检索与导出。',
    };
  }

  if (task.archiveStatus === 'retained') {
    if (due) {
      return {
        tone: 'warn',
        title: '保留期已到，等待下一次归档扫描',
        text: `任务已完成，多维表格保留期至 ${formatFullDate(task.retentionUntil)}。下一次归档扫描（每日 03:00）会直接从多维表格删除该任务记录；EADAF 中的任务不受影响。`,
      };
    }
    return {
      tone: 'info',
      title: '任务仍在多维表格保留期内',
      text: `任务完成于 ${formatFullDate(task.completedAt)}，多维表格保留期至 ${formatFullDate(task.retentionUntil)}${
        typeof task.daysRemaining === 'number' ? `（剩余 ${task.daysRemaining} 天）` : ''
      }。到期后调度器会直接从多维表格删除该任务记录；EADAF（来报）长期保存该任务。`,
    };
  }

  return {
    tone: 'info',
    title: '该记录尚未进入归档流程',
    text: '当前未找到归档状态信息，请稍后刷新页面，或前往项目任务查看任务详情。',
  };
}

function buildTimeline(task: TaskItem, batch: ArchiveBatchItem | null, nowMs: number): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const dueReached = task.retentionUntil ? (toMillis(task.retentionUntil) ?? Number.POSITIVE_INFINITY) <= nowMs : false;

  events.push({
    key: 'completed',
    tone: 'done',
    title: '任务完成',
    time: task.completedAt,
    description: '任务被标记为已完成；EADAF（来报）长期保存该任务，多维表格中进入保留期。',
  });

  events.push({
    key: 'retention',
    tone: dueReached ? 'done' : 'pending',
    title: '保留期到期',
    time: task.retentionUntil,
    description: dueReached ? '到达保留期节点，等待归档扫描从多维表格删除记录。' : '保留期内多维表格记录保持可用，不会被提前删除。',
  });

  if (task.archiveStatus === 'archived') {
    events.push({
      key: 'cleanup',
      tone: batch && batch.deleteFailedCount > 0 ? 'warn' : 'done',
      title: '从多维表格删除任务记录',
      time: batch?.finishedAt || task.archivedAt,
      description: batch
        ? `成功删除 ${batch.deletedBitableCount} 条，失败 ${batch.deleteFailedCount} 条；EADAF 中的任务不受影响。`
        : '未找到归档批次的删除明细；EADAF 中的任务不受影响。',
    });
    events.push({
      key: 'archived',
      tone: 'done',
      title: '归档完成',
      time: task.archivedAt || batch?.finishedAt,
      description: batch ? `归档批次 ${batch.batchKey}（仅记录删除批次与时间）` : '已标记为已归档；EADAF 中任务记录保留。',
    });
  } else if (task.archiveStatus === 'archive_failed') {
    events.push({
      key: 'failed',
      tone: 'danger',
      title: '从多维表格删除失败',
      time: batch?.finishedAt || task.updatedAt,
      description: batch?.errorMessage || '等待下次扫描重试或人工排查；EADAF 中的任务保留。',
    });
  } else {
    events.push({
      key: 'scheduled',
      tone: 'pending',
      title: '等待归档扫描',
      time: null,
      description: '每日 03:00 扫描到期任务：直接从多维表格删除任务记录；EADAF 任务长期保留。',
    });
  }

  return events;
}

const TIMELINE_ICON: Record<TimelineEvent['tone'], ReactNode> = {
  done: <CheckCircleFilled />,
  pending: <ClockCircleOutlined />,
  warn: <WarningFilled />,
  danger: <CloseCircleFilled />,
};

function ArchiveDrawerSkeleton() {
  return (
    <div className="drawer" role="status" aria-label="正在加载归档详情">
      <div className="drawer-hero drawer-hero--skeleton">
        <div className="drawer-hero__top">
          <Sk w={146} h={12} />
          <Sk w={32} h={32} r={16} />
        </div>
        <Sk w="74%" h={28} r={9} style={{ marginTop: 22 }} />
        <Sk w="50%" h={12} style={{ marginTop: 16 }} />
        <div className="sk-badge-row">
          <Sk w={92} h={24} r={12} />
          <Sk w={72} h={24} r={12} />
          <Sk w={112} h={24} r={12} />
        </div>
      </div>
      <div className="drawer-body">
        <Sk w="100%" h={92} r={14} />
        <div style={{ marginTop: 26 }}>
          <Sk w={96} h={15} />
          <Sk w="100%" h={11} style={{ marginTop: 14 }} />
          <Sk w="78%" h={11} style={{ marginTop: 9 }} />
        </div>
        <Sk w="100%" h={176} r={14} style={{ marginTop: 26 }} />
        <Sk w="100%" h={216} r={14} style={{ marginTop: 18 }} />
      </div>
    </div>
  );
}

function SubcardHead({
  icon,
  title,
  badges,
}: {
  icon: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
}) {
  return (
    <div className="subcard__head">
      <div className="subcard__title-row">
        <span className="subcard__icon" aria-hidden="true">
          {icon}
        </span>
        <h4 className="subcard__title">{title}</h4>
      </div>
      {badges ? <div className="badge-row">{badges}</div> : null}
    </div>
  );
}

export function ArchiveDrawer({ archiveId, open, initialTask, onClose }: ArchiveDrawerProps) {
  const { data, error, loading, reload } = useApi(() => getArchiveDetail(archiveId as string), [archiveId], {
    enabled: open && Boolean(archiveId),
  });

  const task = data?.task ?? initialTask ?? null;
  const batch = data?.archiveBatch ?? null;
  const detailReady = Boolean(data);

  const nowMs = Date.now();
  const callout = task && detailReady ? buildStatusCallout(task, batch, nowMs) : null;
  const events = task && detailReady ? buildTimeline(task, batch, nowMs) : [];
  const batchMeta = batch ? batchStatusMeta(batch.status) : null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="right"
      size="min(700px, 100vw)"
      closable={false}
      styles={{ body: { padding: 0 } }}
      className="detail-drawer archive-drawer"
    >
      {!task ? (
        loading ? (
          <ArchiveDrawerSkeleton />
        ) : error ? (
          <div className="drawer-error">
            <ErrorState
              error={error}
              title="归档详情加载失败"
              onRetry={reload}
              extra={
                <Button onClick={onClose} icon={<CloseOutlined />}>
                  关闭
                </Button>
              }
            />
          </div>
        ) : (
          <ArchiveDrawerSkeleton />
        )
      ) : (
        <div className="drawer">
          <div className="drawer-hero">
            <div className="drawer-hero__grid" aria-hidden="true" />
            <div className="drawer-hero__glow" aria-hidden="true" />
            <div className="drawer-hero__top">
              <span className="eyebrow eyebrow--light">
                <span className="eyebrow__mark" aria-hidden="true" />
                ARCHIVE · {task.taskNo}
              </span>
              <button type="button" className="drawer-close" aria-label="关闭归档详情" onClick={onClose}>
                <CloseOutlined />
              </button>
            </div>
            <h2 className="drawer-hero__title">{task.title}</h2>
            <div className="drawer-hero__meta">
              {task.groupId ? (
                <span>{task.projectName || '未命名项目'}</span>
              ) : (
                <span>{task.projectName || '未命名项目'}</span>
              )}
              {task.groupName ? (
                <>
                  <span className="drawer-hero__sep" aria-hidden="true" />
                  <span>{task.groupName}</span>
                </>
              ) : null}
              <span className="drawer-hero__sep" aria-hidden="true" />
              <span>
                <ClockCircleOutlined aria-hidden="true" /> 完成于 {formatDateTime(task.completedAt)}
              </span>
            </div>
            <div className="drawer-hero__badges">
              <ArchiveStatusBadge status={task.archiveStatus} />
              <PriorityBadge priority={task.priority} />
              <Badge tone="neutral" icon={<LockOutlined />}>
                只读存档
              </Badge>
            </div>
            {loading ? (
              <div className="drawer-hero__syncing" role="status">
                <SyncOutlined spin aria-hidden="true" /> 正在刷新归档详情…
              </div>
            ) : null}
          </div>

          <div className="drawer-body">
            {error ? (
              <Notice
                tone="warn"
                title="归档详情刷新失败"
                action={
                  <Button size="small" icon={<SyncOutlined />} onClick={reload}>
                    重试
                  </Button>
                }
              >
                {describeError(error)}
                {!data ? ' 当前展示列表摘要，归档批次信息暂不可用。' : ''}
              </Notice>
            ) : null}

            {!detailReady && loading ? (
              <>
                <Sk w="100%" h={92} r={14} />
                <div style={{ marginTop: 26 }}>
                  <Sk w={96} h={15} />
                  <Sk w="100%" h={11} style={{ marginTop: 14 }} />
                  <Sk w="78%" h={11} style={{ marginTop: 9 }} />
                </div>
                <Sk w="100%" h={176} r={14} style={{ marginTop: 26 }} />
              </>
            ) : null}

            {callout ? (
              <div className="archive-callout">
                <Notice tone={callout.tone} title={callout.title}>
                  {callout.text}
                </Notice>
              </div>
            ) : null}

            {detailReady && task ? (
              <>
                <section className="detail-section" aria-label="完成摘要">
                  <h3 className="detail-section__title">完成摘要</h3>
                  {task.resultNote ? (
                    <div className="result-note">
                      <CheckCircleFilled aria-hidden="true" />
                      <div>
                        <div className="result-note__label">完成说明 · resultNote</div>
                        <p>{task.resultNote}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="detail-empty">未填写完成说明。</p>
                  )}
                  {task.description ? (
                    <div className="detail-subblock">
                      <div className="detail-sublabel">任务描述</div>
                      <p className="detail-text">{task.description}</p>
                    </div>
                  ) : null}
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

                <section className="detail-section" aria-label="任务快照">
                  <h3 className="detail-section__title">任务快照</h3>
                  <dl className="kv-grid">
                    <Kv label="负责人">
                      <span className="person">
                        <Avatar name={task.ownerName} size={26} />
                        <span>{task.ownerName || '未分配'}</span>
                      </span>
                      {task.ownerOpenId ? <div className="kv__sub mono">{task.ownerOpenId}</div> : null}
                    </Kv>
                    <Kv label="优先级">
                      <PriorityBadge priority={task.priority} size="sm" />
                    </Kv>
                    <Kv label="最终状态">
                      <TaskStatusBadge status={task.status} size="sm" />
                    </Kv>
                    <Kv label="完成进度">
                      <div className="progress-inline">
                        <ProgressBar value={task.progress} tone="mint" ariaLabel="任务完成进度" />
                        <span className="progress-inline__num">{task.progress}%</span>
                      </div>
                    </Kv>
                    <Kv label="开始时间">{task.startAt ? formatFullDate(task.startAt) : '未设置'}</Kv>
                    <Kv label="截止时间">{task.dueAt ? formatFullDate(task.dueAt) : '未设置'}</Kv>
                    <Kv label="完成时间">{formatFullDate(task.completedAt)}</Kv>
                    <Kv label="保留到期">{formatFullDate(task.retentionUntil)}</Kv>
                  </dl>
                </section>

                <section className="detail-section" aria-label="来源与原始记录">
                  <h3 className="detail-section__title">来源与原始记录</h3>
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
                    <Kv label="原多维表格记录 ID" wide mono>
                      {task.bitableRecordId ? (
                        <span className="mono-inline">
                          <code className="mono">{task.bitableRecordId}</code>
                          <CopyButton text={task.bitableRecordId} label="复制多维表格记录 ID" />
                        </span>
                      ) : (
                        '未记录'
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
                  <p className="detail-fineprint">
                    <InboxOutlined aria-hidden="true" /> 归档成功后原多维表格记录会按批次删除；这里保留原记录 ID、来源摘录与完成说明，用于长期追溯。
                  </p>
                </section>

                <section className="detail-section" aria-label="归档批次">
                  <h3 className="detail-section__title">归档批次</h3>
                  {batch ? (
                    <div className="subcard">
                      <SubcardHead
                        icon={<InboxOutlined />}
                        title={
                          <span className="mono-inline">
                            <span className="mono subcard__mono-title">{truncateMiddle(batch.batchKey, 38)}</span>
                            <CopyButton text={batch.batchKey} label="复制批次标识" successText="已复制批次标识" />
                          </span>
                        }
                        badges={
                          <>
                            <Badge tone={batchMeta?.tone ?? 'neutral'} size="sm">
                              {batchMeta?.label ?? batch.status}
                            </Badge>
                          </>
                        }
                      />
                      <dl className="kv-grid kv-grid--compact">
                        <Kv label="批次标识 batchKey" wide mono>
                          <span className="mono-inline">
                            <code className="mono">{batch.batchKey}</code>
                            <CopyButton text={batch.batchKey} label="复制批次标识" />
                          </span>
                        </Kv>
                        <Kv label="项目群 / 范围">
                          {batch.groupName || '全部群组'}
                          <span className="kv__aside"> · {batch.scope === 'all' ? '全量范围' : batch.scope || '—'}</span>
                        </Kv>
                        <Kv label="触发方式">{triggerLabel(batch.triggeredBy)}</Kv>
                        <Kv label="任务数">{batch.taskCount} 条已完成任务</Kv>
                        <Kv label="删除结果">
                          <span className={batch.deleteFailedCount > 0 ? 'tone-coral' : undefined}>
                            成功 {batch.deletedBitableCount} 条 · 失败 {batch.deleteFailedCount} 条
                          </span>
                        </Kv>
                        <Kv label="开始时间">{batch.startedAt ? formatFullDate(batch.startedAt) : '—'}</Kv>
                        <Kv label="结束时间">{batch.finishedAt ? formatFullDate(batch.finishedAt) : '—'}</Kv>
                      </dl>
                      {batch.errorMessage ? (
                        <div className="form-error" role="alert">
                          <ExclamationCircleFilled aria-hidden="true" />
                          <span>批次错误：{batch.errorMessage}</span>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="subcard subcard--empty">
                      <span className="subcard__empty-icon" aria-hidden="true">
                        <InboxOutlined />
                      </span>
                      <div>
                        <div className="subcard__empty-title">暂无归档批次记录</div>
                        <p>任务可能仍在保留期，或归档在创建批次前失败。归档完成后会在这里显示批次标识与删除结果。</p>
                      </div>
                    </div>
                  )}
                </section>

                <section className="detail-section" aria-label="归档时间线">
                  <h3 className="detail-section__title">时间线</h3>
                  <ol className="timeline">
                    {events.map((event) => {
                      const relative = formatRecentRelative(event.time);
                      return (
                        <li className={cn('timeline__item', `timeline__item--${event.tone}`)} key={event.key}>
                          <span className="timeline__marker" aria-hidden="true">
                            {TIMELINE_ICON[event.tone]}
                          </span>
                          <div className="timeline__body">
                            <div className="timeline__head">
                              <span className="timeline__title">{event.title}</span>
                              {event.time ? (
                                <time className="timeline__time" dateTime={event.time} title={formatFullDate(event.time)}>
                                  {formatFullDate(event.time)}
                                  {relative ? <span className="timeline__rel"> · {relative}</span> : null}
                                </time>
                              ) : (
                                <span className="timeline__time timeline__time--pending">待执行</span>
                              )}
                            </div>
                            {event.description ? <p className="timeline__desc">{event.description}</p> : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              </>
            ) : null}

            <div className="drawer-foot">
              <span className="drawer-foot__note">
                <LockOutlined aria-hidden="true" /> 只读存档 · 数据来自 EADAF；归档仅删除多维表格记录，EADAF 长期保留
              </span>
              <div className="drawer-foot__actions">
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
