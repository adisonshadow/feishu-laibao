import type { TaskPriority, TaskStatus } from '../shared/types';
import { getEadafClient, type EadafRow } from './eadaf';
import {
  buildTaskRecordFields,
  extractBitableAppToken,
  listBitableTaskRecords,
  textOfField,
  updateBitableRecordFields,
} from './bitable';
import { getBotRuntimeConfig, recordAudit } from './store';
import { getTenantAccessToken, listChatMembers, normalizeFeishuDomain } from './feishu';
import { logger, safeError } from './logger';
import { nowIso } from './time';
import { packJsonList, strList } from './formatting';
import { ensureBitableRecordEventSubscription } from './task-deletion-guard';

/**
 * 多维表格 → EADAF 的轮询同步。
 *
 * 为什么需要：
 * - 状态/负责人/截止时间等可以直接在多维表格里被人修改，EADAF 是管理后台/提醒/周报/归档的数据源；
 *   不把人工编辑同步回来，已手工关闭的任务仍会被当作待开始继续提醒。
 * - 飞书多维表格没有可直接依赖的变更事件，本模块每次调度时全量回读每个已绑定群的任务表，
 *   按 bitableRecordId（缺失时按 任务编号）定位 EADAF 任务，与 EADAF 逐字段比较。
 *
 * 安全规则：
 * - 只同步映射到 EADAF Task 的字段（不覆盖来源、编号等系统字段）。
 * - EADAF 最近有更新（lastModifiedAt > lastSyncedAt）时以 EADAF 为准写回多维表格，避免机器人
 *   完成等操作被旧表格值覆盖；否则视为人工编辑，更新 EADAF 并刷新 lastSyncedAt（防回环）。
 * - 「已完成」任务自动补齐 completedAt / progress=100 / archiveStatus=retained；
 *   「已取消」或不活跃状态会清理 completedAt 与归档标记。
 * - 已归档任务忽略人工修改；字段值非法时只记录告警，不覆盖 EADAF。
 */

const STATUS_FROM_LABEL: Record<string, TaskStatus> = {
  待开始: 'todo',
  进行中: 'in_progress',
  阻塞: 'blocked',
  已阻塞: 'blocked',
  已完成: 'done',
  已取消: 'cancelled',
};

const PRIORITY_FROM_LABEL: Record<string, TaskPriority> = {
  紧急: 'urgent',
  高: 'high',
  中: 'medium',
  低: 'low',
};

const FIELD_LABELS: Record<string, string> = {
  title: '标题',
  description: '描述',
  ownerName: '负责人',
  ownerOpenId: '负责人 Open ID',
  status: '状态',
  priority: '优先级',
  startAt: '开始时间',
  dueAt: '截止时间',
  progress: '进度',
  completedAt: '完成时间',
  archiveStatus: '归档状态',
  tagsJson: '标签',
  bitableRecordId: '多维表格记录',
};

export interface BitablePullChange {
  field: string;
  label: string;
  from: unknown;
  to: unknown;
}

export interface BitablePullPlan {
  changed: boolean;
  updates: Record<string, unknown>;
  changes: BitablePullChange[];
  warnings: string[];
}

type DateCell = { kind: 'empty' } | { kind: 'valid'; ms: number; iso: string } | { kind: 'invalid' };

function numberFromCell(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const parsed = numberFromCell(item);
      if (parsed !== null) return parsed;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    if ('value' in object) return numberFromCell(object.value);
    if ('text' in object) return numberFromCell(object.text);
  }
  return null;
}

/** 多维表格日期字段是毫秒时间戳（可能是 number 或字符串）。空值/0 视为未设置。 */
function parseDateCell(value: unknown): DateCell {
  if (value === null || value === undefined || value === '') return { kind: 'empty' };
  if (Array.isArray(value) && value.length === 0) return { kind: 'empty' };
  const ms = numberFromCell(value);
  if (ms === null) return { kind: 'invalid' };
  if (ms <= 0) return { kind: 'empty' };
  return { kind: 'valid', ms, iso: new Date(ms).toISOString() };
}

