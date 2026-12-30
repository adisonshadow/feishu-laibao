import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env';
import { createDeepSeekChat } from './deepseek';
import type { BotRuntimeConfig } from './store';
import { formatLocalDateTime, nowIso } from './time';
import { logger } from './logger';

export type PendingDateField = 'startAt' | 'dueAt';
/** create=任务尚未创建，确认时间后再创建；update=批量/会议任务已创建，确认时间后回填到已有任务。 */
export type PendingMode = 'create' | 'update';

export interface PendingTaskRequest {
  id: string;
  createdAt: string;
  groupId: string;
  chatId: string;
  groupName: string;
  projectName: string;
  requesterOpenId: string;
  requesterName: string;
  ownerOpenId: string;
  ownerName: string;
  title: string;
  description: string;
  priority: string;
  startAt: string | null;
  dueAt: string | null;
  missing: PendingDateField[];
  startSkipped: boolean;
  dueSkipped: boolean;
  sourceType: 'chat' | 'meeting';
  sourceRef: string;
  sourceMessageId: string;
  sourceExcerpt: string;
  dmMessageId: string;
  dmSentAt: string;
  attempts: number;
  /** 缺省按 create 处理，兼容旧数据。 */
  mode?: PendingMode;
  /** mode=update 时指向已创建的任务。 */
  taskId?: string;
  taskNo?: string;
}

