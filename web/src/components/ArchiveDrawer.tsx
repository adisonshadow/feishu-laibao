import { useEffect, useState } from 'react';
import { App, Button, Drawer } from 'antd';
import {
  CheckCircleFilled,
  ClockCircleOutlined,
  CloseCircleFilled,
  CloseOutlined,
  DownloadOutlined,
  ExclamationCircleFilled,
  FolderOpenOutlined,
  InboxOutlined,
  LinkOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  WarningFilled,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import type { ArchiveBatchItem, LocalBackupInfo, TaskItem } from '@shared/types';
import { SOURCE_TYPE_LABELS } from '@shared/constants';
import { describeError, downloadArchiveFile, getArchiveDetail } from '@/api';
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
  formatBytes,
  formatDateTime,
  formatFullDate,
  formatRecentRelative,
  shortHash,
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

function buildStatusCallout(
  task: TaskItem,
  batch: ArchiveBatchItem | null,
  backup: LocalBackupInfo | null,
  nowMs: number,
): StatusCallout {
  const due = task.retentionUntil ? (toMillis(task.retentionUntil) ?? Number.POSITIVE_INFINITY) <= nowMs : false;

  if (task.archiveStatus === 'archive_failed') {
    return {
      tone: 'danger',
      title: '归档失败，尚未生成可信的本地归档',
      text: batch?.errorMessage
        ? `归档批次错误：${batch.errorMessage}。请结合下方归档批次与自动化运行记录排查，等待下次扫描重试或人工恢复。`
        : '未找到成功的归档批次记录。请检查归档批次与运行记录，等待下次归档扫描重试；在问题解决前，请保留原多维表格记录。',
    };
  }

  if (task.archiveStatus === 'archived') {
    if (!backup || !backup.available) {
      return {
        tone: 'danger',
        title: '已标记为归档，但本地备份不可用',
        text: `${backup?.note || '未找到本地归档备份信息'}。该任务已标记为归档，原多维表格记录可能已被删除；请尽快检查归档卷或从备份恢复，不要仅依赖原记录。`,
      };
    }
    if (!backup.verified) {
      return {
        tone: 'warn',
        title: '已标记为归档，但本地文件校验未通过',
        text: `${backup.note || '本地文件存在，但 SHA-256 与归档记录不一致'}。仍可下载文件用于人工核对；请核对归档批次中的 SHA-256 并检查归档卷完整性。`,
      };
    }
    if (batch && batch.deleteFailedCount > 0) {
      return {
        tone: 'warn',
        title: '本地备份已通过校验，但多维表格记录未全部删除',
        text: `归档批次记录显示：成功删除 ${batch.deletedBitableCount} 条，失败 ${batch.deleteFailedCount} 条。请登录多维表格核对原记录，避免重复或遗留。`,
      };
    }
    return {
      tone: 'success',
      title: '本地归档完整，SHA-256 校验一致',
      text: batch
        ? `归档批次 ${batch.batchKey} 已完成本地备份与校验；多维表格已删除 ${batch.deletedBitableCount} 条记录，失败 ${batch.deleteFailedCount} 条。本地归档文件可随时下载。`
        : '本地归档文件存在且 SHA-256 校验一致；未找到对应的归档批次明细，建议核对自动化记录。',
    };
  }

  if (task.archiveStatus === 'retained') {
    if (due) {
      return {
        tone: 'warn',
        title: '保留期已到，等待归档扫描',
        text: `任务已完成，保留期至 ${formatFullDate(task.retentionUntil)}。下一次归档扫描（每日 03:00）会先备份本地并校验，确认无误后再删除多维表格记录；当前原记录仍在多维表格中。`,
      };
    }
    return {
      tone: 'info',
      title: '任务仍在保留期内，尚未生成本地归档文件',
      text: `任务完成于 ${formatFullDate(task.completedAt)}，保留期至 ${formatFullDate(task.retentionUntil)}${
        typeof task.daysRemaining === 'number' ? `（剩余 ${task.daysRemaining} 天）` : ''
      }。到期后将先备份本地并校验 SHA-256，再删除多维表格记录。`,
    };
  }

  return {
    tone: 'info',
    title: '该记录尚未进入归档流程',
    text: '当前未找到归档状态信息，请稍后刷新页面，或前往项目任务查看任务详情。',
  };
}

function buildTimeline(
  task: TaskItem,
  batch: ArchiveBatchItem | null,
  backup: LocalBackupInfo | null,
  nowMs: number,
): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const dueReached = task.retentionUntil ? (toMillis(task.retentionUntil) ?? Number.POSITIVE_INFINITY) <= nowMs : false;

  events.push({
    key: 'completed',
    tone: 'done',
    title: '任务完成',
    time: task.completedAt,
    description: '任务被标记为已完成，进入保留期；完成说明与来源摘录随归档一起保存。',
  });

  events.push({
    key: 'retention',
    tone: dueReached ? 'done' : 'pending',
    title: '保留期到期',
    time: task.retentionUntil,
    description: dueReached ? '到达保留期节点，归档任务开始处理。' : '保留期内多维表格记录保持可用，不会被提前删除。',
  });

  if (task.archiveStatus === 'archived') {
    const backupOk = Boolean(backup && backup.available && backup.verified);
    events.push({
      key: 'backup',
      tone: backupOk ? 'done' : 'warn',
      title: '本地备份并校验 SHA-256',
      time: batch?.startedAt || task.archivedAt,
      description: backup ? backup.note || '已写入本地归档文件并校验。' : '未找到本地备份信息，请检查归档卷。',
    });
    events.push({
      key: 'cleanup',
      tone: batch && batch.deleteFailedCount > 0 ? 'warn' : 'done',
      title: batch && batch.deleteFailedCount > 0 ? '删除多维表格记录（部分失败）' : '删除多维表格记录',
      time: batch?.finishedAt || task.archivedAt,
      description: batch
        ? `成功删除 ${batch.deletedBitableCount} 条，失败 ${batch.deleteFailedCount} 条。`
        : '未找到归档批次的删除明细。',
    });
    events.push({
      key: 'archived',
      tone: 'done',
      title: '归档完成',
      time: task.archivedAt || batch?.finishedAt,
      description: batch ? `归档批次 ${batch.batchKey}` : '任务已标记为已归档。',
    });
  } else if (task.archiveStatus === 'archive_failed') {
    events.push({
      key: 'failed',
      tone: 'danger',
      title: '归档失败',
      time: batch?.finishedAt || task.updatedAt,
      description: batch?.errorMessage || '归档流程失败，等待重试或人工排查。',
    });
  } else {
    events.push({
      key: 'scheduled',
      tone: 'pending',
      title: '等待归档扫描',
      time: null,
      description: '每日 03:00 扫描到期任务：先备份本地并校验 SHA-256，再删除多维表格记录。',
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
  const { message } = App.useApp();
  const { data, error, loading, reload } = useApi(() => getArchiveDetail(archiveId as string), [archiveId], {
    enabled: open && Boolean(archiveId),
  });
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    setDownloadError(null);
    setDownloading(false);
  }, [archiveId, open]);

  const task = data?.task ?? initialTask ?? null;
  const backup = data?.localBackup ?? null;
  const batch = data?.archiveBatch ?? null;
  const detailReady = Boolean(data);

  const handleDownload = async () => {
    if (!archiveId || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const { fileName } = await downloadArchiveFile(archiveId);
      message.success(`已开始下载 ${fileName}`);
    } catch (err) {
      const text = describeError(err);
      setDownloadError(text);
      message.error(`下载失败：${text}`);
    } finally {
      setDownloading(false);
    }
  };

  const nowMs = Date.now();
  const callout = task && detailReady ? buildStatusCallout(task, batch, backup, nowMs) : null;
  const events = task && detailReady ? buildTimeline(task, batch, backup, nowMs) : [];
  const backupAvailable = Boolean(backup?.available);
  const batchMeta = batch ? batchStatusMeta(batch.status) : null;
  const backupVerifiedLabel = backup ? (backup.available ? (backup.verified ? '本地校验通过' : '本地校验未通过') : '本地校验未知') : '本地校验未知';

  const downloadButton = backupAvailable ? (
    <Button
      type="primary"
      icon={<DownloadOutlined />}
      loading={downloading}
      onClick={() => void handleDownload()}
      className="callout-download"
    >
      下载本地归档文件
    </Button>
  ) : null;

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
                {!data ? ' 当前展示列表摘要，本地备份与归档批次信息暂不可用。' : ''}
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
                <Notice tone={callout.tone} title={callout.title} action={downloadButton}>
                  {callout.text}
                </Notice>
                {downloadError ? (
                  <Notice
                    tone="danger"
                    title="本地归档文件下载失败"
                    action={
                      backupAvailable ? (
                        <Button size="small" icon={<DownloadOutlined />} loading={downloading} onClick={() => void handleDownload()}>
                          重试下载
                        </Button>
                      ) : undefined
                    }
                  >
                    {downloadError}
                  </Notice>
                ) : null}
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
                            <Badge tone={batch.fileExists ? 'mint' : 'coral'} icon={batch.fileExists ? <CheckCircleFilled /> : <ExclamationCircleFilled />} size="sm">
                              {batch.fileExists ? '归档文件存在' : '归档文件缺失'}
                            </Badge>
                            <Badge tone={backup?.verified ? 'mint' : 'amber'} size="sm">
                              {backup?.verified ? '本地校验通过' : backupVerifiedLabel}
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
                        <Kv label="文件名" wide mono>
                          {batch.fileName ? (
                            <span className="mono-inline">
                              <code className="mono mono-wrap">{batch.fileName}</code>
                              <CopyButton text={batch.fileName} label="复制文件名" />
                            </span>
                          ) : (
                            '—'
                          )}
                        </Kv>
                        <Kv label="文件路径" wide mono>
                          {batch.filePath ? (
                            <span className="mono-inline">
                              <code className="mono mono-wrap">{batch.filePath}</code>
                              <CopyButton text={batch.filePath} label="复制文件路径" />
                            </span>
                          ) : (
                            '—'
                          )}
                        </Kv>
                        <Kv label="文件 SHA-256" wide mono>
                          {batch.fileSha256 ? (
                            <span className="mono-inline mono-inline--top">
                              <code className="mono mono-wrap hash-full">{batch.fileSha256}</code>
                              <CopyButton text={batch.fileSha256} label="复制 SHA-256" successText="已复制 SHA-256" />
                            </span>
                          ) : (
                            '—'
                          )}
                        </Kv>
                        <Kv label="文件大小">{formatBytes(batch.fileSize)}</Kv>
                        <Kv label="任务 / 文件数">
                          {batch.taskCount} 条任务 · {batch.fileCount} 个文件
                        </Kv>
                        <Kv label="删除结果">
                          <span className={batch.deleteFailedCount > 0 ? 'tone-coral' : undefined}>
                            成功 {batch.deletedBitableCount} 条 · 失败 {batch.deleteFailedCount} 条
                          </span>
                        </Kv>
                        <Kv label="开始时间">{batch.startedAt ? formatFullDate(batch.startedAt) : '—'}</Kv>
                        <Kv label="结束时间">{batch.finishedAt ? formatFullDate(batch.finishedAt) : '—'}</Kv>
                        <Kv label="归档文件是否存在">
                          {batch.fileExists ? '存在' : '缺失'}
                        </Kv>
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
                        <p>任务可能仍在保留期，或归档在创建批次前失败。归档完成后会在这里显示批次标识、文件哈希与删除结果。</p>
                      </div>
                    </div>
                  )}
                </section>

                <section className="detail-section" aria-label="本地备份状态">
                  <h3 className="detail-section__title">本地备份状态</h3>
                  {backup ? (
                    <div className={cn('subcard', 'backup-card', backup.available && backup.verified ? 'backup-card--ok' : 'backup-card--warn')}>
                      <SubcardHead
                        icon={<SafetyCertificateOutlined />}
                        title="本地归档文件"
                        badges={
                          <>
                            <Badge tone={backup.available ? 'mint' : 'coral'} dot size="sm">
                              {backup.available ? '文件可用' : '文件不可用'}
                            </Badge>
                            <Badge tone={backup.verified ? 'mint' : 'amber'} icon={backup.verified ? <CheckCircleFilled /> : <ExclamationCircleFilled />} size="sm">
                              {backup.verified ? 'SHA-256 校验一致' : 'SHA-256 校验未通过'}
                            </Badge>
                          </>
                        }
                      />
                      <p className={cn('subcard__note', !backup.available && 'subcard__note--danger', backup.available && !backup.verified && 'subcard__note--warn')}>
                        {backup.note || '暂无本地备份说明。'}
                      </p>
                      <dl className="kv-grid kv-grid--compact">
                        <Kv label="本地文件路径" wide mono>
                          {backup.filePath ? (
                            <span className="mono-inline mono-inline--top">
                              <code className="mono mono-wrap">{backup.filePath}</code>
                              <CopyButton text={backup.filePath} label="复制本地文件路径" />
                            </span>
                          ) : (
                            '—'
                          )}
                        </Kv>
                        <Kv label="记录 SHA-256" wide mono>
                          {backup.sha256 ? (
                            <span className="mono-inline mono-inline--top">
                              <code className="mono mono-wrap hash-full">{backup.sha256}</code>
                              <CopyButton text={backup.sha256} label="复制 SHA-256" successText="已复制 SHA-256" />
                            </span>
                          ) : (
                            '缺少可比对的哈希'
                          )}
                        </Kv>
                        <Kv label="文件大小">{formatBytes(backup.size)}</Kv>
                        <Kv label="可用性">
                          {backup.available ? '可读取、可下载' : '不可读取'}
                        </Kv>
                        <Kv label="校验结果">
                          {backup.verified ? '一致（verified = true）' : backup.available ? '不一致（verified = false）' : '未通过 / 不可校验'}
                        </Kv>
                      </dl>
                      {backup.available ? (
                        <div className="subcard__actions">
                          <Button icon={<DownloadOutlined />} loading={downloading} onClick={() => void handleDownload()}>
                            下载本地归档文件
                          </Button>
                          <span className="subcard__hint">下载为 JSONL 归档快照，下载动作会记录审计日志。</span>
                        </div>
                      ) : (
                        <Notice tone="warn" title="本地归档文件当前不可下载">
                          {backup.note || '归档文件缺失或不可读'}。请检查归档目录与数据卷，必要时从备份恢复；不要仅依赖已可能删除的多维表格记录。
                        </Notice>
                      )}
                      {backup.available && !backup.verified ? (
                        <Notice tone="warn" title="校验未通过，请人工核对">
                          文件存在但 SHA-256 与归档记录不一致。仍可下载文件用于人工核对，但在确认完整性前请勿将其视为可信归档。
                        </Notice>
                      ) : null}
                    </div>
                  ) : (
                    <div className="subcard subcard--empty">
                      <span className="subcard__empty-icon" aria-hidden="true">
                        <FolderOpenOutlined />
                      </span>
                      <div>
                        <div className="subcard__empty-title">暂无本地备份信息</div>
                        <p>
                          {task.archiveStatus === 'retained'
                            ? '任务仍在保留期内，归档扫描尚未执行，因此还没有本地归档文件。'
                            : '未找到该任务的本地备份记录。若状态已标记为已归档，请检查归档卷与批次记录。'}
                        </p>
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
                <LockOutlined aria-hidden="true" /> 只读存档 · 数据来自 EADAF 与本地归档卷
                {backup?.sha256 ? <span className="drawer-foot__updated mono"> · {shortHash(backup.sha256, 12)}</span> : null}
              </span>
              <div className="drawer-foot__actions">
                {backup?.available ? (
                  <Button icon={<DownloadOutlined />} loading={downloading} onClick={() => void handleDownload()}>
                    下载归档文件
                  </Button>
                ) : null}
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
