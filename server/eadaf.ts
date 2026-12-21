import { readEnv } from './env';
import { logger } from './logger';

/**
 * EADAF 数据 API 客户端（应用 Token，仅服务端使用）。
 * 路由由已发布的单 operation 服务 code 推导：FSPM:project:TaskFind → /api/v1/data/FSPM/project/TaskFind
 */
export const SERVICE_CODES = {
  configFind: 'FSPM:config:AppConfigFind',
  configFindById: 'FSPM:config:AppConfigFindById',
  configInsert: 'FSPM:config:AppConfigInsertOne',
  configUpdate: 'FSPM:config:AppConfigUpdateOne',

  groupFind: 'FSPM:project:GroupFind',
  groupFindById: 'FSPM:project:GroupFindById',
  groupInsert: 'FSPM:project:GroupInsertOne',
  groupUpdate: 'FSPM:project:GroupUpdateOne',
  groupDelete: 'FSPM:project:GroupDeleteOne',

  taskFind: 'FSPM:project:TaskFind',
  taskFindById: 'FSPM:project:TaskFindById',
  taskInsert: 'FSPM:project:TaskInsertOne',
  taskUpdate: 'FSPM:project:TaskUpdateOne',
  taskDelete: 'FSPM:project:TaskDeleteOne',

  archiveBatchFind: 'FSPM:archive:ArchiveBatchFind',
  archiveBatchFindById: 'FSPM:archive:ArchiveBatchFindById',
  archiveBatchInsert: 'FSPM:archive:ArchiveBatchInsertOne',
  archiveBatchUpdate: 'FSPM:archive:ArchiveBatchUpdateOne',
  archiveBatchDelete: 'FSPM:archive:ArchiveBatchDeleteOne',

  weeklyBriefFind: 'FSPM:project:WeeklyBriefFind',
  weeklyBriefFindById: 'FSPM:project:WeeklyBriefFindById',
  weeklyBriefInsert: 'FSPM:project:WeeklyBriefInsertOne',
  weeklyBriefUpdate: 'FSPM:project:WeeklyBriefUpdateOne',
  weeklyBriefDelete: 'FSPM:project:WeeklyBriefDeleteOne',

  jobRunFind: 'FSPM:ops:JobRunFind',
  jobRunFindById: 'FSPM:ops:JobRunFindById',
  jobRunInsert: 'FSPM:ops:JobRunInsertOne',
  jobRunUpdate: 'FSPM:ops:JobRunUpdateOne',
  jobRunDelete: 'FSPM:ops:JobRunDeleteOne',

  auditLogFind: 'FSPM:ops:AuditLogFind',
  auditLogInsert: 'FSPM:ops:AuditLogInsertOne',
  auditLogDelete: 'FSPM:ops:AuditLogDeleteOne',

  conversationFind: 'FSPM:agent:ConversationFind',
  conversationFindById: 'FSPM:agent:ConversationFindById',
  conversationInsert: 'FSPM:agent:ConversationInsertOne',
  conversationUpdate: 'FSPM:agent:ConversationUpdateOne',

  messageFind: 'FSPM:agent:MessageFind',
  messageFindById: 'FSPM:agent:MessageFindById',
  messageInsert: 'FSPM:agent:MessageInsertOne',

  approvalFind: 'FSPM:agent:ApprovalRequestFind',
  approvalFindById: 'FSPM:agent:ApprovalRequestFindById',
  approvalInsert: 'FSPM:agent:ApprovalRequestInsertOne',
  approvalUpdate: 'FSPM:agent:ApprovalRequestUpdateOne',
} as const;

export type ServiceKey = keyof typeof SERVICE_CODES;
export type EadafRow = Record<string, any>;

export class EadafError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = 'EADAF_ERROR') {
    super(message);
    this.name = 'EadafError';
    this.status = status;
    this.code = code;
  }
}

function routeOf(serviceCode: string): string {
  return serviceCode.replace(/:/g, '/');
}

type QueryValue = string | number | boolean | undefined | null;

