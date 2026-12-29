import crypto from 'node:crypto';
import { getEadafClient, type EadafRow } from './eadaf';
import { logger } from './logger';
import { nowIso } from './time';

/**
 * 飞书多维表格（Bitable）初始化与任务写入。
 *
 * 设计：每个群一个 Base；Base 内两张表：
 * - 项目：经典项目管理中的项目清单（支持多项目）；
 * - 任务：每个任务一条记录，含任务编号、所属项目、负责人、状态、优先级、日期、进度等。
 * 应用创建的 Base 默认只有应用可见；初始化后会尝试把当前群加为 edit 协作者。
 * 应用通过 tenant token 访问管理员手工绑定到 Group.bitableUrl 的 Base 时，需要该 Base 已把应用加为协作者/文档应用。
 */

const TASK_TABLE_NAME = '任务';
const PROJECT_TABLE_NAME = '项目';

const TASK_STATUS_LABEL: Record<string, string> = {
  todo: '待开始',
  in_progress: '进行中',
  blocked: '阻塞',
  done: '已完成',
  cancelled: '已取消',
};
const TASK_PRIORITY_LABEL: Record<string, string> = {
  urgent: '紧急',
  high: '高',
  medium: '中',
  low: '低',
};

interface BitableContext {
  token: string;
  domain: string;
  chatId: string;
}

class BitableError extends Error {
  code: number | null;
  constructor(message: string, code: number | null = null) {
    super(message);
    this.name = 'BitableError';
    this.code = code;
  }
}

function explainBitableError(code: number | null, msg: string): string {
  const text = String(msg || '').trim();
  if (code === 1254302 || code === 91402 || code === 1770001 || /permission|permission denied|forbidden/i.test(text)) {
    return '飞书多维表格权限不足：请确认应用已开通 bitable:app 权限、已发布版本，并把该 Base 添加应用（或文档应用）为可编辑协作者';
  }
  if (code === 1254043) return '多维表格记录不存在（可能已被删除）';
  if (code === 1254291) return '多维表格写入冲突，请稍后重试';
  if (code === 1254607) return '多维表格数据尚未就绪，请稍后重试';
  return text ? `飞书多维表格接口错误（${code ?? '未知'}）：${text.slice(0, 200)}` : `飞书多维表格调用失败${code ? `（${code}）` : ''}`;
}

async function bitableRequest<T = any>(
  ctx: BitableContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const domain = (ctx.domain || 'https://open.feishu.cn').replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${domain}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${ctx.token}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    throw new BitableError(`无法连接飞书开放平台：${(error as Error).message}`, null);
  }
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* ignore */
  }
  if (!response.ok || (payload && typeof payload.code === 'number' && payload.code !== 0)) {
    const code = typeof payload?.code === 'number' ? payload.code : null;
    throw new BitableError(explainBitableError(code, payload?.msg || payload?.message || `HTTP ${response.status}`), code);
  }
  return payload as T;
}

