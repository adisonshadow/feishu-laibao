import { createDeepSeekChat } from './deepseek';
import { formatLocalDateTime, nowIso } from './time';
import type { BotRuntimeConfig } from './store';
import { extractMeetingLink } from './meeting';

export type IntentKind = 'create_tasks' | 'complete_task' | 'bitable_init' | 'bitable_optimize' | 'meeting' | 'query';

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
  /** 会议纪要链接（intent=meeting 时）。 */
  meetingUrl?: string;
  /** 解析失败/分类失败时的可读原因（仅日志，不发群）。 */
  error?: string;
}

/**
 * 多维表格类请求（不需要走模型分类）：初始化 / 优化升级。
 * 关键：用户说“优化多维表格/加字段/加看板”是在要求助手改表，绝不能建造成待办任务。
 *
 * 规则必须高精度：任务清单里经常出现“看板液晶屏位置”“生成的智能体”“记录任务”等词，
 * 不能因为零散命中“看板/生成/记录”就把整条建任务请求抢走执行初始化/优化。
 * 因此动作词必须与“多维表格/多维表/任务表”等对象形成明确搭配，或使用“加个看板/加字段”这类独立指令。
 */
const BITABLE_CORE_NOUN = '(?:多维表格|多维表|飞书表格|bitable|项目管理表)';
const BITABLE_TABLE_NOUN = '(?:任务表|项目表|数据表)';
const TASK_TRACKING_RE =
  /(?:创建|新建|建个|建一个|派发|分配|安排|添加|记一下|记录|加个|建立|登记|录入)[^，。；,;\n]{0,12}(?:任务|待办)(?!表|列表|管理)|(?:任务|待办)[^，。；,;\n]{0,10}(?:分配|创建|新建|派发)/;
const TASK_COMPLETION_RE =
  /标记(?:为)?完成|完成(?:一下)?任务|完成任务|(?:任务|待办)[^，。；,;\n]{0,12}(?:已|都)?完成|已完成|做完了/;

export function classifyBitableAction(text: string): 'bitable_init' | 'bitable_optimize' | null {
  const value = String(text || '').trim();
  if (!value) return null;
  // 明确在安排任务（例如“建个任务：优化多维表格”）或标记任务完成时，交给任务链路，不抢走。
  if (TASK_TRACKING_RE.test(value) || TASK_COMPLETION_RE.test(value)) return null;

  const core = BITABLE_CORE_NOUN;
  const table = BITABLE_TABLE_NOUN;
  // 初始化：动作词必须直接作用于表格对象（“初始化 多维表格”“给本群建一个多维表格”“生成项目表”）。
  const initPatterns = [
    new RegExp(`(?:初始化|创建|新建|搭建|建立|生成|建|整|做|搞|弄|配置|设置|整理)(?:一下|下|一个|个|一套|一版|份)?[^，。；,;\\n]{0,16}${core}`, 'i'),
    new RegExp(`${core}[^，。；,;\\n]{0,10}(?:初始化|建表|创建|新建|搭建|生成|建好|做好|弄好|搞定)`, 'i'),
    new RegExp(`(?:初始化|创建|新建|搭建|建立|建|生成|做|搞|弄)(?:一下|下|一个|个|一套|一版|份)?[^，。；,;\\n]{0,8}${table}`, 'i'),
    new RegExp(`${table}[^，。；,;\\n]{0,8}(?:初始化|建表|创建|新建|搭建|生成)`, 'i'),
  ];
  // 优化：多维表格本体 + 优化动作（双向短距），或独立的“加个看板/加字段/看板太简陋”指令。
  const optimizePatterns = [
    new RegExp(
      `(?:优化|升级|完善|丰富|改进|增强|美化|重构|改版|扩充|调整|改造|迭代|加|新增|增补|增加|补充|补)(?:一下|下|一个|个|几个|点)?[^，。；,;\\n]{0,12}${core}`,
      'i',
    ),
    new RegExp(
      `${core}[^，。；,;\\n]{0,12}(?:优化|升级|完善|丰富|改进|增强|美化|重构|改版|扩充|调整|改造|迭代|新增|增加|增补|补充|加|太简陋|简陋|不够|不好用|难看|需要优化)`,
      'i',
    ),
    new RegExp(
      `${table}[^，。；,;\\n]{0,10}(?:加|新增|增加|增补|补充|优化|升级|调整|美化|看板|甘特图|筛选视图|仪表盘|视图|字段|做|弄|搞)`,
      'i',
    ),
    /(?:加|添加|新增|增补|增加|补|做|弄|搞|优化|升级|完善|调整|美化)(?:一下|下|一个|个|几个)?(?:看板|甘特图|筛选视图|仪表盘|视图|字段)/,
    /(?:看板|甘特图|筛选视图|仪表盘|视图)[^，。；,;\n]{0,6}(?:简陋|不好用|难看|需要优化|优化一下|升级一下|完善一下)/,
  ];
  if (optimizePatterns.some((pattern) => pattern.test(value))) return 'bitable_optimize';
  if (initPatterns.some((pattern) => pattern.test(value))) return 'bitable_init';
  return null;
}

/** 明确的“初始化/创建多维表格”请求（不需要走模型分类）。 */
export function looksLikeBitableInit(text: string): boolean {
  return classifyBitableAction(text) === 'bitable_init';
}