export class EadafClient {
  private readonly baseUrl: string;
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly configured: boolean;
  private token: string | null = null;
  private tokenExpiresAt = 0;

  constructor(options: { baseUrl: string; appId: string; appSecret: string }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.appId = options.appId;
    this.appSecret = options.appSecret;
    this.configured = Boolean(this.baseUrl && this.appId && this.appSecret);
  }

  get isConfigured(): boolean {
    return this.configured;
  }

  private async ensureToken(force = false): Promise<string> {
    if (!this.configured) {
      throw new EadafError('EADAF 应用尚未配置，请先运行 pnpm setup:eadaf', 503, 'EADAF_NOT_CONFIGURED');
    }
    const now = Date.now();
    if (!force && this.token && this.tokenExpiresAt - 60_000 > now) return this.token;

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/v1/applications/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ application_id: this.appId, app_secret: this.appSecret }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      throw new EadafError(`无法连接 EADAF：${(error as Error).message}`, 503, 'EADAF_UNREACHABLE');
    }
    const text = await response.text();
    let payload: any = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      /* ignore */
    }
    if (!response.ok || !payload?.data?.token) {
      const message = payload?.message || `HTTP ${response.status}`;
      logger.error('EADAF 换取应用 Token 失败', { status: response.status, message: String(message).slice(0, 200) });
      if (response.status === 401 || response.status === 404) {
        throw new EadafError('EADAF 应用凭据无效或应用不可用，请重新运行 pnpm setup:eadaf', 502, 'EADAF_AUTH_FAILED');
      }
      throw new EadafError(`EADAF 应用凭据换取失败：${String(message).slice(0, 160)}`, 502, 'EADAF_TOKEN_FAILED');
    }
    const token = String(payload.data.token);
    let expiresAt = now + 23 * 60 * 60 * 1000;
    try {
      const jwtPayload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      if (typeof jwtPayload?.exp === 'number') expiresAt = jwtPayload.exp * 1000;
    } catch {
      /* fallback TTL */
    }
    this.token = token;
    this.tokenExpiresAt = expiresAt;
    return token;
  }

  private invalidateToken(): void {
    this.token = null;
    this.tokenExpiresAt = 0;
  }

  private buildUrl(path: string, query?: Record<string, QueryValue>): string {
    const url = new URL(`${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue;
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  private async request<T = any>(
    method: string,
    path: string,
    options: { query?: Record<string, QueryValue>; body?: unknown; timeoutMs?: number; allowNotFound?: boolean } = {},
  ): Promise<T> {
    const { query, body, timeoutMs = 45_000, allowNotFound = false } = options;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await this.ensureToken(attempt > 0);
      try {
        const response = await fetch(this.buildUrl(path, query), {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await response.text();
        let payload: any = null;
        try {
          payload = text ? JSON.parse(text) : null;
        } catch {
          /* ignore */
        }
        if (response.status === 401 && attempt === 0) {
          this.invalidateToken();
          continue;
        }
        if (response.ok) return payload as T;
        const message = payload?.message || text.slice(0, 200) || `HTTP ${response.status}`;
        if (response.status === 404 && allowNotFound) return null as T;
        if (response.status === 401 || response.status === 403) {
          throw new EadafError(`EADAF 拒绝了本次数据访问（${response.status}）：${String(message).slice(0, 200)}`, 502, 'EADAF_FORBIDDEN');
        }
        if (response.status >= 500) {
          throw new EadafError(`EADAF 服务暂时不可用（${response.status}），请稍后重试`, 503, 'EADAF_UPSTREAM');
        }
        throw new EadafError(`EADAF 数据接口返回错误（${response.status}）：${String(message).slice(0, 200)}`, 502, 'EADAF_BAD_REQUEST');
      } catch (error) {
        if (error instanceof EadafError) throw error;
        lastError = error;
        if (attempt === 0) {
          this.invalidateToken();
          continue;
        }
      }
    }
    logger.error('EADAF 数据请求失败', { method, path, error: String((lastError as Error)?.message || lastError).slice(0, 200) });
    throw new EadafError('无法连接 EADAF 数据服务，请稍后重试', 503, 'EADAF_UNREACHABLE');
  }

  // ---------- 数据 API 封装 ----------
  async ping(): Promise<boolean> {
    const res = await this.request<any>('GET', `/api/v1/data/${routeOf(SERVICE_CODES.configFind)}`, {
      query: { limit: 1 },
      timeoutMs: 15_000,
    });
    return Array.isArray(res?.data?.items);
  }

  async findAll(key: ServiceKey, filter?: Record<string, string | number | boolean | null | undefined>): Promise<EadafRow[]> {
    const serviceCode = SERVICE_CODES[key];
    const route = `/api/v1/data/${routeOf(serviceCode)}`;
    const cleanFilter: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(filter || {})) {
      if (v !== undefined) cleanFilter[k] = v;
    }
    const items: EadafRow[] = [];
    let skip = 0;
    const limit = 100;
    let total: number | null = null;
    for (let page = 0; page < 200; page += 1) {
      const query: Record<string, QueryValue> = { limit, skip };
      if (Object.keys(cleanFilter).length) query.filter = JSON.stringify(cleanFilter);
      const res = await this.request<any>('GET', route, { query });
      const data = res?.data || {};
      const pageItems = Array.isArray(data.items) ? data.items : [];
      items.push(...pageItems);
      total = Number(data.pagination?.total ?? items.length);
      skip += pageItems.length;
      if (pageItems.length === 0 || skip >= total) break;
    }
    if (total !== null && items.length < total) {
      throw new EadafError(`读取 EADAF 数据不完整（${items.length}/${total}），请稍后重试`, 503, 'EADAF_PARTIAL');
    }
    return items;
  }

  async findOne(key: ServiceKey, filter: Record<string, string | number | boolean | null | undefined>): Promise<EadafRow | null> {
    const serviceCode = SERVICE_CODES[key];
    const route = `/api/v1/data/${routeOf(serviceCode)}`;
    const res = await this.request<any>('GET', route, { query: { limit: 2, filter: JSON.stringify(filter) } });
    const items = res?.data?.items;
    return Array.isArray(items) && items.length ? items[0] : null;
  }

  async findById(key: ServiceKey, id: string): Promise<EadafRow | null> {
    const serviceCode = SERVICE_CODES[key];
    const route = `/api/v1/data/${routeOf(serviceCode)}/${encodeURIComponent(id)}`;
    const res = await this.request<any>('GET', route);
    return res?.data?.item ?? null;
  }

  async insert(key: ServiceKey, fields: Record<string, unknown>): Promise<EadafRow> {
    const serviceCode = SERVICE_CODES[key];
    const route = `/api/v1/data/${routeOf(serviceCode)}`;
    const res = await this.request<any>('POST', route, { body: { body: fields } });
    const item = res?.data?.item;
    if (!item?.id) throw new EadafError('EADAF 新增记录未返回 id', 502, 'EADAF_BAD_RESPONSE');
    return item;
  }

  async update(key: ServiceKey, id: string, fields: Record<string, unknown>): Promise<EadafRow> {
    const serviceCode = SERVICE_CODES[key];
    const route = `/api/v1/data/${routeOf(serviceCode)}/${encodeURIComponent(id)}`;
    const res = await this.request<any>('PATCH', route, { body: { set: fields } });
    const item = res?.data?.item;
    if (!item?.id) throw new EadafError('EADAF 更新记录未返回记录', 502, 'EADAF_BAD_RESPONSE');
    return item;
  }

  async delete(key: ServiceKey, id: string): Promise<void> {
    const serviceCode = SERVICE_CODES[key];
    const route = `/api/v1/data/${routeOf(serviceCode)}/${encodeURIComponent(id)}`;
    await this.request<any>('DELETE', route);
  }
}

let singleton: EadafClient | null = null;

export function getEadafClient(): EadafClient {
  if (!singleton) {
    const env = readEnv();
    singleton = new EadafClient({
      baseUrl: env.eadaf.baseUrl,
      appId: env.eadaf.appId,
      appSecret: env.eadaf.appSecret,
    });
  }
  return singleton;
}
