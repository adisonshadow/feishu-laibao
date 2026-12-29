import { z } from 'zod';
import { CHAT_ID_PATTERN, OPEN_ID_PATTERN, TASK_DELETE_USER_LIMIT } from '../shared/constants';
import { isValidTimeZone } from './time';

const trimmed = (min: number, max: number) => z.string().trim().min(min, `至少 ${min} 个字符`).max(max, `最多 ${max} 个字符`);

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const httpUrl = (label: string) =>
  z
    .string()
    .trim()
    .max(255)
    .refine((v) => v === '' || isHttpUrl(v), `${label} 必须是 http(s):// 开头的有效地址`);

const optionalOpenId = z
  .string()
  .trim()
  .max(128)
  .refine((v) => v === '' || OPEN_ID_PATTERN.test(v), 'Open ID 应以 ou_ 开头');

const openIdList = z
  .array(
    z
      .string()
      .trim()
      .max(128)
      .refine((v) => OPEN_ID_PATTERN.test(v), '群管理员 Open ID 应以 ou_ 开头'),
  )
  .max(30)
  .optional();

export const loginSchema = z.object({
  username: trimmed(1, 64),
  password: z.string().min(1, '请输入密码').max(200),
});

const secretText = z.string().max(512).optional();

export const configUpdateSchema = z.object({
  botName: trimmed(1, 60).optional(),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((v) => isValidTimeZone(v), '时区不是有效的 IANA 时区')
    .optional(),
  promptGuidance: z.string().max(4000).optional(),
  botPersona: z.string().max(1000).optional(),
  modelProvider: trimmed(1, 40).optional(),
  modelName: trimmed(1, 80).optional(),
  modelBaseUrl: httpUrl('模型 API Base URL').optional(),
  modelApiKey: secretText,
  modelTemperature: z.number().min(0, '温度范围 0–2').max(2, '温度范围 0–2').optional(),
  modelMaxTokens: z.number().int().min(128, '最大输出 Token 至少 128').max(32768, '最大输出 Token 最多 32768').optional(),
  feishuAppId: z.string().trim().max(100).optional(),
  feishuAppSecret: secretText,
  feishuVerificationToken: secretText,
  feishuEncryptKey: secretText,
  feishuDomain: httpUrl('飞书开放平台地址').optional(),
  weeklyBriefEnabled: z.boolean().optional(),
  reminderEnabled: z.boolean().optional(),
  reminderLeadHours: z.number().int().min(1, '提前提醒至少 1 小时').max(168, '提前提醒最多 168 小时').optional(),
  archiveEnabled: z.boolean().optional(),
  archiveRetentionDays: z.number().int().min(1, '保留期至少 1 天').max(365, '保留期最多 365 天').optional(),
  taskDeleteAuthorizedUsers: z
    .array(
      z.object({
        openId: z.string().trim().regex(OPEN_ID_PATTERN, '飞书用户 open_id 应以 ou_ 开头').max(128),
        name: z.string().trim().max(100, '显示名最多 100 个字符'),
      }),
    )
    .max(TASK_DELETE_USER_LIMIT, `最多设置 ${TASK_DELETE_USER_LIMIT} 个授权用户`)
    .optional(),
});

export const testModelSchema = z.object({
  model: z.string().trim().max(80).optional(),
  baseUrl: z.string().trim().max(255).optional(),
  apiKey: z.string().max(512).optional(),
});

export const testFeishuSchema = z.object({
  appId: z.string().trim().max(100).optional(),
  appSecret: z.string().max(512).optional(),
});

const groupStatusEnum = z.enum(['active', 'paused', 'archived']);

export const groupCreateSchema = z.object({
  chatId: z
    .string()
    .trim()
    .regex(CHAT_ID_PATTERN, '会话 ID 格式应类似 oc_2d8675756450c9ca16ac1aeacd92c5e2'),
  name: z.string().trim().max(200).optional(),
  projectName: z.string().trim().max(200).optional(),
  description: z.string().max(2000).optional(),
  adminOpenIds: openIdList,
  ownerOpenId: optionalOpenId.optional(),
  ownerName: z.string().trim().max(100).optional(),
  bitableUrl: z.string().trim().max(1000).optional(),
  bitableAppToken: z.string().trim().max(200).optional(),
  bitableTaskTableId: z.string().trim().max(128).optional(),
  bitableBriefTableId: z.string().trim().max(128).optional(),
  status: groupStatusEnum.optional(),
});

export const groupUpdateSchema = z.object({
  name: z.string().trim().max(200).optional(),
  projectName: z.string().trim().max(200).optional(),
  description: z.string().max(2000).optional(),
  adminOpenIds: openIdList,
  ownerOpenId: optionalOpenId.optional(),
  ownerName: z.string().trim().max(100).optional(),
  bitableUrl: z.string().trim().max(1000).optional(),
  bitableAppToken: z.string().trim().max(200).optional(),
  bitableTaskTableId: z.string().trim().max(128).optional(),
  bitableBriefTableId: z.string().trim().max(128).optional(),
  status: groupStatusEnum.optional(),
});

export const pingGroupSchema = z.object({
  text: z.string().trim().max(1000).optional(),
});

export const taskStatusQuery = z.enum(['todo', 'in_progress', 'blocked', 'done', 'cancelled', 'active', 'all']).optional();

export const taskListQuerySchema = z.object({
  status: z.string().trim().max(100).optional(),
  groupId: z.string().trim().max(64).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(10),
  sort: z.enum(['updated_desc', 'created_desc', 'due_asc', 'priority_desc']).catch('updated_desc'),
});

const calendarDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, '日期不存在，请检查年月日');

export const archiveListQuerySchema = z.object({
  status: z.enum(['all', 'retained', 'archived', 'failed']).catch('all'),
  groupId: z.string().trim().max(64).optional(),
  search: z.string().trim().max(120).optional(),
  // 日期不再静默忽略非法值：格式错误或不存在日期直接 400，避免用户误以为筛选生效。
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(10),
  sort: z.enum(['completed_desc', 'completed_asc', 'title_asc']).catch('completed_desc'),
});

export const runsQuerySchema = z.object({
  jobType: z.string().trim().max(40).optional(),
  status: z.string().trim().max(24).optional(),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(20),
});

export const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(30),
});

export const conversationListQuerySchema = z.object({
  groupId: z.string().trim().max(64).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(30),
});

export const conversationMessagesQuerySchema = z.object({
  direction: z.enum(['all', 'incoming', 'outgoing', 'at']).catch('all'),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(200).catch(100),
});

export const batchQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).catch(20),
});

export const automationRunSchema = z.object({
  jobType: z.enum(['reminders', 'weekly_brief', 'archive', 'bitable_sync']),
});

export type GroupCreateInput = z.infer<typeof groupCreateSchema>;
export type GroupUpdateInput = z.infer<typeof groupUpdateSchema>;
export type ConfigUpdateInput = z.infer<typeof configUpdateSchema>;
