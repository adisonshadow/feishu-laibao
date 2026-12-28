import type {
  AppMeta,
  ArchiveDetailResponse,
  ArchiveListResponse,
  AuditLogItem,
  AuthMeResponse,
  AuthUser,
  AutomationResponse,
  ConfigResponse,
  ConfigUpdateInput,
  ConversationListResponse,
  ConversationMessagesResponse,
  DashboardData,
  GroupCreateInput,
  GroupDetailResponse,
  GroupItem,
  GroupListResponse,
  GroupUpdateInput,
  Pagination,
  TaskDetailResponse,
  TaskDeleteResult,
  TaskListResponse,
  TestFeishuInput,
  TestModelInput,
  TestResult,
} from '@shared/types';

/* -------------------------------------------------------------------------- */
/* 错误模型                                                                     */
/* -------------------------------------------------------------------------- */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly isNetwork: boolean;

  constructor(status: number, code: string, message: string, details?: unknown, isNetwork = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetwork = isNetwork;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new ApiError(0, 'ABORTED', '请求已取消', undefined, true);
  }
  if (error instanceof Error) {
    return new ApiError(0, 'UNKNOWN_ERROR', error.message || '操作失败，请稍后重试');
  }
  return new ApiError(0, 'UNKNOWN_ERROR', '操作失败，请稍后重试');
}

/** 供页面在 ErrorState 中展示更友好的提示；后端中文 message 优先保留。 */
export function describeError(error: unknown): string {
  const err = toApiError(error);
  if (err.isNetwork || err.code === 'NETWORK_ERROR') {
    return '无法连接到管理服务，请确认服务正在运行，或检查网络后重试。';
  }
  if (err.code === 'EADAF_ERROR' || err.code === 'EADAF_REQUEST_FAILED') {
    return err.message || 'EADAF 数据服务暂时不可用，请稍后重试。';
  }
  return err.message || '操作失败，请稍后重试。';
}

/* -------------------------------------------------------------------------- */
/* 底层请求                                                                     */
/* -------------------------------------------------------------------------- */

const FETCH_HEADER = 'fetch';

function emitUnauthorized(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('fspm:unauthorized'));
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** 登录失败等场景不希望触发全局「登录失效」事件时使用 */
  skipAuthRedirect?: boolean;
}

async function errorFromResponse(res: Response, emitAuthEvent = true): Promise<ApiError> {
  let payload: unknown = null;
  try {
    const text = await res.text();
    if (text) payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  const body = payload as { error?: { code?: unknown; message?: unknown; details?: unknown } } | null;
  const error = body?.error;
  const code = typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED';
  const message =
    typeof error?.message === 'string' && error.message.trim()
      ? error.message
      : `请求失败（HTTP ${res.status}），请稍后重试`;
  if (res.status === 401 && emitAuthEvent) emitUnauthorized();
  return new ApiError(res.status, code, message, error?.details);
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': FETCH_HEADER,
  };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接到服务，请检查网络后重试', undefined, true);
  }

  if (!res.ok) throw await errorFromResponse(res, !options.skipAuthRedirect);

  return parsePayload<T>(res);
}

async function parsePayload<T>(res: Response): Promise<T> {
  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!payload || typeof payload !== 'object' || !('data' in payload)) {
    throw new ApiError(res.status, 'BAD_RESPONSE', '服务返回了无法识别的数据，请稍后重试');
  }
  return (payload as { data: T }).data;
}

/* -------------------------------------------------------------------------- */
/* Query 构建                                                                   */
/* -------------------------------------------------------------------------- */

type QueryValue = string | number | boolean | null | undefined;