function msOfIso(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const ms = new Date(String(value)).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function parseProgressCell(value: unknown): number | null | 'invalid' {
  if (value === null || value === undefined || value === '') return null;
  const parsed = numberFromCell(value);
  if (parsed === null) return 'invalid';
  if (parsed < 0 || parsed > 100) return 'invalid';
  return Math.round(parsed);
}

function tagNamesFromCell(value: unknown): string[] {
  const items = Array.isArray(value) ? value : value === null || value === undefined || value === '' ? [] : [value];
  return items
    .map((item) => {
      if (typeof item === 'string' || typeof item === 'number') return String(item);
      if (item && typeof item === 'object') {
        const object = item as Record<string, unknown>;
        return String(object.text || object.name || object.value || '');
      }
      return '';
    })
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 50);
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const normalizedA = [...a].map((item) => item.trim()).sort();
  const normalizedB = [...b].map((item) => item.trim()).sort();
  return normalizedA.every((item, index) => item === normalizedB[index]);
}

function fieldValuesEqual(field: string, before: unknown, after: unknown): boolean {
  if (field === 'progress') return Number(before || 0) === Number(after || 0);
  if (field === 'tagsJson') {
    const afterItems = Array.isArray(after)
      ? after
      : after && typeof after === 'object' && Array.isArray((after as { items?: unknown[] }).items)
        ? (after as { items: unknown[] }).items
        : [];
    return sameStringArray(strList(before), afterItems.map(String));
  }
  if (field === 'archiveStatus') return String(before || 'none') === String(after || 'none');
  const beforeEmpty = before === null || before === undefined || before === '';
  const afterEmpty = after === null || after === undefined || after === '';
  if (beforeEmpty || afterEmpty) return beforeEmpty && afterEmpty;
  return String(before) === String(after);
}

/**
 * 把一条多维表格任务记录与 EADAF Task 行做对比，得到需要回写 EADAF 的字段。
 * 纯函数，供调度器使用与单元测试。
 */
export function planBitableTaskPull(
  record: { recordId?: string; fields: Record<string, any> },
  row: EadafRow,
  options: { now?: string } = {},
): BitablePullPlan {
  const now = options.now || new Date().toISOString();
  const fields = record.fields || {};
  const updates: Record<string, unknown> = {};
  const changes: BitablePullChange[] = [];
  const warnings: string[] = [];

  const add = (field: string, value: unknown): boolean => {
    if (fieldValuesEqual(field, row[field], value)) return false;
    updates[field] = value;
    changes.push({ field, label: FIELD_LABELS[field] || field, from: row[field] ?? null, to: value });
    return true;
  };

  // ---- 状态 / 进度 / 完成时间 / 归档状态 ----
  const currentStatus = String(row.status || 'todo');
  let nextStatus = currentStatus;
  const statusLabel = textOfField(fields['状态']).trim();
  if (statusLabel) {
    const mapped = STATUS_FROM_LABEL[statusLabel];
    if (!mapped) warnings.push(`状态「${statusLabel}」不在支持范围，已跳过状态同步`);
    else nextStatus = mapped;
  }
  const statusChanged = nextStatus !== currentStatus;
  if (statusChanged) add('status', nextStatus);

  const rawProgress = parseProgressCell(fields['进度(%)']);
  if (rawProgress === 'invalid') warnings.push('进度(%) 不是 0–100 的数字，已跳过进度同步');
  const currentProgress = Number.isFinite(Number(row.progress)) ? Math.round(Number(row.progress)) : 0;
  let targetProgress = currentProgress;
  if (nextStatus === 'done') targetProgress = 100;
  else if (typeof rawProgress === 'number') targetProgress = rawProgress;
  if (targetProgress !== currentProgress) add('progress', targetProgress);

  const completedCell = parseDateCell(fields['实际完成日期']);
  if (completedCell.kind === 'invalid') warnings.push('实际完成日期不是有效时间，已跳过完成时间同步');
  const rowCompletedMs = msOfIso(row.completedAt);
  if (nextStatus === 'done') {
    if (completedCell.kind === 'valid') {
      if (rowCompletedMs !== completedCell.ms) add('completedAt', completedCell.iso);
    } else if (rowCompletedMs === null) {
      add('completedAt', now);
    }
    if (statusChanged && String(row.archiveStatus || 'none') !== 'retained') add('archiveStatus', 'retained');
  } else {
    if (rowCompletedMs !== null) add('completedAt', null);
    if (statusChanged && String(row.archiveStatus || 'none') !== 'none') add('archiveStatus', 'none');
  }

  // ---- 文本与负责人 ----
  const nextTitle = textOfField(fields['任务标题']).trim();
  if (nextTitle && nextTitle !== String(row.title || '').trim()) add('title', nextTitle.slice(0, 500));

  const nextDescription = textOfField(fields['备注']).slice(0, 4000);
  if (nextDescription !== String(row.description || '')) add('description', nextDescription);

  const nextOwnerName = textOfField(fields['负责人']).trim().slice(0, 100);
  if (nextOwnerName && nextOwnerName !== String(row.ownerName || '').trim()) add('ownerName', nextOwnerName);

  const priorityLabel = textOfField(fields['优先级']).trim();
  const nextPriority = PRIORITY_FROM_LABEL[priorityLabel];
  if (priorityLabel && !nextPriority) warnings.push(`优先级「${priorityLabel}」不在支持范围，已跳过优先级同步`);
  if (nextPriority) add('priority', nextPriority);

  // ---- 计划开始 / 截止日期 ----
  for (const [field, column] of [['startAt', '计划开始'], ['dueAt', '截止日期']] as const) {
    const cell = parseDateCell(fields[column]);
    if (cell.kind === 'invalid') {
      warnings.push(`${column} 不是有效日期，已跳过该字段同步`);
      continue;
    }
    if (cell.kind === 'empty') {
      if (msOfIso(row[field]) !== null) add(field, null);
    } else if (msOfIso(row[field]) !== cell.ms) {
      add(field, cell.iso);
    }
  }

  // ---- 标签（多选） ----
  add('tagsJson', packJsonList(tagNamesFromCell(fields['标签'])));

  return { changed: changes.length > 0, updates, changes, warnings };
}

