import fs from 'node:fs';
import path from 'node:path';
import type {
  ArchiveBatchItem,
  ArchiveDetailResponse,
  ArchiveListResponse,
  ArchiveSummary,
  AuditLogItem,
  AutomationResponse,
  ConfigPublic,
  ConfigResponse,
  ConfigStatus,
  ConfigUpdateInput,
  ConversationItem,
  ConversationListResponse,
  ConversationMessageItem,
  ConversationMessagesResponse,
  ConversationParticipant,
  DashboardData,
  GroupCreateInput,
  GroupDetailResponse,
  GroupItem,
  GroupListResponse,
  GroupUpdateInput,
  JobRunItem,
  LocalBackupInfo,
  Pagination,
  ScheduleInfo,
  SetupStep,
  TaskCounts,
  TaskDetailResponse,
  TaskItem,
  TaskListResponse,
  TaskStatus,
  TestResult,
  WeeklyBriefItem,
} from '../shared/types';
import {
  APP_NAME,
  APP_VERSION,
  ARCHIVE_SCHEDULE_LABEL,
  OPEN_ID_PATTERN,
  REMINDER_SCHEDULE_LABEL,
  TASK_DELETE_USER_LIMIT,
  TASK_STATUS_LABELS,
  TIMEZONE,
  WEEKLY_BRIEF_CRON,
  WEEKLY_BRIEF_LABEL,
} from '../shared/constants';
import { decryptSecret, encryptSecret, maskSecret, sha256Hex } from './crypto';
import { ROOT_DIR, readEnv } from './env';
import { getEadafClient, type EadafRow } from './eadaf';
import { HttpError, badRequest, notFound } from './errors';
import { FeishuApiError, getBotInfoStatus, getTenantAccessToken, sendGroupText, testFeishuCredentials } from './feishu';
import { testDeepSeekConnection } from './deepseek';
import {
  computeGroupStats,
  mapArchiveBatch,
  mapAuditLog,
  mapGroup,
  mapJobRun,
  mapTask,
  mapWeeklyBrief,
  parseJsonList,
  packJsonList,
  rulesFromConfigRow,
  s,
  toBool,
  toInt,
  toNum,
  trimmed,
  type GroupLookup,
  type RuntimeRules,
} from './formatting';
import { logger, safeError } from './logger';
import {
  fileStamp,
  formatLocalDateTime,
  isValidTimeZone,
  localDateRange,
  nextDailyAt,
  nextHalfHour,
  nextWeeklyBriefAt,
  nowIso,
  startOfWeekIso,
  toIso,
} from './time';
import type { ArchiveListQuery, RunsQuery, TaskListQuery } from './types';

const ENV = readEnv();
const eadaf = getEadafClient();

const DEFAULT_CONFIG_KEY = 'default';
const ZERO_STATS = {
  totalTasks: 0,
  activeTasks: 0,
  dueSoonTasks: 0,
  overdueTasks: 0,
  completedRetained: 0,
  archivedTasks: 0,
  nextDueAt: null as string | null,
};

function ensureArchiveDir(): void {
  fs.mkdirSync(ENV.archiveDir, { recursive: true });
}

function safeArchivePath(relativePath: string): string | null {
  if (!relativePath) return null;
  const base = path.resolve(ENV.archiveDir);
  const full = path.resolve(base, relativePath);
  if (full !== base && !full.startsWith(`${base}${path.sep}`)) return null;
  return full;
}

function relativeArchivePath(fullPath: string): string {
  return path.relative(ENV.archiveDir, fullPath).split(path.sep).join('/');
}

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

function defaultConfigFields() {
  const fields: Record<string, unknown> = {
    configKey: DEFAULT_CONFIG_KEY,
    botName: ENV.defaults.botName || 'AI 项目经理',
    timezone: TIMEZONE,
    promptGuidance: '',
    botPersona: '',
    modelProvider: 'deepseek',
    modelName: ENV.defaults.modelName || 'deepseek-flash',
    modelBaseUrl: ENV.defaults.modelBaseUrl || 'https://api.deepseek.com',
    modelApiKeyCipher: '',
    modelApiKeyMask: '',
    modelHasApiKey: false,
    modelTemperature: 0.2,
    modelMaxTokens: 2048,
    feishuAppId: '',
    feishuAppSecretCipher: '',
    feishuAppSecretMask: '',
    feishuHasAppSecret: false,
    feishuVerificationTokenCipher: '',
    feishuVerificationTokenMask: '',
    feishuHasVerificationToken: false,
    feishuEncryptKeyCipher: '',
    feishuEncryptKeyMask: '',
    feishuHasEncryptKey: false,
    feishuDomain: 'https://open.feishu.cn',
    feishuBotOpenId: '',
    feishuBotName: '',
    weeklyBriefEnabled: true,
    reminderEnabled: true,
    reminderLeadHours: 24,
    archiveEnabled: true,
    archiveRetentionDays: 30,
    lastSavedAt: new Date().toISOString(),
    // EADAF 数据 API 的 timestamp 字段不接受显式 null（会 400）；新建时省略，由数据库保持 NULL。
    lastModelTestMessage: '',
    lastFeishuTestMessage: '',
    configVersion: 1,
    updatedBy: 'system',
  };
  if (ENV.defaults.deepseekApiKey) {
    fields.modelApiKeyCipher = encryptSecret(ENV.defaults.deepseekApiKey, ENV.configEncryptionKey);
    fields.modelApiKeyMask = maskSecret(ENV.defaults.deepseekApiKey);
    fields.modelHasApiKey = true;
  }
  return fields;
}

export async function ensureConfigRow(): Promise<EadafRow> {
  let row = await eadaf.findOne('configFind', { configKey: DEFAULT_CONFIG_KEY });
  if (row) return row;
  try {
    row = await eadaf.insert('configInsert', defaultConfigFields());
    logger.info('已创建默认配置行（密钥已加密存储）');
    return row;
  } catch (error) {
    // 并发首次启动可能撞车：重新读取一次。
    const again = await eadaf.findOne('configFind', { configKey: DEFAULT_CONFIG_KEY });
    if (again) return again;
    throw error;
  }
}

function decryptOrEmpty(cipher: string, label: string): string {
  if (!cipher) return '';
  try {
    return decryptSecret(cipher, ENV.configEncryptionKey);
  } catch (error) {
    throw new HttpError(500, 'SECRET_DECRYPT_FAILED', `${label} 解密失败，请重新填写并保存`, { cause: safeError(error) });
  }
}

function configHasModelKey(row: EadafRow): boolean {
  return toBool(row.modelHasApiKey) || Boolean(row.modelApiKeyCipher);
}

function configHas(row: EadafRow, flag: string, cipher: string): boolean {
  return toBool(row[flag]) || Boolean(row[cipher]);
}

/**
 * 任务删除授权的飞书用户列表。
 * 以 open_id 为唯一标识（事件 operator_id.open_id 与之比对）；name 仅用于界面展示。
 * 兼容 EADAF JSON 的 {items:[...]} 包装；旧版 EADAF 用户名字符串条目不再生效。
 */
export function normalizeTaskDeleteAuthorizedUsers(value: unknown): ConfigPublic['taskDeleteAuthorizedUsers'] {
  const raw = Array.isArray(value) ? value : parseJsonList(value);
  const seen = new Set<string>();
  const users: ConfigPublic['taskDeleteAuthorizedUsers'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const object = item as Record<string, unknown>;
    const openId = String(object.openId ?? object.open_id ?? '').trim();
    if (!OPEN_ID_PATTERN.test(openId)) continue;
    if (seen.has(openId)) continue;
    seen.add(openId);
    const name = String(object.name ?? object.member_name ?? '').trim().slice(0, 100) || openId.slice(0, 12);
    users.push({ openId, name });
    if (users.length >= TASK_DELETE_USER_LIMIT) break;
  }
  return users;
}

export function mapConfigPublic(row: EadafRow): ConfigPublic {
  const hasApiKey = configHasModelKey(row);
  const hasAppSecret = configHas(row, 'feishuHasAppSecret', 'feishuAppSecretCipher');
  const hasVerificationToken = configHas(row, 'feishuHasVerificationToken', 'feishuVerificationTokenCipher');
  const hasEncryptKey = configHas(row, 'feishuHasEncryptKey', 'feishuEncryptKeyCipher');
  const temperature = toNum(row.modelTemperature, 0.2);
  const modelName = trimmed(row.modelName) || ENV.defaults.modelName || 'deepseek-flash';
  const modelBaseUrl = trimmed(row.modelBaseUrl) || ENV.defaults.modelBaseUrl || 'https://api.deepseek.com';
  const feishuAppId = trimmed(row.feishuAppId);
  // 隐藏不属于当前配置的测试快照：凭据未填/已变更时，旧测试时间或失败信息会误导用户。
  // timestamp 字段在 EADAF 无法写回 null，所以这里在读出层做逻辑归一。
  const publicTest = (
    ready: boolean,
    at: string | null,
    ok: unknown,
    message: string,
  ): ConfigPublic['lastTests']['model'] => {
    if (!ready) return { at: null, ok: null, message: '尚未测试' };
    if (!message) return { at: null, ok: null, message: '尚未测试' };
    if (message === '配置已变更，请重新测试连接') return { at: null, ok: null, message };
    return { at, ok: ok === null || ok === undefined || ok === '' ? null : toBool(ok), message };
  };
  return {
    botName: trimmed(row.botName) || 'AI 项目经理',
    timezone: trimmed(row.timezone) || TIMEZONE,
    promptGuidance: s(row.promptGuidance),
    botPersona: s(row.botPersona),
    model: {
      provider: trimmed(row.modelProvider) || 'deepseek',
      model: modelName,
      baseUrl: modelBaseUrl,
      temperature: Number.isFinite(temperature) ? Math.max(0, Math.min(2, temperature)) : 0.2,
      maxTokens: Math.max(128, toInt(row.modelMaxTokens, 2048)),
      hasApiKey,
      apiKeyMask: hasApiKey ? s(row.modelApiKeyMask) || '••••••••' : '',
    },
    feishu: {
      appId: feishuAppId,
      appSecretMask: hasAppSecret ? s(row.feishuAppSecretMask) || '••••••••' : '',
      hasAppSecret,
      verificationTokenMask: hasVerificationToken ? s(row.feishuVerificationTokenMask) || '••••••••' : '',
      hasVerificationToken,
      encryptKeyMask: hasEncryptKey ? s(row.feishuEncryptKeyMask) || '••••••••' : '',
      hasEncryptKey,
      domain: trimmed(row.feishuDomain) || 'https://open.feishu.cn',
      botOpenId: s(row.feishuBotOpenId),
      botName: s(row.feishuBotName),
    },
    rules: {
      weeklyBriefEnabled: toBool(row.weeklyBriefEnabled, true),
      reminderEnabled: toBool(row.reminderEnabled, true),
      reminderLeadHours: Math.max(1, toInt(row.reminderLeadHours, 24)),
      archiveEnabled: toBool(row.archiveEnabled, true),
      archiveRetentionDays: Math.max(1, toInt(row.archiveRetentionDays, 30)),
    },
    taskDeleteAuthorizedUsers: normalizeTaskDeleteAuthorizedUsers(row.taskDeleteAuthorizedUsers),
    lastTests: {
      model: publicTest(
        Boolean(hasApiKey && modelName && modelBaseUrl),
        toIso(row.lastModelTestAt),
        row.lastModelTestOk,
        s(row.lastModelTestMessage),
      ),
      feishu: publicTest(
        Boolean(feishuAppId && hasAppSecret),
        toIso(row.lastFeishuTestAt),
        row.lastFeishuTestOk,
        s(row.lastFeishuTestMessage),
      ),
    },
    // EADAF 数据 API 的 PATCH 不会刷新平台 updated_at；业务上以 lastSavedAt 作为“上次保存”，旧行回退 updated_at。
    updatedAt: toIso(row.lastSavedAt) || toIso(row.updated_at) || toIso(row.lastModelTestAt) || null,
    updatedBy: s(row.updatedBy),
  };
}

