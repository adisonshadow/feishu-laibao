// EADAF 管理端 / 应用端小型客户端。仅 Node 18+ 原生 fetch，无第三方依赖。
// 绝不打印 Authorization、app_secret、开发者密钥或 token。

export class EadafError extends Error {
  constructor(message, { status = 0, method = '', path = '', body = null } = {}) {
    super(message);
    this.name = 'EadafError';
    this.status = status;
    this.method = method;
    this.path = path;
    this.body = body;
  }
}

export function joinUrl(base, path) {
  return `${String(base).replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export class EadafClient {
  constructor({ baseUrl, token, label = 'EADAF' }) {
    if (!baseUrl) throw new Error('EADAF baseUrl 不能为空');
    if (!token) throw new Error('EADAF token 不能为空');
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.token = token;
    this.label = label;
  }

  async raw(method, path, { body, query, timeoutMs = 60_000, headers = {} } = {}) {
    const url = new URL(joinUrl(this.baseUrl, path));
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue;
        url.searchParams.set(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
    }
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new EadafError(`${this.label} ${method} ${path} 网络错误：${error?.message || error}`, {
        method,
        path,
      });
    }
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // 保留原始文本用于报错，但不直接打印可能含敏感信息的完整响应。
    }
    return { status: response.status, ok: response.ok, json, text };
  }

  async request(method, path, opts = {}) {
    const { acceptStatuses = [] } = opts;
    const res = await this.raw(method, path, opts);
    if (res.ok || acceptStatuses.includes(res.status)) {
      return res.json ?? {};
    }
    const message = res.json?.message || res.text?.slice(0, 300) || `HTTP ${res.status}`;
    const errorCode = res.json?.error_code ? ` [${res.json.error_code}]` : '';
    throw new EadafError(`${this.label} ${method} ${path} 失败（HTTP ${res.status}）${errorCode}：${message}`, {
      status: res.status,
      method,
      path,
      body: res.json,
    });
  }

  // ---------- 管理端：应用 ----------
  async features() {
    return (await this.request('GET', '/api/v1/system/features')).data;
  }

  async listApplications({ code, size = 100 } = {}) {
    const query = { page: 1, size };
    if (code) query.code = code;
    return (await this.request('GET', '/api/v1/applications', { query })).data;
  }

  async createApplication(payload) {
    return (await this.request('POST', '/api/v1/applications', { body: payload })).data;
  }

  async getApplication(id) {
    return (await this.request('GET', `/api/v1/applications/${id}`)).data;
  }

  async updateApplication(id, payload) {
    return (await this.request('PUT', `/api/v1/applications/${id}`, { body: payload })).data;
  }

  async generateApplicationSecret(id) {
    return (await this.request('POST', `/api/v1/applications/${id}/generate-secret`, { body: {} })).data;
  }

  // ---------- 管理端：bizdata ----------
  async listConnections() {
    return (await this.request('GET', '/api/v1/business-data/database-connections')).data;
  }

  async existsEntity(code) {
    return (await this.request('GET', '/api/v1/business-data/entities/exists', { query: { code } })).data;
  }

  async createEntity(payload) {
    return (await this.request('POST', '/api/v1/business-data/entities', { body: payload })).data;
  }

  async getEntity(id) {
    return (await this.request('GET', `/api/v1/business-data/entities/${id}`)).data;
  }

  async saveEntityFields(id, fields) {
    return (await this.request('PUT', `/api/v1/business-data/entities/${id}/fields`, { body: { fields } })).data;
  }

  async validateScope(scopeCode, validated = true) {
    return (
      await this.request('POST', '/api/v1/business-data/entities/validation', {
        body: { scopeCode, validated },
      })
    ).data;
  }

  async materializationStatus({ connectionId, entityCodes } = {}) {
    const query = {};
    if (connectionId) query.connectionId = connectionId;
    if (entityCodes?.length) query.entityCodes = entityCodes.join(',');
    return (await this.request('GET', '/api/v1/business-data/materialization/status', { query })).data;
  }

  async previewMaterialization({ entityIds, connectionId, targetSchema }) {
    return (
      await this.request('POST', '/api/v1/business-data/materialization/preview', {
        body: { entityIds, connectionId, ...(targetSchema ? { targetSchema } : {}) },
        timeoutMs: 120_000,
      })
    ).data;
  }

  async executeMaterialization({ entityIds, connectionId, targetSchema, createTargetIfMissing = false }) {
    return (
      await this.request('POST', '/api/v1/business-data/materialization/execute', {
        body: {
          entityIds,
          connectionId,
          ...(targetSchema ? { targetSchema } : {}),
          ...(createTargetIfMissing ? { createTargetIfMissing: true } : {}),
        },
        timeoutMs: 180_000,
      })
    ).data;
  }

  // ---------- 管理端：API 服务 ----------
  async getServiceByCode(code) {
    const res = await this.raw('GET', `/api/v1/admin/api-services/by-code/${encodeURIComponent(code)}`);
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new EadafError(
        `查询 API 服务 ${code} 失败（HTTP ${res.status}）：${res.json?.message || res.text?.slice(0, 200)}`,
        { status: res.status, method: 'GET', path: `/api/v1/admin/api-services/by-code/${code}`, body: res.json },
      );
    }
    return res.json.data;
  }

  async createService(payload) {
    return (await this.request('POST', '/api/v1/admin/api-services', { body: payload })).data;
  }

  async publishService(id) {
    return (await this.request('POST', `/api/v1/admin/api-services/${id}/publish`, { body: {} })).data;
  }

  // ---------- 应用端：业务数据 API ----------
  async findData(routePath, { filter, limit = 100, skip = 0 } = {}) {
    const query = { limit, skip };
    if (filter && Object.keys(filter).length) query.filter = filter;
    return (await this.request('GET', `/api/v1/data/${routePath}`, { query })).data;
  }

  async insertData(routePath, fields) {
    return (await this.request('POST', `/api/v1/data/${routePath}`, { body: { body: fields } })).data;
  }

  async updateData(routePath, id, fields) {
    return (await this.request('PATCH', `/api/v1/data/${routePath}/${encodeURIComponent(id)}`, { body: { set: fields } })).data;
  }

  async deleteData(routePath, id) {
    return (await this.request('DELETE', `/api/v1/data/${routePath}/${encodeURIComponent(id)}`)).data;
  }
}

export async function tokenForApplication({ baseUrl, applicationId, appSecret }) {
  const res = await fetch(joinUrl(baseUrl, '/api/v1/applications/token'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ application_id: applicationId, app_secret: appSecret }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* ignore */
  }
  if (!res.ok || !json?.data?.token) {
    const message = json?.message || text.slice(0, 200) || `HTTP ${res.status}`;
    throw new EadafError(`换取应用 Token 失败（HTTP ${res.status}）：${message}`, {
      status: res.status,
      method: 'POST',
      path: '/api/v1/applications/token',
      body: json,
    });
  }
  return json.data.token;
}

export function maskSecret(value, { head = 4, tail = 4 } = {}) {
  const text = String(value || '');
  if (!text) return '';
  if (text.length <= head + tail) return '•'.repeat(Math.max(4, text.length));
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
