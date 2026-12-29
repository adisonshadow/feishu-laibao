import type { FeishuUserCandidate } from '../shared/types';
import {
  buildTaskRecordFields,
  createBitableTaskRecord,
  deleteBitableTaskRecord,
  extractBitableAppToken,
} from './bitable';
import { getEadafClient, type EadafRow } from './eadaf';
import { getTenantAccessToken, listChatMembers, normalizeFeishuDomain } from './feishu';
import { logger, safeError } from './logger';
import {
  ensureConfigRow,
  getBotRuntimeConfig,
  normalizeTaskDeleteAuthorizedUsers,
  recordAudit,
} from './store';
import { nowIso } from './time';

/**
 * 多维表格任务记录删除守卫。
 *
 * 背景：当前飞书租户不支持“可编辑但不可删除”的原生行列高级权限（1254304），因此采用
 * 「事件识别操作者 + 非授权删除自动恢复」：
 * - 订阅群 Base 的 drive.file.bitable_record_changed_v1 事件，只看 record_deleted；
 * - operator_id.open_id 在「任务授权设置」飞书用户名单内 → 真正删除 EADAF 任务；
 * - 否则（未授权 / 未知操作者）按 EADAF 最新任务快照重建一条多维表格记录并回填新 record_id；
 * - 归档任务、系统预期内删除（归档/测试清理）跳过，避免误恢复。
 */

const EXPECTED_DELETE_TTL_MS = 10 * 60_000;
const expectedBitableDeletions = new Map<string, number>();

/** 归档等系统流程删除记录前登记，事件到达时跳过自动恢复。 */
export function markExpectedBitableRecordDeletion(recordId: string): void {
  if (!recordId) return;
  expectedBitableDeletions.set(recordId, Date.now() + EXPECTED_DELETE_TTL_MS);
}

/** 若归档删除实际失败（记录还在），撤销登记，避免误放行之后的非授权删除。 */
export function cancelExpectedBitableRecordDeletion(recordId: string): void {
  if (!recordId) return;
  expectedBitableDeletions.delete(recordId);
}

function consumeExpectedBitableRecordDeletion(recordId: string): boolean {
  const expiresAt = expectedBitableDeletions.get(recordId);
  if (expiresAt === undefined) return false;
  expectedBitableDeletions.delete(recordId);
  return expiresAt > Date.now();
}

const subscribedUntil = new Map<string, number>();
const SUBSCRIPTION_TTL_MS = 60 * 60_000;

/** 调飞书“订阅云文档事件”，让该 Base 的记录变更事件推送到长连接（成功缓存 1 小时）。 */
export async function ensureBitableRecordEventSubscription(params: {
  appToken: string;
  domain: string;
  token: string;
}): Promise<boolean> {
  const appToken = String(params.appToken || '');
  if (!appToken) return false;
  const until = subscribedUntil.get(appToken);
  if (until && until > Date.now()) return true;
  try {
    const response = await fetch(
      `${params.domain.replace(/\/+$/, '')}/open-apis/drive/v1/files/${encodeURIComponent(appToken)}/subscribe?file_type=bitable`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: '{}',
        signal: AbortSignal.timeout(15_000),
      },
    );
    const text = await response.text();
    let payload: any = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      /* ignore */
    }
    if (!response.ok || (payload && typeof payload.code === 'number' && payload.code !== 0)) {
      throw new Error(payload?.msg || payload?.message || `HTTP ${response.status}`);
    }
    subscribedUntil.set(appToken, Date.now() + SUBSCRIPTION_TTL_MS);
    return true;
  } catch (error) {
    logger.warn('订阅多维表格记录变更事件失败', {
      appToken: `${appToken.slice(0, 6)}…`,
      error: safeError(error).slice(0, 200),
    });
    return false;
  }
}