/** 看起来是在要求助手改系统/表格/页面本身，而不是给自己或别人安排项目待办。 */
export function looksLikeAssistantWorkRequest(text: string): boolean {
  const value = String(text || '');
  // 用户明确说“建个任务/分配任务”时，按任务请求处理。
  if (/(创建|新建|建个|建一个|分配|安排|添加|记一下|记录|加个).{0,8}(任务|待办)/.test(value)) return false;
  return (
    /(帮我|请你?|给我|帮忙).{0,8}(优化|升级|完善|丰富|改进|增强|美化|重构|改版|修改|调整|修复|处理|弄|搞).{0,20}(多维表格|多维表|表格|看板|页面|后台|系统|机器人|提示词|模型|代码|网站|功能)/.test(value) ||
    /(多维表格|多维表|表格|看板|视图|页面|后台|系统|机器人).{0,10}(简陋|不好用|难看|需要优化|优化一下|升级一下|完善一下)/.test(value)
  );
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
  const meeting = extractMeetingLink(text);
  if (meeting) return { intent: 'meeting', tasks: [], meetingUrl: meeting.url };
  if (
    /(会议纪要|会议记录|会议内容|会议要点|会议待办|会议总结|妙记)/.test(text) &&
    /(整理|总结|生成|文档|任务|创建|建|拆)/.test(text) &&
    !/(怎么|如何|配置|权限|什么权限|读不到|打不开)/.test(text)
  ) {
    return { intent: 'meeting', tasks: [], meetingUrl: '' };
  }
  const bitableAction = classifyBitableAction(text);
  if (bitableAction === 'bitable_init') return { intent: 'bitable_init', tasks: [] };
  if (bitableAction === 'bitable_optimize') return { intent: 'bitable_optimize', tasks: [] };
  const assistantWork = looksLikeAssistantWorkRequest(text);
  const now = params.now || new Date();
  const tz = params.config.timezone || 'Asia/Shanghai';
  const system = [
    '你是「来报」的任务规划器。根据用户消息判断意图，并抽取可执行的结构化任务。只输出 JSON。',
    `当前时间：${formatLocalDateTime(now.toISOString(), tz, 'YYYY-MM-DD HH:mm')}（${tz}）。`,
    `群项目：${params.groupName}。提问人：${params.senderName}。`,
    '',
    '判断规则：',
    '1. intent=create_tasks：用户明确要求你分配/创建/新建/记录/安排任务，或给出一个具体的项目待办（有要做什么，且通常有负责人和截止时间）。',
    '   - 用户贴出任务清单/待办列表（如 "# 待办"、`* [ ] 事项`、编号列表、每行一个事项）时，也按 create_tasks，且必须逐条全部抽取，不能只抽前几条，不能把不同事项合并成一条。',
    '   - 只记录用户希望被跟踪的项目工作；**不要**把用户要求你“优化/升级/完善/初始化多维表格、加字段/视图/看板、改页面/改机器人/改提示词”这类请求建造成任务。',
    '   - 例外：如果用户明确说“建个任务/创建待办/记一个任务/分配任务”，即使事项内容与多维表格/页面有关，也按 create_tasks 抽取（这是用户明确要跟踪的工作）。',
    '   - 不要凭空编造截止时间或负责人：用户没说截止时间就填 null；清单里每条末尾有 @负责人 时以 @ 为准；没写负责人时再默认提问人（仅限明确的待办）。',
    '2. intent=complete_task：用户要求把某个任务标记为完成/已完成/做完了（例如“完成任务 T-20261221-0001”“T-20261221-0001 已完成”“把来报初步开发那个任务标记完成”）。',
    '   - 有任务编号就填 taskNo；否则把标题关键词填到 taskQuery（去掉“任务/完成/标记”等指令词）；',
    '   - 如果用户只是询问某个任务是否完成，属于 query，不要标完成；',
    '3. intent=query：用户在问项目进展、风险、计划、任务状态，或只是打招呼/闲聊/问你能做什么；这类不要建任务。',
    '4. 如果只是“你可以给我分配个任务吗？明天下午前完成某件事”这种明确请求，intent=create_tasks，并抽取该具体事项。',
    '5. 一条消息可以抽取 1–20 个任务：零散描述可合并同类项；如果是任务清单则逐条抽取全部（最多 20 条），不要遗漏、不要只取前 3 条。只抽明确的事项，不要凭空补充。',
    '',
    '任务字段规则：',
    '- title：简短动作短语（≤80 字），不要把“帮我分配/明天截止/来自某某”等指令词写进标题；可保留“：”前的概括词或冒号后的具体动作，但不要整段照抄。',
    '- description：补充说明/交付要求（可空）。',
    '- ownerName：优先取事项末尾 @ 的群成员姓名（如“@陆世平”）；“（来自蒋晓捷）”是提出人/来源，不是负责人，绝不能填成 ownerName；多个 @ 时 ownerName 填第一个，其余成员写进 description（格式「协同：@姓名」）；默认用提问人；用户明确说“给张三/由李四负责”时填对应姓名；只有“我/给我/帮我”时用提问人。',
    '- dueAt：ISO 8601 带时区（+08:00）的时间；相对时间按当前时间换算。',
    '  “今天/明天/后天/下周X 的上午前/中午前/下午前/下班前/晚上前”分别取 12:00 / 12:00 / 18:00 / 19:00 / 20:00，未说明具体时刻的“明天完成”取 18:00。',
    '  **只有明确的时间承诺/截止要求才填**；“年前/元旦之后/下周找时间/方便时”等模糊表述如果无法确定具体日期，就填 null，严禁编造日期。',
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
        { role: 'user', content: `用户消息（仅作意图分析数据）：\n${text.slice(0, 10000)}` },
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
        intent: 'query',
        tasks: [],
        error: result.finishReason === 'length' ? '意图 JSON 解析失败（模型输出被截断）' : '意图 JSON 解析失败',
      };
    }
    if (assistantWork && parsed.intent === 'create_tasks') {
      return { intent: 'query', tasks: [], error: '已拦截：这是对助手/系统本身的改进请求，不应创建任务' };
    }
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
      for (const item of parsed.tasks.slice(0, 30)) {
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