export function computeConfigStatus(config: ConfigPublic, groupCount: number): ConfigStatus {
  const modelReady = Boolean(config.model.hasApiKey && config.model.baseUrl && config.model.model);
  const feishuReady = Boolean(config.feishu.appId && config.feishu.hasAppSecret);
  const webhookParamsReady = Boolean(config.feishu.hasVerificationToken && config.feishu.hasEncryptKey);
  // 阶段二默认用飞书官方 SDK 长连接接收事件：只要飞书应用凭据可用，事件接入就绪，无需公网回调/Encrypt Key。
  // Verification Token 与 Encrypt Key 仅为可选 Webhook 模式保留。
  const webhookReady = feishuReady;
  const groupsReady = groupCount > 0;
  const steps: SetupStep[] = [
    {
      key: 'model',
      title: 'DeepSeek 模型',
      description: '配置 API Key 与模型，用于项目问答、任务抽取和周报生成。',
      done: modelReady,
      detail: modelReady ? `${config.model.model} · ${config.model.apiKeyMask}` : '尚未配置可用的模型密钥',
      actionLabel: modelReady ? '查看模型配置' : '配置模型',
      href: '/config/model',
    },
    {
      key: 'feishu',
      title: '飞书应用凭据',
      description: '填写自建应用的 App ID 与 App Secret，让系统能代表机器人调用飞书。',
      done: feishuReady,
      detail: feishuReady ? `App ID ${config.feishu.appId}` : '尚未填写 App ID 或 App Secret',
      actionLabel: feishuReady ? '查看飞书配置' : '配置飞书应用',
      href: '/config/feishu',
    },
    {
      key: 'webhook',
      title: '事件接入',
      description: '阶段二默认用飞书官方 SDK 长连接接收事件，无需公网回调地址；若改用 Webhook，再补 Verification Token / Encrypt Key（可选）。',
      done: webhookReady,
      detail: !feishuReady
        ? '配置飞书应用凭据后，长连接即可使用'
        : webhookParamsReady
          ? '长连接模式已就绪；Webhook 兼容参数已填写（可选）'
          : '长连接模式已就绪（无需公网回调）；Webhook 参数未填写（可选）',
      actionLabel: '查看事件接入',
      href: '/config/feishu',
    },
    {
      key: 'group',
      title: '接入项目群',
      description: '按飞书会话 ID（oc_…）接入群组，或在阶段二把机器人拉进群自动登记。',
      done: groupsReady,
      detail: groupsReady ? `已接入 ${groupCount} 个项目群` : '还没有接入任何项目群',
      actionLabel: groupsReady ? '查看群组' : '接入群组',
      href: '/groups',
    },
  ];
  return {
    modelReady,
    feishuReady,
    webhookReady,
    groupsReady,
    setupReady: modelReady && feishuReady && webhookReady && groupsReady,
    steps,
  };
}

function buildSchedules(config: ConfigPublic, now: Date): ScheduleInfo[] {
  const tz = config.timezone || TIMEZONE;
  return [
    {
      key: 'weekly_brief',
      title: '每周简报',
      cadence: WEEKLY_BRIEF_LABEL,
      description: '汇总本周完成、进行中、逾期与风险，并生成下周计划，发送到每个启用的群。',
      enabled: config.rules.weeklyBriefEnabled,
      nextRunAt: config.rules.weeklyBriefEnabled ? nextWeeklyBriefAt(now, tz) : null,
      stage: 'active',
    },
    {
      key: 'expiry_reminder',
      title: '到期提醒',
      cadence: REMINDER_SCHEDULE_LABEL,
      description: `对 ${config.rules.reminderLeadHours} 小时内到期及已逾期任务，在群内 @ 责任人；同一阶段只提醒一次。`,
      enabled: config.rules.reminderEnabled,
      nextRunAt: config.rules.reminderEnabled ? nextHalfHour(now) : null,
      stage: 'active',
    },
    {
      key: 'archive_completed',
      title: '30 天归档',
      cadence: ARCHIVE_SCHEDULE_LABEL,
      description: `已完成任务在多维表格保留 ${config.rules.archiveRetentionDays} 天；到期后直接从多维表格删除记录（EADAF 长期保留全部任务，不写本地备份、不做 SHA-256 校验）。`,
      enabled: config.rules.archiveEnabled,
      nextRunAt: config.rules.archiveEnabled ? nextDailyAt(3, 0, now, tz) : null,
      stage: 'active',
    },
    {
      key: 'bitable_sync',
      title: '多维表格同步',
      cadence: '每 1 分钟',
      description: '回读群任务表里人工修改的状态、负责人、进度与日期并写回 EADAF；每轮提醒前先同步，已完成/已取消任务不再提醒。',
      enabled: true,
      nextRunAt: new Date(now.getTime() + 60_000).toISOString(),
      stage: 'active',
    },
  ];
}

async function countGroups(): Promise<number> {
  const groups = await eadaf.findAll('groupFind');
  return groups.length;
}

export async function getConfigResponse(): Promise<ConfigResponse> {
  const [row, groupCount] = await Promise.all([ensureConfigRow(), countGroups()]);
  const config = mapConfigPublic(row);
  const status = computeConfigStatus(config, groupCount);
  return {
    config,
    status,
    runtime: {
      eventTransport: 'long_connection',
      eventCallbackPath: '/api/feishu/events',
      eventCallbackUrl: ENV.publicBaseUrl ? `${ENV.publicBaseUrl}/api/feishu/events` : null,
      webhookParamsReady: Boolean(config.feishu.hasVerificationToken && config.feishu.hasEncryptKey),
      archiveDir: path.relative(ROOT_DIR, ENV.archiveDir).split(path.sep).join('/') || 'data/archives',
      timezone: config.timezone,
      weeklyBriefLabel: WEEKLY_BRIEF_LABEL,
      schedules: buildSchedules(config, new Date()),
    },
  };
}

function normalizeConfigUpdate(row: EadafRow, input: ConfigUpdateInput): { updates: Record<string, unknown>; changedKeys: string[] } {
  const updates: Record<string, unknown> = {};
  const changedKeys: string[] = [];

  // 只有值真正发生变化才写入/计入变更。这样前端整表单保存时，不会因为把未修改的
  // 模型/飞书字段一并提交，就误清空“上次测试通过”的结论或无谓增加审计日志。
  const setIfChanged = (inputKey: keyof ConfigUpdateInput, rowKey: string, value: unknown, transform?: (v: any) => unknown) => {
    if (value === undefined) return;
    const next = transform ? transform(value) : value;
    const prev = row[rowKey];
    if (typeof next === 'number') {
      if (prev !== null && prev !== undefined && prev !== '' && Number(prev) === next) return;
    } else if (typeof next === 'boolean') {
      if (prev !== null && prev !== undefined && prev !== '' && toBool(prev) === next) return;
    } else if (String(prev ?? '') === String(next ?? '')) {
      return;
    }
    updates[rowKey] = next;
    changedKeys.push(inputKey);
  };

  const assign = (inputKey: keyof ConfigUpdateInput, rowKey: string, transform?: (v: any) => unknown) => {
    const value = input[inputKey];
    setIfChanged(inputKey, rowKey, value, transform);
  };

  if (input.botName !== undefined) assign('botName', 'botName');
  if (input.timezone !== undefined) {
    if (!isValidTimeZone(input.timezone)) throw badRequest('时区不合法');
    assign('timezone', 'timezone');
  }
  if (input.promptGuidance !== undefined) assign('promptGuidance', 'promptGuidance');
  if (input.botPersona !== undefined) assign('botPersona', 'botPersona');
  if (input.modelProvider !== undefined) assign('modelProvider', 'modelProvider');
  if (input.modelName !== undefined) assign('modelName', 'modelName');
  if (input.modelBaseUrl !== undefined) {
    if (!input.modelBaseUrl) throw badRequest('模型 API Base URL 不能为空');
    assign('modelBaseUrl', 'modelBaseUrl');
  }
  if (input.modelTemperature !== undefined) assign('modelTemperature', 'modelTemperature');
  if (input.modelMaxTokens !== undefined) assign('modelMaxTokens', 'modelMaxTokens');
  if (input.feishuAppId !== undefined) assign('feishuAppId', 'feishuAppId');
  if (input.feishuDomain !== undefined) {
    assign('feishuDomain', 'feishuDomain', (v) => (v ? v : 'https://open.feishu.cn'));
  }
  if (input.weeklyBriefEnabled !== undefined) assign('weeklyBriefEnabled', 'weeklyBriefEnabled');
  if (input.reminderEnabled !== undefined) assign('reminderEnabled', 'reminderEnabled');
  if (input.reminderLeadHours !== undefined) assign('reminderLeadHours', 'reminderLeadHours');
  if (input.archiveEnabled !== undefined) assign('archiveEnabled', 'archiveEnabled');
  if (input.archiveRetentionDays !== undefined) assign('archiveRetentionDays', 'archiveRetentionDays');
  if (input.taskDeleteAuthorizedUsers !== undefined) {
    const nextUsers = normalizeTaskDeleteAuthorizedUsers(input.taskDeleteAuthorizedUsers);
    const prevUsers = normalizeTaskDeleteAuthorizedUsers(row.taskDeleteAuthorizedUsers);
    if (JSON.stringify(nextUsers) !== JSON.stringify(prevUsers)) {
      updates.taskDeleteAuthorizedUsers = packJsonList(nextUsers);
      changedKeys.push('taskDeleteAuthorizedUsers');
    }
  }

  const secretUpdates: Array<{
    inputKey: keyof ConfigUpdateInput;
    cipherKey: string;
    maskKey: string;
    flagKey: string;
    label: string;
  }> = [
    { inputKey: 'modelApiKey', cipherKey: 'modelApiKeyCipher', maskKey: 'modelApiKeyMask', flagKey: 'modelHasApiKey', label: 'modelApiKey' },
    { inputKey: 'feishuAppSecret', cipherKey: 'feishuAppSecretCipher', maskKey: 'feishuAppSecretMask', flagKey: 'feishuHasAppSecret', label: 'feishuAppSecret' },
    {
      inputKey: 'feishuVerificationToken',
      cipherKey: 'feishuVerificationTokenCipher',
      maskKey: 'feishuVerificationTokenMask',
      flagKey: 'feishuHasVerificationToken',
      label: 'feishuVerificationToken',
    },
    { inputKey: 'feishuEncryptKey', cipherKey: 'feishuEncryptKeyCipher', maskKey: 'feishuEncryptKeyMask', flagKey: 'feishuHasEncryptKey', label: 'feishuEncryptKey' },
  ];

  for (const secret of secretUpdates) {
    const raw = input[secret.inputKey];
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    if (!value) continue; // 留空 = 保持原密钥
    updates[secret.cipherKey] = encryptSecret(value, ENV.configEncryptionKey);
    updates[secret.maskKey] = maskSecret(value);
    updates[secret.flagKey] = true;
    changedKeys.push(secret.label);
  }

  // 模型/飞书凭据变化时，旧的测试结论可能已不成立；清空上次测试快照。
  const modelChanged = ['modelName', 'modelBaseUrl', 'modelApiKey', 'modelProvider'].some((k) => changedKeys.includes(k));
  const feishuChanged = ['feishuAppId', 'feishuAppSecret', 'feishuDomain'].some((k) => changedKeys.includes(k));
  if (modelChanged) {
    // 不发送 null（EADAF 的 timestamp 字段不接受 null）；保留上次测试时间，但把结论标记为需重测。
    updates.lastModelTestOk = false;
    updates.lastModelTestMessage = '配置已变更，请重新测试连接';
  }
  if (feishuChanged) {
    updates.lastFeishuTestOk = false;
    updates.lastFeishuTestMessage = '配置已变更，请重新测试连接';
    updates.feishuBotOpenId = '';
    updates.feishuBotName = '';
  }
  if (changedKeys.length) {
    updates.updatedBy = '';
    updates.configVersion = toInt(row.configVersion, 1) + 1;
  }
  return { updates, changedKeys };
}