/** 从已接入项目群的飞书成员中整理可选的授权用户（飞书账号 open_id + 姓名）。 */
export async function listFeishuUserCandidates(): Promise<FeishuUserCandidate[]> {
  const config = await getBotRuntimeConfig();
  if (!config) return [];
  const domain = normalizeFeishuDomain(config.feishu.domain);
  const { token } = await getTenantAccessToken({
    domain,
    appId: config.feishu.appId,
    appSecret: config.feishu.appSecret,
  });
  const groups = await getEadafClient().findAll('groupFind');
  const byOpenId = new Map<string, { name: string; groupNames: Set<string> }>();
  for (const group of groups) {
    const chatId = String(group.chatId || '');
    if (!chatId) continue;
    const groupName = String(group.projectName || group.name || '未命名群');
    try {
      const members = await listChatMembers({ domain, token, chatId, pageSize: 100 });
      for (const member of members) {
        if (!member.openId) continue;
        const entry = byOpenId.get(member.openId) || { name: member.name || member.openId, groupNames: new Set<string>() };
        if (member.name) entry.name = member.name;
        entry.groupNames.add(groupName);
        byOpenId.set(member.openId, entry);
      }
    } catch (error) {
      logger.warn('读取群成员用于任务授权选项失败', {
        groupName,
        error: safeError(error).slice(0, 200),
      });
    }
  }
  return [...byOpenId.entries()]
    .map(([openId, entry]) => ({ openId, name: entry.name, groupNames: [...entry.groupNames].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

/** 删除事件的操作者是否在飞书账号授权名单内（open_id 精确匹配）。 */
export function isTaskDeleteAuthorizedByFeishuOpenId(
  operatorOpenId: string,
  users: Array<{ openId: string }>,
): boolean {
  const target = String(operatorOpenId || '').trim();
  if (!target) return false;
  return users.some((user) => String(user.openId || '').trim() === target);
}

function readRecordChangedEvent(data: unknown): {
  fileToken: string;
  tableId: string;
  operatorOpenId: string;
  deletedRecordIds: string[];
} {
  const root = data && typeof data === 'object' ? (data as Record<string, any>) : {};
  const event = root.event && typeof root.event === 'object' ? (root.event as Record<string, any>) : root;
  const actions = Array.isArray(event.action_list) ? event.action_list : [];
  const deletedRecordIds = actions
    .filter((action: any) => String(action?.action || '') === 'record_deleted' && action?.record_id)
    .map((action: any) => String(action.record_id));
  return {
    fileToken: String(event.file_token || ''),
    tableId: String(event.table_id || ''),
    operatorOpenId: String(event.operator_id?.open_id || ''),
    deletedRecordIds: [...new Set(deletedRecordIds)],
  };
}

interface PendingRestore {
  taskId: string;
  recordId: string;
  groupId: string;
  operatorOpenId: string;
  operatorName: string;
  attempts: number;
  nextAt: number;
}
const pendingRestores = new Map<string, PendingRestore>();

function buildTaskFieldsFromRow(row: EadafRow, projectName: string): Record<string, unknown> {
  return buildTaskRecordFields({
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
}

async function restoreDeletedBitableTaskRecord(input: {
  taskId: string;
  recordId: string;
  operatorOpenId: string;
  operatorName: string;
}): Promise<boolean> {
  const eadaf = getEadafClient();
  const task = await eadaf.findById('taskFindById', input.taskId);
  if (!task) return true; // EADAF 任务已不存在（真删除/已清理）
  if (String(task.bitableRecordId || '') !== input.recordId) return true; // 已恢复或记录已被替换
  if (String(task.archiveStatus || '') === 'archived') return true;

  const groupId = String(task.groupId || '');
  const group = groupId ? await eadaf.findById('groupFindById', groupId).catch(() => null) : null;
  if (!group) throw new Error('任务所属群组不存在，无法恢复多维表格记录');
  const appToken = String(group.bitableAppToken || extractBitableAppToken(group.bitableUrl) || '');
  const tableId = String(group.bitableTaskTableId || '');
  if (!appToken || !tableId) throw new Error('群未绑定多维表格，无法恢复记录');

  const config = await getBotRuntimeConfig();
  if (!config) throw new Error('飞书机器人配置不可用，无法恢复多维表格记录');
  const domain = normalizeFeishuDomain(config.feishu.domain);
  const { token } = await getTenantAccessToken({
    domain,
    appId: config.feishu.appId,
    appSecret: config.feishu.appSecret,
  });
  const groupName = String(group.projectName || group.name || '');
  const fields = buildTaskFieldsFromRow(task, groupName);
  const newRecordId = await createBitableTaskRecord({
    domain,
    token,
    appToken,
    tableId,
    fields,
    chatId: String(group.chatId || ''),
  });
  try {
    await eadaf.update('taskUpdate', input.taskId, {
      bitableRecordId: newRecordId,
      lastSyncedAt: nowIso(),
    });
  } catch (error) {
    // 记录已新建但回填失败：尝试撤销新建记录，避免下次重试时产生重复行。
    await deleteBitableTaskRecord({ domain, token, appToken, tableId, recordId: newRecordId }).catch(() => undefined);
    throw error;
  }

  await recordAudit({
    actorName: '来报（自动恢复）',
    actorType: 'system',
    action: 'task.bitable_restore',
    targetType: 'task',
    targetId: input.taskId,
    targetLabel: `${String(task.taskNo || '')} ${String(task.title || '')}`.slice(0, 120),
    summary: `非授权用户删除多维表格任务记录，已自动恢复 ${String(task.taskNo || '')}`,
    detail: {
      taskNo: String(task.taskNo || ''),
      groupId,
      groupName,
      oldRecordId: input.recordId,
      newRecordId,
      operatorOpenId: input.operatorOpenId,
      operatorName: input.operatorName,
    },
    ip: 'feishu-event',
  }).catch(() => undefined);
  logger.info('已自动恢复被删除的多维表格任务记录', {
    taskNo: String(task.taskNo || ''),
    oldRecordId: input.recordId,
    newRecordId,
    operatorOpenId: input.operatorOpenId,
  });
  return true;
}

function enqueuePendingRestore(input: Omit<PendingRestore, 'attempts' | 'nextAt'>): void {
  const previous = pendingRestores.get(input.taskId);
  pendingRestores.set(input.taskId, {
    ...input,
    attempts: (previous?.attempts || 0) + 1,
    nextAt: Date.now() + Math.max(30_000, Math.min(5 * 60_000, 30_000 * (previous?.attempts || 0) + 30_000)),
  });
}

/** 调度器 tick 调用：重试此前恢复失败的任务记录（内存队列，单实例）。 */
export async function retryPendingBitableRecordRestores(): Promise<number> {
  if (!pendingRestores.size) return 0;
  let restored = 0;
  for (const [taskId, item] of [...pendingRestores]) {
    if (Date.now() < item.nextAt) continue;
    try {
      const ok = await restoreDeletedBitableTaskRecord({
        taskId,
        recordId: item.recordId,
        operatorOpenId: item.operatorOpenId,
        operatorName: item.operatorName,
      });
      if (ok) {
        pendingRestores.delete(taskId);
        restored += 1;
      } else {
        pendingRestores.delete(taskId);
      }
    } catch (error) {
      enqueuePendingRestore({
        taskId,
        recordId: item.recordId,
        groupId: item.groupId,
        operatorOpenId: item.operatorOpenId,
        operatorName: item.operatorName,
      });
      logger.warn('重试恢复多维表格任务记录失败', { taskId, attempts: item.attempts, error: safeError(error).slice(0, 200) });
      if (item.attempts >= 12) pendingRestores.delete(taskId);
    }
  }
  return restored;
}

/** 处理飞书 drive.file.bitable_record_changed_v1 事件（由长连接事件队列串行调用）。 */
export async function handleBitableRecordChangedEvent(data: unknown): Promise<void> {
  const event = readRecordChangedEvent(data);
  if (!event.deletedRecordIds.length || !event.fileToken || !event.tableId) return;

  const eadaf = getEadafClient();
  let groups: EadafRow[];
  try {
    groups = await eadaf.findAll('groupFind');
  } catch (error) {
    logger.warn('处理多维表格删除事件：读取群组失败', { error: safeError(error).slice(0, 200) });
    return;
  }
  const group = groups.find(
    (row) =>
      String(row.bitableTaskTableId || '') === event.tableId &&
      String(row.bitableAppToken || extractBitableAppToken(row.bitableUrl) || '') === event.fileToken,
  );
  if (!group) return; // 非本系统绑定的任务表（或项目/周报等其它表），不处理
  const groupId = String(group.id || '');
  const groupName = String(group.projectName || group.name || '');
  let tasks: EadafRow[] = [];
  try {
    tasks = await eadaf.findAll('taskFind', { groupId });
  } catch (error) {
    logger.warn('处理多维表格删除事件：读取任务失败', { groupId, error: safeError(error).slice(0, 200) });
    return;
  }

  const configRow = await ensureConfigRow();
  const authorizedUsers = normalizeTaskDeleteAuthorizedUsers(configRow.taskDeleteAuthorizedUsers);
  const authorized = isTaskDeleteAuthorizedByFeishuOpenId(event.operatorOpenId, authorizedUsers);
  let operatorName = authorizedUsers.find((user) => user.openId === event.operatorOpenId)?.name || '';
  if (!operatorName && event.operatorOpenId) {
    try {
      const config = await getBotRuntimeConfig();
      if (config && group.chatId) {
        const domain = normalizeFeishuDomain(config.feishu.domain);
        const { token } = await getTenantAccessToken({
          domain,
          appId: config.feishu.appId,
          appSecret: config.feishu.appSecret,
        });
        const members = await listChatMembers({ domain, token, chatId: String(group.chatId) });
        operatorName = members.find((member) => member.openId === event.operatorOpenId)?.name || '';
      }
    } catch {
      /* 操作者姓名仅用于审计展示，取不到不影响处理 */
    }
  }

  for (const recordId of event.deletedRecordIds) {
    if (consumeExpectedBitableRecordDeletion(recordId)) {
      logger.info('跳过预期内的多维表格任务记录删除（归档等系统流程）', { recordId, groupName });
      continue;
    }
    const index = tasks.findIndex((task) => String(task.bitableRecordId || '') === recordId);
    if (index < 0) continue;
    const task = tasks[index];
    if (String(task.archiveStatus || '') === 'archived') continue;
    const taskId = String(task.id || '');
    const taskNo = String(task.taskNo || '');
    const title = String(task.title || '');

    if (authorized) {
      try {
        await eadaf.delete('taskDelete', taskId);
        tasks.splice(index, 1);
        await recordAudit({
          actorName: operatorName || event.operatorOpenId || '飞书用户',
          actorType: 'feishu',
          action: 'task.delete',
          targetType: 'task',
          targetId: taskId,
          targetLabel: `${taskNo} ${title}`.slice(0, 120),
          summary: `飞书多维表格中删除任务 ${taskNo}（授权用户）`,
          detail: {
            taskNo,
            title,
            groupId,
            groupName,
            recordId,
            operatorOpenId: event.operatorOpenId,
            operatorName,
            source: 'drive.file.bitable_record_changed_v1',
          },
          ip: 'feishu-event',
        }).catch(() => undefined);
        logger.info('授权用户删除多维表格任务记录，已同步删除 EADAF 任务', {
          taskNo,
          recordId,
          operatorOpenId: event.operatorOpenId,
        });
      } catch (error) {
        logger.warn('授权删除：写 EADAF 任务删除失败，稍后重试', { taskNo, error: safeError(error).slice(0, 200) });
        // 记录已删但 EADAF 任务未删：放进恢复队列会把它重建；改为用下一条事件前无法重试，直接记录告警。
      }
      continue;
    }

    try {
      await restoreDeletedBitableTaskRecord({
        taskId,
        recordId,
        operatorOpenId: event.operatorOpenId,
        operatorName,
      });
    } catch (error) {
      logger.warn('非授权删除后自动恢复多维表格任务记录失败，已入重试队列', {
        taskNo,
        recordId,
        operatorOpenId: event.operatorOpenId,
        error: safeError(error).slice(0, 200),
      });
      enqueuePendingRestore({ taskId, recordId, groupId, operatorOpenId: event.operatorOpenId, operatorName });
      await recordAudit({
        actorName: '来报（自动恢复）',
        actorType: 'system',
        action: 'task.bitable_restore_failed',
        targetType: 'task',
        targetId: taskId,
        targetLabel: `${taskNo} ${title}`.slice(0, 120),
        summary: `非授权删除后自动恢复失败，将重试：${taskNo}`,
        detail: {
          taskNo,
          recordId,
          groupId,
          operatorOpenId: event.operatorOpenId,
          error: safeError(error).slice(0, 300),
        },
        ip: 'feishu-event',
      }).catch(() => undefined);
    }
  }
}

export const __test__ = { readRecordChangedEvent, isTaskDeleteAuthorizedByFeishuOpenId };