export function extractBitableAppToken(url: string | undefined | null): string {
  const value = String(url || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    const match = parsed.pathname.match(/\/base\/([A-Za-z0-9_-]+)/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

/** 构造直接跳到「任务」数据表的链接（保留租户域名，去掉旧 query/hash，仅带 table 参数）。 */
export function buildBitableTaskTableUrl(baseUrl: string | undefined | null, taskTableId: string | undefined | null): string {
  const raw = String(baseUrl || '').trim();
  const tableId = String(taskTableId || '').trim();
  if (!raw || !tableId) return '';
  try {
    const url = new URL(raw);
    url.search = '';
    url.hash = '';
    url.searchParams.set('table', tableId);
    return url.toString();
  } catch {
    return '';
  }
}

export function textOfField(value: any): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map((item) => (typeof item === 'string' ? item : item?.text || item?.value || '')).join('');
  if (typeof value === 'object') return String(value.text || value.value || '');
  return '';
}

interface BitableFieldSpec {
  field_name: string;
  type: number;
  property?: Record<string, unknown>;
}

function taskFieldSpecs(projectName: string): BitableFieldSpec[] {
  const text = (field_name: string): BitableFieldSpec => ({ field_name, type: 1 });
  const single = (field_name: string, names: string[]): BitableFieldSpec => ({
    field_name,
    type: 3,
    property: { options: names.map((name) => ({ name })) },
  });
  const date = (field_name: string, dateFormatter = 'yyyy/MM/dd'): BitableFieldSpec => ({
    field_name,
    type: 5,
    property: { date_formatter: dateFormatter, auto_fill: false },
  });
  return [
    text('任务标题'),
    text('任务编号'),
    single('所属项目', [projectName]),
    text('负责人'),
    single('状态', Object.values(TASK_STATUS_LABEL)),
    single('优先级', Object.values(TASK_PRIORITY_LABEL)),
    date('计划开始'),
    date('截止日期'),
    { field_name: '进度(%)', type: 2, property: { formatter: '0' } },
    text('备注'),
    text('来源'),
    date('更新时间', 'yyyy/MM/dd HH:mm'),
    single('任务类型', ['需求', '设计', '开发', '测试', '上线', '运营', '其他']),
    text('里程碑'),
    text('验收标准'),
    date('实际完成日期'),
    { field_name: '标签', type: 4, property: { options: ['重点', '阻塞', '跨团队', '待确认'].map((name) => ({ name })) } },
    text('前置任务'),
    text('风险/阻塞'),
  ];
}

function projectFieldSpecs(): BitableFieldSpec[] {
  return [
    { field_name: '项目名称', type: 1 },
    { field_name: '状态', type: 3, property: { options: ['进行中', '已暂停', '已归档'].map((name) => ({ name })) } },
    { field_name: '负责人', type: 1 },
    { field_name: '说明', type: 1 },
    { field_name: '创建时间', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '关联群ID', type: 1 },
    { field_name: '项目阶段', type: 3, property: { options: ['立项', '规划', '执行', '验收', '上线', '收尾'].map((name) => ({ name })) } },
    { field_name: '健康度', type: 3, property: { options: ['正常', '关注', '风险'].map((name) => ({ name })) } },
    { field_name: '项目目标', type: 1 },
    { field_name: '开始日期', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '计划完成日期', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '项目进度(%)', type: 2, property: { formatter: '0' } },
  ];
}

function milestoneFieldSpecs(projectName: string): BitableFieldSpec[] {
  return [
    { field_name: '里程碑名称', type: 1 },
    { field_name: '所属项目', type: 3, property: { options: [{ name: projectName }] } },
    { field_name: '负责人', type: 1 },
    { field_name: '计划日期', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '实际日期', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '状态', type: 3, property: { options: ['未开始', '进行中', '已完成', '延期'].map((name) => ({ name })) } },
    { field_name: '说明', type: 1 },
    { field_name: '验收标准', type: 1 },
    { field_name: '关联任务', type: 1 },
    { field_name: '更新时间', type: 5, property: { date_formatter: 'yyyy/MM/dd HH:mm', auto_fill: false } },
  ];
}

function riskFieldSpecs(projectName: string): BitableFieldSpec[] {
  return [
    { field_name: '标题', type: 1 },
    { field_name: '所属项目', type: 3, property: { options: [{ name: projectName }] } },
    { field_name: '类型', type: 3, property: { options: ['风险', '问题', '变更'].map((name) => ({ name })) } },
    { field_name: '影响', type: 3, property: { options: ['高', '中', '低'].map((name) => ({ name })) } },
    { field_name: '状态', type: 3, property: { options: ['待处理', '跟进中', '已解决', '已关闭'].map((name) => ({ name })) } },
    { field_name: '负责人', type: 1 },
    { field_name: '截止日期', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '应对措施', type: 1 },
    { field_name: '关联任务', type: 1 },
    { field_name: '更新时间', type: 5, property: { date_formatter: 'yyyy/MM/dd HH:mm', auto_fill: false } },
  ];
}

function weeklyFieldSpecs(projectName: string): BitableFieldSpec[] {
  return [
    { field_name: '周报标题', type: 1 },
    { field_name: '所属项目', type: 3, property: { options: [{ name: projectName }] } },
    { field_name: '周起始', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '周结束', type: 5, property: { date_formatter: 'yyyy/MM/dd', auto_fill: false } },
    { field_name: '内容', type: 1 },
    { field_name: '状态', type: 3, property: { options: ['草稿', '已发送', '失败'].map((name) => ({ name })) } },
    { field_name: '消息ID', type: 1 },
    { field_name: '生成时间', type: 5, property: { date_formatter: 'yyyy/MM/dd HH:mm', auto_fill: false } },
  ];
}

async function listTables(ctx: BitableContext, appToken: string): Promise<Array<{ table_id: string; name: string }>> {
  const items: Array<{ table_id: string; name: string }> = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const qs = `page_size=100${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`;
    const payload = await bitableRequest<any>(ctx, 'GET', `/open-apis/bitable/v1/apps/${appToken}/tables?${qs}`);
    for (const item of payload?.data?.items || []) {
      if (item?.table_id) items.push({ table_id: String(item.table_id), name: String(item.name || '') });
    }
    if (!payload?.data?.has_more || !payload?.data?.page_token) break;
    pageToken = String(payload.data.page_token);
  }
  return items;
}

interface BitableFieldInfo {
  field_id: string;
  field_name: string;
  type: number;
  options: Array<{ id: string; name: string }>;
}

async function listFields(ctx: BitableContext, appToken: string, tableId: string): Promise<BitableFieldInfo[]> {
  const items: BitableFieldInfo[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const qs = `page_size=100${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`;
    const payload = await bitableRequest<any>(
      ctx,
      'GET',
      `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/fields?${qs}`,
    );
    for (const item of payload?.data?.items || []) {
      if (item?.field_id) {
        const options: Array<{ id: string; name: string }> = Array.isArray(item?.property?.options)
          ? item.property.options
              .filter((option: any) => option && option.id && option.name !== undefined)
              .map((option: any) => ({ id: String(option.id), name: String(option.name) }))
          : [];
        items.push({ field_id: String(item.field_id), field_name: String(item.field_name || ''), type: Number(item.type), options });
      }
    }
    if (!payload?.data?.has_more || !payload?.data?.page_token) break;
    pageToken = String(payload.data.page_token);
  }
  return items;
}

async function createTable(
  ctx: BitableContext,
  appToken: string,
  name: string,
  fields: BitableFieldSpec[],
  defaultViewName: string,
): Promise<string> {
  const payload = await bitableRequest<any>(ctx, 'POST', `/open-apis/bitable/v1/apps/${appToken}/tables`, {
    table: { name, default_view_name: defaultViewName, fields },
  });
  const tableId = payload?.data?.table_id;
  if (!tableId) throw new BitableError(`创建数据表「${name}」未返回 table_id`);
  return String(tableId);
}

async function addMissingFields(
  ctx: BitableContext,
  appToken: string,
  tableId: string,
  specs: BitableFieldSpec[],
): Promise<number> {
  const existing = await listFields(ctx, appToken, tableId);
  const names = new Set(existing.map((field) => field.field_name));
  let added = 0;
  for (const spec of specs) {
    if (names.has(spec.field_name)) continue;
    const body: Record<string, unknown> = { field_name: spec.field_name, type: spec.type };
    if (spec.property) body.property = spec.property;
    await bitableRequest<any>(ctx, 'POST', `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/fields`, body);
    added += 1;
  }
  return added;
}

async function listRecords(ctx: BitableContext, appToken: string, tableId: string): Promise<Array<{ record_id: string; fields: Record<string, any> }>> {
  const items: Array<{ record_id: string; fields: Record<string, any> }> = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const qs = `page_size=500${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`;
    const payload = await bitableRequest<any>(ctx, 'GET', `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records?${qs}`);
    for (const item of payload?.data?.items || []) {
      if (item?.record_id) items.push({ record_id: String(item.record_id), fields: item.fields || {} });
    }
    if (!payload?.data?.has_more || !payload?.data?.page_token) break;
    pageToken = String(payload.data.page_token);
  }
  return items;
}