export async function updateConfig(input: ConfigUpdateInput, actorName: string, ip: string): Promise<ConfigResponse> {
  const row = await ensureConfigRow();
  const { updates, changedKeys } = normalizeConfigUpdate(row, input);
  if (!changedKeys.length) return getConfigResponse();
  updates.updatedBy = actorName;
  updates.lastSavedAt = nowIso();
  await eadaf.update('configUpdate', row.id, updates);
  await recordAudit({
    actorName,
    action: 'config.update',
    targetType: 'config',
    targetId: row.id,
    targetLabel: '系统配置',
    summary: `更新配置：${changedKeys.join('、')}`,
    detail: { changedKeys, secretFields: changedKeys.filter((k) => /ApiKey|AppSecret|Token|EncryptKey/.test(k)) },
    ip,
  });
  return getConfigResponse();
}

async function recordModelTest(row: EadafRow, result: TestResult): Promise<void> {
  try {
    await eadaf.update('configUpdate', row.id, {
      lastModelTestAt: result.checkedAt,
      lastModelTestOk: result.ok,
      lastModelTestMessage: result.message,
    });
  } catch (error) {
    logger.warn('记录模型测试结果失败', { error: safeError(error) });
  }
}

async function recordFeishuTest(row: EadafRow, result: TestResult): Promise<void> {
  const updates: Record<string, unknown> = {
    lastFeishuTestAt: result.checkedAt,
    lastFeishuTestOk: result.ok,
    lastFeishuTestMessage: result.message,
  };
  if (result.ok && result.botOpenId) updates.feishuBotOpenId = result.botOpenId;
  if (result.ok && result.botName) updates.feishuBotName = result.botName;
  try {
    await eadaf.update('configUpdate', row.id, updates);
  } catch (error) {
    logger.warn('记录飞书测试结果失败', { error: safeError(error) });
  }
}

export async function testModel(input: { model?: string; baseUrl?: string; apiKey?: string }, actorName: string, ip: string): Promise<TestResult> {
  const row = await ensureConfigRow();
  const model = (input.model || trimmed(row.modelName) || ENV.defaults.modelName || 'deepseek-flash').trim();
  const baseUrl = (input.baseUrl || trimmed(row.modelBaseUrl) || ENV.defaults.modelBaseUrl || 'https://api.deepseek.com').trim();
  let apiKey = (input.apiKey || '').trim();
  if (!apiKey) {
    const cipher = s(row.modelApiKeyCipher);
    if (cipher) {
      try {
        apiKey = decryptOrEmpty(cipher, '模型 API Key');
      } catch (error) {
        const result: TestResult = { ok: false, message: (error as Error).message, checkedAt: nowIso() };
        await recordModelTest(row, result);
        return result;
      }
    }
  }
  const raw = await testDeepSeekConnection({ baseUrl, apiKey, model });
  const result: TestResult = {
    ...raw,
    // 极端情况下上游错误信息可能回显凭据；落库/审计前再做一次兜底脱敏。
    message: apiKey && raw.message.includes(apiKey) ? raw.message.split(apiKey).join(maskSecret(apiKey)) : raw.message,
    checkedAt: nowIso(),
  };
  await recordModelTest(row, result);
  await recordAudit({
    actorName,
    action: 'config.test_model',
    targetType: 'config',
    targetId: row.id,
    targetLabel: 'DeepSeek 模型',
    summary: result.ok ? '模型连通性测试通过' : '模型连通性测试失败',
    detail: { ok: result.ok, model: result.model || model, message: result.message, latencyMs: result.latencyMs, usedOverrideKey: Boolean(input.apiKey) },
    ip,
  });
  return result;
}

export async function testFeishu(input: { appId?: string; appSecret?: string }, actorName: string, ip: string): Promise<TestResult> {
  const row = await ensureConfigRow();
  const appId = (input.appId || trimmed(row.feishuAppId)).trim();
  let appSecret = (input.appSecret || '').trim();
  if (!appSecret) {
    const cipher = s(row.feishuAppSecretCipher);
    if (cipher) {
      try {
        appSecret = decryptOrEmpty(cipher, '飞书 App Secret');
      } catch (error) {
        const result: TestResult = { ok: false, message: (error as Error).message, checkedAt: nowIso() };
        await recordFeishuTest(row, result);
        return result;
      }
    }
  }
  const domain = (trimmed(row.feishuDomain) || 'https://open.feishu.cn').trim();
  let result: TestResult;
  if (!appId || !appSecret) {
    result = { ok: false, message: '请先填写飞书 App ID 与 App Secret', checkedAt: nowIso() };
  } else {
    const raw = await testFeishuCredentials({ domain, appId, appSecret });
    result = {
      ...raw,
      message: appSecret && raw.message.includes(appSecret) ? raw.message.split(appSecret).join(maskSecret(appSecret)) : raw.message,
      checkedAt: nowIso(),
    };
  }
  await recordFeishuTest(row, result);
  await recordAudit({
    actorName,
    action: 'config.test_feishu',
    targetType: 'config',
    targetId: row.id,
    targetLabel: '飞书应用凭据',
    summary: result.ok ? '飞书凭据测试通过' : '飞书凭据测试失败',
    detail: { ok: result.ok, appId, message: result.message, latencyMs: result.latencyMs, usedOverrideSecret: Boolean(input.appSecret) },
    ip,
  });
  return result;
}

// ---------------------------------------------------------------------------
// 审计与通用
// ---------------------------------------------------------------------------

export async function recordAudit(input: {
  actorName: string;
  actorType?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  summary: string;
  detail?: Record<string, unknown>;
  ip?: string;
}): Promise<void> {
  try {
    await eadaf.insert('auditLogInsert', {
      actorType: input.actorType || 'admin',
      actorName: input.actorName || 'system',
      action: input.action,
      targetType: input.targetType || '',
      targetId: input.targetId || '',
      targetLabel: input.targetLabel || '',
      summary: input.summary,
      detailJson: input.detail || {},
      ip: input.ip || '',
    });
  } catch (error) {
    logger.warn('写入审计日志失败（不影响主流程）', { error: safeError(error) });
  }
}

function paginate<T>(items: T[], page: number, pageSize: number): { items: T[]; pagination: Pagination } {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    pagination: { page: safePage, pageSize, total, totalPages: total === 0 ? 0 : totalPages },
  };
}

interface CoreSnapshot {
  configRow: EadafRow;
  config: ConfigPublic;
  groupRows: EadafRow[];
  groups: GroupItem[];
  groupById: Map<string, GroupItem>;
  lookup: Map<string, GroupLookup>;
  tasks: TaskItem[];
  taskRows: EadafRow[];
  rules: RuntimeRules;
  now: Date;
}

async function loadCore(): Promise<CoreSnapshot> {
  const now = new Date();
  const [configRow, groupRows, taskRows] = await Promise.all([
    ensureConfigRow(),
    eadaf.findAll('groupFind'),
    eadaf.findAll('taskFind'),
  ]);
  const config = mapConfigPublic(configRow);
  const rules = rulesFromConfigRow(configRow);
  const lookup = new Map<string, GroupLookup>();
  for (const row of groupRows) {
    lookup.set(s(row.id), { name: trimmed(row.name) || '未命名项目群', projectName: trimmed(row.projectName) || trimmed(row.name) || '未命名项目', chatId: s(row.chatId) });
  }
  const tasks = taskRows.map((row) => mapTask(row, lookup, rules, now));
  const byGroup = new Map<string, TaskItem[]>();
  for (const task of tasks) {
    if (!task.groupId) continue;
    const list = byGroup.get(task.groupId) || [];
    list.push(task);
    byGroup.set(task.groupId, list);
  }
  const groups = groupRows.map((row) => mapGroup(row, computeGroupStats(byGroup.get(s(row.id)) || [])));
  groups.sort(sortGroups);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  return { configRow, config, groupRows, groups, groupById, lookup, tasks, taskRows, rules, now };
}

function sortGroups(a: GroupItem, b: GroupItem): number {
  const rank = (g: GroupItem) => (g.status === 'active' ? 0 : g.status === 'paused' ? 1 : 2);
  const diff = rank(a) - rank(b);
  if (diff !== 0) return diff;
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

function mapTaskWithGroups(row: EadafRow, snapshot: CoreSnapshot): TaskItem {
  return mapTask(row, snapshot.lookup, snapshot.rules, snapshot.now);
}

// ---------------------------------------------------------------------------
// 群组
// ---------------------------------------------------------------------------

export async function listGroups(): Promise<GroupListResponse> {
  const snapshot = await loadCore();
  return {
    items: snapshot.groups,
    summary: {
      total: snapshot.groups.length,
      active: snapshot.groups.filter((g) => g.status === 'active').length,
      paused: snapshot.groups.filter((g) => g.status === 'paused').length,
      archived: snapshot.groups.filter((g) => g.status === 'archived').length,
    },
  };
}

async function getGroupItem(groupId: string): Promise<GroupItem> {
  const row = await eadaf.findById('groupFindById', groupId);
  if (!row) throw new HttpError(404, 'GROUP_NOT_FOUND', '群组不存在');
  const taskRows = await eadaf.findAll('taskFind', { groupId });
  const configRow = await ensureConfigRow();
  const rules = rulesFromConfigRow(configRow);
  const lookup = new Map<string, GroupLookup>([[s(row.id), { name: trimmed(row.name), projectName: trimmed(row.projectName), chatId: s(row.chatId) }]]);
  const tasks = taskRows.map((r) => mapTask(r, lookup, rules, new Date()));
  return mapGroup(row, computeGroupStats(tasks));
}

export async function getGroupDetail(groupId: string): Promise<GroupDetailResponse> {
  const row = await eadaf.findById('groupFindById', groupId);
  if (!row) throw new HttpError(404, 'GROUP_NOT_FOUND', '群组不存在');
  const now = new Date();
  const [configRow, taskRows, runRows, briefRows] = await Promise.all([
    ensureConfigRow(),
    eadaf.findAll('taskFind', { groupId }),
    eadaf.findAll('jobRunFind', { chatId: s(row.chatId) }),
    eadaf.findAll('weeklyBriefFind', { chatId: s(row.chatId) }),
  ]);
  const rules = rulesFromConfigRow(configRow);
  const chatId = s(row.chatId);
  const lookup = new Map<string, GroupLookup>([[s(row.id), { name: trimmed(row.name), projectName: trimmed(row.projectName), chatId }]]);
  const tasks = taskRows.map((r) => mapTask(r, lookup, rules, now));
  const group = mapGroup(row, computeGroupStats(tasks));
  const recentArchives = tasks
    .filter((t) => t.status === 'done')
    .sort((a, b) => new Date(b.completedAt || b.updatedAt).getTime() - new Date(a.completedAt || a.updatedAt).getTime())
    .slice(0, 5);
  const recentRuns = runRows.map(mapJobRun).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 5);
  const recentBriefs = briefRows.map(mapWeeklyBrief).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 5);
  return { group, tasks: sortTasks(tasks, 'updated_desc'), recentArchives, recentRuns, recentBriefs };
}

