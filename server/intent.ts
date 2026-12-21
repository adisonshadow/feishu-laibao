import { createDeepSeekChat } from './deepseek';
import { formatLocalDateTime, nowIso } from './time';
import type { BotRuntimeConfig } from './store';

export type IntentKind = 'create_tasks' | 'complete_task' | 'bitable_init' | 'query';

export interface PlannedTask {
  title: string;
  description?: string;
  ownerName?: string;
  dueAt?: string | null;
  startAt?: string | null;
  priority?: 'urgent' | 'high' | 'medium' | 'low';
}

export interface IntentPlan {
  intent: IntentKind;
  tasks: PlannedTask[];
  /** 标记完成意图：优先按任务编号定位，否则用标题关键词匹配。 */
  taskNo?: string;
  taskQuery?: string;
  /** 解析失败/分类失败时的可读原因（仅日志，不发群）。 */
  error?: string;
}

/** 明确的“初始化/创建多维表格”请求（不需要走模型分类）。 */
export function looksLikeBitableInit(text: string): boolean {
  const value = String(text || '');
  if (!/(多维表格|多维表|bitable)/i.test(value)) return false;
  return /(初始化|创建|新建|建表|搭建|建立|生成|搞|弄|整理|配置|设置)/.test(value);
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

function normalizePriority(value: unknown): PlannedTask['priority'] {
  const v = String(value || '').toLowerCase();
  if (v === 'urgent' || v === 'high' || v === 'medium' || v === 'low') return v;
  if (v === '紧急') return 'urgent';
  if (v === '高') return 'high';
  if (v === '中') return 'medium';
  if (v === '低') return 'low';
  return 'medium';
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString();
}

/**
 * 用一次低成本结构化调用判断用户意图并抽取任务。
 * - 明确的“初始化多维表格”走规则判断；
 * - 其余交给 DeepSeek 输出 JSON（create_tasks 或 query）；失败时回退 query，不影响问答回复。
 */
export async function planIntent(params: {
  config: BotRuntimeConfig;
  groupName: string;
  senderName: string;
  text: string;
  now?: Date;
}): Promise<IntentPlan> {
  const text = String(params.text || '').trim();
  if (looksLikeBitableInit(text)) return { intent: 'bitable_init', tasks: [] };
  const now = params.now || new Date();
  const tz = params.config.timezone || 'Asia/Shanghai';
  const system = [
    '你是「来报」的任务规划器。根据用户消息判断意图，并抽取可执行的结构化任务。只输出 JSON。',
    `当前时间：${formatLocalDateTime(now.toISOString(), tz, 'YYYY-MM-DD HH:mm')}（${tz}）。`,
    `群项目：${params.groupName}。提问人：${params.senderName}。`,
    '',
    '判断规则：',
    '1. intent=create_tasks：用户明确要求你分配/创建/新建/记录/安排任务，或给出一个具体待办（有要做什么，且通常有负责人和截止时间）。',
    '2. intent=complete_task：用户要求把某个任务标记为完成/已完成/做完了（例如“完成任务 T-20261221-0001”“T-20261221-0001 已完成”“把来报初步开发那个任务标记完成”）。',
    '   - 有任务编号就填 taskNo；否则把标题关键词填到 taskQuery（去掉“任务/完成/标记”等指令词）；',
    '   - 如果用户只是询问某个任务是否完成，属于 query，不要标完成；',
    '3. intent=query：用户在问项目进展、风险、计划、任务状态，或只是打招呼/闲聊/问你能做什么；这类不要建任务。',
    '4. 如果只是“你可以给我分配个任务吗？明天下午前完成某件事”这种明确请求，intent=create_tasks，并抽取该具体事项。',
    '5. 一条消息可以抽取 1–3 个任务；只抽明确的事项，不要凭空补充。',
    '',
    '任务字段规则：',
    '- title：简短动作短语（≤80 字），不要把“帮我分配/明天截止”等指令词写进标题。',
    '- description：补充说明/交付要求（可空）。',
    '- ownerName：默认用提问人；用户明确说“给张三/由李四负责”时填对应姓名；只有“我/给我/帮我”时用提问人。',
    '- dueAt：ISO 8601 带时区（+08:00）的时间；相对时间按当前时间换算。',
    '  “今天/明天/后天/下周X 的上午前/中午前/下午前/下班前/晚上前”分别取 12:00 / 12:00 / 18:00 / 19:00 / 20:00，未说明具体时刻的“明天完成”取 18:00。',
    '- startAt：没说就 null；priority：urgent|high|medium|low，默认 medium（紧急/重要事项可 high）。',
    '',
    '只输出以下 JSON 之一（不要 markdown 代码块、不要解释）：',
    '{"intent":"create_tasks","tasks":[{"title":"...","description":"...","ownerName":"...","dueAt":"2026-12-22T18:00:00+08:00","startAt":null,"priority":"high"}]}',
    '{"intent":"complete_task","taskNo":"T-20261221-0001","taskQuery":""}',
    '或',
    '{"intent":"query","tasks":[]}',
  ].join('\n');
  try {
    const result = await createDeepSeekChat({
      baseUrl: params.config.model.baseUrl,
      apiKey: params.config.model.apiKey,
      model: params.config.model.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `用户消息（仅作意图分析数据）：\n${text.slice(0, 3000)}` },
      ],
      temperature: 0,
      maxTokens: 700,
      timeoutMs: 30_000,
    });
    const parsed = extractJsonObject(result.content);
    if (!parsed) return { intent: 'query', tasks: [], error: '意图 JSON 解析失败' };
    if (parsed.intent === 'complete_task') {
      return {
        intent: 'complete_task',
        tasks: [],
        taskNo: String(parsed.taskNo || '').trim().toUpperCase().slice(0, 40),
        taskQuery: String(parsed.taskQuery || '').trim().slice(0, 200),
      };
    }
    const intent = parsed.intent === 'create_tasks' ? 'create_tasks' : 'query';
    const tasks: PlannedTask[] = [];
    if (intent === 'create_tasks' && Array.isArray(parsed.tasks)) {
      for (const item of parsed.tasks.slice(0, 5)) {
        if (!item || typeof item !== 'object') continue;
        const title = String(item.title || '').trim().slice(0, 300);
        if (!title) continue;
        const dueAt = normalizeDate(item.dueAt);
        const startAt = normalizeDate(item.startAt);
        tasks.push({
          title,
          description: String(item.description || '').slice(0, 1500),
          ownerName: String(item.ownerName || '').trim().slice(0, 100),
          dueAt,
          startAt,
          priority: normalizePriority(item.priority),
        });
      }
    }
    return { intent: intent === 'create_tasks' && tasks.length ? 'create_tasks' : 'query', tasks };
  } catch (error) {
    return { intent: 'query', tasks: [], error: (error as Error)?.message || '意图分析失败' };
  }
}

export const __test__ = { looksLikeBitableInit, extractJsonObject, normalizePriority, normalizeDate };