async function createRecord(ctx: BitableContext, appToken: string, tableId: string, fields: Record<string, unknown>): Promise<string> {
  const payload = await bitableRequest<any>(ctx, 'POST', `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records`, {
    fields,
    client_token: crypto.randomUUID(),
  });
  const recordId = payload?.data?.record?.record_id || payload?.data?.record_id;
  if (!recordId) throw new BitableError('飞书新增记录成功但未返回 record_id');
  return String(recordId);
}

async function updateRecord(
  ctx: BitableContext,
  appToken: string,
  tableId: string,
  recordId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  await bitableRequest<any>(ctx, 'PUT', `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records/${recordId}`, { fields });
}

/** 读取指定任务表的全部记录（供 Bitable → EADAF 轮询回读复用）。 */
export async function listBitableTaskRecords(params: {
  domain: string;
  token: string;
  appToken: string;
  tableId: string;
}): Promise<Array<{ recordId: string; fields: Record<string, any> }>> {
  const rows = await listRecords(
    { token: params.token, domain: params.domain, chatId: '' },
    params.appToken,
    params.tableId,
  );
  return rows.map((row) => ({ recordId: row.record_id, fields: row.fields }));
}

/** 覆盖指定任务记录的部分字段（供同步冲突时 EADAF → 多维表格 纠正）。 */
export async function updateBitableRecordFields(params: {
  domain: string;
  token: string;
  appToken: string;
  tableId: string;
  recordId: string;
  fields: Record<string, unknown>;
}): Promise<void> {
  await updateRecord(
    { token: params.token, domain: params.domain, chatId: '' },
    params.appToken,
    params.tableId,
    params.recordId,
    params.fields,
  );
}

/** 在任务表中新建一条记录（供被删除任务的自动恢复使用）。 */
export async function createBitableTaskRecord(params: {
  domain: string;
  token: string;
  appToken: string;
  tableId: string;
  fields: Record<string, unknown>;
  chatId?: string;
}): Promise<string> {
  return createRecord(
    { token: params.token, domain: params.domain, chatId: params.chatId || '' },
    params.appToken,
    params.tableId,
    params.fields,
  );
}

function dateMs(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function buildTaskRecordFields(input: {
  taskNo: string;
  title: string;
  ownerName: string;
  projectName?: string;
  status: string;
  priority: string;
  startAt?: string | null;
  dueAt?: string | null;
  completedAt?: string | null;
  progress?: number;
  description?: string;
  sourceType?: string;
}): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    任务标题: String(input.title || '').slice(0, 500),
    任务编号: String(input.taskNo || ''),
    所属项目: String(input.projectName || ''),
    负责人: String(input.ownerName || ''),
    状态: TASK_STATUS_LABEL[String(input.status || 'todo')] || TASK_STATUS_LABEL.todo,
    优先级: TASK_PRIORITY_LABEL[String(input.priority || 'medium')] || TASK_PRIORITY_LABEL.medium,
    '进度(%)': Math.max(0, Math.min(100, Number(input.progress || 0))),
    备注: String(input.description || '').slice(0, 2000),
    来源: input.sourceType === 'meeting' ? '会议' : input.sourceType === 'manual' ? '手工录入' : '群聊 @来报',
    更新时间: Date.now(),
  };
  const start = dateMs(input.startAt);
  if (start) fields['计划开始'] = start;
  const due = dateMs(input.dueAt);
  if (due) fields['截止日期'] = due;
  if (input.status === 'done') {
    const completed = dateMs(input.completedAt);
    fields['实际完成日期'] = completed || Date.now();
  }
  return fields;
}

function currentGroupRow(groupId: string): Promise<EadafRow | null> {
  return getEadafClient().findById('groupFindById', groupId);
}

export interface BitableInitSummary {
  url: string;
  appToken: string;
  taskTableId: string;
  projectTableId: string;
  projectName: string;
  createdBase: boolean;
  createdTables: string[];
  syncedTasks: number;
  existingTasks: number;
  collaboratorAdded: boolean;
  warnings: string[];
}

function defaultBaseName(projectName: string): string {
  return `${projectName || '项目'} · 来报项目管理`;
}