function optionalUrl(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (!text) return '';
  try {
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocol');
    return text;
  } catch {
    throw badRequest('多维表格链接必须是 http(s):// 开头的有效地址');
  }
}

export async function createGroup(input: GroupCreateInput, actorName: string, ip: string): Promise<GroupItem> {
  const chatId = input.chatId.trim();
  const existing = await eadaf.findOne('groupFind', { chatId });
  if (existing) {
    throw new HttpError(409, 'CHAT_ID_EXISTS', '该飞书会话 ID 已接入，请直接编辑现有群组');
  }
  const now = nowIso();
  const name = (input.name || '').trim() || (input.projectName || '').trim() || `项目群 ${chatId.slice(-6)}`;
  const projectName = (input.projectName || '').trim() || name;
  const bitableUrl = optionalUrl(input.bitableUrl) || '';
  const fields: Record<string, unknown> = {
    chatId,
    name,
    projectName,
    description: input.description || '',
    status: input.status || 'active',
    adminOpenIds: packJsonList(input.adminOpenIds || []),
    ownerOpenId: (input.ownerOpenId || '').trim(),
    ownerName: (input.ownerName || '').trim(),
    memberCount: 0,
    bitableUrl,
    bitableAppToken: (input.bitableAppToken || '').trim(),
    bitableTaskTableId: (input.bitableTaskTableId || '').trim(),
    bitableBriefTableId: (input.bitableBriefTableId || '').trim(),
    source: 'admin',
    joinedAt: now,
    lastModifiedAt: now,
    settingsJson: {},
    createdBy: actorName,
    updatedBy: actorName,
  };
  const row = await eadaf.insert('groupInsert', fields);
  await recordAudit({
    actorName,
    action: 'group.create',
    targetType: 'group',
    targetId: s(row.id),
    targetLabel: projectName,
    summary: `接入项目群“${projectName}”`,
    detail: { chatId, projectName, adminOpenIds: input.adminOpenIds || [] },
    ip,
  });
  return mapGroup(row, { ...ZERO_STATS });
}

export async function updateGroup(id: string, input: GroupUpdateInput, actorName: string, ip: string): Promise<GroupItem> {
  const row = await eadaf.findById('groupFindById', id);
  if (!row) throw new HttpError(404, 'GROUP_NOT_FOUND', '群组不存在');
  const updates: Record<string, unknown> = {};
  const changed: string[] = [];
  if (input.name !== undefined && input.name.trim()) {
    updates.name = input.name.trim();
    changed.push('name');
  }
  if (input.projectName !== undefined && input.projectName.trim()) {
    updates.projectName = input.projectName.trim();
    changed.push('projectName');
  }
  if (input.description !== undefined) {
    updates.description = input.description;
    changed.push('description');
  }
  if (input.adminOpenIds !== undefined) {
    updates.adminOpenIds = packJsonList(input.adminOpenIds);
    changed.push('adminOpenIds');
  }
  if (input.ownerOpenId !== undefined) {
    updates.ownerOpenId = input.ownerOpenId.trim();
    changed.push('ownerOpenId');
  }
  if (input.ownerName !== undefined) {
    updates.ownerName = input.ownerName.trim();
    changed.push('ownerName');
  }
  if (input.bitableUrl !== undefined) {
    updates.bitableUrl = optionalUrl(input.bitableUrl) || '';
    changed.push('bitableUrl');
  }
  for (const key of ['bitableAppToken', 'bitableTaskTableId', 'bitableBriefTableId'] as const) {
    if (input[key] !== undefined) {
      updates[key] = (input[key] || '').trim();
      changed.push(key);
    }
  }
  if (input.status !== undefined) {
    if (!['active', 'paused', 'archived'].includes(input.status)) throw badRequest('无效的群组状态');
    updates.status = input.status;
    changed.push('status');
  }
  if (!changed.length) {
    return getGroupItem(id);
  }
  updates.updatedBy = actorName;
  updates.lastModifiedAt = nowIso();
  const updated = await eadaf.update('groupUpdate', id, updates);
  await recordAudit({
    actorName,
    action: 'group.update',
    targetType: 'group',
    targetId: id,
    targetLabel: trimmed(updated.projectName) || trimmed(updated.name),
    summary: `更新群组“${trimmed(updated.projectName) || trimmed(updated.name)}”：${changed.join('、')}`,
    detail: { changed, ...(input.status ? { status: input.status } : {}) },
    ip,
  });
  return getGroupItem(id);
}