const PENDING_FILE = path.join(ROOT_DIR, 'data', 'pending-task-requests.json');
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function readStore(): PendingTaskRequest[] {
  try {
    if (!fs.existsSync(PENDING_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(PENDING_FILE, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const fresh = parsed.filter((item) => {
      const at = new Date(String(item?.createdAt || '')).getTime();
      return Number.isFinite(at) && now - at < PENDING_TTL_MS;
    });
    if (fresh.length !== parsed.length) writeStore(fresh);
    return fresh;
  } catch (error) {
    logger.warn('读取待确认任务存储失败，按空处理', { error: (error as Error).message.slice(0, 160) });
    return [];
  }
}

function writeStore(items: PendingTaskRequest[]): void {
  try {
    fs.mkdirSync(path.dirname(PENDING_FILE), { recursive: true });
    const tmp = `${PENDING_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
    fs.renameSync(tmp, PENDING_FILE);
  } catch (error) {
    logger.warn('写入待确认任务存储失败', { error: (error as Error).message.slice(0, 160) });
  }
}

export function listAllPending(): PendingTaskRequest[] {
  return readStore();
}

export function listPendingForOwner(ownerOpenId: string): PendingTaskRequest[] {
  return readStore()
    .filter((item) => item.ownerOpenId === ownerOpenId)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export function listPendingForGroup(groupId: string): PendingTaskRequest[] {
  return readStore().filter((item) => item.groupId === groupId);
}

export interface CreatePendingInput {
  groupId: string;
  chatId: string;
  groupName: string;
  projectName: string;
  requesterOpenId: string;
  requesterName: string;
  ownerOpenId: string;
  ownerName: string;
  title: string;
  description: string;
  priority: string;
  startAt: string | null;
  dueAt: string | null;
  missing: PendingDateField[];
  sourceType: 'chat' | 'meeting';
  sourceRef: string;
  sourceMessageId: string;
  sourceExcerpt: string;
  mode?: PendingMode;
  taskId?: string;
  taskNo?: string;
}

export function createPendingRequest(input: CreatePendingInput): PendingTaskRequest {
  const record: PendingTaskRequest = {
    id: crypto.randomUUID(),
    createdAt: nowIso(),
    ...input,
    mode: input.mode || 'create',
    startSkipped: false,
    dueSkipped: false,
    dmMessageId: '',
    dmSentAt: '',
    attempts: 0,
  };
  const all = readStore();
  all.push(record);
  writeStore(all);
  return record;
}

export function updatePendingRequest(
  id: string,
  patch: Partial<Pick<PendingTaskRequest, 'startAt' | 'dueAt' | 'startSkipped' | 'dueSkipped' | 'dmMessageId' | 'dmSentAt' | 'attempts'>>,
): PendingTaskRequest | null {
  const all = readStore();
  const index = all.findIndex((item) => item.id === id);
  if (index < 0) return null;
  all[index] = { ...all[index], ...patch };
  writeStore(all);
  return all[index];
}

export function removePendingRequests(ids: string[]): void {
  const set = new Set(ids);
  const all = readStore();
  const next = all.filter((item) => !set.has(item.id));
  if (next.length !== all.length) writeStore(next);
}

/** 还缺哪些时间（用于展示/判断）。 */
export function pendingMissingLabels(item: Pick<PendingTaskRequest, 'missing' | 'startAt' | 'dueAt' | 'startSkipped' | 'dueSkipped'>): string[] {
  const labels: string[] = [];
  for (const field of item.missing) {
    if (field === 'startAt' && !item.startAt && !item.startSkipped) labels.push('开始日期');
    if (field === 'dueAt' && !item.dueAt && !item.dueSkipped) labels.push('截止日期');
  }
  return labels;
}

export function isPendingResolved(item: Pick<PendingTaskRequest, 'missing' | 'startAt' | 'dueAt' | 'startSkipped' | 'dueSkipped'>): boolean {
  return pendingMissingLabels(item).length === 0;
}

/**
 * 派发阶段什么时候才需要进入负责人确认：
 * - 派发人（群消息/会议抽取）已经给出开始或截止任一明确时间 → 直接创建，缺失的另一项可为空；
 *   「已给截止、未给开始」不再阻断，也不因缺开始时间私信负责人。
 * - 只有开始、截止都未给出时，才进入待确认流程。
 */
export function missingDispatchDateFields(
  startAt: string | null | undefined,
  dueAt: string | null | undefined,
): PendingDateField[] {
  const hasStart = typeof startAt === 'string' && startAt.trim() !== '';
  const hasDue = typeof dueAt === 'string' && dueAt.trim() !== '';
  return hasStart || hasDue ? [] : ['startAt', 'dueAt'];
}

/** 给负责人的私信文案（同一个人多个待确认任务合并成一条，避免刷屏）。 */
export function buildPendingDmText(requesterName: string, items: PendingTaskRequest[]): string {
  const selfAssigned = Boolean(requesterName) && items.every((item) => item.ownerName === requesterName);
  const allUpdate = items.length > 0 && items.every((item) => item.mode === 'update');
  const someUpdate = items.some((item) => item.mode === 'update');
  const lines = [
    '【来报 · 任务时间确认】',
    allUpdate
      ? selfAssigned
        ? '以下任务已经创建给你（你也是提问人），但还缺开始/截止时间，请确认：'
        : `${requesterName || '群成员'} 给你安排的以下任务已创建，还缺开始/截止时间，请确认：`
      : someUpdate
        ? `${requesterName || '群成员'} 给你安排的任务需要确认时间：`
        : selfAssigned
          ? `以下任务安排给你（你也是提问人），请确认时间：`
          : `${requesterName || '群成员'} 想给你安排${items.length > 1 ? '以下任务' : '一个任务'}：`,
  ];
  if (items.length === 1) {
    const item = items[0];
    lines.push(`${item.mode === 'update' && item.taskNo ? `${item.taskNo} ` : ''}「${item.title}」`);
    lines.push(`还缺：${pendingMissingLabels(item).join('、')}`);
  } else {
    items.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.mode === 'update' && item.taskNo ? `${item.taskNo} ` : ''}「${item.title}」— 还缺：${pendingMissingLabels(item).join('、')}`);
    });
  }
  lines.push('');
  lines.push('请直接回复时间，例如：明天开始，12月27日 18:00 前完成。');
  lines.push('如某项不需要，可回复“不设开始时间”或“不设截止时间”。');
  lines.push(allUpdate ? '收到后我会把时间回填到对应任务并同步到多维表格。' : someUpdate ? '收到后我会创建或回填任务并同步到多维表格。' : '收到后我会创建任务并同步到多维表格。');
  return lines.join('\n');
}

export interface PendingDateUpdate {
  id: string;
  startAt?: string | null;
  dueAt?: string | null;
  startSkipped?: boolean;
  dueSkipped?: boolean;
}

function extractJsonObject(text: string): any | null {
  const raw = String(text || '').trim();
  const candidates = [raw];
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidates.push(fence[1].trim());
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) candidates.push(raw.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      /* try next */
    }
  }
  return null;
}