export function buildQueryString(query: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export interface TaskQuery {
  status?: string;
  groupId?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  sort?: string;
}

export interface ArchiveQuery {
  status?: string;
  groupId?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  sort?: string;
}

export interface AuditQuery {
  page?: number;
  pageSize?: number;
}

export interface ConversationQuery {
  page?: number;
  pageSize?: number;
  groupId?: string;
  q?: string;
}

export type ConversationDirection = 'all' | 'incoming' | 'outgoing' | 'at';

export interface ConversationMessageQuery {
  page?: number;
  pageSize?: number;
  direction?: ConversationDirection;
  q?: string;
}

/* -------------------------------------------------------------------------- */
/* 认证                                                                         */
/* -------------------------------------------------------------------------- */

export async function logoutApi(): Promise<{ ok: boolean; logoutUrl?: string }> {
  return apiRequest<{ ok: boolean; logoutUrl?: string }>('/api/auth/logout', { method: 'POST' });
}

export async function getMe(): Promise<AuthMeResponse> {
  return apiRequest<AuthMeResponse>('/api/auth/me');
}

/* -------------------------------------------------------------------------- */
/* 总览                                                                         */
/* -------------------------------------------------------------------------- */

export async function getDashboard(): Promise<DashboardData> {
  return apiRequest<DashboardData>('/api/admin/dashboard');
}

/* -------------------------------------------------------------------------- */
/* 配置                                                                         */
/* -------------------------------------------------------------------------- */

export async function getConfig(): Promise<ConfigResponse> {
  return apiRequest<ConfigResponse>('/api/admin/config');
}

export async function updateConfig(input: ConfigUpdateInput): Promise<ConfigResponse> {
  return apiRequest<ConfigResponse>('/api/admin/config', { method: 'PUT', body: input });
}

export async function testModel(input: TestModelInput): Promise<TestResult> {
  return apiRequest<TestResult>('/api/admin/config/test-model', { method: 'POST', body: input });
}

export async function testFeishu(input: TestFeishuInput): Promise<TestResult> {
  return apiRequest<TestResult>('/api/admin/config/test-feishu', { method: 'POST', body: input });
}

/* -------------------------------------------------------------------------- */
/* 群组                                                                         */
/* -------------------------------------------------------------------------- */

export async function listGroups(): Promise<GroupListResponse> {
  return apiRequest<GroupListResponse>('/api/admin/groups');
}

export async function createGroup(input: GroupCreateInput): Promise<GroupItem> {
  return apiRequest<GroupItem>('/api/admin/groups', { method: 'POST', body: input });
}

export async function getGroupDetail(id: string): Promise<GroupDetailResponse> {
  return apiRequest<GroupDetailResponse>(`/api/admin/groups/${encodeURIComponent(id)}`);
}

export async function updateGroup(id: string, input: GroupUpdateInput): Promise<GroupItem> {
  return apiRequest<GroupItem>(`/api/admin/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
}

export async function pingGroup(id: string, text?: string): Promise<{ messageId: string; text: string; sentAt: string }> {
  const body = text && text.trim() ? { text: text.trim() } : {};
  return apiRequest<{ messageId: string; text: string; sentAt: string }>(
    `/api/admin/groups/${encodeURIComponent(id)}/ping`,
    { method: 'POST', body },
  );
}

/* -------------------------------------------------------------------------- */
/* 任务                                                                         */
/* -------------------------------------------------------------------------- */

export async function listTasks(query: TaskQuery): Promise<TaskListResponse> {
  return apiRequest<TaskListResponse>(`/api/admin/tasks${buildQueryString({ ...query })}`);
}

export async function getTaskDetail(id: string): Promise<TaskDetailResponse> {
  return apiRequest<TaskDetailResponse>(`/api/admin/tasks/${encodeURIComponent(id)}`);
}

/** 删除任务（仅任务授权设置中的用户可用；后端也会强制校验权限）。 */
export async function deleteTask(id: string): Promise<TaskDeleteResult> {
  return apiRequest<TaskDeleteResult>(`/api/admin/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* -------------------------------------------------------------------------- */
/* 历史存档                                                                     */
/* -------------------------------------------------------------------------- */

export async function listArchives(query: ArchiveQuery): Promise<ArchiveListResponse> {
  return apiRequest<ArchiveListResponse>(`/api/admin/archives${buildQueryString({ ...query })}`);
}

export async function getArchiveDetail(id: string): Promise<ArchiveDetailResponse> {
  return apiRequest<ArchiveDetailResponse>(`/api/admin/archives/${encodeURIComponent(id)}`);
}

function fileNameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* ignore */
    }
  }
  const simple = /filename="?([^";]+)"?/i.exec(header);
  return simple?.[1]?.trim() || fallback;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function buildArchiveExportQuery(filters: ArchiveQuery): string {
  return buildQueryString({
    status: filters.status || 'all',
    groupId: filters.groupId,
    search: filters.search,
    from: filters.from,
    to: filters.to,
    sort: filters.sort,
  });
}

