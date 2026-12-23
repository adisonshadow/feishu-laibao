import crypto from 'node:crypto';

export const DEFAULT_FEISHU_DOMAIN = 'https://open.feishu.cn';

export class FeishuApiError extends Error {
  readonly status: number;
  readonly feishuCode: number | null;

  constructor(message: string, status = 502, feishuCode: number | null = null) {
    super(message);
    this.name = 'FeishuApiError';
    this.status = status;
    this.feishuCode = feishuCode;
  }
}

export function normalizeFeishuDomain(domain?: string): string {
  const value = (domain || DEFAULT_FEISHU_DOMAIN).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(value)) throw new Error('飞书开放平台地址必须以 http(s):// 开头');
  return value;
}

/** 从飞书 99991672 / 230027 的原始消息里提取缺失的 scope 列表（便于给出可执行提示）。 */
export function extractFeishuMissingScopes(msg: string): string[] {
  const text = String(msg || '');
  const match = text.match(/\[([a-z][a-z0-9_.:-]*(?:\s*,\s*[a-z][a-z0-9_.:-]*)*)\]/i);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.includes(':'));
}

export function explainFeishuError(code: number | null, msg: string): string {
  const text = String(msg || '').trim();
  if (code === 11205) return '飞书应用尚未开启机器人能力，请到飞书开发者后台「应用能力 → 机器人」启用并创建版本发布';
  if (code === 10003 || code === 20048) return '飞书 App ID 无效或应用不存在，请核对应用凭证';
  if (code === 10014 || code === 20002 || code === 20130) return '飞书 App Secret 无效或应用认证失败，请核对应用凭证';
  if (code === 20069) return '飞书应用未启用或版本未发布，请先在飞书开发者后台发布应用版本';
  if (code === 99991663 || code === 99991661) return '飞书访问凭证无效或已过期，请稍后重试；若持续失败请核对应用发布状态';
  if (code === 230002) return '机器人不在目标群中，请先把机器人拉进群';
  if (code === 230013 || code === 230001) return '找不到目标群或机器人无权访问该群，请核对 chat_id 与群内机器人';
  if (code === 230027 || code === 99991672 || code === 99991679) {
    const missing = extractFeishuMissingScopes(text);
    const label = code === 230027 ? '发送消息所需权限' : '应用身份权限';
    if (missing.length) {
      return `飞书应用缺少${label}：${missing.join('、')}。请到飞书开发者后台「权限管理」申请开通，并创建版本发布后重试`;
    }
    return `飞书应用缺少${label}，请到飞书开发者后台「权限管理」申请并发布版本`;
  }
  if (code === 99991400) return '飞书接口触发频率限制，请稍后重试';
  return text ? `飞书接口返回错误：${text}` : '飞书接口调用失败';
}

interface FeishuRequestOptions {
  domain: string;
  method: 'GET' | 'POST';
  path: string;
  token?: string;
  body?: unknown;
  timeoutMs?: number;
}

