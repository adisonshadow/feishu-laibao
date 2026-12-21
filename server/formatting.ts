import type {
  ArchiveBatchItem,
  AuditLogItem,
  GroupItem,
  GroupStats,
  JobRunItem,
  TaskItem,
  TaskStatus,
  WeeklyBriefItem,
} from '../shared/types';
import { addDaysIso, toIso } from './time';

export type Row = Record<string, any>;

export function s(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  return String(value);
}

export function trimmed(value: unknown, fallback = ''): string {
  return s(value, fallback).trim();
}

export function toInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function toNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

export function parseJsonObject(value: unknown): Record<string, any> | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** 列表型 JSON 字段在 EADAF 中以 {"items":[...]} 存放；兼容数组与历史字符串。 */
export function parseJsonList(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.items)) return parsed.items;
    } catch {
      /* ignore */
    }
    return [];
  }
  if (value && typeof value === 'object' && Array.isArray((value as any).items)) return (value as any).items;
  return [];
}

export function packJsonList(items: unknown[]): { items: unknown[] } {
  return { items: Array.isArray(items) ? items : [] };
}

export function strList(value: unknown): string[] {
  return parseJsonList(value)
    .map((item) => (typeof item === 'string' ? item : item && typeof item === 'object' ? JSON.stringify(item) : String(item ?? '')))
    .map((item) => item.trim())
    .filter(Boolean);
}

const TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const ARCHIVE_STATUSES = ['none', 'retained', 'archived', 'archive_failed'];

export function normalizeTaskStatus(value: unknown): TaskStatus {
  const text = s(value);
  return (TASK_STATUSES.includes(text as TaskStatus) ? text : 'todo') as TaskStatus;
}

export function normalizePriority(value: unknown): 'low' | 'medium' | 'high' | 'urgent' {
  const text = s(value);
  return (PRIORITIES.includes(text) ? text : 'medium') as 'low' | 'medium' | 'high' | 'urgent';
}

export interface RuntimeRules {
  reminderLeadHours: number;
  archiveRetentionDays: number;
  timezone: string;
}

export interface GroupLookup {
  name: string;
  projectName: string;
  chatId: string;
}

export function mapTask(
  row: Row,
  groupsById: Map<string, GroupLookup>,
  rules: RuntimeRules,
  now: Date = new Date(),
): TaskItem {
  const status = normalizeTaskStatus(row.status);
  const id = s(row.id);
  const createdAt = toIso(row.created_at) || toIso(row.createdAt) || now.toISOString();
  // 业务层 lastModifiedAt 优先：EADAF PATCH 不刷新平台 updated_at；阶段二任务写入时须同步维护该字段。
  const updatedAt = toIso(row.lastModifiedAt) || toIso(row.updated_at) || toIso(row.updatedAt) || createdAt;
  let completedAt = toIso(row.completedAt);
  if (!completedAt && status === 'done') completedAt = updatedAt;
  if (status !== 'done' && status !== 'cancelled') completedAt = null;

  let archiveStatus = s(row.archiveStatus, 'none');
  if (status === 'done') {
    if (!ARCHIVE_STATUSES.includes(archiveStatus) || archiveStatus === 'none') archiveStatus = 'retained';
  } else {
    archiveStatus = 'none';
  }

  const retentionDays = Math.max(1, toInt(rules.archiveRetentionDays, 30));
  const retentionUntil = completedAt && status === 'done' ? addDaysIso(completedAt, retentionDays) : null;
  const daysRemaining =
    archiveStatus === 'retained' && retentionUntil
      ? Math.max(0, Math.ceil((new Date(retentionUntil).getTime() - now.getTime()) / 86_400_000))
      : null;

  const dueAt = toIso(row.dueAt);
  let dueState: TaskItem['dueState'] = 'none';
  if (status === 'done') dueState = 'done';
  else if (status !== 'cancelled' && dueAt) {
    const diff = new Date(dueAt).getTime() - now.getTime();
    if (diff < 0) dueState = 'overdue';
    else if (diff <= Math.max(1, rules.reminderLeadHours) * 3_600_000) dueState = 'due_soon';
    else dueState = 'normal';
  }

  const groupId = s(row.groupId);
  const group = groupId ? groupsById.get(groupId) : undefined;
  const ownerName = trimmed(row.ownerName);
  const taskNo = trimmed(row.taskNo) || `T-${id.slice(0, 6).toUpperCase()}`;

  return {
    id,
    taskNo,
    title: trimmed(row.title) || '未命名任务',
    description: s(row.description),
    groupId,
    chatId: s(row.chatId) || group?.chatId || '',
    groupName: group?.name || '',
    projectName: group?.projectName || '',
    ownerOpenId: trimmed(row.ownerOpenId),
    ownerName,
    status,
    priority: normalizePriority(row.priority),
    startAt: toIso(row.startAt),
    dueAt,
    completedAt,
    progress: Math.max(0, Math.min(100, toInt(row.progress, 0))),
    sourceType: s(row.sourceType, 'manual') || 'manual',
    sourceRef: s(row.sourceRef),
    sourceExcerpt: s(row.sourceExcerpt),
    bitableRecordId: s(row.bitableRecordId),
    createdByType: s(row.createdByType, 'sync') || 'sync',
    createdByOpenId: s(row.createdByOpenId),
    createdByName: s(row.createdByName),
    reminderStage: s(row.reminderStage, 'none') || 'none',
    lastRemindedAt: toIso(row.lastRemindedAt),
    archiveStatus: archiveStatus as TaskItem['archiveStatus'],
    archiveBatchId: s(row.archiveBatchId),
    archivedAt: toIso(row.archivedAt),
    archiveFilePath: s(row.archiveFilePath),
    archiveSha256: s(row.archiveSha256),
    resultNote: s(row.resultNote),
    tags: strList(row.tagsJson),
    lastSyncedAt: toIso(row.lastSyncedAt),
    createdAt,
    updatedAt,
    updatedBy: s(row.updatedBy),
    dueState,
    retentionUntil,
    daysRemaining,
  };
}

