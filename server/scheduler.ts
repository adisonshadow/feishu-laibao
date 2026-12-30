import crypto from 'node:crypto';
import dayjs from 'dayjs';
import { TASK_STATUS_LABELS } from '../shared/constants';
import { getEadafClient, type EadafRow } from './eadaf';
import { readEnv } from './env';
import { getBotRuntimeConfig, ensureConfigRow, recordOutgoingBotMessage, type BotRuntimeConfig } from './store';
import { getTenantAccessToken, sendGroupText, normalizeFeishuDomain } from './feishu';
import { createDeepSeekChat } from './deepseek';
import { logger, safeError } from './logger';
import { formatLocalDateTime, startOfWeekIso, addDaysIso, nowIso } from './time';
import { deleteBitableTaskRecord } from './bitable';
import { runBitableSync, type BitableSyncSummary } from './bitable-sync';
import {
  cancelExpectedBitableRecordDeletion,
  markExpectedBitableRecordDeletion,
  retryPendingBitableRecordRestores,
} from './task-deletion-guard';

/**
 * 阶段二调度器：到期提醒 / 每周简报 / 30 天归档。
 * - 单进程定时器（启动即跑一次补做，之后每 60 秒 tick）；多实例时只能有一个实例开启 SCHEDULER_ENABLED。
 * - 幂等：提醒用 Task.reminderStage + JobRun.jobKey；周报用 WeeklyBrief.briefKey + JobRun.jobKey；
 *   归档用 ArchiveBatch.batchKey + JobRun.jobKey。
 */

const eadaf = getEadafClient();

function flag(value: unknown, fallback = true): boolean {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const text = String(value).trim().toLowerCase();
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  return fallback;
}