/** 初始化（或补齐）当前群的多维表格，并把已有 EADAF 任务同步进去。幂等：已有表/字段/项目/任务不会重复创建。 */
async function initializeGroupBitableCore(params: {
  groupRow: EadafRow;
  chatId: string;
  token: string;
  domain: string;
  ownerName?: string;
}): Promise<BitableInitSummary> {
  const eadaf = getEadafClient();
  const ctx: BitableContext = { token: params.token, domain: params.domain, chatId: params.chatId };
  const groupId = String(params.groupRow.id || '');
  const projectName = String(params.groupRow.projectName || params.groupRow.name || '项目');
  const warnings: string[] = [];
  const createdTables: string[] = [];
  let createdBase = false;
  let appToken = String(params.groupRow.bitableAppToken || '').trim();
  let baseUrl = String(params.groupRow.bitableUrl || '');
  const boundFromUrl = extractBitableAppToken(params.groupRow.bitableUrl);
  if (!appToken && boundFromUrl) appToken = boundFromUrl;

  if (!appToken) {
    const created = await bitableRequest<any>(ctx, 'POST', '/open-apis/bitable/v1/apps', { name: defaultBaseName(projectName) });
    appToken = String(created?.data?.app?.app_token || '');
    if (!appToken) throw new BitableError('创建多维表格未返回 app_token');
    createdBase = true;
    if (created?.data?.app?.url) baseUrl = String(created.data.app.url);
  }

  // 读取 Base 元数据；如果还是 Untitled 默认名，顺手改成来报项目管理。
  try {
    const info = await bitableRequest<any>(ctx, 'GET', `/open-apis/bitable/v1/apps/${appToken}`);
    const appInfo = info?.data?.app || {};
    if (appInfo.url) baseUrl = String(appInfo.url);
    if (!appInfo.name || String(appInfo.name).toLowerCase().startsWith('untitled')) {
      await bitableRequest<any>(ctx, 'PATCH', `/open-apis/bitable/v1/apps/${appToken}`, { name: defaultBaseName(projectName) });
    }
  } catch (error) {
    if (error instanceof BitableError && /权限/.test(error.message)) throw error;
    warnings.push(`读取/重命名多维表格失败：${(error as Error).message.slice(0, 120)}`);
  }

  let tables = await listTables(ctx, appToken);
  let taskTable = tables.find((t) => t.name === TASK_TABLE_NAME) || null;
  let projectTable = tables.find((t) => t.name === PROJECT_TABLE_NAME) || null;

  if (!projectTable) {
    const id = await createTable(ctx, appToken, PROJECT_TABLE_NAME, projectFieldSpecs(), '项目列表');
    projectTable = { table_id: id, name: PROJECT_TABLE_NAME };
    createdTables.push(PROJECT_TABLE_NAME);
    tables = await listTables(ctx, appToken);
  }
  if (!taskTable) {
    const id = await createTable(ctx, appToken, TASK_TABLE_NAME, taskFieldSpecs(projectName), '全部任务');
    taskTable = { table_id: id, name: TASK_TABLE_NAME };
    createdTables.push(TASK_TABLE_NAME);
    tables = await listTables(ctx, appToken);
  }

  const addedTaskFields = await addMissingFields(ctx, appToken, taskTable.table_id, taskFieldSpecs(projectName).slice(1));
  const addedProjectFields = await addMissingFields(ctx, appToken, projectTable.table_id, projectFieldSpecs().slice(1));
  if (addedTaskFields || addedProjectFields) {
    logger.info('多维表格补齐字段完成', { addedTaskFields, addedProjectFields });
  }

  // 清理初始空白数据表（仅在任务/项目表都已存在时删除，避免只剩一张表删不掉）。
  for (const table of tables) {
    if (table.table_id === taskTable.table_id || table.table_id === projectTable.table_id) continue;
    if (['数据表', 'Table', 'table', '默认数据表'].includes(table.name)) {
      try {
        await bitableRequest<any>(ctx, 'DELETE', `/open-apis/bitable/v1/apps/${appToken}/tables/${table.table_id}`);
      } catch (error) {
        warnings.push(`清理默认数据表失败：${(error as Error).message.slice(0, 100)}`);
      }
    }
  }

  // 项目表：确保当前项目有一条记录（多项目时后续可继续添加项目）。
  let projectRecords = await listRecords(ctx, appToken, projectTable.table_id);
  const hasProject = projectRecords.some((record) => textOfField(record.fields['项目名称']) === projectName);
  if (!hasProject) {
    await createRecord(ctx, appToken, projectTable.table_id, {
      项目名称: projectName,
      状态: '进行中',
      负责人: String(params.ownerName || params.groupRow.ownerName || ''),
      说明: String(params.groupRow.description || '').slice(0, 500),
      创建时间: Date.now(),
      关联群ID: params.chatId,
    });
  }

  // 群协作者：让群成员在飞书里能打开/编辑这张表（失败不阻塞初始化，只提示）。
  let collaboratorAdded = false;
  try {
    await bitableRequest<any>(
      ctx,
      'POST',
      `/open-apis/drive/v1/permissions/${appToken}/members?type=bitable`,
      { member_type: 'openchat', member_id: params.chatId, perm: 'edit' },
    );
    collaboratorAdded = true;
  } catch (error) {
    warnings.push(`未能自动把群加为多维表格协作者（群成员可能看不到表）：${(error as Error).message.slice(0, 120)}`);
  }

  // 同步已有 EADAF 任务：按任务编号查重，已有记录回填 recordId；没有的新建。
  let syncedTasks = 0;
  let existingTasks = 0;
  try {
    const taskRows = await eadaf.findAll('taskFind', { groupId });
    let records = await listRecords(ctx, appToken, taskTable.table_id);
    const recordByTaskNo = new Map<string, string>();
    for (const record of records) {
      const no = textOfField(record.fields['任务编号']);
      if (no) recordByTaskNo.set(no, record.record_id);
    }
    for (const row of taskRows) {
      const taskNo = String(row.taskNo || '');
      if (!taskNo) continue;
      if (row.bitableRecordId) {
        existingTasks += 1;
        continue;
      }
      const existingRecordId = recordByTaskNo.get(taskNo);
      if (existingRecordId) {
        await eadaf.update('taskUpdate', String(row.id), { bitableRecordId: existingRecordId, lastSyncedAt: nowIso() });
        existingTasks += 1;
        continue;
      }
      const fields = buildTaskRecordFields({
        taskNo,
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
      const recordId = await createRecord(ctx, appToken, taskTable.table_id, fields);
      await eadaf.update('taskUpdate', String(row.id), { bitableRecordId: recordId, lastSyncedAt: nowIso() });
      recordByTaskNo.set(taskNo, recordId);
      syncedTasks += 1;
    }
    void records;
  } catch (error) {
    warnings.push(`同步已有任务失败：${(error as Error).message.slice(0, 120)}`);
  }

  await eadaf.update('groupUpdate', groupId, {
    bitableAppToken: appToken,
    bitableTaskTableId: taskTable.table_id,
    bitableUrl: baseUrl,
  });

  return {
    url: baseUrl,
    appToken,
    taskTableId: taskTable.table_id,
    projectTableId: projectTable.table_id,
    projectName,
    createdBase,
    createdTables,
    syncedTasks,
    existingTasks,
    collaboratorAdded,
    warnings,
  };
}

/**
 * 对外入口：优先在群已绑定的 Base 上初始化；如果该 Base 没有把应用加为可编辑协作者，
 * 自动改为创建一张应用自有的 Base（并更新群绑定），原表不改动。
 */
export async function initializeGroupBitable(params: {
  groupRow: EadafRow;
  chatId: string;
  token: string;
  domain: string;
  ownerName?: string;
}): Promise<BitableInitSummary> {
  const existingToken = String(params.groupRow.bitableAppToken || '') || extractBitableAppToken(params.groupRow.bitableUrl);
  try {
    return await initializeGroupBitableCore(params);
  } catch (error) {
    const isPermission = error instanceof Error && /权限不足|permission/i.test(error.message);
    if (!isPermission || !existingToken) throw error;
    logger.warn('原绑定多维表格无编辑权限，改为创建应用自有 Base（原表不改动）', {
      groupId: String(params.groupRow.id || ''),
      error: (error as Error).message.slice(0, 200),
    });
    const freshRow: EadafRow = {
      ...params.groupRow,
      bitableAppToken: '',
      bitableTaskTableId: '',
      bitableBriefTableId: '',
      bitableUrl: '',
    };
    let originalOrigin = '';
    try {
      originalOrigin = new URL(String(params.groupRow.bitableUrl || '')).origin;
    } catch {
      /* ignore */
    }
    const summary = await initializeGroupBitableCore({ ...params, groupRow: freshRow });
    if (!summary.url && originalOrigin) {
      summary.url = `${originalOrigin}/base/${summary.appToken}`;
      await getEadafClient().update('groupUpdate', String(params.groupRow.id || ''), { bitableUrl: summary.url });
    }
    summary.warnings.unshift('原链接的多维表格没有给应用编辑权限，已自动新建一张「来报」管理的多维表格（原表未改动）。');
    return summary;
  }
}

export interface TaskSyncResult {
  synced: boolean;
  recordId?: string;
  reason?: string;
}

/** 把一条新建的 EADAF 任务写到群绑定的多维表格任务表；未初始化 Base 时返回 synced=false。 */
export async function syncTaskToBitable(params: {
  groupId: string;
  chatId: string;
  token: string;
  domain: string;
  task: { id: string; taskNo: string; title: string; ownerName: string; status: string; priority: string; startAt?: string | null; dueAt?: string | null; completedAt?: string | null; progress?: number; description?: string; sourceType?: string; bitableRecordId?: string };
}): Promise<TaskSyncResult> {
  const eadaf = getEadafClient();
  try {
    const groupRow = await currentGroupRow(params.groupId);
    if (!groupRow) return { synced: false, reason: '群组不存在' };
    const appToken = String(groupRow.bitableAppToken || extractBitableAppToken(groupRow.bitableUrl) || '');
    const tableId = String(groupRow.bitableTaskTableId || '');
    if (!appToken || !tableId) return { synced: false, reason: '多维表格尚未初始化' };
    const ctx: BitableContext = { token: params.token, domain: params.domain, chatId: params.chatId };
    if (params.task.bitableRecordId) return { synced: true, recordId: params.task.bitableRecordId };
    const fields = buildTaskRecordFields({
      taskNo: params.task.taskNo,
      title: params.task.title,
      ownerName: params.task.ownerName,
      projectName: String(groupRow.projectName || groupRow.name || ''),
      status: params.task.status,
      priority: params.task.priority,
      startAt: params.task.startAt,
      dueAt: params.task.dueAt,
      completedAt: params.task.completedAt,
      progress: params.task.progress,
      description: params.task.description,
      sourceType: params.task.sourceType,
    });
    const recordId = await createRecord(ctx, appToken, tableId, fields);
    await eadaf.update('taskUpdate', params.task.id, { bitableRecordId: recordId, lastSyncedAt: nowIso() });
    return { synced: true, recordId };
  } catch (error) {
    logger.warn('同步任务到多维表格失败', { taskId: params.task.id, error: (error as Error).message.slice(0, 200) });
    return { synced: false, reason: (error as Error).message.slice(0, 240) };
  }
}

/** 任务状态/进度变化后，更新多维表格中已同步的任务记录（如标记完成）。 */
export async function updateBitableTaskRecord(params: {
  groupId: string;
  chatId: string;
  token: string;
  domain: string;
  task: {
    id: string;
    bitableRecordId?: string;
    taskNo: string;
    title: string;
    ownerName: string;
    status: string;
    priority: string;
    startAt?: string | null;
    dueAt?: string | null;
    completedAt?: string | null;
    progress?: number;
    description?: string;
    sourceType?: string;
  };
}): Promise<TaskSyncResult> {
  try {
    const groupRow = await currentGroupRow(params.groupId);
    if (!groupRow) return { synced: false, reason: '群组不存在' };
    const appToken = String(groupRow.bitableAppToken || extractBitableAppToken(groupRow.bitableUrl) || '');
    const tableId = String(groupRow.bitableTaskTableId || '');
    if (!appToken || !tableId) return { synced: false, reason: '多维表格尚未初始化' };
    if (!params.task.bitableRecordId) return { synced: false, reason: '任务尚未同步到多维表格' };
    const ctx: BitableContext = { token: params.token, domain: params.domain, chatId: params.chatId };
    const fields = buildTaskRecordFields({
      taskNo: params.task.taskNo,
      title: params.task.title,
      ownerName: params.task.ownerName,
      projectName: String(groupRow.projectName || groupRow.name || ''),
      status: params.task.status,
      priority: params.task.priority,
      startAt: params.task.startAt,
      dueAt: params.task.dueAt,
      completedAt: params.task.completedAt,
      progress: params.task.progress,
      description: params.task.description,
      sourceType: params.task.sourceType,
    });
    await updateRecord(ctx, appToken, tableId, params.task.bitableRecordId, fields);
    await getEadafClient().update('taskUpdate', params.task.id, { lastSyncedAt: nowIso() });
    return { synced: true, recordId: params.task.bitableRecordId };
  } catch (error) {
    logger.warn('更新多维表格任务记录失败', { taskId: params.task.id, error: (error as Error).message.slice(0, 200) });
    return { synced: false, reason: (error as Error).message.slice(0, 240) };
  }
}

/** 归档时删除多维表格任务记录；记录不存在视为已删除成功。 */
export async function deleteBitableTaskRecord(params: {
  domain: string;
  token: string;
  appToken: string;
  tableId: string;
  recordId: string;
}): Promise<{ deleted: boolean; notFound: boolean; error?: string }> {
  try {
    await bitableRequest<any>(
      { token: params.token, domain: params.domain, chatId: '' },
      'DELETE',
      `/open-apis/bitable/v1/apps/${params.appToken}/tables/${params.tableId}/records/${params.recordId}`,
    );
    return { deleted: true, notFound: false };
  } catch (error) {
    if (error instanceof BitableError && error.code === 1254043) return { deleted: true, notFound: true };
    return { deleted: false, notFound: false, error: (error as Error).message.slice(0, 200) };
  }
}

interface BitableViewInfo {
  view_id: string;
  view_name: string;
  view_type: string;
}

async function listViews(ctx: BitableContext, appToken: string, tableId: string): Promise<BitableViewInfo[]> {
  const items: BitableViewInfo[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const qs = `page_size=100${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`;
    const payload = await bitableRequest<any>(ctx, 'GET', `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/views?${qs}`);
    for (const item of payload?.data?.items || []) {
      if (item?.view_id) items.push({ view_id: String(item.view_id), view_name: String(item.view_name || ''), view_type: String(item.view_type || '') });
    }
    if (!payload?.data?.has_more || !payload?.data?.page_token) break;
    pageToken = String(payload.data.page_token);
  }
  return items;
}

async function createView(ctx: BitableContext, appToken: string, tableId: string, viewName: string, viewType: string): Promise<string> {
  const payload = await bitableRequest<any>(ctx, 'POST', `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/views`, {
    view_name: viewName,
    view_type: viewType,
  });
  const viewId = payload?.data?.view?.view_id;
  if (!viewId) throw new BitableError(`创建视图「${viewName}」未返回 view_id`);
  return String(viewId);
}

async function patchViewFilter(
  ctx: BitableContext,
  appToken: string,
  tableId: string,
  viewId: string,
  filterInfo: { conjunction: 'and' | 'or'; conditions: Array<{ field_id: string; field_type?: number; operator: string; value?: string }> },
): Promise<void> {
  await bitableRequest<any>(ctx, 'PATCH', `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/views/${viewId}`, {
    property: { filter_info: filterInfo },
  });
}

export interface BitableOptimizeSummary {
  url: string;
  appToken: string;
  taskTableId: string;
  projectName: string;
  addedFields: string[];
  addedTables: string[];
  addedViews: string[];
  populatedWeeklyBriefs: number;
  warnings: string[];
}

/**
 * 将基础二维表升级为「经典项目管理」模板（幂等）：
 * - 项目/任务表补齐阶段、健康度、任务类型、里程碑、验收标准、实际完成日期、标签、前置任务、风险/阻塞等字段；
 * - 新增 里程碑 / 风险与问题 / 周报 三张表；
 * - 任务表新增 看板 / 甘特图 / 高优先级 / 未完成任务 视图；项目表新增 看板；
 * - 回填当前项目阶段/健康度、已完成任务的实际完成日期、既有周报到「周报」表。
 */
export async function optimizeGroupBitable(params: {
  groupRow: EadafRow;
  chatId: string;
  token: string;
  domain: string;
  ownerName?: string;
}): Promise<BitableOptimizeSummary> {
  const eadaf = getEadafClient();
  let groupRow = params.groupRow;
  const projectName = String(groupRow.projectName || groupRow.name || '项目');
  const warnings: string[] = [];
  const addedFields: string[] = [];
  const addedTables: string[] = [];
  const addedViews: string[] = [];
  const ctx: BitableContext = { token: params.token, domain: params.domain, chatId: params.chatId };

  if (!String(groupRow.bitableAppToken || '') || !String(groupRow.bitableTaskTableId || '')) {
    await initializeGroupBitable(params);
    groupRow = (await eadaf.findById('groupFindById', String(groupRow.id))) || groupRow;
    warnings.push('基础表尚未初始化，已先完成基础初始化');
  }
  const appToken = String(groupRow.bitableAppToken || extractBitableAppToken(groupRow.bitableUrl) || '');
  if (!appToken) throw new BitableError('多维表格尚未初始化，请先说“初始化多维表格”');
  let tables = await listTables(ctx, appToken);
  let taskTable = tables.find((table) => table.name === TASK_TABLE_NAME);
  let projectTable = tables.find((table) => table.name === PROJECT_TABLE_NAME);
  if (!taskTable || !projectTable) {
    await initializeGroupBitable({ ...params, groupRow: { ...groupRow, bitableAppToken: appToken } });
    groupRow = (await eadaf.findById('groupFindById', String(groupRow.id))) || groupRow;
    tables = await listTables(ctx, appToken);
    taskTable = tables.find((table) => table.name === TASK_TABLE_NAME);
    projectTable = tables.find((table) => table.name === PROJECT_TABLE_NAME);
  }
  if (!taskTable || !projectTable) throw new BitableError('缺少「任务」或「项目」基础表，无法优化');

  const taskBefore = new Set((await listFields(ctx, appToken, taskTable.table_id)).map((field) => field.field_name));
  const projectBefore = new Set((await listFields(ctx, appToken, projectTable.table_id)).map((field) => field.field_name));
  await addMissingFields(ctx, appToken, projectTable.table_id, projectFieldSpecs());
  await addMissingFields(ctx, appToken, taskTable.table_id, taskFieldSpecs(projectName));
  for (const spec of taskFieldSpecs(projectName)) if (!taskBefore.has(spec.field_name)) addedFields.push(`任务.${spec.field_name}`);
  for (const spec of projectFieldSpecs()) if (!projectBefore.has(spec.field_name)) addedFields.push(`项目.${spec.field_name}`);

  const extraTables: Array<{ name: string; view: string; fields: BitableFieldSpec[] }> = [
    { name: '里程碑', view: '里程碑列表', fields: milestoneFieldSpecs(projectName) },
    { name: '风险与问题', view: '风险与问题清单', fields: riskFieldSpecs(projectName) },
    { name: '周报', view: '周报记录', fields: weeklyFieldSpecs(projectName) },
  ];
  let weeklyTableId = '';
  for (const def of extraTables) {
    let table = tables.find((item) => item.name === def.name);
    if (!table) {
      try {
        const tableId = await createTable(ctx, appToken, def.name, def.fields, def.view);
        table = { table_id: tableId, name: def.name };
        tables.push(table);
        addedTables.push(def.name);
      } catch (error) {
        warnings.push(`创建「${def.name}」表失败：${(error as Error).message.slice(0, 140)}`);
        continue;
      }
    } else {
      try {
        const before = new Set((await listFields(ctx, appToken, table.table_id)).map((field) => field.field_name));
        await addMissingFields(ctx, appToken, table.table_id, def.fields);
        for (const field of def.fields) if (!before.has(field.field_name)) addedFields.push(`${def.name}.${field.field_name}`);
      } catch (error) {
        warnings.push(`补齐「${def.name}」字段失败：${(error as Error).message.slice(0, 140)}`);
      }
    }
    if (def.name === '周报' && table) weeklyTableId = table.table_id;
  }

  // 视图：任务看板 / 甘特图 / 高优先级 / 未完成任务；项目看板。
  const taskFields = await listFields(ctx, appToken, taskTable.table_id);
  const fieldIdByName = new Map(taskFields.map((field) => [field.field_name, field.field_id]));
  const ensureView = async (
    tableId: string,
    tableLabel: string,
    viewName: string,
    viewType: string,
    filter?: { conjunction: 'and' | 'or'; conditions: Array<{ field_id: string; field_type?: number; operator: string; value?: string }> },
  ): Promise<void> => {
    try {
      const views = await listViews(ctx, appToken!, tableId);
      const existing = views.find((view) => view.view_name === viewName);
      if (existing) return;
      const viewId = await createView(ctx, appToken!, tableId, viewName, viewType);
      addedViews.push(`${tableLabel}.${viewName}`);
      if (filter) {
        try {
          await patchViewFilter(ctx, appToken!, tableId, viewId, filter);
        } catch (error) {
          warnings.push(`视图「${viewName}」筛选条件设置失败：${(error as Error).message.slice(0, 120)}`);
        }
      }
    } catch (error) {
      warnings.push(`创建视图「${viewName}」失败：${(error as Error).message.slice(0, 120)}`);
    }
  };
  await ensureView(taskTable.table_id, '任务', '任务看板', 'kanban');
  await ensureView(taskTable.table_id, '任务', '任务甘特图', 'gantt');
  const priorityField = taskFields.find((field) => field.field_name === '优先级');
  const statusField = taskFields.find((field) => field.field_name === '状态');
  const optionId = (field: BitableFieldInfo | undefined, name: string): string => field?.options.find((option) => option.name === name)?.id || '';
  const priorityId = priorityField?.field_id;
  const statusId = statusField?.field_id;
  if (priorityId) {
    const urgentOption = optionId(priorityField, '紧急');
    const highOption = optionId(priorityField, '高');
    const conditions: Array<{ field_id: string; field_type?: number; operator: string; value?: string }> = [];
    if (urgentOption) conditions.push({ field_id: priorityId, field_type: 3, operator: 'is', value: JSON.stringify([urgentOption]) });
    if (highOption) conditions.push({ field_id: priorityId, field_type: 3, operator: 'is', value: JSON.stringify([highOption]) });
    if (conditions.length) {
    await ensureView(taskTable.table_id, '任务', '高优先级任务', 'grid', {
        conjunction: 'or',
        conditions,
    });
    }
  }
  if (statusId) {
    const doneOption = optionId(statusField, '已完成');
    const cancelledOption = optionId(statusField, '已取消');
    const conditions: Array<{ field_id: string; field_type?: number; operator: string; value?: string }> = [];
    if (doneOption) conditions.push({ field_id: statusId, field_type: 3, operator: 'isNot', value: JSON.stringify([doneOption]) });
    if (cancelledOption) conditions.push({ field_id: statusId, field_type: 3, operator: 'isNot', value: JSON.stringify([cancelledOption]) });
    if (conditions.length) {
    await ensureView(taskTable.table_id, '任务', '未完成任务', 'grid', {
        conjunction: 'and',
        conditions,
    });
    }
  }
  await ensureView(projectTable.table_id, '项目', '项目看板', 'kanban');

  // 数据回填（仅补空值，不覆盖用户已有编辑）。
  try {
    const projectRecords = await listRecords(ctx, appToken, projectTable.table_id);
    const projectRecord = projectRecords.find((record) => textOfField(record.fields['项目名称']) === projectName);
    if (projectRecord) {
      const patch: Record<string, unknown> = {};
      if (!textOfField(projectRecord.fields['项目阶段'])) patch['项目阶段'] = '执行';
      if (!textOfField(projectRecord.fields['健康度'])) patch['健康度'] = '正常';
      if (!textOfField(projectRecord.fields['项目目标']) && groupRow.description) patch['项目目标'] = String(groupRow.description).slice(0, 500);
      if (Object.keys(patch).length) await updateRecord(ctx, appToken, projectTable.table_id, projectRecord.record_id, patch);
    }
  } catch (error) {
    warnings.push(`回填项目信息失败：${(error as Error).message.slice(0, 120)}`);
  }

  try {
    const [taskRows, taskRecords] = await Promise.all([
      eadaf.findAll('taskFind', { groupId: String(groupRow.id || '') }),
      listRecords(ctx, appToken, taskTable.table_id),
    ]);
    for (const record of taskRecords) {
      const taskNo = textOfField(record.fields['任务编号']);
      const row = taskRows.find((item) => String(item.taskNo || '') === taskNo);
      if (!row) continue;
      const patch: Record<string, unknown> = {};
      if (!textOfField(record.fields['所属项目'])) patch['所属项目'] = projectName;
      if (String(row.status || '') === 'done' && !record.fields['实际完成日期']) {
        const completed = dateMs(row.completedAt ? String(row.completedAt) : null);
        if (completed) patch['实际完成日期'] = completed;
      }
      if (Object.keys(patch).length) await updateRecord(ctx, appToken, taskTable.table_id, record.record_id, patch);
    }
  } catch (error) {
    warnings.push(`回填任务信息失败：${(error as Error).message.slice(0, 120)}`);
  }

  // 把既有周报补进「周报」表，让模板一打开就有内容。
  let populatedWeeklyBriefs = 0;
  if (weeklyTableId) {
    try {
      const [briefRows, weeklyRecords] = await Promise.all([
        eadaf.findAll('weeklyBriefFind', { groupId: String(groupRow.id || '') }),
        listRecords(ctx, appToken, weeklyTableId),
      ]);
      const existingTitles = new Set(weeklyRecords.map((record) => textOfField(record.fields['周报标题'])));
      for (const brief of briefRows) {
        const title = String(brief.title || '');
        if (!title || existingTitles.has(title)) continue;
        const startMs = dateMs(brief.weekStart ? `${String(brief.weekStart)}T00:00:00+08:00` : null);
        const endMs = dateMs(brief.weekEnd ? `${String(brief.weekEnd)}T00:00:00+08:00` : null);
        const fields: Record<string, unknown> = {
          周报标题: title,
          所属项目: projectName,
          内容: String(brief.content || '').slice(0, 50_000),
          状态: String(brief.status) === 'sent' ? '已发送' : String(brief.status) === 'failed' ? '失败' : '草稿',
          消息ID: String(brief.messageId || ''),
          生成时间: dateMs(brief.generatedAt ? String(brief.generatedAt) : null) || Date.now(),
        };
        if (startMs) fields['周起始'] = startMs;
        if (endMs) fields['周结束'] = endMs;
        await createRecord(ctx, appToken, weeklyTableId, fields);
        existingTitles.add(title);
        populatedWeeklyBriefs += 1;
      }
    } catch (error) {
      warnings.push(`回填周报表失败：${(error as Error).message.slice(0, 120)}`);
    }
  }

  await eadaf.update('groupUpdate', String(groupRow.id || ''), { lastSyncedAt: nowIso() }).catch(() => undefined);
  return {
    url: String(groupRow.bitableUrl || ''),
    appToken,
    taskTableId: taskTable.table_id,
    projectName,
    addedFields,
    addedTables,
    addedViews,
    populatedWeeklyBriefs,
    warnings,
  };
}

export const __test__ = { extractBitableAppToken, buildTaskRecordFields, textOfField, taskFieldSpecs, projectFieldSpecs };