export function computeGroupStats(tasks: TaskItem[]): GroupStats {
  let activeTasks = 0;
  let dueSoonTasks = 0;
  let overdueTasks = 0;
  let completedRetained = 0;
  let archivedTasks = 0;
  let nextDueAt: string | null = null;
  for (const task of tasks) {
    if (task.status === 'todo' || task.status === 'in_progress' || task.status === 'blocked') {
      activeTasks += 1;
      if (task.dueState === 'due_soon') dueSoonTasks += 1;
      if (task.dueState === 'overdue') overdueTasks += 1;
      if (task.dueAt && (!nextDueAt || new Date(task.dueAt) < new Date(nextDueAt))) nextDueAt = task.dueAt;
    }
    if (task.status === 'done') {
      if (task.archiveStatus === 'archived') archivedTasks += 1;
      else if (task.archiveStatus === 'retained' || task.archiveStatus === 'archive_failed') completedRetained += 1;
    }
  }
  return {
    totalTasks: tasks.length,
    activeTasks,
    dueSoonTasks,
    overdueTasks,
    completedRetained,
    archivedTasks,
    nextDueAt,
  };
}

export function mapGroup(row: Row, stats: GroupStats): GroupItem {
  const statusRaw = s(row.status, 'active');
  const status = ['active', 'paused', 'archived'].includes(statusRaw) ? (statusRaw as GroupItem['status']) : 'active';
  const chatId = s(row.chatId);
  const name = trimmed(row.name) || `项目群 ${chatId.slice(-6)}`;
  const projectName = trimmed(row.projectName) || name;
  return {
    id: s(row.id),
    chatId,
    name,
    projectName,
    description: s(row.description),
    status,
    adminOpenIds: strList(row.adminOpenIds),
    ownerOpenId: s(row.ownerOpenId),
    ownerName: s(row.ownerName),
    memberCount: toInt(row.memberCount, 0),
    bitableUrl: s(row.bitableUrl),
    bitableAppToken: s(row.bitableAppToken),
    bitableTaskTableId: s(row.bitableTaskTableId),
    bitableBriefTableId: s(row.bitableBriefTableId),
    source: s(row.source, 'admin') || 'admin',
    joinedAt: toIso(row.joinedAt),
    lastActivityAt: toIso(row.lastActivityAt),
    lastBriefAt: toIso(row.lastBriefAt),
    lastSyncedAt: toIso(row.lastSyncedAt),
    createdAt: toIso(row.created_at) || new Date().toISOString(),
    // EADAF PATCH 不会刷新平台 updated_at；群组资料变更用业务字段 lastModifiedAt，旧行回退 updated_at。
    updatedAt: toIso(row.lastModifiedAt) || toIso(row.updated_at) || new Date().toISOString(),
    stats,
  };
}