function asString(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

interface SchedulerRuntimeState {
  enabled: boolean;
  ticking: boolean;
  startedAt: string | null;
  lastTickAt: string | null;
  lastSummary: unknown;
  interval: ReturnType<typeof setInterval> | null;
}

const schedulerState: SchedulerRuntimeState = {
  enabled: false,
  ticking: false,
  startedAt: null,
  lastTickAt: null,
  lastSummary: null,
  interval: null,
};

export function getSchedulerStatus(): { enabled: boolean; ticking: boolean; startedAt: string | null; lastTickAt: string | null; lastSummary: unknown } {
  return {
    enabled: schedulerState.enabled,
    ticking: schedulerState.ticking,
    startedAt: schedulerState.startedAt,
    lastTickAt: schedulerState.lastTickAt,
    lastSummary: schedulerState.lastSummary,
  };
}

export interface ReminderRunSummary {
  checked: number;
  sent: number;
  skipped: number;
  failed: number;
  /** 因本轮多维表格同步失败而推迟提醒的候选数（下轮同步成功后再提醒）。 */
  blockedBySync?: number;
  items: Array<{ taskNo: string; stage: string; status: string; error?: string }>;
}

export interface WeeklyRunSummary {
  weekStart: string;
  weekEnd: string;
  groups: number;
  sent: number;
  skipped: number;
  failed: number;
  items: Array<{ groupName: string; status: string; briefId?: string; messageId?: string; error?: string }>;
}

export interface ArchiveRunSummary {
  scanned: number;
  groups: number;
  batches: number;
  archivedTasks: number;
  deleteFailed: number;
  items: Array<{ groupName: string; batchKey: string; batchId?: string; taskCount: number; deleted: number; failed: number; error?: string }>;
}

async function issueToken(config: BotRuntimeConfig): Promise<string> {
  const domain = normalizeFeishuDomain(config.feishu.domain);
  const info = await getTenantAccessToken({ domain, appId: config.feishu.appId, appSecret: config.feishu.appSecret });
  return info.token;
}

async function recordJobRun(input: {
  jobKey: string;
  jobType: string;
  status: 'succeeded' | 'failed';
  groupId?: string;
  chatId?: string;
  groupName?: string;
  scheduledFor?: string | null;
  startedAt: string;
  finishedAt: string;
  attempt?: number;
  triggeredBy: string;
  summary: string;
  errorMessage?: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await eadaf.insert('jobRunInsert', {
      jobKey: input.jobKey,
      jobType: input.jobType,
      status: input.status,
      groupId: input.groupId || '',
      chatId: input.chatId || '',
      groupName: input.groupName || '',
      scheduledFor: input.scheduledFor || input.startedAt,
      startedAt: input.startedAt,
      finishedAt: input.finishedAt,
      durationMs: Math.max(0, new Date(input.finishedAt).getTime() - new Date(input.startedAt).getTime()),
      attempt: input.attempt ?? 1,
      triggeredBy: input.triggeredBy,
      summary: input.summary.slice(0, 500),
      errorMessage: (input.errorMessage || '').slice(0, 500),
      detailsJson: input.details || {},
    });
  } catch (error) {
    logger.warn('写入 JobRun 失败', { jobKey: input.jobKey, error: safeError(error) });
  }
}

async function findJobRun(jobKey: string): Promise<EadafRow | null> {
  try {
    return await eadaf.findOne('jobRunFind', { jobKey });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 到期提醒 / 逾期提醒
// ---------------------------------------------------------------------------

/** 对 24 小时内到期（lead）和已逾期（overdue）的任务各提醒一次；不修改任务状态。 */
export async function runReminderScan(
  params: { triggeredBy?: string; now?: Date; force?: boolean; syncSummary?: BitableSyncSummary } = {},
): Promise<ReminderRunSummary> {
  const now = params.now || new Date();
  const triggeredBy = params.triggeredBy || 'schedule';
  const summary: ReminderRunSummary = { checked: 0, sent: 0, skipped: 0, failed: 0, items: [] };
  const config = await getBotRuntimeConfig();
  if (!config) return summary;
  const configRow = await ensureConfigRow();
  if (!params.force && !flag(configRow.reminderEnabled, true)) return summary;
  // 提醒前先回读多维表格：人工关闭的任务（已完成/已取消）不能在 EADAF 还停留在旧状态时被误催。
  // 定时 tick 已同步过时会传入 syncSummary 复用结果；手动运行提醒时在这里补一次同步。
  const syncSummary = params.syncSummary || (await runBitableSync({ triggeredBy, now }));
  const syncFailedGroups = new Set(syncSummary.failedGroupIds);
  // 在枚举群之前就失败（例如读 EADAF 失败）时 failedGroupIds 为空但 errors 非空；同样不能拿旧状态去提醒。
  const syncGloballyFailed = syncSummary.errors.length > 0 && syncFailedGroups.size === 0;
  const leadHours = Math.max(1, Number(configRow.reminderLeadHours) || 24);
  const tz = config.timezone || 'Asia/Shanghai';
  let token = '';
  try {
    token = await issueToken(config);
  } catch (error) {
    logger.warn('到期提醒：获取飞书 token 失败', { error: safeError(error) });
    return summary;
  }
  const [groups, tasks] = await Promise.all([eadaf.findAll('groupFind'), eadaf.findAll('taskFind')]);
  const activeGroups = new Map(groups.filter((g) => asString(g.status || 'active') === 'active').map((g) => [asString(g.id), g]));
  const botName = config.botName || config.feishu.botName || '来报';
  const botOpenId = config.feishu.botOpenId || '';
  const domain = normalizeFeishuDomain(config.feishu.domain);
  const nowMs = now.getTime();

  for (const task of tasks) {
    const status = asString(task.status || 'todo');
    if (!['todo', 'in_progress', 'blocked'].includes(status)) continue;
    const dueMs = task.dueAt ? new Date(asString(task.dueAt)).getTime() : NaN;
    if (!Number.isFinite(dueMs)) continue;
    const group = activeGroups.get(asString(task.groupId));
    if (!group) continue;
    summary.checked += 1;
    const currentStage = asString(task.reminderStage || 'none');
    let stage: 'lead' | 'overdue' | '' = '';
    if (nowMs >= dueMs) {
      if (currentStage !== 'overdue') stage = 'overdue';
    } else if (nowMs >= dueMs - leadHours * 3_600_000) {
      if (currentStage === 'none' || currentStage === '') stage = 'lead';
    }
    if (!stage) {
      summary.skipped += 1;
      continue;
    }
    if (syncGloballyFailed || syncFailedGroups.has(asString(task.groupId))) {
      // 拉取/回写失败时 EADAF 可能是旧状态（例如人工已完成但没同步进来），宁可推迟本轮也不误发。
      summary.skipped += 1;
      summary.blockedBySync = (summary.blockedBySync || 0) + 1;
      continue;
    }
    const jobKey = `expiry_reminder:${asString(task.id)}:${stage}`;
    const existingJob = await findJobRun(jobKey);
    if (existingJob && asString(existingJob.status) === 'succeeded') {
      // 历史已成功提醒但任务 stage 未回写时补齐，避免重复发。
      await eadaf.update('taskUpdate', asString(task.id), { reminderStage: stage, lastRemindedAt: asString(existingJob.finishedAt) || nowIso() }).catch(() => undefined);
      summary.skipped += 1;
      continue;
    }
    const startedAt = nowIso();
    const chatId = asString(group.chatId || task.chatId);
    const groupId = asString(group.id);
    const groupName = asString(group.projectName || group.name || '项目群');
    const taskNo = asString(task.taskNo);
    const title = asString(task.title);
    const ownerName = asString(task.ownerName) || '未指定负责人';
    const ownerOpenId = asString(task.ownerOpenId);
    const dueLabel = formatLocalDateTime(new Date(dueMs).toISOString(), tz, 'MM-DD HH:mm');
    const statusLabel = TASK_STATUS_LABELS[status as keyof typeof TASK_STATUS_LABELS] || status;
    const body =
      stage === 'lead'
        ? `【到期提醒】任务 ${taskNo}「${title}」将于 ${dueLabel} 截止（当前状态：${statusLabel}）。请负责人及时推进，完成后可用 @${botName} 标记完成。`
        : `【逾期提醒】任务 ${taskNo}「${title}」已超过截止时间 ${dueLabel}（当前状态：${statusLabel}）。请负责人尽快处理或同步进展。`;
    const mention = ownerOpenId ? `<at user_id="${ownerOpenId}">${ownerName.replace(/[<>&"]/g, '')}</at> ` : '';
    const sendText = `${mention}${body}`;
    const displayContent = `@${ownerName} ${body}`;
    try {
      const sent = await sendGroupText({
        domain,
        token,
        chatId,
        text: sendText,
        uuid: crypto.createHash('sha256').update(`reminder:${jobKey}:${dueMs}`).digest('hex').slice(0, 40),
      });
      await recordOutgoingBotMessage({
        messageKey: sent.messageId,
        chatId,
        groupId,
        groupName,
        senderOpenId: botOpenId,
        senderName: botName,
        content: displayContent.slice(0, 4000),
        sentAt: nowIso(),
        model: 'scheduler:reminder',
        rawJson: { jobType: 'expiry_reminder', taskId: asString(task.id), taskNo, stage },
      }).catch((error) => logger.warn('提醒消息已发送但写入历史失败', { error: safeError(error) }));
      const finishedAt = nowIso();
      await eadaf.update('taskUpdate', asString(task.id), { reminderStage: stage, lastRemindedAt: finishedAt });
      await recordJobRun({
        jobKey,
        jobType: 'expiry_reminder',
        status: 'succeeded',
        groupId,
        chatId,
        groupName,
        scheduledFor: new Date(dueMs).toISOString(),
        startedAt,
        finishedAt,
        triggeredBy,
        summary: `已在群内提醒 ${ownerName}：${taskNo}「${title}」${stage === 'lead' ? '即将到期' : '已逾期'}`,
        details: { taskId: asString(task.id), taskNo, stage, ownerOpenId, messageId: sent.messageId },
      });
      summary.sent += 1;
      summary.items.push({ taskNo, stage, status: 'sent' });
    } catch (error) {
      const finishedAt = nowIso();
      const message = safeError(error);
      await recordJobRun({
        jobKey,
        jobType: 'expiry_reminder',
        status: 'failed',
        groupId,
        chatId,
        groupName,
        scheduledFor: new Date(dueMs).toISOString(),
        startedAt,
        finishedAt,
        triggeredBy,
        summary: `到期提醒发送失败：${taskNo}`,
        errorMessage: message,
        details: { taskId: asString(task.id), taskNo, stage },
      });
      summary.failed += 1;
      summary.items.push({ taskNo, stage, status: 'failed', error: message.slice(0, 160) });
      logger.warn('到期提醒发送失败', { taskNo, stage, error: message });
    }
  }
  return summary;
}

// ---------------------------------------------------------------------------
// 每周简报
// ---------------------------------------------------------------------------

interface BriefTaskFacts {
  taskNo: string;
  title: string;
  ownerName: string;
  status: string;
  priority: string;
  dueAt: string | null;
  completedAt: string | null;
  progress: number;
  description: string;
}

function fallbackWeeklyBody(groupName: string, facts: BriefTaskFacts[], weekStart: string, weekEnd: string, tz: string): string {
  const done = facts.filter((task) => task.status === 'done');
  const active = facts.filter((task) => task.status === 'todo' || task.status === 'in_progress' || task.status === 'blocked');
  const overdue = active.filter((task) => task.dueAt && new Date(task.dueAt).getTime() < Date.now());
  const upcoming = active.filter((task) => task.dueAt && new Date(task.dueAt).getTime() >= Date.now());
  const fmtDue = (task: BriefTaskFacts): string => (task.dueAt ? formatLocalDateTime(task.dueAt, tz, 'MM-DD HH:mm') : '未设置');
  const line = (task: BriefTaskFacts): string => `- ${task.taskNo}「${task.title}」｜负责人：${task.ownerName || '未指定'}｜${TASK_STATUS_LABELS[task.status as keyof typeof TASK_STATUS_LABELS] || task.status}${task.dueAt ? `｜截止：${fmtDue(task)}` : ''}`;
  const sections: string[] = [`${groupName} · ${weekStart} ~ ${weekEnd}`, ''];
  sections.push('一、本周完成');
  sections.push(done.length ? done.map(line).join('\n') : '暂无已完成任务。');
  sections.push('', '二、进行中');
  sections.push(active.filter((task) => !overdue.includes(task) && !upcoming.includes(task)).map(line).join('\n') || '暂无进行中任务。');
  if (upcoming.length) {
    sections.push('', '三、即将到期 / 下周计划');
    sections.push(upcoming.slice(0, 15).map(line).join('\n'));
  }
  sections.push('', '四、风险与逾期');
  sections.push(overdue.length ? overdue.slice(0, 15).map((task) => `${line(task)}（已逾期）`).join('\n') : '暂无逾期任务。');
  sections.push('', '请各位负责人按截止时间推进；需要调整可直接在群内 @来报。');
  return sections.join('\n');
}

async function buildWeeklyBody(params: {
  config: BotRuntimeConfig;
  groupName: string;
  facts: BriefTaskFacts[];
  weekStartDate: string;
  weekEndDate: string;
  now: Date;
}): Promise<{ body: string; modelUsed: string }> {
  const tz = params.config.timezone || 'Asia/Shanghai';
  const fallback = fallbackWeeklyBody(params.groupName, params.facts, params.weekStartDate, params.weekEndDate, tz);
  if (!params.config.model.apiKey) return { body: fallback, modelUsed: 'template' };
  try {
    const persona = String(params.config.botPersona || '').trim();
    const instructions = [
      '你是「来报」的 AI 项目经理。根据给定的事实数据，为项目群写一篇本周周报，直接发到飞书群。',
      '要求：简体中文、纯文本（不要 Markdown 表格、不要代码块、不要 HTML），适合手机阅读；不超过 900 字。',
      '结构固定四段：一、本周完成；二、进行中；三、风险与逾期；四、下周计划。',
      '必须严格依据事实数据，不要编造不存在的任务、数字或结论；没有内容就写“暂无”。',
      '可以给出简短的推进建议，但不要承诺你无法执行的动作（你只能读取任务、创建任务、初始化多维表格）。',
      '不要 @所有人；不要输出任何密钥或内部 ID。',
      persona
        ? `【人格设定】只影响称呼、语气与表达风格，必须服从以上事实、结构与安全要求：${persona.slice(0, 1000)}`
        : '【人格设定】未设置：使用专业、简洁、可靠的项目经理语气。',
    ].join('\n');
    const user = JSON.stringify({
      group: params.groupName,
      weekStart: params.weekStartDate,
      weekEnd: params.weekEndDate,
      generatedAt: formatLocalDateTime(params.now.toISOString(), tz, 'YYYY-MM-DD HH:mm'),
      taskCount: params.facts.length,
      tasks: params.facts.slice(0, 80),
    });
    const result = await createDeepSeekChat({
      baseUrl: params.config.model.baseUrl,
      apiKey: params.config.model.apiKey,
      model: params.config.model.model,
      messages: [
        { role: 'system', content: instructions },
        { role: 'user', content: `以下是本项目群的任务事实（JSON）：\n${user}` },
      ],
      temperature: 0.25,
      // deepseek-flash 默认会深度思考，思考 token 与正文共用 max_tokens；1400 容易截断周报。
      maxTokens: 4096,
      timeoutMs: 60_000,
    });
    const content = String(result.content || '').trim();
    if (content.length < 20) return { body: fallback, modelUsed: 'template' };
    return { body: content.slice(0, 4000), modelUsed: result.model || params.config.model.model };
  } catch (error) {
    logger.warn('周报 AI 生成失败，使用模板兜底', { error: safeError(error) });
    return { body: fallback, modelUsed: 'template' };
  }
}

/** 生成并发送当前周的每周简报；已 sent 的群不会重复发送。 */
export async function runWeeklyBriefJob(params: { triggeredBy?: string; now?: Date; force?: boolean; send?: boolean } = {}): Promise<WeeklyRunSummary> {
  const now = params.now || new Date();
  const triggeredBy = params.triggeredBy || 'schedule';
  const config = await getBotRuntimeConfig();
  const tz = config?.timezone || 'Asia/Shanghai';
  const weekStartIso = startOfWeekIso(now, tz);
  const weekStartDate = formatLocalDateTime(weekStartIso, tz, 'YYYY-MM-DD');
  const weekEndIso = addDaysIso(weekStartIso, 7);
  const weekEndDate = formatLocalDateTime(addDaysIso(weekStartIso, 6), tz, 'YYYY-MM-DD');
  const summary: WeeklyRunSummary = { weekStart: weekStartDate, weekEnd: weekEndDate, groups: 0, sent: 0, skipped: 0, failed: 0, items: [] };
  if (!config) return summary;
  const configRow = await ensureConfigRow();
  if (!params.force && !flag(configRow.weeklyBriefEnabled, true)) return summary;
  let token = '';
  try {
    token = await issueToken(config);
  } catch (error) {
    logger.warn('周报：获取飞书 token 失败', { error: safeError(error) });
    return summary;
  }
  const groups = (await eadaf.findAll('groupFind')).filter((g) => asString(g.status || 'active') === 'active');
  summary.groups = groups.length;
  const domain = normalizeFeishuDomain(config.feishu.domain);
  const botName = config.botName || config.feishu.botName || '来报';
  const botOpenId = config.feishu.botOpenId || '';
  const allTasks = await eadaf.findAll('taskFind');

  for (const group of groups) {
    const groupId = asString(group.id);
    const chatId = asString(group.chatId);
    const groupName = asString(group.projectName || group.name || '项目群');
    const briefKey = `weekly:${chatId}:${weekStartDate}`;
    const jobKey = `weekly_brief:${groupId}:${weekStartDate}`;
    const startedAt = nowIso();
    try {
      const existingBrief = await eadaf.findOne('weeklyBriefFind', { briefKey });
      if (existingBrief && asString(existingBrief.status) === 'sent') {
        summary.skipped += 1;
        summary.items.push({ groupName, status: 'skipped-balanced' });
        continue;
      }
      const existingJob = await findJobRun(jobKey);
      if (existingJob && asString(existingJob.status) === 'succeeded') {
        summary.skipped += 1;
        summary.items.push({ groupName, status: 'skipped' });
        continue;
      }
      const attempt = existingJob ? Math.min(3, Number(existingJob.attempt || 1) + 1) : 1;
      if (existingJob && attempt > 3) {
        summary.skipped += 1;
        summary.items.push({ groupName, status: 'skipped-max-attempts' });
        continue;
      }
      const groupTasks = allTasks.filter((task) => asString(task.groupId) === groupId && asString(task.status) !== 'cancelled');
      const facts: BriefTaskFacts[] = groupTasks.map((task) => ({
        taskNo: asString(task.taskNo),
        title: asString(task.title),
        ownerName: asString(task.ownerName),
        status: asString(task.status || 'todo'),
        priority: asString(task.priority || 'medium'),
        dueAt: task.dueAt ? new Date(asString(task.dueAt)).toISOString() : null,
        completedAt: task.completedAt ? new Date(asString(task.completedAt)).toISOString() : null,
        progress: Number(task.progress || 0),
        description: asString(task.description).slice(0, 300),
      }));
      const { body, modelUsed } = await buildWeeklyBody({
        config,
        groupName,
        facts,
        weekStartDate,
        weekEndDate,
        now,
      });
      const title = `来报周报｜${groupName} · ${weekStartDate} ~ ${weekEndDate}`;
      const content = `【来报周报｜${groupName}】\n${weekStartDate} ~ ${weekEndDate}\n\n${body}`;
      const generatedAt = nowIso();
      const briefFields: Record<string, unknown> = {
        briefKey,
        groupId,
        chatId,
        groupName,
        weekStart: weekStartDate,
        weekEnd: weekEndDate,
        title,
        content,
        summaryJson: { taskCount: facts.length, completed: facts.filter((t) => t.status === 'done').length },
        status: 'generated',
        messageId: '',
        generatedAt,
        errorMessage: '',
        triggeredBy,
        modelUsed,
      };
      let briefId = '';
      if (existingBrief) {
        await eadaf.update('weeklyBriefUpdate', asString(existingBrief.id), briefFields);
        briefId = asString(existingBrief.id);
      } else {
        const inserted = await eadaf.insert('weeklyBriefInsert', briefFields);
        briefId = asString(inserted.id);
      }
      if (params.send === false) {
        summary.skipped += 1;
        summary.items.push({ groupName, status: 'generated-dry-run', briefId });
        continue;
      }
      let messageId = '';
      try {
        const sent = await sendGroupText({
          domain,
          token,
          chatId,
          text: content,
          uuid: crypto.createHash('sha256').update(`weekly:${briefKey}`).digest('hex').slice(0, 40),
        });
        messageId = sent.messageId;
        const sentAt = nowIso();
        await eadaf.update('weeklyBriefUpdate', briefId, { status: 'sent', messageId, sentAt });
        await eadaf.update('groupUpdate', groupId, { lastBriefAt: sentAt }).catch(() => undefined);
        await recordOutgoingBotMessage({
          messageKey: messageId,
          chatId,
          groupId,
          groupName,
          senderOpenId: botOpenId,
          senderName: botName,
          content: content.slice(0, 4000),
          sentAt,
          model: `scheduler:weekly_brief:${modelUsed}`,
          rawJson: { jobType: 'weekly_brief', briefKey, weekStart: weekStartDate, weekEnd: weekEndDate },
        }).catch((error) => logger.warn('周报已发送但写入历史失败', { error: safeError(error) }));
        await recordJobRun({
          jobKey,
          jobType: 'weekly_brief',
          status: 'succeeded',
          groupId,
          chatId,
          groupName,
          scheduledFor: dayjs(weekStartIso).tz(tz).add(5, 'day').hour(11).minute(0).second(0).millisecond(0).toISOString(),
          startedAt,
          finishedAt: nowIso(),
          attempt,
          triggeredBy,
          summary: `已发送第 ${weekStartDate} 周周报（${facts.length} 条任务）`,
          details: { briefKey, briefId, messageId, modelUsed, taskCount: facts.length },
        });
        summary.sent += 1;
        summary.items.push({ groupName, status: 'sent', briefId, messageId });
      } catch (error) {
        const message = safeError(error);
        await eadaf.update('weeklyBriefUpdate', briefId, { status: 'failed', errorMessage: message.slice(0, 400) }).catch(() => undefined);
        await recordJobRun({
          jobKey,
          jobType: 'weekly_brief',
          status: 'failed',
          groupId,
          chatId,
          groupName,
          startedAt,
          finishedAt: nowIso(),
          attempt,
          triggeredBy,
          summary: `周报发送失败：${groupName}`,
          errorMessage: message,
          details: { briefKey, briefId },
        });
        summary.failed += 1;
        summary.items.push({ groupName, status: 'failed', briefId, error: message.slice(0, 160) });
        logger.warn('周报发送失败', { groupName, error: message });
      }
    } catch (error) {
      const message = safeError(error);
      logger.warn('周报群处理失败', { groupName, error: message });
      await recordJobRun({
        jobKey,
        jobType: 'weekly_brief',
        status: 'failed',
        groupId,
        chatId,
        groupName,
        startedAt,
        finishedAt: nowIso(),
        triggeredBy,
        summary: `周报生成失败：${groupName}`,
        errorMessage: message,
      });
      summary.failed += 1;
      summary.items.push({ groupName, status: 'failed', error: message.slice(0, 160) });
    }
  }
  return summary;
}

// ---------------------------------------------------------------------------
// 30 天归档：直接删除多维表格中的已完成任务记录（EADAF 长期保留全部任务）
// ---------------------------------------------------------------------------

/**
 * 语义（与用户确认）：
 * - EADAF（来报）保存所有任务，长期保留，不删除；
 * - 群绑定的多维表格只保留未完成任务 + 最近 N 天（默认 30 天，可配置）内完成的任务；
 * - 到期后调度器直接删除多维表格里的任务记录，不写本地文件、不做 SHA-256 校验；
 * - EADAF 任务只把 archiveStatus 标为 archived（记录删除时间与批次），删除失败的标为 archive_failed 待重试。
 */
export async function runArchiveJob(params: { triggeredBy?: string; now?: Date; force?: boolean } = {}): Promise<ArchiveRunSummary> {
  const now = params.now || new Date();
  const triggeredBy = params.triggeredBy || 'schedule';
  const summary: ArchiveRunSummary = { scanned: 0, groups: 0, batches: 0, archivedTasks: 0, deleteFailed: 0, items: [] };
  const config = await getBotRuntimeConfig();
  const configRow = await ensureConfigRow();
  if (!params.force && !flag(configRow.archiveEnabled, true)) return summary;
  const retentionDays = Math.max(1, Number(configRow.archiveRetentionDays) || 30);
  const tz = config?.timezone || configRow.timezone || 'Asia/Shanghai';
  const rows = await eadaf.findAll('taskFind');
  summary.scanned = rows.length;
  const eligible = rows.filter((row) => {
    if (asString(row.status) !== 'done') return false;
    const archiveStatus = asString(row.archiveStatus || 'retained');
    if (archiveStatus === 'archived' || archiveStatus === 'archive_failed') return false;
    const completedMs = row.completedAt ? new Date(asString(row.completedAt)).getTime() : NaN;
    if (!Number.isFinite(completedMs)) return false;
    return completedMs + retentionDays * 86_400_000 <= now.getTime();
  });
  if (!eligible.length) return summary;

  let token = '';
  if (config) {
    try {
      token = await issueToken(config);
    } catch (error) {
      logger.warn('归档：获取飞书 token 失败，将无法删除多维表格记录', { error: safeError(error) });
    }
  }
  const byGroup = new Map<string, EadafRow[]>();
  for (const row of eligible) {
    const gid = asString(row.groupId) || 'unknown';
    byGroup.set(gid, [...(byGroup.get(gid) || []), row]);
  }
  const groups = await eadaf.findAll('groupFind');
  const groupById = new Map(groups.map((g) => [asString(g.id), g]));
  summary.groups = byGroup.size;

  for (const [groupId, groupRows] of byGroup) {
    const group = groupById.get(groupId);
    const groupName = asString(group?.projectName || group?.name || '未知项目群');
    const chatId = asString(group?.chatId || groupRows[0]?.chatId);
    const startedAt = nowIso();
    const stamp = formatLocalDateTime(now.toISOString(), tz, 'YYYYMMDD-HHmmss');
    let batchKey = `ARCHIVE-${stamp}-${groupId.slice(0, 6)}`;
    const existingBatch = await eadaf.findOne('archiveBatchFind', { batchKey }).catch(() => null);
    if (existingBatch) batchKey = `${batchKey}-${crypto.randomBytes(2).toString('hex')}`;
    const appToken = asString(group?.bitableAppToken);
    const tableId = asString(group?.bitableTaskTableId);
    const canDelete = Boolean(token && appToken && tableId);
    let deletedBitableCount = 0;
    let deleteFailedCount = 0;
    const failedTaskIds = new Set<string>();

    // 直接删除多维表格中的任务记录；删除不存在（1254043）视为已删除。
    for (const row of groupRows) {
      const recordId = asString(row.bitableRecordId);
      if (!recordId) continue; // 从未同步到多维表格：无需删除，直接归档
      if (!canDelete) {
        deleteFailedCount += 1;
        failedTaskIds.add(asString(row.id));
        continue;
      }
      markExpectedBitableRecordDeletion(recordId);
      const result = await deleteBitableTaskRecord({
        domain: normalizeFeishuDomain(config?.feishu.domain || 'https://open.feishu.cn'),
        token,
        appToken,
        tableId,
        recordId,
      });
      if (!result.deleted || result.notFound) cancelExpectedBitableRecordDeletion(recordId);
      if (result.deleted) {
        deletedBitableCount += 1;
      } else {
        deleteFailedCount += 1;
        failedTaskIds.add(asString(row.id));
        logger.warn('归档删除多维表格记录失败', { taskNo: asString(row.taskNo), recordId, error: result.error });
      }
    }
    const finishedAt = nowIso();
    const errorMessage = deleteFailedCount ? `${deleteFailedCount} 条多维表格记录删除失败，任务标记为归档失败待重试` : '';

    let batch: EadafRow;
    try {
      batch = await eadaf.insert('archiveBatchInsert', {
        batchKey,
        status: 'completed',
        scope: 'group',
        chatId,
        groupName,
        taskCount: groupRows.length,
        fileCount: 0,
        fileName: '',
        filePath: '',
        fileSha256: '',
        fileSize: 0,
        manifestJson: {
          batchKey,
          groupId,
          groupName,
          generatedAt: finishedAt,
          taskCount: groupRows.length,
          deletedBitableCount,
          deleteFailedCount,
          tasks: groupRows.map((row) => ({
            id: asString(row.id),
            taskNo: asString(row.taskNo),
            title: asString(row.title),
            bitableRecordId: asString(row.bitableRecordId),
          })),
        },
        deletedBitableCount,
        deleteFailedCount,
        errorMessage,
        startedAt,
        finishedAt,
        triggeredBy,
        createdBy: triggeredBy === 'manual' ? 'admin' : 'scheduler',
      });
    } catch (error) {
      const message = safeError(error);
      logger.error('归档批次写入失败（多维表格记录可能已删除，下次扫描会重试）', { groupName, batchKey, error: message });
      await recordJobRun({
        jobKey: `archive_completed:${batchKey}`,
        jobType: 'archive_completed',
        status: 'failed',
        groupId,
        chatId,
        groupName,
        startedAt,
        finishedAt: nowIso(),
        triggeredBy,
        summary: `归档批次写入失败：${groupName}`,
        errorMessage: message,
        details: { batchKey, deletedBitableCount, deleteFailedCount },
      });
      summary.items.push({ groupName, batchKey, taskCount: groupRows.length, deleted: deletedBitableCount, failed: deleteFailedCount, error: message.slice(0, 200) });
      continue;
    }

    let archivedCount = 0;
    for (const row of groupRows) {
      const taskId = asString(row.id);
      const failed = failedTaskIds.has(taskId);
      await eadaf.update('taskUpdate', taskId, {
        archiveStatus: failed ? 'archive_failed' : 'archived',
        archiveBatchId: batchKey,
        archivedAt: finishedAt,
        archiveFilePath: '',
        archiveSha256: '',
        updatedBy: triggeredBy === 'manual' ? 'admin' : 'scheduler',
        lastModifiedAt: finishedAt,
      });
      if (!failed) archivedCount += 1;
    }
    summary.archivedTasks += archivedCount;
    summary.deleteFailed += deleteFailedCount;
    summary.batches += 1;
    const batchId = asString(batch.id);
    await recordJobRun({
      jobKey: `archive_completed:${batchKey}`,
      jobType: 'archive_completed',
      status: 'succeeded',
      groupId,
      chatId,
      groupName,
      startedAt,
      finishedAt,
      triggeredBy,
      summary: `已从多维表格删除 ${deletedBitableCount} 条已完成任务记录（共 ${groupRows.length} 条到期，失败 ${deleteFailedCount} 条）；EADAF 保留全部任务`,
      details: { batchKey, batchId, taskCount: groupRows.length, archivedCount, deletedBitableCount, deleteFailedCount },
    });
    summary.items.push({ groupName, batchKey, batchId, taskCount: groupRows.length, deleted: deletedBitableCount, failed: deleteFailedCount });
  }
  return summary;
}

// ---------------------------------------------------------------------------
// 调度器循环与手动触发
// ---------------------------------------------------------------------------

export type AutomationJobKind = 'reminders' | 'weekly_brief' | 'archive' | 'bitable_sync';

export async function runAutomationJob(
  kind: AutomationJobKind,
  opts: { triggeredBy?: 'schedule' | 'manual' | 'startup'; now?: Date; force?: boolean } = {},
): Promise<{ kind: AutomationJobKind; summary: ReminderRunSummary | WeeklyRunSummary | ArchiveRunSummary | BitableSyncSummary }> {
  const triggeredBy = opts.triggeredBy || 'manual';
  if (kind === 'bitable_sync') return { kind, summary: await runBitableSync({ triggeredBy, now: opts.now }) };
  if (kind === 'reminders') return { kind, summary: await runReminderScan({ triggeredBy, now: opts.now, force: opts.force }) };
  if (kind === 'weekly_brief') return { kind, summary: await runWeeklyBriefJob({ triggeredBy, now: opts.now, force: opts.force }) };
  return { kind, summary: await runArchiveJob({ triggeredBy, now: opts.now, force: opts.force }) };
}

async function tick(triggeredBy: 'startup' | 'schedule'): Promise<void> {
  if (schedulerState.ticking) return;
  schedulerState.ticking = true;
  const startedAt = nowIso();
  try {
    const config = await getBotRuntimeConfig();
    if (!config) return;
    const now = new Date();
    const tz = config.timezone || 'Asia/Shanghai';
    const local = dayjs(now).tz(tz);
    const summary: Record<string, unknown> = { at: now.toISOString(), triggeredBy };
    try {
      const restored = await retryPendingBitableRecordRestores();
      if (restored) summary.bitableRestored = restored;
    } catch (error) {
      logger.warn('重试恢复多维表格任务记录失败', { error: safeError(error) });
    }
    let bitableSync: BitableSyncSummary | undefined;
    try {
      bitableSync = await runBitableSync({ triggeredBy, now });
      summary.bitableSync = bitableSync;
      if (bitableSync.failed) {
        logger.warn('多维表格同步存在失败，相关群的候选提醒将在本轮跳过', {
          failed: bitableSync.failed,
          failedGroupIds: bitableSync.failedGroupIds,
        });
      }
    } catch (error) {
      summary.bitableSyncError = safeError(error);
      logger.warn('多维表格同步执行失败', { error: safeError(error) });
    }
    try {
      summary.reminders = await runReminderScan({ triggeredBy, now, syncSummary: bitableSync });
    } catch (error) {
      summary.remindersError = safeError(error);
      logger.warn('定时到期提醒执行失败', { error: safeError(error) });
    }
    // 每周六 11:00 后（含周日补做）为本周生成一次周报。
    const weekStartIso = startOfWeekIso(now, tz);
    const scheduledWeekly = dayjs(weekStartIso).tz(tz).add(5, 'day').hour(11).minute(0).second(0).millisecond(0);
    const weekEndMs = dayjs(weekStartIso).add(7, 'day').valueOf();
    if (now.getTime() >= scheduledWeekly.valueOf() && now.getTime() < weekEndMs) {
      try {
        summary.weekly = await runWeeklyBriefJob({ triggeredBy, now });
      } catch (error) {
        summary.weeklyError = safeError(error);
        logger.warn('每周简报执行失败', { error: safeError(error) });
      }
    }
    // 每日 03:00 之后执行归档扫描（启动晚于 03:00 会补做；无到期任务不产生记录）。
    if (local.hour() >= 3) {
      try {
        summary.archive = await runArchiveJob({ triggeredBy, now });
      } catch (error) {
        summary.archiveError = safeError(error);
        logger.warn('归档扫描执行失败', { error: safeError(error) });
      }
    }
    schedulerState.lastSummary = summary;
    const hasWork =
      bitableSync?.applied ||
      bitableSync?.pushed ||
      (summary.reminders as ReminderRunSummary | undefined)?.sent ||
      (summary.weekly as WeeklyRunSummary | undefined)?.sent ||
      (summary.archive as ArchiveRunSummary | undefined)?.batches;
    if (hasWork || triggeredBy === 'startup') {
      logger.info('调度器本轮完成', {
        triggeredBy,
        bitableApplied: bitableSync?.applied || 0,
        bitablePushed: bitableSync?.pushed || 0,
        remindersSent: (summary.reminders as ReminderRunSummary | undefined)?.sent || 0,
        weeklySent: (summary.weekly as WeeklyRunSummary | undefined)?.sent || 0,
        archiveBatches: (summary.archive as ArchiveRunSummary | undefined)?.batches || 0,
        durationMs: Date.now() - new Date(startedAt).getTime(),
      });
    }
  } catch (error) {
    logger.warn('调度器 tick 失败', { error: safeError(error) });
  } finally {
    schedulerState.lastTickAt = nowIso();
    schedulerState.ticking = false;
  }
}

/** 启动进程内调度器（受 SCHEDULER_ENABLED 控制，默认开启；本地开发请设 false）。 */
export function startScheduler(): void {
  const env = readEnv();
  if (!env.schedulerEnabled) {
    schedulerState.enabled = false;
    logger.info('阶段二调度器未启用（SCHEDULER_ENABLED=false）；到期提醒/周报/归档不会自动执行');
    return;
  }
  if (schedulerState.interval) return;
  schedulerState.enabled = true;
  schedulerState.startedAt = nowIso();
  logger.info('阶段二调度器已启动：每 60 秒先同步多维表格再检查到期提醒；周六 11:00 后生成周报；每日 03:00 后归档扫描');
  setTimeout(() => void tick('startup'), 4_000).unref?.();
  schedulerState.interval = setInterval(() => void tick('schedule'), 60_000);
  schedulerState.interval.unref?.();
}

export function stopScheduler(): void {
  if (schedulerState.interval) {
    clearInterval(schedulerState.interval);
    schedulerState.interval = null;
  }
  schedulerState.enabled = false;
}

export const __test__ = { fallbackWeeklyBody };