/** 使用当前筛选条件请求 CSV（不包含分页），带 Cookie 下载并返回文件名。 */
export async function exportArchivesCsv(filters: ArchiveQuery): Promise<{ fileName: string; bytes: number }> {
  const url = `/api/admin/archives/export${buildArchiveExportQuery(filters)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'include',
      headers: { 'X-Requested-With': FETCH_HEADER },
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '导出失败：无法连接到服务，请检查网络后重试', undefined, true);
  }
  if (!res.ok) throw await errorFromResponse(res);
  const blob = await res.blob();
  const fileName = fileNameFromDisposition(res.headers.get('Content-Disposition'), 'fspm-archives.csv');
  triggerBlobDownload(blob, fileName);
  return { fileName, bytes: blob.size };
}

/** 下载本地归档 JSONL 文件：通过 fetch 拿到可读错误，再触发浏览器下载。 */
export async function downloadArchiveFile(archiveId: string): Promise<{ fileName: string }> {
  const url = `/api/admin/archives/${encodeURIComponent(archiveId)}/download`;
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'include',
      headers: { 'X-Requested-With': FETCH_HEADER },
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '下载失败：无法连接到服务，请检查网络后重试', undefined, true);
  }
  if (!res.ok) throw await errorFromResponse(res);
  const blob = await res.blob();
  const fileName = fileNameFromDisposition(res.headers.get('Content-Disposition'), `archive-${archiveId}.jsonl`);
  triggerBlobDownload(blob, fileName);
  return { fileName };
}

/* -------------------------------------------------------------------------- */
/* 自动化 / 审计                                                                 */
/* -------------------------------------------------------------------------- */

export async function getAutomation(): Promise<AutomationResponse> {
  return apiRequest<AutomationResponse>('/api/admin/automation');
}

export type AutomationJobKind = 'reminders' | 'weekly_brief' | 'archive' | 'bitable_sync';

/** 手动触发一次自动化任务（到期提醒 / 周报 / 归档扫描）；与定时调度共用幂等键。 */
export async function runAutomationJob(
  jobType: AutomationJobKind,
): Promise<{
  kind: AutomationJobKind;
  summary: { sent?: number; archivedTasks?: number; batches?: number; failed?: number; checked?: number; applied?: number; pushed?: number };
}> {
  return apiRequest('/api/admin/automation/run', { method: 'POST', body: { jobType } });
}

export async function getAuditLogs(query: AuditQuery = {}): Promise<{ items: AuditLogItem[]; pagination: Pagination }> {
  return apiRequest<{ items: AuditLogItem[]; pagination: Pagination }>(
    `/api/admin/audit-logs${buildQueryString({ ...query })}`,
  );
}

/* -------------------------------------------------------------------------- */
/* 历史对话记录（群内 @ 来报 与 来报回复）                                       */
/* -------------------------------------------------------------------------- */

export async function getConversations(query: ConversationQuery = {}): Promise<ConversationListResponse> {
  return apiRequest<ConversationListResponse>(`/api/admin/conversations${buildQueryString({ ...query })}`);
}

export async function getConversationMessages(
  id: string,
  query: ConversationMessageQuery = {},
): Promise<ConversationMessagesResponse> {
  return apiRequest<ConversationMessagesResponse>(
    `/api/admin/conversations/${encodeURIComponent(id)}/messages${buildQueryString({ ...query })}`,
  );
}

/* -------------------------------------------------------------------------- */
/* 健康检查                                                                     */
/* -------------------------------------------------------------------------- */

export interface HealthInfo {
  ok: boolean;
  eadaf: { configured: boolean; reachable: boolean; error?: string } | null;
}

export async function fetchHealth(): Promise<HealthInfo> {
  try {
    const res = await fetch('/healthz', { credentials: 'include', cache: 'no-store' });
    const payload = (await res.json().catch(() => null)) as
      | { ok?: boolean; eadaf?: { configured: boolean; reachable: boolean; error?: string } }
      | null;
    return {
      ok: Boolean(res.ok && payload?.ok),
      eadaf: payload?.eadaf ?? null,
    };
  } catch {
    return { ok: false, eadaf: null };
  }
}