export function mapJobRun(row: Row): JobRunItem {
  return {
    id: s(row.id),
    jobKey: s(row.jobKey),
    jobType: s(row.jobType),
    status: s(row.status),
    groupId: s(row.groupId),
    chatId: s(row.chatId),
    groupName: s(row.groupName),
    scheduledFor: toIso(row.scheduledFor),
    startedAt: toIso(row.startedAt),
    finishedAt: toIso(row.finishedAt),
    durationMs: row.durationMs === null || row.durationMs === undefined ? null : toInt(row.durationMs, 0),
    attempt: toInt(row.attempt, 1),
    triggeredBy: s(row.triggeredBy),
    summary: s(row.summary),
    errorMessage: s(row.errorMessage),
    details: parseJsonObject(row.detailsJson) ?? parseJsonObject(row.details) ?? null,
    createdAt: toIso(row.created_at) || new Date().toISOString(),
  };
}

export function mapAuditLog(row: Row): AuditLogItem {
  return {
    id: s(row.id),
    actorType: s(row.actorType, 'admin'),
    actorName: s(row.actorName),
    action: s(row.action),
    targetType: s(row.targetType),
    targetId: s(row.targetId),
    targetLabel: s(row.targetLabel),
    summary: s(row.summary),
    detail: parseJsonObject(row.detailJson) ?? null,
    ip: s(row.ip),
    createdAt: toIso(row.created_at) || new Date().toISOString(),
  };
}

export function mapArchiveBatch(row: Row): ArchiveBatchItem {
  return {
    id: s(row.id),
    batchKey: s(row.batchKey),
    status: s(row.status),
    scope: s(row.scope),
    chatId: s(row.chatId),
    groupName: s(row.groupName),
    taskCount: toInt(row.taskCount, 0),
    fileCount: toInt(row.fileCount, 0),
    fileName: s(row.fileName),
    filePath: s(row.filePath),
    fileSha256: s(row.fileSha256),
    fileSize: toInt(row.fileSize, 0),
    deletedBitableCount: toInt(row.deletedBitableCount, 0),
    deleteFailedCount: toInt(row.deleteFailedCount, 0),
    errorMessage: s(row.errorMessage),
    startedAt: toIso(row.startedAt),
    finishedAt: toIso(row.finishedAt),
    triggeredBy: s(row.triggeredBy),
    createdBy: s(row.createdBy),
    createdAt: toIso(row.created_at) || new Date().toISOString(),
    fileExists: false,
  };
}

export function mapWeeklyBrief(row: Row): WeeklyBriefItem {
  return {
    id: s(row.id),
    briefKey: s(row.briefKey),
    groupId: s(row.groupId),
    chatId: s(row.chatId),
    groupName: s(row.groupName),
    weekStart: s(row.weekStart),
    weekEnd: s(row.weekEnd),
    title: s(row.title),
    content: s(row.content),
    status: s(row.status),
    messageId: s(row.messageId),
    generatedAt: toIso(row.generatedAt),
    sentAt: toIso(row.sentAt),
    errorMessage: s(row.errorMessage),
    modelUsed: s(row.modelUsed),
    createdAt: toIso(row.created_at) || new Date().toISOString(),
  };
}

/** 配置行 → 运行规则；即使数值缺失也给安全默认值。 */
export function rulesFromConfigRow(row: Row | null): RuntimeRules {
  return {
    reminderLeadHours: Math.max(1, toInt(row?.reminderLeadHours, 24)),
    archiveRetentionDays: Math.max(1, toInt(row?.archiveRetentionDays, 30)),
    timezone: s(row?.timezone, 'Asia/Shanghai') || 'Asia/Shanghai',
  };
}

export function parseBooleanInput(value: unknown): boolean {
  return toBool(value, false);
}

export function safeNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeGroupStatus(value: unknown): 'active' | 'paused' | 'archived' {
  const text = s(value);
  return (['active', 'paused', 'archived'].includes(text) ? text : 'active') as 'active' | 'paused' | 'archived';
}