/** EADAF 较新（上次同步之后又改过）时，需要保护它不被多维表格旧值覆盖。 */
export function isEadafNewerThanBitable(row: EadafRow): boolean {
  const modifiedMs = msOfIso(row.lastModifiedAt) ?? msOfIso(row.updated_at) ?? msOfIso(row.updatedAt);
  if (modifiedMs === null) return false;
  const syncedMs = msOfIso(row.lastSyncedAt);
  return syncedMs === null || modifiedMs > syncedMs;
}

/** 按姓名从群成员里找唯一的 open_id；找不到/有歧义就返回空（不 @ 错人）。 */
export function resolveOwnerOpenId(name: string, members: Array<{ openId: string; name: string }>): string {
  const target = String(name || '').trim();
  if (!target) return '';
  const exact = members.filter((member) => member.name === target);
  if (exact.length === 1) return exact[0].openId;
  const fuzzy = members.filter((member) => member.name && (member.name.includes(target) || target.includes(member.name)));
  if (fuzzy.length === 1) return fuzzy[0].openId;
  return '';
}

export type TaskSyncDirection = 'bitable_to_eadaf' | 'eadaf_to_bitable';

export interface BitableSyncChange {
  taskId: string;
  taskNo: string;
  title: string;
  groupId: string;
  groupName: string;
  direction: TaskSyncDirection;
  fields: string[];
  summary: string;
}

export interface BitableSyncGroupResult {
  groupId: string;
  groupName: string;
  recordCount: number;
  applied: number;
  pushed: number;
  skipped: number;
  failed: number;
  changes: BitableSyncChange[];
  errors: string[];
}

export interface BitableSyncSummary {
  at: string;
  groups: number;
  checked: number;
  applied: number;
  pushed: number;
  skipped: number;
  failed: number;
  items: BitableSyncChange[];
  groupResults: BitableSyncGroupResult[];
  /** 本轮拉取/回写失败的群：提醒扫描应跳过这些群的候选提醒，避免用旧状态误报。 */
  failedGroupIds: string[];
  failedTaskIds: string[];
  errors: string[];
}

function compactChangeValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

function compactChanges(changes: BitablePullChange[]): Array<{ field: string; from: string; to: string }> {
  return changes.map((change) => ({
    field: change.field,
    from: compactChangeValue(change.from),
    to: compactChangeValue(change.to),
  }));
}

function visibleChangeLabels(changes: BitablePullChange[]): string[] {
  return changes.filter((change) => change.field !== 'ownerOpenId' && change.field !== 'bitableRecordId').map((change) => change.label);
}

function buildEadafWinsBitableFields(row: EadafRow, projectName: string): Record<string, unknown> {
  const fields = buildTaskRecordFields({
    taskNo: String(row.taskNo || ''),
    title: String(row.title || ''),
    ownerName: String(row.ownerName || ''),
    projectName,
    status: String(row.status || 'todo'),
    priority: String(row.priority || 'medium'),
    startAt: row.startAt || null,
    dueAt: row.dueAt || null,
    completedAt: row.completedAt || null,
    progress: Number(row.progress || 0),
    description: String(row.description || row.sourceExcerpt || ''),
    sourceType: String(row.sourceType || 'chat'),
  });
  // 用 null 清掉多维表格里的旧日期，保证 EADAF 较新时是完整覆盖（含清空）。
  fields['计划开始'] = row.startAt ? msOfIso(row.startAt) : null;
  fields['截止日期'] = row.dueAt ? msOfIso(row.dueAt) : null;
  fields['实际完成日期'] = String(row.status) === 'done' ? msOfIso(row.completedAt) ?? Date.now() : null;
  return fields;
}

async function recordSyncJobRun(input: {
  jobKey: string;
  status: 'succeeded' | 'failed';
  groupId: string;
  chatId: string;
  groupName: string;
  startedAt: string;
  finishedAt: string;
  triggeredBy: string;
  summary: string;
  errorMessage?: string;
  details: Record<string, unknown>;
}): Promise<void> {
  try {
    await getEadafClient().insert('jobRunInsert', {
      jobKey: input.jobKey,
      jobType: 'bitable_sync',
      status: input.status,
      groupId: input.groupId,
      chatId: input.chatId,
      groupName: input.groupName,
      scheduledFor: input.startedAt,
      startedAt: input.startedAt,
      finishedAt: input.finishedAt,
      durationMs: Math.max(0, new Date(input.finishedAt).getTime() - new Date(input.startedAt).getTime()),
      attempt: 1,
      triggeredBy: input.triggeredBy,
      summary: input.summary.slice(0, 500),
      errorMessage: (input.errorMessage || '').slice(0, 500),
      detailsJson: input.details,
    });
  } catch (error) {
    logger.warn('写入多维表格同步 JobRun 失败', { jobKey: input.jobKey, error: safeError(error) });
  }
}

/**
 * 全量轮询一次：每个已绑定多维表格的群回读任务表，把人工编辑同步回 EADAF。
 * 不抛出异常（错误写入 summary），调度器可安全地继续下一轮。
 */
