import type { TaskDeleteResult } from '../shared/types';
import { deleteBitableTaskRecord, extractBitableAppToken } from './bitable';
import { getEadafClient } from './eadaf';
import { HttpError } from './errors';
import { getTenantAccessToken, normalizeFeishuDomain } from './feishu';
import { logger, safeError } from './logger';
import {
  ensureConfigRow,
  getBotRuntimeConfig,
  normalizeTaskDeleteAuthorizedUsers,
  recordAudit,
} from './store';

/**
 * 后台任务删除授权。
 * - 设置保存在 AppConfig.taskDeleteAuthorizedUsers（EADAF 用户名或显示名，支持多人）。
 * - 默认（白名单为空）任何人都不能删除；后端每个 DELETE 请求都实时校验，不只依赖前端隐藏按钮。
 * - 匹配忽略大小写与首尾空白，兼容 EADAF SSO 返回的 username / displayName。
 */
export interface TaskDeleteActor {
  username: string;
  displayName?: string;
}

export function isTaskDeleteAuthorizedForActor(
  actor: TaskDeleteActor,
  authorizedUsers: string[],
): boolean {
  const actorNames = [actor.username, actor.displayName]
    .map((name) => String(name || '').trim().toLowerCase())
    .filter(Boolean);
  if (!actorNames.length) return false;
  return authorizedUsers.some((item) => actorNames.includes(String(item || '').trim().toLowerCase()));
}

export async function canDeleteTasks(actor: TaskDeleteActor): Promise<boolean> {
  const row = await ensureConfigRow();
  return isTaskDeleteAuthorizedForActor(actor, normalizeTaskDeleteAuthorizedUsers(row.taskDeleteAuthorizedUsers));
}

/**
 * 删除单个任务：已授权管理员可调用。
 * 先删除多维表格中的对应记录（若已绑定且存在），成功后再删除 EADAF Task；
 * 这样 Bitable 删除失败时任务仍可重试，不会留下无法清理的孤儿记录。删除后写入完整审计快照。
 */
export async function deleteTaskAsAuthorizedAdmin(input: {
  taskId: string;
  actor: TaskDeleteActor;
  ip: string;
}): Promise<TaskDeleteResult> {
  const eadaf = getEadafClient();
  const row = await eadaf.findById('taskFindById', input.taskId);
  if (!row) throw new HttpError(404, 'TASK_NOT_FOUND', '任务不存在或已被删除');

  const taskId = String(row.id || input.taskId);
  const taskNo = String(row.taskNo || '');
  const title = String(row.title || '');
  const groupId = String(row.groupId || '');
  const recordId = String(row.bitableRecordId || '');
  let bitableRecordDeleted = false;

  if (recordId) {
    const groupRow = groupId ? await eadaf.findById('groupFindById', groupId).catch(() => null) : null;
    const appToken = String(groupRow?.bitableAppToken || extractBitableAppToken(groupRow?.bitableUrl) || '');
    const tableId = String(groupRow?.bitableTaskTableId || '');
    if (appToken && tableId) {
      const config = await getBotRuntimeConfig();
      if (!config) {
        throw new HttpError(502, 'TASK_DELETE_BITABLE_FAILED', '飞书配置不可用，无法删除多维表格对应记录，任务尚未删除，请稍后重试');
      }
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
        throw new HttpError(
          502,
          'TASK_DELETE_BITABLE_FAILED',
          `获取飞书访问凭据失败，无法删除多维表格对应记录，任务尚未删除：${safeError(error).slice(0, 160)}`,
        );
      }
      const deleted = await deleteBitableTaskRecord({ domain, token, appToken, tableId, recordId });
      if (!deleted.deleted) {
        throw new HttpError(
          502,
          'TASK_DELETE_BITABLE_FAILED',
          `多维表格记录删除失败，任务尚未删除：${String(deleted.error || '请稍后重试').slice(0, 180)}`,
        );
      }
      bitableRecordDeleted = true;
    } else {
      logger.warn('任务删除：任务缺少多维表格绑定，仅删除 EADAF 记录', { taskId, taskNo, recordId });
    }
  }

  try {
    await eadaf.delete('taskDelete', taskId);
  } catch (error) {
    throw new HttpError(502, 'TASK_DELETE_FAILED', `任务删除失败，请稍后重试：${safeError(error).slice(0, 160)}`);
  }

  await recordAudit({
    actorName: input.actor.displayName || input.actor.username,
    actorType: 'admin',
    action: 'task.delete',
    targetType: 'task',
    targetId: taskId,
    targetLabel: `${taskNo} ${title}`.slice(0, 120),
    summary: `删除任务 ${taskNo}${bitableRecordDeleted ? '（含多维表格任务记录）' : ''}`,
    detail: {
      taskNo,
      title,
      groupId,
      chatId: String(row.chatId || ''),
      status: String(row.status || ''),
      archiveStatus: String(row.archiveStatus || ''),
      bitableRecordId: recordId,
      bitableRecordDeleted,
      actorUsername: input.actor.username,
    },
    ip: input.ip,
  }).catch(() => undefined);

  return { id: taskId, taskNo, title, groupId, bitableRecordId: recordId, bitableRecordDeleted };
}

export const __test__ = { isTaskDeleteAuthorizedForActor };