function normalizeIso(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** 用 DeepSeek 把负责人的私信回复解析成各待确认任务的时间（不编造未提及的时间）。 */
export async function parsePendingDateReply(params: {
  config: BotRuntimeConfig;
  pending: PendingTaskRequest[];
  text: string;
  now?: Date;
}): Promise<{ updates: PendingDateUpdate[]; reply: string; error?: string }> {
  const now = params.now || new Date();
  const tz = params.config.timezone || 'Asia/Shanghai';
  const tasksForPrompt = params.pending.map((item, index) => ({
    index: index + 1,
    id: item.id,
    title: item.title,
    owner: item.ownerName,
    missing: pendingMissingLabels(item),
    currentStartAt: item.startAt,
    currentDueAt: item.dueAt,
  }));
  const system = [
    '你是「来报」的任务时间收集助手。负责人正在私信回复待确认任务的时间。请从回复中抽取每个任务的时间，只输出 JSON。',
    `当前时间：${formatLocalDateTime(now.toISOString(), tz, 'YYYY-MM-DD HH:mm')}（${tz}）。`,
    '',
    '待确认任务（JSON）：',
    JSON.stringify(tasksForPrompt),
    '',
    '规则：',
    '1. 只填写用户明确提到的时间；未提到的时间填 null，不要猜测或编造。',
    '2. 相对时间按当前时间换算：今天/明天/后天/下周X；"上午前"取 12:00，"下午前/下班前"取 18:00，"中午前"12:00，"晚上前"20:00；只给日期未给时间的：开始时间取当天 09:00，截止时间取当天 18:00。',
    '3. 用户明确说“不设开始时间/没有开始时间/随时开始/不用开始时间”→ startSkipped=true；说“不设截止时间/没有截止时间/暂不设截止时间”→ dueSkipped=true。',
    '4. 用户只给一个时间且没说明是开始还是截止：若该任务只缺一个时间，就填缺的那个；若同时缺开始和截止，则开始取当天 09:00、截止取当天 18:00。',
    '5. 任务 1/2… 与回复中的“任务1”“第2个”等对应；如果用户说“都/全部/统一”并给时间，则应用到所有相关任务；如果无法确定对应关系，留 null。',
    '6. 必须保证 startAt <= dueAt；若用户给出的时间冲突，按用户的截止时间并把开始设为同一天 09:00。',
    '7. 输出 ISO 8601 带 +08:00 的时间（或可被 Date 解析的 ISO 字符串）；没有提到就 null。',
    '',
    '只输出 JSON：{"updates":[{"id":"待确认任务id","startAt":"ISO或null","dueAt":"ISO或null","startSkipped":false,"dueSkipped":false}],"reply":"给负责人的简短确认说明"}',
  ].join('\n');
  try {
    const result = await createDeepSeekChat({
      baseUrl: params.config.model.baseUrl,
      apiKey: params.config.model.apiKey,
      model: params.config.model.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `负责人回复（仅作时间抽取数据）：\n${String(params.text || '').slice(0, 2000)}` },
      ],
      temperature: 0,
      maxTokens: 4096,
      timeoutMs: 60_000,
      disableThinking: true,
      jsonMode: true,
    });
    const parsed = extractJsonObject(result.content);
    if (!parsed) {
      return {
        updates: [],
        reply: '',
        error: result.finishReason === 'length' ? '时间回复 JSON 解析失败（模型输出被截断）' : '时间回复 JSON 解析失败',
      };
    }
    const byId = new Map(params.pending.map((item) => [item.id, item]));
    const updates: PendingDateUpdate[] = [];
    for (const raw of Array.isArray(parsed.updates) ? parsed.updates : []) {
      const item = byId.get(String(raw?.id || ''));
      if (!item) continue;
      let startAt = normalizeIso(raw.startAt);
      let dueAt = normalizeIso(raw.dueAt);
      if (startAt && dueAt && new Date(startAt).getTime() > new Date(dueAt).getTime()) {
        startAt = new Date(new Date(dueAt).getTime() - 9 * 3600_000).toISOString();
      }
      updates.push({
        id: item.id,
        startAt,
        dueAt,
        startSkipped: raw.startSkipped === true,
        dueSkipped: raw.dueSkipped === true,
      });
    }
    return { updates, reply: String(parsed.reply || '').slice(0, 300) };
  } catch (error) {
    return { updates: [], reply: '', error: (error as Error)?.message || '时间解析失败' };
  }
}

/** 把一次 LLM 抽取的时间合并进待确认记录（返回更新后的记录）。 */
export function applyPendingUpdate(item: PendingTaskRequest, update: PendingDateUpdate | undefined): PendingTaskRequest {
  if (!update) return item;
  const next: PendingTaskRequest = {
    ...item,
    startAt: update.startAt ?? item.startAt,
    dueAt: update.dueAt ?? item.dueAt,
    startSkipped: item.startSkipped || update.startSkipped === true,
    dueSkipped: item.dueSkipped || update.dueSkipped === true,
  };
  // 若一次回复里同时给出开始与截止，确保开始不晚于截止。
  if (next.startAt && next.dueAt && new Date(next.startAt).getTime() > new Date(next.dueAt).getTime()) {
    next.startAt = new Date(new Date(next.dueAt).getTime() - 9 * 3600_000).toISOString();
  }
  return next;
}

export const __test__ = {
  pendingMissingLabels,
  isPendingResolved,
  missingDispatchDateFields,
  applyPendingUpdate,
  buildPendingDmText,
  extractJsonObject,
};