export async function runBitableSync(params: { triggeredBy?: string; now?: Date } = {}): Promise<BitableSyncSummary> {
  const now = params.now || new Date();
  const at = now.toISOString();
  const triggeredBy = params.triggeredBy || 'schedule';
  const summary: BitableSyncSummary = {
    at,
    groups: 0,
    checked: 0,
    applied: 0,
    pushed: 0,
    skipped: 0,
    failed: 0,
    items: [],
    groupResults: [],
    failedGroupIds: [],
    failedTaskIds: [],
    errors: [],
  };
  const failedGroupIds = new Set<string>();

  const config = await getBotRuntimeConfig().catch((error) => {
    summary.errors.push(`读取飞书配置失败：${safeError(error)}`);
    return null;
  });
  if (!config) {
    if (!summary.errors.length) summary.errors.push('飞书机器人配置不可用');
    return summary;
  }

  const eadaf = getEadafClient();
  let groups: EadafRow[] = [];
  let tasks: EadafRow[] = [];
  try {
    [groups, tasks] = await Promise.all([eadaf.findAll('groupFind'), eadaf.findAll('taskFind')]);
  } catch (error) {
    summary.errors.push(`读取 EADAF 数据失败：${safeError(error)}`);
    logger.warn('多维表格同步：读取 EADAF 数据失败', { error: safeError(error) });
    return summary;
  }

  const boundGroups = groups.filter((group) => {
    const appToken = String(group.bitableAppToken || extractBitableAppToken(group.bitableUrl) || '');
    return Boolean(appToken && String(group.bitableTaskTableId || ''));
  });
  if (!boundGroups.length) return summary;

  const domain = normalizeFeishuDomain(config.feishu.domain);
  let token = '';
  try {
    token = (
      await getTenantAccessToken({
        domain,
        appId: config.feishu.appId,
        appSecret: config.feishu.appSecret,
      })
    ).token;
  } catch (error) {
    const message = `获取飞书 token 失败：${safeError(error)}`;
    summary.errors.push(message);
    summary.failed = boundGroups.length;
    for (const group of boundGroups) failedGroupIds.add(String(group.id || ''));
    summary.failedGroupIds = [...failedGroupIds];
    logger.warn('多维表格同步：获取飞书 token 失败', { error: safeError(error) });
    await recordSyncJobRun({
      jobKey: `bitable_sync:global:${now.getTime()}`,
      status: 'failed',
      groupId: '',
      chatId: '',
      groupName: '',
      startedAt: at,
      finishedAt: nowIso(),
      triggeredBy,
      summary: '多维表格同步失败：无法获取飞书 token',
      errorMessage: message,
      details: { groupIds: [...failedGroupIds] },
    });
    return summary;
  }

  const taskByRecordKey = new Map<string, EadafRow>();
  const taskByGroupNo = new Map<string, EadafRow>();
  for (const row of tasks) {
    const groupId = String(row.groupId || '');
    if (row.bitableRecordId) taskByRecordKey.set(`${groupId}:${String(row.bitableRecordId)}`, row);
    if (row.taskNo) taskByGroupNo.set(`${groupId}\u0000${String(row.taskNo).trim()}`, row);
  }

  for (const group of boundGroups) {
    const groupId = String(group.id || '');
    const groupName = String(group.projectName || group.name || '未命名项目群');
    const projectName = String(group.projectName || group.name || '');
    const chatId = String(group.chatId || '');
    const appToken = String(group.bitableAppToken || extractBitableAppToken(group.bitableUrl) || '');
    const tableId = String(group.bitableTaskTableId || '');
    const startedAt = at;
    const groupResult: BitableSyncGroupResult = {
      groupId,
      groupName,
      recordCount: 0,
      applied: 0,
      pushed: 0,
      skipped: 0,
      failed: 0,
      changes: [],
      errors: [],
    };
    summary.groups += 1;
    summary.groupResults.push(groupResult);

    try {
      // 每次（进程缓存 1 小时）确保该 Base 已订阅记录变更事件，删除守卫才能收到 operator_id。
      await ensureBitableRecordEventSubscription({ appToken, domain, token });
      const records = await listBitableTaskRecords({ domain, token, appToken, tableId });
      groupResult.recordCount = records.length;
      let membersLoaded = false;
      let members: Array<{ openId: string; name: string }> = [];
      const loadMembers = async (): Promise<Array<{ openId: string; name: string }>> => {
        if (membersLoaded) return members;
        membersLoaded = true;
        try {
          members = chatId ? await listChatMembers({ domain, token, chatId }) : [];
        } catch (error) {
          members = [];
          logger.info('多维表格同步：读取群成员失败，改负责人后将不携带 Open ID', {
            groupId,
            error: safeError(error),
          });
        }
        return members;
      };

      for (const record of records) {
        summary.checked += 1;
        const recordId = String(record.recordId || '');
        if (!recordId) {
          summary.skipped += 1;
          groupResult.skipped += 1;
          continue;
        }
        let task = taskByRecordKey.get(`${groupId}:${recordId}`);
        if (!task) {
          const taskNo = textOfField(record.fields['任务编号']).trim();
          const candidate = taskNo ? taskByGroupNo.get(`${groupId}\u0000${taskNo}`) : undefined;
          if (candidate && (!candidate.bitableRecordId || String(candidate.bitableRecordId) === recordId)) task = candidate;
        }
        if (!task) {
          summary.skipped += 1;
          groupResult.skipped += 1;
          continue;
        }
        if (String(task.archiveStatus || '') === 'archived') {
          summary.skipped += 1;
          groupResult.skipped += 1;
          continue;
        }
        const taskId = String(task.id || '');
        const taskNo = String(task.taskNo || '');
        const title = String(task.title || '');
        try {
          const plan = planBitableTaskPull(record, task, { now: at });
          if (plan.warnings.length) {
            logger.info('多维表格同步：存在无效字段，已跳过对应字段', { taskNo, warnings: plan.warnings });
          }
          if (!task.bitableRecordId) {
            plan.updates.bitableRecordId = recordId;
            plan.changes.push({
              field: 'bitableRecordId',
              label: FIELD_LABELS.bitableRecordId,
              from: null,
              to: recordId,
            });
            plan.changed = true;
          }
          if (Object.prototype.hasOwnProperty.call(plan.updates, 'ownerName')) {
            const list = await loadMembers();
            const openId = resolveOwnerOpenId(String(plan.updates.ownerName || ''), list);
            if (String(task.ownerOpenId || '') !== openId) {
              plan.updates.ownerOpenId = openId;
              plan.changes.push({
                field: 'ownerOpenId',
                label: FIELD_LABELS.ownerOpenId,
                from: task.ownerOpenId || null,
                to: openId,
              });
              plan.changed = true;
            }
          }

          if (!plan.changed) {
            // 字段一致但 EADAF 时间戳较新（例如上次回写表格未刷新 lastSyncedAt）：补记同步基线。
            if (isEadafNewerThanBitable(task)) {
              const patch = { lastSyncedAt: at };
              await eadaf.update('taskUpdate', taskId, patch);
              Object.assign(task, patch);
            }
            summary.skipped += 1;
            groupResult.skipped += 1;
            continue;
          }

          if (isEadafNewerThanBitable(task)) {
            // 冲突保护：EADAF 在最近一次同步后又被机器人/管理员更新过 → 以 EADAF 为准纠正表格。
            const fields = buildEadafWinsBitableFields(task, projectName);
            await updateBitableRecordFields({ domain, token, appToken, tableId, recordId, fields });
            const patch: Record<string, unknown> = { lastSyncedAt: at };
            if (!task.bitableRecordId) patch.bitableRecordId = recordId;
            await eadaf.update('taskUpdate', taskId, patch);
            Object.assign(task, patch);
            const labels = visibleChangeLabels(plan.changes);
            const change: BitableSyncChange = {
              taskId,
              taskNo,
              title,
              groupId,
              groupName,
              direction: 'eadaf_to_bitable',
              fields: labels,
              summary: `EADAF 较新，已按 EADAF 纠正多维表格（${labels.join('、') || '同步基线'}）`,
            };
            summary.pushed += 1;
            summary.items.push(change);
            groupResult.pushed += 1;
            groupResult.changes.push(change);
            await recordAudit({
              actorName: '多维表格同步',
              actorType: 'sync',
              action: 'task.bitable_sync',
              targetType: 'task',
              targetId: taskId,
              targetLabel: `${taskNo} ${title}`.slice(0, 120),
              summary: `多维表格同步（EADAF→表格）：${taskNo} ${labels.join('、')}`,
              detail: {
                direction: 'eadaf_to_bitable',
                groupId,
                recordId,
                changes: compactChanges(plan.changes),
              },
              ip: 'bitable-sync',
            });
            continue;
          }

          // 人工编辑 → EADAF：一并刷新 lastModifiedAt / lastSyncedAt，防止下一轮反向覆盖。
          const patch: Record<string, unknown> = {
            ...plan.updates,
            lastModifiedAt: at,
            lastSyncedAt: at,
            updatedBy: 'bitable_sync',
          };
          await eadaf.update('taskUpdate', taskId, patch);
          Object.assign(task, patch);
          const labels = visibleChangeLabels(plan.changes);
          const change: BitableSyncChange = {
            taskId,
            taskNo,
            title,
            groupId,
            groupName,
            direction: 'bitable_to_eadaf',
            fields: labels,
            summary: `已从多维表格同步：${labels.join('、') || '关联记录'}`,
          };
          summary.applied += 1;
          summary.items.push(change);
          groupResult.applied += 1;
          groupResult.changes.push(change);
          await recordAudit({
            actorName: '多维表格同步',
            actorType: 'sync',
            action: 'task.bitable_sync',
            targetType: 'task',
            targetId: taskId,
            targetLabel: `${taskNo} ${title}`.slice(0, 120),
            summary: `多维表格同步（表格→EADAF）：${taskNo} ${labels.join('、')}`,
            detail: {
              direction: 'bitable_to_eadaf',
              groupId,
              recordId,
              changes: compactChanges(plan.changes),
            },
            ip: 'bitable-sync',
          });
        } catch (error) {
          const message = `同步任务 ${taskNo || taskId} 失败：${safeError(error)}`;
          summary.errors.push(message);
          summary.failed += 1;
          summary.failedTaskIds.push(taskId);
          groupResult.failed += 1;
          groupResult.errors.push(message);
          failedGroupIds.add(groupId);
          logger.warn('多维表格同步单条任务失败，已保留 EADAF 原值并将在下一轮重试', {
            taskNo,
            recordId,
            error: safeError(error),
          });
        }
      }

      if (groupResult.applied > 0 || groupResult.pushed > 0 || groupResult.failed > 0) {
        logger.info('多维表格同步：本群有变更', {
          groupName,
          checked: groupResult.recordCount,
          applied: groupResult.applied,
          pushed: groupResult.pushed,
          failed: groupResult.failed,
        });
      }
    } catch (error) {
      const message = `读取多维表格「${groupName}」失败：${safeError(error)}`;
      summary.errors.push(message);
      summary.failed += 1;
      groupResult.failed += 1;
      groupResult.errors.push(message);
      failedGroupIds.add(groupId);
      logger.warn('多维表格同步：读取任务表失败，本轮跳过该群候选提醒', { groupId, groupName, error: safeError(error) });
    }

    // 没有变更的定时轮不写 JobRun，避免每分钟制造噪音；有变更/失败或手动运行时记录。
    if (groupResult.applied > 0 || groupResult.pushed > 0 || groupResult.failed > 0 || triggeredBy === 'manual') {
      const status: 'succeeded' | 'failed' = groupResult.failed > 0 ? 'failed' : 'succeeded';
      const summaryLine =
        groupResult.applied > 0 || groupResult.pushed > 0
          ? `多维表格同步「${groupName}」：扫描 ${groupResult.recordCount} 条，更新 EADAF ${groupResult.applied} 条，回写表格 ${groupResult.pushed} 条`
          : `多维表格同步「${groupName}」：扫描 ${groupResult.recordCount} 条，无变更`;
      await recordSyncJobRun({
        jobKey: `bitable_sync:${groupId}:${now.getTime()}`,
        status,
        groupId,
        chatId,
        groupName,
        startedAt,
        finishedAt: nowIso(),
        triggeredBy,
        summary: summaryLine,
        errorMessage: groupResult.errors.join('；'),
        details: {
          checked: groupResult.recordCount,
          applied: groupResult.applied,
          pushed: groupResult.pushed,
          skipped: groupResult.skipped,
          failed: groupResult.failed,
          changes: groupResult.changes.map((change) => ({
            taskNo: change.taskNo,
            taskId: change.taskId,
            direction: change.direction,
            fields: change.fields,
          })),
          errors: groupResult.errors,
        },
      });
    }
  }

  summary.failedGroupIds = [...failedGroupIds];
  if (summary.errors.length) {
    logger.warn('多维表格同步本轮存在错误', { errors: summary.errors.slice(0, 5), failedGroupIds: summary.failedGroupIds });
  }
  return summary;
}

export const __test__ = {
  planBitableTaskPull,
  isEadafNewerThanBitable,
  resolveOwnerOpenId,
  parseDateCell,
  tagNamesFromCell,
};