export async function pingGroup(id: string, input: { text?: string }, actorName: string, ip: string): Promise<{ messageId: string; text: string; sentAt: string }> {
  const [row, configRow] = await Promise.all([eadaf.findById('groupFindById', id), ensureConfigRow()]);
  if (!row) throw new HttpError(404, 'GROUP_NOT_FOUND', '群组不存在');
  if (s(row.status) === 'archived') throw new HttpError(409, 'GROUP_ARCHIVED', '该群组已归档，不能发送测试消息');
  const config = mapConfigPublic(configRow);
  if (!config.feishu.appId || !config.feishu.hasAppSecret) {
    throw new HttpError(409, 'FEISHU_NOT_CONFIGURED', '请先在「配置中心 → 飞书应用」填写 App ID 与 App Secret 并测试通过');
  }
  const appSecret = decryptOrEmpty(s(row.feishuAppSecretCipher) || s(configRow.feishuAppSecretCipher), '飞书 App Secret');
  const domain = config.feishu.domain || 'https://open.feishu.cn';
  const defaultText = `【${config.botName}】测试消息：本项目群已接入 AI 虚拟项目经理。项目：${trimmed(row.projectName) || trimmed(row.name) || '未命名项目'}。后续在群里 @我 即可查询进展、整理任务。`;
  const text = (input.text || '').trim() || defaultText;
  try {
    const token = await getTenantAccessToken({ domain, appId: config.feishu.appId, appSecret });
    // 先做前置自检，避免把「应用没开机器人能力 / 没开权限」误报成普通的发送失败或机器人不在群。
    const botStatus = await getBotInfoStatus({ domain, token: token.token });
    if (!botStatus.ok) throw new FeishuApiError(botStatus.message, 422, botStatus.code);
    if (token.scope && !token.scope.includes('im:message:send_as_bot')) {
      throw new FeishuApiError(
        '飞书应用缺少发送消息权限：im:message:send_as_bot。请到飞书开发者后台「权限管理」申请开通，并创建版本发布后重试',
        422,
        99991672,
      );
    }
    const sent = await sendGroupText({ domain, token: token.token, chatId: s(row.chatId), text });
    const sentAt = nowIso();
    await recordAudit({
      actorName,
      action: 'group.ping',
      targetType: 'group',
      targetId: id,
      targetLabel: trimmed(row.projectName) || trimmed(row.name),
      summary: `向群组发送测试消息`,
      detail: { chatId: s(row.chatId), messageId: sent.messageId },
      ip,
    });
    return { messageId: sent.messageId, text, sentAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : '发送失败';
    await recordAudit({
      actorName,
      action: 'group.ping',
      targetType: 'group',
      targetId: id,
      targetLabel: trimmed(row.projectName) || trimmed(row.name),
      summary: '发送测试消息失败',
      detail: { chatId: s(row.chatId), error: message.slice(0, 300) },
      ip,
    });
    const status = error instanceof FeishuApiError && error.status >= 500 ? 502 : 422;
    throw new HttpError(status, 'FEISHU_SEND_FAILED', message);
  }
}

// ---------------------------------------------------------------------------
// 任务
// ---------------------------------------------------------------------------

function sortTasks(tasks: TaskItem[], sort: TaskListQuery['sort'] = 'updated_desc'): TaskItem[] {
  const copied = [...tasks];
  const priorityRank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
  if (sort === 'due_asc') {
    copied.sort((a, b) => {
      const aDone = a.status === 'done' || a.status === 'cancelled';
      const bDone = b.status === 'done' || b.status === 'cancelled';
      if (aDone !== bDone) return aDone ? 1 : -1;
      const at = a.dueAt ? new Date(a.dueAt).getTime() : Number.POSITIVE_INFINITY;
      const bt = b.dueAt ? new Date(b.dueAt).getTime() : Number.POSITIVE_INFINITY;
      if (at !== bt) return at - bt;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    return copied;
  }
  if (sort === 'created_desc') {
    copied.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return copied;
  }
  if (sort === 'priority_desc') {
    copied.sort((a, b) => {
      const diff = (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
      if (diff !== 0) return diff;
      return new Date(a.dueAt || a.updatedAt).getTime() - new Date(b.dueAt || b.updatedAt).getTime();
    });
    return copied;
  }
  copied.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return copied;
}

function parseStatusFilter(raw?: string): Set<TaskStatus> | null {
  if (!raw || raw === 'all') return null;
  if (raw === 'active') return new Set<TaskStatus>(['todo', 'in_progress', 'blocked']);
  const allowed: TaskStatus[] = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'];
  const set = new Set<TaskStatus>();
  for (const part of raw.split(',')) {
    const value = part.trim() as TaskStatus;
    if (!allowed.includes(value)) throw badRequest(`不支持的任务状态过滤：${part}`);
    set.add(value);
  }
  return set.size ? set : null;
}

function matchesSearch(task: TaskItem, search?: string): boolean {
  if (!search || !search.trim()) return true;
  const q = search.trim().toLowerCase();
  return [task.title, task.taskNo, task.ownerName, task.description, task.projectName, task.groupName, task.resultNote]
    .filter(Boolean)
    .some((v) => String(v).toLowerCase().includes(q));
}

function fullTaskCounts(tasks: TaskItem[]): TaskCounts {
  const counts: TaskCounts = { all: tasks.length, todo: 0, in_progress: 0, blocked: 0, done: 0, cancelled: 0 };
  for (const task of tasks) counts[task.status] += 1;
  return counts;
}

export async function listTasks(query: TaskListQuery): Promise<TaskListResponse> {
  const snapshot = await loadCore();
  const statusSet = parseStatusFilter(query.status);
  const scoped = snapshot.tasks.filter(
    (t) => (!query.groupId || t.groupId === query.groupId) && matchesSearch(t, query.search),
  );
  const counts = fullTaskCounts(scoped);
  const filtered = statusSet ? scoped.filter((t) => statusSet.has(t.status)) : scoped;
  const sorted = sortTasks(filtered, query.sort);
  const { items, pagination } = paginate(sorted, query.page, query.pageSize);
  return { items, pagination, counts };
}

async function buildTaskDetail(task: TaskItem, snapshot: CoreSnapshot): Promise<TaskDetailResponse> {
  let group: GroupItem | null = snapshot.groupById.get(task.groupId) || null;
  if (!group && task.groupId) {
    try {
      group = await getGroupItem(task.groupId);
    } catch {
      group = null;
    }
  }
  let archiveBatch: ArchiveBatchItem | null = null;
  if (task.archiveBatchId) {
    const row = await eadaf.findOne('archiveBatchFind', { batchKey: task.archiveBatchId });
    if (row) {
      archiveBatch = mapArchiveBatch(row);
      const batchPath = archiveBatch.filePath ? safeArchivePath(archiveBatch.filePath) : null;
      archiveBatch.fileExists = Boolean(batchPath && fs.existsSync(batchPath));
    }
  }
  const localBackup = computeLocalBackup(task, archiveBatch);
  return { task, group, localBackup, archiveBatch };
}

export async function getTaskDetail(id: string): Promise<TaskDetailResponse> {
  const snapshot = await loadCore();
  const row = await eadaf.findById('taskFindById', id);
  if (!row) throw new HttpError(404, 'TASK_NOT_FOUND', '任务不存在');
  const task = mapTaskWithGroups(row, snapshot);
  return buildTaskDetail(task, snapshot);
}

// ---------------------------------------------------------------------------
// 归档
// ---------------------------------------------------------------------------

function archiveSummary(base: TaskItem[], now: Date): ArchiveSummary {
  let retained = 0;
  let archived = 0;
  let failed = 0;
  let dueForArchive = 0;
  for (const task of base) {
    if (task.archiveStatus === 'retained') {
      retained += 1;
      if (task.retentionUntil && new Date(task.retentionUntil).getTime() <= now.getTime()) dueForArchive += 1;
    } else if (task.archiveStatus === 'archived') archived += 1;
    else if (task.archiveStatus === 'archive_failed') failed += 1;
  }
  return { all: base.length, retained, archived, failed, dueForArchive };
}

interface ArchiveFilterResult {
  base: TaskItem[];
  filtered: TaskItem[];
  summary: ArchiveSummary;
}

function filterArchives(tasks: TaskItem[], query: ArchiveListQuery, rules: RuntimeRules, now: Date): ArchiveFilterResult {
  const tz = rules.timezone || TIMEZONE;
  let fromIso: string | null = null;
  let toIsoExclusive: string | null = null;
  if (query.from) {
    const range = localDateRange(query.from, tz);
    if (!range) throw badRequest('起始日期格式应为 YYYY-MM-DD');
    fromIso = range.start;
  }
  if (query.to) {
    const range = localDateRange(query.to, tz);
    if (!range) throw badRequest('结束日期格式应为 YYYY-MM-DD');
    toIsoExclusive = range.end;
  }
  if (fromIso && toIsoExclusive && new Date(fromIso).getTime() >= new Date(toIsoExclusive).getTime()) {
    throw badRequest('起始日期不能晚于结束日期');
  }
  const base = tasks.filter((task) => {
    if (task.status !== 'done') return false;
    if (query.groupId && task.groupId !== query.groupId) return false;
    if (!matchesSearch(task, query.search)) return false;
    if (fromIso && (!task.completedAt || new Date(task.completedAt).getTime() < new Date(fromIso).getTime())) return false;
    if (toIsoExclusive && (!task.completedAt || new Date(task.completedAt).getTime() >= new Date(toIsoExclusive).getTime())) return false;
    return true;
  });
  let filtered = base;
  if (query.status === 'retained') filtered = base.filter((t) => t.archiveStatus === 'retained');
  else if (query.status === 'archived') filtered = base.filter((t) => t.archiveStatus === 'archived');
  else if (query.status === 'failed') filtered = base.filter((t) => t.archiveStatus === 'archive_failed');
  return { base, filtered, summary: archiveSummary(base, now) };
}

function sortArchives(tasks: TaskItem[], sort: ArchiveListQuery['sort']): TaskItem[] {
  const copied = [...tasks];
  if (sort === 'completed_asc') {
    copied.sort((a, b) => new Date(a.completedAt || a.updatedAt).getTime() - new Date(b.completedAt || b.updatedAt).getTime());
  } else if (sort === 'title_asc') {
    copied.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
  } else {
    copied.sort((a, b) => new Date(b.completedAt || b.updatedAt).getTime() - new Date(a.completedAt || a.updatedAt).getTime());
  }
  return copied;
}

export async function listArchives(query: ArchiveListQuery): Promise<ArchiveListResponse> {
  const snapshot = await loadCore();
  const { filtered, summary } = filterArchives(snapshot.tasks, query, snapshot.rules, snapshot.now);
  const sorted = sortArchives(filtered, query.sort);
  const { items, pagination } = paginate(sorted, query.page, query.pageSize);
  return { items, pagination, summary };
}

function computeLocalBackup(task: TaskItem, batch: ArchiveBatchItem | null): LocalBackupInfo | null {
  if (task.archiveStatus !== 'archived' && !task.archiveFilePath) return null;
  if (!task.archiveFilePath) {
    return {
      available: false,
      filePath: '',
      sha256: task.archiveSha256 || batch?.fileSha256 || '',
      size: null,
      verified: false,
      note: '该记录标记为已归档，但没有保存本地文件路径',
    };
  }
  const fullPath = safeArchivePath(task.archiveFilePath);
  if (!fullPath) {
    return {
      available: false,
      filePath: task.archiveFilePath,
      sha256: task.archiveSha256 || batch?.fileSha256 || '',
      size: null,
      verified: false,
      note: '归档文件路径不在允许的归档目录内',
    };
  }
  if (!fs.existsSync(fullPath)) {
    return {
      available: false,
      filePath: task.archiveFilePath,
      sha256: task.archiveSha256 || batch?.fileSha256 || '',
      size: null,
      verified: false,
      note: '本地归档文件不存在，请检查数据卷或备份恢复',
    };
  }
  try {
    const stat = fs.statSync(fullPath);
    const content = fs.readFileSync(fullPath);
    const actualSha = sha256Hex(content);
    const expectedSha = task.archiveSha256 || batch?.fileSha256 || '';
    return {
      available: true,
      filePath: task.archiveFilePath,
      sha256: expectedSha || actualSha,
      size: stat.size,
      verified: expectedSha ? actualSha === expectedSha : false,
      note: expectedSha
        ? actualSha === expectedSha
          ? '本地文件存在，SHA-256 校验一致'
          : '本地文件存在，但 SHA-256 与归档记录不一致'
        : '本地文件存在，但缺少可比对的历史哈希',
    };
  } catch (error) {
    return {
      available: false,
      filePath: task.archiveFilePath,
      sha256: task.archiveSha256 || batch?.fileSha256 || '',
      size: null,
      verified: false,
      note: `读取本地归档文件失败：${safeError(error)}`,
    };
  }
}

export async function getArchiveDetail(id: string): Promise<ArchiveDetailResponse> {
  const snapshot = await loadCore();
  const row = await eadaf.findById('taskFindById', id);
  if (!row) throw new HttpError(404, 'ARCHIVE_NOT_FOUND', '归档记录不存在');
  const task = mapTaskWithGroups(row, snapshot);
  if (task.status !== 'done') throw new HttpError(404, 'ARCHIVE_NOT_FOUND', '该任务尚未完成，不在历史存档中');
  const detail = await buildTaskDetail(task, snapshot);
  return { task: detail.task, group: detail.group, localBackup: detail.localBackup, archiveBatch: detail.archiveBatch };
}

export async function listArchiveBatches(limit = 20): Promise<ArchiveBatchItem[]> {
  const rows = await eadaf.findAll('archiveBatchFind');
  const batches = rows.map(mapArchiveBatch).sort((a, b) => {
    const at = new Date(a.startedAt || a.createdAt).getTime();
    const bt = new Date(b.startedAt || b.createdAt).getTime();
    return bt - at;
  });
  return batches.slice(0, limit).map((batch) => ({
    ...batch,
    fileExists: Boolean(batch.filePath && safeArchivePath(batch.filePath) && fs.existsSync(safeArchivePath(batch.filePath) as string)),
  }));
}

export async function resolveArchiveDownload(id: string): Promise<{ fullPath: string; fileName: string }> {
  const row = await eadaf.findById('taskFindById', id);
  if (!row) throw new HttpError(404, 'ARCHIVE_NOT_FOUND', '归档记录不存在');
  const task = mapTaskWithGroups(row, await loadCore());
  if (task.status !== 'done') throw new HttpError(409, 'NOT_ARCHIVED', '该任务尚未完成，没有归档文件');
  if (task.archiveStatus !== 'archived' || !task.archiveFilePath) {
    throw new HttpError(409, 'NOT_ARCHIVED', '该任务仍在多维表格保留期内，尚未归档');
  }
  const fullPath = safeArchivePath(task.archiveFilePath);
  if (!fullPath || !fs.existsSync(fullPath)) throw new HttpError(404, 'BACKUP_FILE_MISSING', '本地归档文件不存在');
  const fileName = path.basename(fullPath) || `archive-${task.archiveBatchId || task.id}.jsonl`;
  return { fullPath, fileName };
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  // 防止 Excel/表格软件把以 = + - @ 开头的单元格当作公式执行（CSV injection）。
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export async function exportArchivesCsv(query: ArchiveListQuery): Promise<{ csv: string; fileName: string; count: number }> {
  const snapshot = await loadCore();
  const { filtered } = filterArchives(snapshot.tasks, query, snapshot.rules, snapshot.now);
  const sorted = sortArchives(filtered, query.sort);
  const limited = sorted.slice(0, 5000);
  const tz = snapshot.rules.timezone;
  const headers = [
    '任务编号',
    '任务标题',
    '项目名称',
    '群组名称',
    'chat_id',
    '负责人',
    '负责人OpenID',
    '状态',
    '优先级',
    '计划开始',
    '计划截止',
    '完成时间',
    '保留到期',
    '归档状态',
    '归档批次',
    '归档时间',
    '来源',
    '完成说明',
  ];
  const lines = [headers.map(csvCell).join(',')];
  for (const task of limited) {
    lines.push(
      [
        task.taskNo,
        task.title,
        task.projectName,
        task.groupName,
        task.chatId,
        task.ownerName || '未分配',
        task.ownerOpenId,
        TASK_STATUS_LABELS[task.status] || task.status,
        task.priority,
        formatLocalDateTime(task.startAt, tz),
        formatLocalDateTime(task.dueAt, tz),
        formatLocalDateTime(task.completedAt, tz),
        formatLocalDateTime(task.retentionUntil, tz),
        task.archiveStatus,
        task.archiveBatchId,
        formatLocalDateTime(task.archivedAt, tz),
        task.sourceType,
        task.resultNote,
      ].map(csvCell).join(','),
    );
  }
  const fileName = `fspm-archives-${fileStamp(snapshot.now, tz)}.csv`;
  return { csv: `\uFEFF${lines.join('\r\n')}\r\n`, fileName, count: limited.length };
}

// ---------------------------------------------------------------------------
// 自动化 / 运行记录 / 审计
// ---------------------------------------------------------------------------

export async function listRuns(query: RunsQuery): Promise<{ items: JobRunItem[]; pagination: Pagination }> {
  const rows = await eadaf.findAll('jobRunFind');
  let items = rows.map(mapJobRun);
  if (query.jobType) items = items.filter((r) => r.jobType === query.jobType);
  if (query.status) items = items.filter((r) => r.status === query.status);
  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return paginate(items, query.page, query.pageSize);
}

export async function listAuditLogs(query: { page: number; pageSize: number }): Promise<{ items: AuditLogItem[]; pagination: Pagination }> {
  const rows = await eadaf.findAll('auditLogFind');
  const items = rows.map(mapAuditLog).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return paginate(items, query.page, query.pageSize);
}

export async function getAutomation(): Promise<AutomationResponse> {
  const snapshot = await loadCore();
  const now = snapshot.now;
  const [runRows, batchRows, briefRows] = await Promise.all([
    eadaf.findAll('jobRunFind'),
    eadaf.findAll('archiveBatchFind'),
    eadaf.findAll('weeklyBriefFind'),
  ]);
  const runs = runRows.map(mapJobRun).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const briefs = briefRows.map(mapWeeklyBrief).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const batches = (await listArchiveBatches(10));
  const schedules = buildSchedules(snapshot.config, now);
  return {
    schedules,
    runs: runs.slice(0, 20),
    runsTotal: runs.length,
    batches,
    briefs: briefs.slice(0, 10),
    stats: {
      weeklyBriefsSent: briefs.filter((b) => b.status === 'sent').length,
      remindersSent: runs.filter((r) => r.jobType === 'expiry_reminder' && r.status === 'succeeded').length,
      archivedTasks: snapshot.tasks.filter((t) => t.archiveStatus === 'archived').length,
    },
  };
}

// ---------------------------------------------------------------------------
// 总览
// ---------------------------------------------------------------------------

export async function getDashboard(): Promise<DashboardData> {
  const snapshot = await loadCore();
  const { config, tasks, groups, now } = snapshot;
  const [runRows, auditRows] = await Promise.all([eadaf.findAll('jobRunFind'), eadaf.findAll('auditLogFind')]);
  const runs = runRows.map(mapJobRun).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const audits = auditRows.map(mapAuditLog).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const status = computeConfigStatus(config, groups.length);
  const active = tasks.filter((t) => ['todo', 'in_progress', 'blocked'].includes(t.status));
  const done = tasks.filter((t) => t.status === 'done');
  const weekStart = startOfWeekIso(now, config.timezone);
  const completedThisWeek = done.filter((t) => t.completedAt && new Date(t.completedAt).getTime() >= new Date(weekStart).getTime() && new Date(t.completedAt).getTime() <= now.getTime()).length;
  const statuses: TaskStatus[] = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'];
  const distribution = statuses.map((st) => ({ status: st, count: tasks.filter((t) => t.status === st).length }));
  const upcoming = active
    .filter((t) => t.dueAt)
    .sort((a, b) => new Date(a.dueAt as string).getTime() - new Date(b.dueAt as string).getTime())
    .slice(0, 5);
  const recentArchives = done
    .sort((a, b) => new Date(b.completedAt || b.updatedAt).getTime() - new Date(a.completedAt || a.updatedAt).getTime())
    .slice(0, 5);
  return {
    generatedAt: now.toISOString(),
    config: {
      botName: config.botName,
      modelName: config.model.model,
      modelReady: status.modelReady,
      feishuReady: status.feishuReady,
      webhookReady: status.webhookReady,
      setupReady: status.setupReady,
      steps: status.steps,
    },
    stats: {
      groups: groups.length,
      activeGroups: groups.filter((g) => g.status === 'active').length,
      activeTasks: active.length,
      dueSoonTasks: active.filter((t) => t.dueState === 'due_soon').length,
      overdueTasks: active.filter((t) => t.dueState === 'overdue').length,
      completedThisWeek,
      retainedTasks: done.filter((t) => t.archiveStatus === 'retained').length,
      archivedTasks: done.filter((t) => t.archiveStatus === 'archived').length,
    },
    distribution,
    upcoming,
    recentArchives,
    groups: groups.slice(0, 6),
    recentRuns: runs.slice(0, 5),
    recentAudit: audits.slice(0, 6),
    automation: {
      weeklyBriefEnabled: config.rules.weeklyBriefEnabled,
      weeklyBriefLabel: WEEKLY_BRIEF_LABEL,
      reminderEnabled: config.rules.reminderEnabled,
      reminderLeadHours: config.rules.reminderLeadHours,
      archiveEnabled: config.rules.archiveEnabled,
      archiveRetentionDays: config.rules.archiveRetentionDays,
    },
  };
}

export async function healthCheck(): Promise<{ ok: boolean; eadaf: { configured: boolean; reachable: boolean; error?: string } }> {
  if (!eadaf.isConfigured) return { ok: false, eadaf: { configured: false, reachable: false, error: 'EADAF 应用未配置' } };
  try {
    await eadaf.ping();
    return { ok: true, eadaf: { configured: true, reachable: true } };
  } catch (error) {
    return { ok: false, eadaf: { configured: true, reachable: false, error: safeError(error) } };
  }
}

// ---------------------------------------------------------------------------
// 阶段二首版：群内 @ 对话（长连接 → 会话/消息 → 管理后台历史记录）
// ---------------------------------------------------------------------------

export interface BotRuntimeConfig {
  botName: string;
  promptGuidance: string;
  botPersona: string;
  timezone: string;
  model: {
    provider: string;
    model: string;
    baseUrl: string;
    apiKey: string;
    temperature: number;
    maxTokens: number;
  };
  feishu: {
    appId: string;
    appSecret: string;
    domain: string;
    botName: string;
    botOpenId: string;
  };
  configUpdatedAt: string | null;
}

/** 机器人运行时配置（含解密后的密钥；只允许服务端内部使用，绝不返回前端/日志）。 */
export async function getBotRuntimeConfig(): Promise<BotRuntimeConfig | null> {
  const row = await ensureConfigRow();
  const cfg = mapConfigPublic(row);
  if (!cfg.feishu.appId || !cfg.feishu.hasAppSecret) return null;
  const appSecret = decryptOrEmpty(s(row.feishuAppSecretCipher), '飞书 App Secret');
  const apiKey = configHasModelKey(row) ? decryptOrEmpty(s(row.modelApiKeyCipher), 'DeepSeek API Key') : '';
  return {
    botName: cfg.botName,
    promptGuidance: cfg.promptGuidance,
    botPersona: cfg.botPersona,
    timezone: cfg.timezone,
    model: {
      provider: cfg.model.provider,
      model: cfg.model.model,
      baseUrl: cfg.model.baseUrl,
      apiKey,
      temperature: cfg.model.temperature,
      maxTokens: cfg.model.maxTokens,
    },
    feishu: {
      appId: cfg.feishu.appId,
      appSecret,
      domain: cfg.feishu.domain,
      botName: cfg.feishu.botName,
      botOpenId: cfg.feishu.botOpenId,
    },
    configUpdatedAt: s(row.lastSavedAt) || toIso(row.updated_at) || null,
  };
}

/** 测试/长连接建连拿到机器人身份后写回配置（不刷新 lastSavedAt，不算用户保存）。 */
export async function rememberFeishuBotIdentity(input: { botName?: string; botOpenId?: string }): Promise<void> {
  const row = await ensureConfigRow();
  const patch: Record<string, unknown> = {};
  const name = trimmed(input.botName);
  const openId = trimmed(input.botOpenId);
  if (name && s(row.feishuBotName) !== name) patch.feishuBotName = name;
  if (openId && s(row.feishuBotOpenId) !== openId) patch.feishuBotOpenId = openId;
  if (Object.keys(patch).length) await eadaf.update('configUpdate', row.id, patch);
}

export async function findGroupRecordByChatId(chatId: string): Promise<EadafRow | null> {
  if (!chatId) return null;
  return eadaf.findOne('groupFind', { chatId });
}

const BOT_CONVERSATION_TYPE = 'group_chat';

function conversationThreadKey(chatId: string): string {
  return `chat:${chatId}`;
}

function normalizeParticipants(raw: unknown): ConversationParticipant[] {
  return parseJsonList(raw)
    .map((item: any) => ({
      openId: String(item?.openId || item?.open_id || ''),
      name: String(item?.name || ''),
      role: item?.role === 'bot' ? ('bot' as const) : ('user' as const),
    }))
    .filter((item) => Boolean(item.openId));
}

function mergeParticipant(
  list: ConversationParticipant[],
  input: { openId: string; name: string; role: 'user' | 'bot' },
): ConversationParticipant[] {
  if (!input.openId) return list;
  const next = [...list];
  const index = next.findIndex((item) => item.openId === input.openId);
  if (index >= 0) {
    next[index] = { ...next[index], name: input.name || next[index].name, role: input.role };
  } else {
    next.push({ openId: input.openId, name: input.name || input.openId.slice(-6), role: input.role });
  }
  return next;
}

function mapConversationRow(
  row: EadafRow,
  opts: { groupName: string; lastMessage?: ConversationMessagePreviewInput | null },
): ConversationItem {
  const last = opts.lastMessage || null;
  return {
    id: s(row.id),
    threadKey: s(row.threadKey),
    chatId: s(row.chatId),
    groupId: s(row.groupId),
    groupName: opts.groupName || s(row.title) || s(row.chatId),
    title: s(row.title) || `${opts.groupName || '项目群'} · 群内对话`,
    type: s(row.type) || BOT_CONVERSATION_TYPE,
    status: s(row.status) || 'active',
    summary: s(row.summary),
    messageCount: Math.max(0, toInt(row.messageCount, 0)),
    participants: normalizeParticipants(row.participantsJson),
    lastMessageAt: toIso(row.lastMessageAt) || toIso(row.created_at) || null,
    createdAt: toIso(row.created_at) || toIso(row.lastMessageAt) || nowIso(),
    lastMessage: last
      ? {
          content: last.content,
          senderName: last.senderName,
          senderType: last.senderType,
          isAtBot: last.isAtBot,
          sentAt: last.sentAt,
        }
      : null,
  };
}

interface ConversationMessagePreviewInput {
  content: string;
  senderName: string;
  senderType: string;
  isAtBot: boolean;
  sentAt: string | null;
}

function mapMessageRow(row: EadafRow): ConversationMessageItem {
  const senderType = s(row.senderType) || 'user';
  return {
    id: s(row.id),
    messageKey: s(row.messageKey),
    conversationKey: s(row.conversationKey),
    chatId: s(row.chatId),
    senderOpenId: s(row.senderOpenId),
    senderName: s(row.senderName) || (senderType === 'bot' ? '来报' : '群成员'),
    senderType,
    content: s(row.content),
    messageType: s(row.messageType) || 'text',
    isAtBot: toBool(row.isAtBot, false),
    sentAt: toIso(row.sentAt) || toIso(row.created_at) || nowIso(),
    direction: senderType === 'bot' ? 'outgoing' : 'incoming',
  };
}

function messageTimeMs(row: EadafRow): number {
  const iso = toIso(row.sentAt) || toIso(row.created_at);
  const ms = iso ? new Date(iso).getTime() : 0;
  return Number.isFinite(ms) ? ms : 0;
}

function previewText(value: string, max = 180): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function messagePreviewFromRow(row: EadafRow): ConversationMessagePreviewInput {
  return {
    content: previewText(s(row.content)),
    senderName: s(row.senderName) || (s(row.senderType) === 'bot' ? '来报' : '群成员'),
    senderType: s(row.senderType) || 'user',
    isAtBot: toBool(row.isAtBot, false),
    sentAt: toIso(row.sentAt) || toIso(row.created_at) || null,
  };
}

export async function ensureChatConversation(input: {
  chatId: string;
  groupId: string;
  groupName: string;
  senderOpenId?: string;
  senderName?: string;
}): Promise<EadafRow> {
  const threadKey = conversationThreadKey(input.chatId);
  const existing = await eadaf.findOne('conversationFind', { threadKey });
  if (existing) return existing;
  const now = nowIso();
  const participants: ConversationParticipant[] = input.senderOpenId
    ? [{ openId: input.senderOpenId, name: input.senderName || '群成员', role: 'user' }]
    : [];
  try {
    return await eadaf.insert('conversationInsert', {
      threadKey,
      chatId: input.chatId,
      groupId: input.groupId || '',
      type: BOT_CONVERSATION_TYPE,
      title: `${input.groupName || '项目群'} · 群内对话`,
      status: 'active',
      summary: '',
      messageCount: 0,
      participantsJson: packJsonList(participants),
      linkedTaskIdsJson: packJsonList([]),
      lastMessageAt: now,
      createdByOpenId: input.senderOpenId || '',
    });
  } catch (error) {
    const again = await eadaf.findOne('conversationFind', { threadKey });
    if (again) return again;
    throw error;
  }
}

export interface IncomingBotMessageInput {
  messageKey: string;
  chatId: string;
  groupId: string;
  groupName: string;
  senderOpenId: string;
  senderName: string;
  content: string;
  messageType?: string;
  isAtBot: boolean;
  sentAt: string;
  rawJson?: Record<string, unknown>;
}

export interface AppendBotMessageResult {
  duplicate: boolean;
  conversationId: string;
  message: ConversationMessageItem | null;
  conversationCreated: boolean;
}

/** 记录群成员 @ 来报 的入站消息（按 messageKey 幂等）；返回是否重复，供事件去重。 */
export async function recordIncomingBotMessage(input: IncomingBotMessageInput): Promise<AppendBotMessageResult> {
  const existing = await eadaf.findOne('messageFind', { messageKey: input.messageKey });
  if (existing) {
    return { duplicate: true, conversationId: s(existing.conversationKey), message: mapMessageRow(existing), conversationCreated: false };
  }
  const before = await eadaf.findOne('conversationFind', { threadKey: conversationThreadKey(input.chatId) });
  const conversation = await ensureChatConversation({
    chatId: input.chatId,
    groupId: input.groupId,
    groupName: input.groupName,
    senderOpenId: input.senderOpenId,
    senderName: input.senderName,
  });
  const inserted = await eadaf.insert('messageInsert', {
    messageKey: input.messageKey,
    conversationKey: s(conversation.threadKey),
    chatId: input.chatId,
    senderOpenId: input.senderOpenId,
    senderName: input.senderName,
    senderType: 'user',
    content: input.content,
    messageType: input.messageType || 'text',
    isAtBot: input.isAtBot,
    sentAt: input.sentAt,
    rawJson: input.rawJson || {},
  });
  const fresh = (await eadaf.findById('conversationFindById', s(conversation.id))) || conversation;
  const participants = mergeParticipant(normalizeParticipants(fresh.participantsJson), {
    openId: input.senderOpenId,
    name: input.senderName,
    role: 'user',
  });
  const lastMs = Math.max(messageTimeMs(fresh), new Date(input.sentAt).getTime() || 0);
  await eadaf.update('conversationUpdate', s(fresh.id), {
    messageCount: Math.max(0, toInt(fresh.messageCount, 0)) + 1,
    lastMessageAt: new Date(lastMs).toISOString(),
    participantsJson: packJsonList(participants),
    status: 'active',
  });
  return {
    duplicate: false,
    conversationId: s(fresh.id),
    message: mapMessageRow(inserted),
    conversationCreated: !before,
  };
}

export interface OutgoingBotMessageInput {
  messageKey: string;
  chatId: string;
  groupId: string;
  groupName: string;
  senderOpenId: string;
  senderName: string;
  content: string;
  sentAt: string;
  replyToMessageId?: string;
  model?: string;
  rawJson?: Record<string, unknown>;
}

/** 记录来报发到群里的回复（messageKey=飞书返回的 message_id）。 */
export async function recordOutgoingBotMessage(input: OutgoingBotMessageInput): Promise<AppendBotMessageResult> {
  const existing = await eadaf.findOne('messageFind', { messageKey: input.messageKey });
  if (existing) {
    return { duplicate: true, conversationId: s(existing.conversationKey), message: mapMessageRow(existing), conversationCreated: false };
  }
  const before = await eadaf.findOne('conversationFind', { threadKey: conversationThreadKey(input.chatId) });
  const conversation = await ensureChatConversation({
    chatId: input.chatId,
    groupId: input.groupId,
    groupName: input.groupName,
  });
  const inserted = await eadaf.insert('messageInsert', {
    messageKey: input.messageKey,
    conversationKey: s(conversation.threadKey),
    chatId: input.chatId,
    senderOpenId: input.senderOpenId,
    senderName: input.senderName,
    senderType: 'bot',
    content: input.content,
    messageType: 'text',
    isAtBot: false,
    sentAt: input.sentAt,
    rawJson: {
      ...(input.rawJson || {}),
      ...(input.replyToMessageId ? { replyToMessageId: input.replyToMessageId } : {}),
      ...(input.model ? { model: input.model } : {}),
    },
  });
  const fresh = (await eadaf.findById('conversationFindById', s(conversation.id))) || conversation;
  const participants = mergeParticipant(normalizeParticipants(fresh.participantsJson), {
    openId: input.senderOpenId,
    name: input.senderName,
    role: 'bot',
  });
  const lastMs = Math.max(messageTimeMs(fresh), new Date(input.sentAt).getTime() || 0);
  await eadaf.update('conversationUpdate', s(fresh.id), {
    messageCount: Math.max(0, toInt(fresh.messageCount, 0)) + 1,
    lastMessageAt: new Date(lastMs).toISOString(),
    participantsJson: packJsonList(participants),
    summary: previewText(input.content, 300),
    status: 'active',
  });
  return {
    duplicate: false,
    conversationId: s(fresh.id),
    message: mapMessageRow(inserted),
    conversationCreated: !before,
  };
}

export interface ConversationListQuery {
  page: number;
  pageSize: number;
  groupId?: string;
  q?: string;
}

export type ConversationListData = Omit<ConversationListResponse, 'connection' | 'now'>;

export async function listConversations(query: ConversationListQuery): Promise<ConversationListData> {
  const [convRows, groupRows, messageRows] = await Promise.all([
    eadaf.findAll('conversationFind'),
    eadaf.findAll('groupFind'),
    eadaf.findAll('messageFind'),
  ]);
  const groupsByChat = new Map(groupRows.map((row) => [s(row.chatId), row]));
  const groupsById = new Map(groupRows.map((row) => [s(row.id), row]));
  const messagesByConv = new Map<string, EadafRow[]>();
  for (const row of messageRows) {
    const key = s(row.conversationKey);
    const list = messagesByConv.get(key) || [];
    list.push(row);
    messagesByConv.set(key, list);
  }
  const groupNameOf = (row: EadafRow): string => {
    const group = groupsById.get(s(row.groupId)) || groupsByChat.get(s(row.chatId));
    return trimmed(group?.projectName) || trimmed(group?.name) || trimmed(row.title) || s(row.chatId);
  };
  const all: ConversationItem[] = convRows.map((row) => {
    const msgs = (messagesByConv.get(s(row.threadKey)) || [...messagesByConv.values()].flat().filter((m) => s(m.conversationKey) === s(row.threadKey))).sort(
      (a, b) => messageTimeMs(a) - messageTimeMs(b),
    );
    const lastRow = msgs.length ? msgs[msgs.length - 1] : null;
    const mapped = mapConversationRow(row, {
      groupName: groupNameOf(row),
      lastMessage: lastRow ? messagePreviewFromRow(lastRow) : null,
    });
    return {
      ...mapped,
      messageCount: Math.max(mapped.messageCount, msgs.length),
    };
  });
  let filtered = all;
  if (query.groupId) filtered = filtered.filter((item) => item.groupId === query.groupId);
  const needle = (query.q || '').trim().toLowerCase();
  if (needle) {
    filtered = filtered.filter((item) => {
      const haystack = [
        item.title,
        item.groupName,
        item.summary,
        item.lastMessage?.content || '',
        ...item.participants.map((p) => p.name),
      ]
        .join('\n')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }
  filtered.sort((a, b) => {
    const diff = new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime();
    return diff || a.title.localeCompare(b.title, 'zh-CN');
  });
  const convIds = new Set(filtered.map((item) => item.threadKey));
  let incoming = 0;
  let outgoing = 0;
  let totalMessages = 0;
  for (const row of messageRows) {
    if (!convIds.has(s(row.conversationKey))) continue;
    totalMessages += 1;
    if (s(row.senderType) === 'bot') outgoing += 1;
    else incoming += 1;
  }
  const paged = paginate(filtered, query.page, query.pageSize);
  return {
    items: paged.items,
    pagination: paged.pagination,
    summary: { conversations: filtered.length, messages: totalMessages, incoming, outgoing },
    groups: groupRows
      .map((row) => ({ id: s(row.id), projectName: trimmed(row.projectName) || trimmed(row.name) || s(row.chatId) }))
      .sort((a, b) => a.projectName.localeCompare(b.projectName, 'zh-CN')),
  };
}

export interface ConversationMessagesQuery {
  page: number;
  pageSize: number;
  direction?: 'all' | 'incoming' | 'outgoing' | 'at';
  q?: string;
}

export async function getConversationMessages(id: string, query: ConversationMessagesQuery): Promise<ConversationMessagesResponse> {
  const row = await eadaf.findById('conversationFindById', id);
  if (!row) throw new HttpError(404, 'CONVERSATION_NOT_FOUND', '对话记录不存在');
  const [groupRows, messageRows] = await Promise.all([
    eadaf.findAll('groupFind'),
    eadaf.findAll('messageFind', { conversationKey: s(row.threadKey) }),
  ]);
  const group = groupRows.find((g) => s(g.id) === s(row.groupId)) || groupRows.find((g) => s(g.chatId) === s(row.chatId));
  const groupName = trimmed(group?.projectName) || trimmed(group?.name) || trimmed(row.title) || s(row.chatId);
  const all = messageRows.map(mapMessageRow).sort((a, b) => {
    const diff = new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime();
    return diff || a.id.localeCompare(b.id);
  });
  let filtered = all;
  if (query.direction === 'incoming') filtered = filtered.filter((item) => item.direction === 'incoming');
  else if (query.direction === 'outgoing') filtered = filtered.filter((item) => item.direction === 'outgoing');
  else if (query.direction === 'at') filtered = filtered.filter((item) => item.direction === 'incoming' && item.isAtBot);
  const needle = (query.q || '').trim().toLowerCase();
  if (needle) {
    filtered = filtered.filter((item) => `${item.content}\n${item.senderName}`.toLowerCase().includes(needle));
  }
  const paged = paginate(filtered, query.page, query.pageSize);
  const lastRow = [...all].sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime())[0] || null;
  const conversation = mapConversationRow(row, {
    groupName,
    lastMessage: lastRow
      ? {
          content: previewText(lastRow.content),
          senderName: lastRow.senderName,
          senderType: lastRow.senderType,
          isAtBot: lastRow.isAtBot,
          sentAt: lastRow.sentAt,
        }
      : null,
  });
  conversation.messageCount = Math.max(conversation.messageCount, all.length);
  return { conversation, items: paged.items, pagination: paged.pagination };
}

/** 供机器人构造函数上下文：会话最近 N 条消息（时间升序）。 */
export async function recentConversationMessages(conversationKey: string, limit = 12): Promise<ConversationMessageItem[]> {
  const rows = await eadaf.findAll('messageFind', { conversationKey });
  return rows
    .map(mapMessageRow)
    .sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime())
    .slice(-Math.max(1, limit));
}

export interface CreateChatTaskInput {
  groupId: string;
  chatId: string;
  groupName: string;
  projectName: string;
  title: string;
  description?: string;
  ownerOpenId?: string;
  ownerName?: string;
  priority?: string;
  startAt?: string | null;
  dueAt?: string | null;
  sourceRef?: string;
  sourceExcerpt?: string;
  sourceType?: 'chat' | 'meeting';
  createdByOpenId?: string;
  createdByName?: string;
}

/** 群内 @ 来报 创建任务：服务端约束字段默认值 + 任务编号生成 + EADAF 写入 + 审计。 */
export async function createChatTask(input: CreateChatTaskInput): Promise<{ task: TaskItem; row: EadafRow }> {
  const now = nowIso();
  const title = String(input.title || '').trim().slice(0, 500);
  if (!title) throw badRequest('任务标题不能为空');
  const priority = ['urgent', 'high', 'medium', 'low'].includes(String(input.priority || ''))
    ? String(input.priority)
    : 'medium';
  const prefix = `T-${formatLocalDateTime(now, TIMEZONE, 'YYYYMMDD')}-`;
  let maxSeq = 0;
  try {
    const existing = await eadaf.findAll('taskFind');
    for (const row of existing) {
      const no = s(row.taskNo);
      if (!no.startsWith(prefix)) continue;
      const seq = Number(no.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  } catch {
    /* 读冲突时退化为随机后缀 */
  }
  let taskNo = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  // 极小概率编号冲突（并发创建）时再顺延。
  for (let i = 0; i < 5; i += 1) {
    const clash = await eadaf.findOne('taskFind', { taskNo });
    if (!clash) break;
    maxSeq += 1;
    taskNo = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }
  const dueAt = input.dueAt && Number.isFinite(new Date(input.dueAt).getTime()) ? new Date(input.dueAt).toISOString() : undefined;
  const startAt = input.startAt && Number.isFinite(new Date(input.startAt).getTime()) ? new Date(input.startAt).toISOString() : undefined;
  const fields: Record<string, unknown> = {
    taskNo,
    groupId: input.groupId,
    chatId: input.chatId,
    title,
    description: String(input.description || '').slice(0, 4000),
    ownerOpenId: String(input.ownerOpenId || ''),
    ownerName: String(input.ownerName || ''),
    status: 'todo',
    priority,
    progress: 0,
    sourceType: input.sourceType === 'meeting' ? 'meeting' : 'chat',
    sourceRef: String(input.sourceRef || '').slice(0, 255),
    sourceExcerpt: String(input.sourceExcerpt || title).slice(0, 500),
    createdByType: 'ai',
    createdByOpenId: String(input.createdByOpenId || ''),
    createdByName: String(input.createdByName || '来报'),
    reminderStage: 'none',
    archiveStatus: 'none',
    tagsJson: packJsonList([]),
    lastModifiedAt: now,
    updatedBy: 'ai_pm',
  };
  if (dueAt) fields.dueAt = dueAt;
  if (startAt) fields.startAt = startAt;
  const row = await eadaf.insert('taskInsert', fields);
  await eadaf.update('groupUpdate', input.groupId, { lastActivityAt: now }).catch(() => undefined);
  const configRow = await ensureConfigRow();
  const rules = rulesFromConfigRow(configRow);
  const lookup = new Map<string, GroupLookup>([
    [input.groupId, { name: input.groupName, projectName: input.projectName, chatId: input.chatId }],
  ]);
  const task = mapTask(row, lookup, rules, new Date());
  await recordAudit({
    actorName: input.createdByName || '来报',
    actorType: 'bot',
    action: 'task.create',
    targetType: 'task',
    targetId: s(row.id),
    targetLabel: `${taskNo} ${title}`.slice(0, 120),
    summary: `群内 @ 来报 创建任务 ${taskNo}`,
    detail: { taskNo, ownerName: input.ownerName || '', dueAt: dueAt || null, priority, sourceRef: input.sourceRef || '' },
    ip: 'feishu-event',
  }).catch(() => undefined);
  return { task, row };
}

export interface UpdateChatTaskScheduleInput {
  taskId: string;
  /** 传 undefined 表示不改；传 ISO 字符串表示回填该时间。 */
  startAt?: string | null;
  dueAt?: string | null;
  actorName?: string;
  actorOpenId?: string;
}

export interface UpdateChatTaskScheduleResult {
  task: TaskItem;
  changed: boolean;
  previousStartAt: string | null;
  previousDueAt: string | null;
}

/** 负责人在私信中确认时间后，回填已创建任务的开始/截止时间（供批量/会议任务使用）。 */
export async function updateChatTaskSchedule(input: UpdateChatTaskScheduleInput): Promise<UpdateChatTaskScheduleResult | null> {
  const row = await eadaf.findById('taskFindById', input.taskId);
  if (!row) return null;
  const now = nowIso();
  const normalize = (value: string | null | undefined): string | null => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  };
  const startAt = input.startAt === undefined ? undefined : normalize(input.startAt);
  const dueAt = input.dueAt === undefined ? undefined : normalize(input.dueAt);
  const patch: Record<string, unknown> = {};
  if (startAt) patch.startAt = startAt;
  if (dueAt) {
    patch.dueAt = dueAt;
    // 新截止时间生效后重新启用到期提醒。
    patch.reminderStage = 'none';
  }
  const changed = Object.keys(patch).length > 0;
  if (changed) {
    patch.lastModifiedAt = now;
    patch.updatedBy = 'ai_pm';
    await eadaf.update('taskUpdate', input.taskId, patch);
    await eadaf.update('groupUpdate', s(row.groupId), { lastActivityAt: now }).catch(() => undefined);
  }
  const detail = await getTaskDetail(input.taskId);
  return {
    task: detail.task,
    changed,
    previousStartAt: s(row.startAt) || null,
    previousDueAt: s(row.dueAt) || null,
  };
}

export interface CompleteChatTaskInput {
  groupId: string;
  chatId: string;
  taskNo?: string;
  taskQuery?: string;
  actorName?: string;
  actorOpenId?: string;
}

export interface CompleteChatTaskResult {
  ok: boolean;
  task?: TaskItem;
  alreadyDone?: boolean;
  message?: string;
  candidates?: Array<{ taskNo: string; title: string; status: string }>;
}

/** 群内 @ 来报 标记任务完成：status=done、completedAt=now、progress=100、archiveStatus=retained（30 天后归档）。 */
export async function completeChatTask(input: CompleteChatTaskInput): Promise<CompleteChatTaskResult> {
  const rows = await eadaf.findAll('taskFind', { groupId: input.groupId });
  const activeRows = rows.filter((row) => s(row.status) !== 'cancelled');
  const taskNo = String(input.taskNo || '').trim().toUpperCase();
  const normalize = (value: unknown): string => s(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const query = normalize(input.taskQuery);
  let target: EadafRow | undefined;
  if (taskNo) {
    target = rows.find((row) => s(row.taskNo).toUpperCase() === taskNo);
  } else if (query) {
    const matches = activeRows.filter((row) => {
      const title = normalize(row.title);
      return title.includes(query) || query.includes(title);
    });
    if (matches.length === 1) target = matches[0];
    if (matches.length > 1) {
      return {
        ok: false,
        message: '找到多个匹配的任务，请用任务编号告诉我完成哪一个：',
        candidates: matches.slice(0, 6).map((row) => ({ taskNo: s(row.taskNo), title: s(row.title), status: s(row.status) })),
      };
    }
  } else {
    const pending = activeRows.filter((row) => ['todo', 'in_progress', 'blocked'].includes(s(row.status)));
    if (pending.length === 1) target = pending[0];
  }
  if (!target) {
    return {
      ok: false,
      message: '没有找到要完成的任务。请用任务编号（如 T-20261221-0001）或在标题中带上关键词，例如“完成任务 T-20261221-0001”。',
    };
  }
  const currentStatus = s(target.status);
  const detailBefore = await getGroupDetail(input.groupId).catch(() => null);
  const mappedBefore = detailBefore?.tasks.find((task) => task.id === s(target!.id));
  if (currentStatus === 'done') {
    return {
      ok: true,
      alreadyDone: true,
      task: mappedBefore,
      message: `任务 ${s(target.taskNo)} 已经是已完成状态，无需重复标记。`,
    };
  }
  if (currentStatus === 'cancelled') {
    return { ok: false, message: `任务 ${s(target.taskNo)} 已取消，不能标记完成。` };
  }
  const now = nowIso();
  await eadaf.update('taskUpdate', s(target.id), {
    status: 'done',
    completedAt: now,
    progress: 100,
    archiveStatus: 'retained',
    lastModifiedAt: now,
    updatedBy: 'ai_pm',
  });
  await eadaf.update('groupUpdate', input.groupId, { lastActivityAt: now }).catch(() => undefined);
  const detail = await getGroupDetail(input.groupId).catch(() => null);
  const task = detail?.tasks.find((item) => item.id === s(target!.id)) || mappedBefore;
  await recordAudit({
    actorName: input.actorName || '来报',
    actorType: 'bot',
    action: 'task.complete',
    targetType: 'task',
    targetId: s(target.id),
    targetLabel: `${s(target.taskNo)} ${s(target.title)}`.slice(0, 120),
    summary: `群内 @ 来报 标记任务完成 ${s(target.taskNo)}`,
    detail: { taskNo: s(target.taskNo), completedAt: now, previousStatus: currentStatus },
    ip: 'feishu-event',
  }).catch(() => undefined);
  return { ok: true, task };
}

export function getAppMeta(now = new Date()): {
  appName: string;
  appCode: string;
  version: string;
  environment: string;
  eadafBaseUrl: string;
  timezone: string;
  archiveDir: string;
  serverTime: string;
} {
  return {
    appName: APP_NAME,
    appCode: 'FSPM',
    version: APP_VERSION,
    environment: ENV.nodeEnv,
    eadafBaseUrl: ENV.eadaf.baseUrl,
    timezone: TIMEZONE,
    archiveDir: path.relative(ROOT_DIR, ENV.archiveDir).split(path.sep).join('/') || 'data/archives',
    serverTime: now.toISOString(),
  };
}

// 供测试/后续阶段使用
export const __test__ = { filterArchives, sortTasks, archiveSummary, parseStatusFilter, paginate, safeArchivePath, relativeArchivePath };