export async function feishuRequest<T = any>(options: FeishuRequestOptions): Promise<T> {
  const { domain, method, path, token, body, timeoutMs = 20_000 } = options;
  let response: Response;
  try {
    response = await fetch(`${domain}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new FeishuApiError(`无法连接飞书开放平台：${(error as Error).message}`, 503);
  }
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* ignore */
  }
  // 飞书通常 HTTP 200 + code!=0；少数情况（token 接口）HTTP 400 + code。两者都要判断。
  if (!response.ok || (payload && typeof payload.code === 'number' && payload.code !== 0)) {
    const feishuCode = typeof payload?.code === 'number' ? payload.code : null;
    const msg = payload?.msg || payload?.message || payload?.error_description || payload?.error || `HTTP ${response.status}`;
    throw new FeishuApiError(explainFeishuError(feishuCode, msg), response.ok ? 422 : response.status, feishuCode);
  }
  return payload as T;
}

function accountsDomainFor(domain: string): string {
  if (domain.includes('larksuite.com')) return 'https://accounts.larksuite.com';
  return 'https://accounts.feishu.cn';
}

export interface FeishuTenantToken {
  token: string;
  expire: number;
  /** 当前 token 实际生效的应用身份权限（新 OAuth 接口返回 scope；旧接口可能为空）。 */
  scope?: string[];
}

/** 当前阶段二首版（群内 @ 回复 + 对话记录）必需的应用身份权限。 */
export const FEISHU_REQUIRED_SCOPES = [
  'im:message:send_as_bot',
  'im:message.group_at_msg:readonly',
] as const;

/** 强烈建议一并开通：im:chat:readonly 用于显示发送者姓名；bitable:app 供后续多维表格功能。 */
export const FEISHU_RECOMMENDED_SCOPES = ['im:chat:readonly', 'bitable:app'] as const;

/** 会议纪要读取 / 文档生成 / 私信确认时间所需的扩展权限。 */
export const FEISHU_MEETING_SCOPES = [
  'minutes:minutes.basic:read',
  'minutes:minutes.transcript:export',
  'minutes:minutes.artifacts:read',
  'docx:document:readonly',
  'docx:document',
  'docx:document.block:convert',
  'wiki:wiki:readonly',
  'docs:permission.member:create',
  'im:message.p2p_msg:readonly',
] as const;

export function missingMeetingScopes(scopes?: string[]): string[] {
  if (!scopes) return [...FEISHU_MEETING_SCOPES];
  return FEISHU_MEETING_SCOPES.filter((scope) => !scopes.includes(scope));
}

export function parseFeishuScope(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) return raw.map((item) => String(item).trim()).filter(Boolean);
  if (typeof raw === 'string') return raw.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
  return undefined;
}

export function missingFeishuScopes(scopes?: string[]): string[] {
  if (!scopes) return [];
  return FEISHU_REQUIRED_SCOPES.filter((scope) => !scopes.includes(scope));
}

export function missingRecommendedFeishuScopes(scopes?: string[]): string[] {
  if (!scopes) return [];
  return FEISHU_RECOMMENDED_SCOPES.filter((scope) => !scopes.includes(scope));
}

export async function getTenantAccessToken(params: {
  domain?: string;
  appId: string;
  appSecret: string;
}): Promise<FeishuTenantToken> {
  const domain = normalizeFeishuDomain(params.domain);
  if (!params.appId || !params.appSecret) {
    throw new FeishuApiError('飞书 App ID / App Secret 未配置', 400, null);
  }

  // 2026-10 起官方推荐 OAuth 2.0 client_credentials（新接口，JWT 形式）。
  // 仍保留旧版 internal 接口作为兼容回退（官方标注“历史版本，仍可用”）。
  let primaryError: FeishuApiError | null = null;
  try {
    const payload = await feishuRequest<any>({
      domain: accountsDomainFor(domain),
      method: 'POST',
      path: '/oauth/v3/token',
      body: { grant_type: 'client_credentials', client_id: params.appId, client_secret: params.appSecret },
    });
    const accessToken = payload?.access_token || payload?.tenant_access_token;
    if (accessToken) {
      const scope = parseFeishuScope(payload?.scope);
      return {
        token: String(accessToken),
        expire: Number(payload?.expires_in ?? payload?.expire) || 7200,
        ...(scope ? { scope } : {}),
      };
    }
    primaryError = new FeishuApiError('飞书 OAuth 接口未返回 access_token', 502);
  } catch (error) {
    primaryError = error instanceof FeishuApiError ? error : new FeishuApiError('飞书 OAuth 接口调用失败', 502);
  }

  try {
    const payload = await feishuRequest<any>({
      domain,
      method: 'POST',
      path: '/open-apis/auth/v3/tenant_access_token/internal',
      body: { app_id: params.appId, app_secret: params.appSecret },
    });
    const token = payload?.tenant_access_token;
    if (!token) throw new FeishuApiError('飞书未返回 tenant_access_token', 502);
    return { token: String(token), expire: Number(payload.expire) || 7200 };
  } catch (legacyError) {
    // 两套接口都失败时，优先返回新接口的可读错误（例如密钥错误）；若新接口是网络层失败，则返回旧接口结果。
    if (primaryError && primaryError.status !== 503) throw primaryError;
    throw legacyError instanceof FeishuApiError ? legacyError : primaryError || new FeishuApiError('飞书访问凭证获取失败', 502);
  }
}

export interface FeishuBotInfo {
  name: string;
  openId: string;
}

export interface FeishuBotStatus {
  ok: boolean;
  bot: FeishuBotInfo | null;
  code: number | null;
  message: string;
}

/**
 * 读取机器人信息并保留失败原因。
 * 常见失败：11205「app do not have bot」= 应用还没有开启机器人能力；
 * 这在只测「凭据有效」时会被忽略，导致用户以为机器人已就绪，因此单独返回。
 */
export async function getBotInfoStatus(params: { domain?: string; token: string }): Promise<FeishuBotStatus> {
  const domain = normalizeFeishuDomain(params.domain);
  try {
    const payload = await feishuRequest<any>({
      domain,
      method: 'GET',
      path: '/open-apis/bot/v3/info',
      token: params.token,
    });
    const bot = payload?.bot || payload?.data?.bot || payload?.data || null;
    if (!bot || (!bot.app_name && !bot.name && !bot.open_id)) {
      return { ok: false, bot: null, code: null, message: '飞书未返回机器人信息，请确认已开启机器人能力并发布版本' };
    }
    return {
      ok: true,
      bot: { name: String(bot.app_name || bot.name || ''), openId: String(bot.open_id || '') },
      code: 0,
      message: '',
    };
  } catch (error) {
    if (error instanceof FeishuApiError) {
      return { ok: false, bot: null, code: error.feishuCode, message: error.message };
    }
    return { ok: false, bot: null, code: null, message: error instanceof Error ? error.message : '读取机器人信息失败' };
  }
}

export async function getBotInfo(params: { domain?: string; token: string }): Promise<FeishuBotInfo | null> {
  const status = await getBotInfoStatus(params);
  return status.ok ? status.bot : null;
}

/** 读取群成员（open_id → 姓名），用于对话记录展示发送者；需要 im:chat:readonly 等权限。 */
export async function listChatMembers(params: {
  domain?: string;
  token: string;
  chatId: string;
  pageSize?: number;
}): Promise<Array<{ openId: string; name: string }>> {
  const domain = normalizeFeishuDomain(params.domain);
  const pageSize = Math.max(1, Math.min(100, params.pageSize || 100));
  const payload = await feishuRequest<any>({
    domain,
    method: 'GET',
    path: `/open-apis/im/v1/chats/${encodeURIComponent(params.chatId)}/members?member_id_type=open_id&page_size=${pageSize}`,
    token: params.token,
    timeoutMs: 12_000,
  });
  const items = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  return items
    .map((item: any) => ({ openId: String(item?.member_id || ''), name: String(item?.name || '') }))
    .filter((item: { openId: string }) => Boolean(item.openId));
}

export interface FeishuTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  botName?: string;
  botOpenId?: string;
  botReady?: boolean;
  scopes?: string[];
  missingScopes?: string[];
}

export async function testFeishuCredentials(params: {
  domain?: string;
  appId: string;
  appSecret: string;
}): Promise<FeishuTestResult> {
  const started = Date.now();
  try {
    const token = await getTenantAccessToken(params);
    const botStatus = await getBotInfoStatus({ domain: params.domain, token: token.token });
    const missingScopes = missingFeishuScopes(token.scope);
    const missingRecommended = missingRecommendedFeishuScopes(token.scope);
    const base = {
      latencyMs: Date.now() - started,
      botReady: botStatus.ok,
      ...(token.scope ? { scopes: token.scope } : {}),
      missingScopes,
    };
    if (!botStatus.ok) {
      return {
        ok: false,
        message: `飞书应用凭据有效，但机器人尚不可用：${botStatus.message}`,
        ...base,
      };
    }
    const bot = botStatus.bot;
    const botLabel = bot?.name ? `机器人「${bot.name}」` : '机器人';
    if (missingScopes.length) {
      return {
        ok: false,
        message: `飞书凭据有效、${botLabel}已创建，但缺少必需的应用身份权限：${missingScopes.join('、')}。请到飞书开发者后台「权限管理」申请开通，并创建版本发布后重新测试`,
        ...base,
        ...(bot?.name ? { botName: bot.name } : {}),
        ...(bot?.openId ? { botOpenId: bot.openId } : {}),
      };
    }
    return {
      ok: true,
      message: token.scope
        ? `飞书凭据有效，${botLabel}已就绪，所需应用身份权限已开通${
            missingRecommended.length
              ? `；建议后续开通：${missingRecommended.join('、')}${missingRecommended.includes('im:chat:readonly') ? '（显示群成员姓名）' : ''}`
              : ''
          }`
        : `飞书凭据有效，${botLabel}已就绪（旧版 token 接口未返回权限列表，建议确认权限已发布）`,
      ...base,
      ...(bot?.name ? { botName: bot.name } : {}),
      ...(bot?.openId ? { botOpenId: bot.openId } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : '飞书凭据测试失败',
      latencyMs: Date.now() - started,
    };
  }
}

export interface SendMessageResult {
  messageId: string;
}

/** 发送群文本消息。文本内的 @ 写法：<at user_id="ou_xxx">姓名</at>（由调用方负责）。 */
export async function sendGroupText(params: {
  domain?: string;
  token: string;
  chatId: string;
  text: string;
  uuid?: string;
}): Promise<SendMessageResult> {
  const domain = normalizeFeishuDomain(params.domain);
  const payload = await feishuRequest<any>({
    domain,
    method: 'POST',
    path: '/open-apis/im/v1/messages?receive_id_type=chat_id',
    token: params.token,
    body: {
      receive_id: params.chatId,
      msg_type: 'text',
      content: JSON.stringify({ text: params.text }),
      ...(params.uuid ? { uuid: params.uuid.slice(0, 50) } : {}),
    },
  });
  const messageId = payload?.data?.message_id || payload?.message_id || '';
  if (!messageId) throw new FeishuApiError('飞书发送成功但未返回 message_id', 502);
  return { messageId: String(messageId) };
}

/** 以机器人身份给单个用户发私信（P2P，receive_id_type=open_id）。需要 im:message:send_as_bot 及用户可用范围。 */
export async function sendUserText(params: {
  domain?: string;
  token: string;
  openId: string;
  text: string;
  uuid?: string;
}): Promise<SendMessageResult> {
  const domain = normalizeFeishuDomain(params.domain);
  const payload = await feishuRequest<any>({
    domain,
    method: 'POST',
    path: '/open-apis/im/v1/messages?receive_id_type=open_id',
    token: params.token,
    body: {
      receive_id: params.openId,
      msg_type: 'text',
      content: JSON.stringify({ text: params.text }),
      ...(params.uuid ? { uuid: params.uuid.slice(0, 50) } : {}),
    },
  });
  const messageId = payload?.data?.message_id || payload?.message_id || '';
  if (!messageId) throw new FeishuApiError('飞书私信发送成功但未返回 message_id', 502);
  return { messageId: String(messageId) };
}

/** 带 @ 的文本行。用于测试/后续提醒。 */
export function atUser(openId: string, name = ''): string {
  if (!openId) return '';
  return `<at user_id="${openId}">${name || openId}</at>`;
}

export function newFeishuUuid(): string {
  return crypto.randomUUID();
}
