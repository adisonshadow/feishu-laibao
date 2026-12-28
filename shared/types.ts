// Web 管理后台前后端共享的 API DTO 契约。
// 后端负责把 EADAF 行（snake_case 平台字段、JSON 包装）规范化为这些 camelCase 结构。
// 任何变更请同步 server/ 与 web/。

export type ISODate = string;

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AuthUser {
  username: string;
  displayName: string;
  role: 'admin';
  /** EADAF 用户 ID（SSO 登录时由 EADAF /auth/check 提供） */
  eadafUserId?: string;
  roleCodes?: string[];
  authSource?: 'eadaf' | 'dev';
}

export interface AppMeta {
  appName: string;
  appCode: string;
  version: string;
  environment: 'development' | 'production' | string;
  eadafBaseUrl: string;
  timezone: string;
  archiveDir: string;
  serverTime: ISODate;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user?: AuthUser;
  meta: AppMeta;
}

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

export interface ConfigPublic {
  botName: string;
  timezone: string;
  promptGuidance: string;
  botPersona: string;
  model: {
    provider: string;
    model: string;
    baseUrl: string;
    temperature: number;
    maxTokens: number;
    hasApiKey: boolean;
    apiKeyMask: string;
  };
  feishu: {
    appId: string;
    appSecretMask: string;
    hasAppSecret: boolean;
    verificationTokenMask: string;
    hasVerificationToken: boolean;
    encryptKeyMask: string;
    hasEncryptKey: boolean;
    domain: string;
    botOpenId: string;
    botName: string;
  };
  rules: {
    weeklyBriefEnabled: boolean;
    reminderEnabled: boolean;
    reminderLeadHours: number;
    archiveEnabled: boolean;
    archiveRetentionDays: number;
  };
  /** 允许在管理后台删除任务的用户（EADAF 用户名或显示名，支持多个）。 */
  taskDeleteAuthorizedUsers: string[];
  lastTests: {
    model: TestSnapshot;
    feishu: TestSnapshot;
  };
  updatedAt: ISODate | null;
  updatedBy: string;
}

export interface TestSnapshot {
  at: ISODate | null;
  ok: boolean | null;
  message: string;
}

export interface SetupStep {
  key: 'model' | 'feishu' | 'webhook' | 'group';
  title: string;
  description: string;
  done: boolean;
  detail: string;
  actionLabel: string;
  href: string;
}

export interface ConfigStatus {
  modelReady: boolean;
  feishuReady: boolean;
  webhookReady: boolean;
  groupsReady: boolean;
  setupReady: boolean;
  steps: SetupStep[];
}

export interface ConfigResponse {
  config: ConfigPublic;
  status: ConfigStatus;
  runtime: {
    /** 阶段二默认接入方式：飞书官方 SDK 长连接（无需公网回调） */
    eventTransport: 'long_connection';
    /** 可选 Webhook 回调地址（仅当后续改走 Webhook 时使用） */
    eventCallbackPath: string;
    eventCallbackUrl: string | null;
    webhookParamsReady: boolean;
    archiveDir: string;
    timezone: string;
    weeklyBriefLabel: string;
    schedules: ScheduleInfo[];
  };
}

export interface ConfigUpdateInput {
  botName?: string;
  timezone?: string;
  promptGuidance?: string;
  botPersona?: string;
  modelProvider?: string;
  modelName?: string;
  modelBaseUrl?: string;
  /** 留空/不传 = 保持原密钥不变；只写不读 */
  modelApiKey?: string;
  modelTemperature?: number;
  modelMaxTokens?: number;
  feishuAppId?: string;
  /** 留空/不传 = 保持原密钥不变；只写不读 */
  feishuAppSecret?: string;
  feishuVerificationToken?: string;
  feishuEncryptKey?: string;
  feishuDomain?: string;
  weeklyBriefEnabled?: boolean;
  reminderEnabled?: boolean;
  reminderLeadHours?: number;
  archiveEnabled?: boolean;
  archiveRetentionDays?: number;
  /** 允许删除任务的用户列表（整体覆盖）；空数组=无人可删除。 */
  taskDeleteAuthorizedUsers?: string[];
}

export interface TestModelInput {
  model?: string;
  baseUrl?: string;
  apiKey?: string;
}

export interface TestFeishuInput {
  appId?: string;
  appSecret?: string;
}

export interface TestResult {
  ok: boolean;
  message: string;
  latencyMs?: number;
  checkedAt: ISODate;
  /** 模型测试返回的实际模型 id */
  model?: string;
  /** 飞书测试拿到的机器人信息 */
  botName?: string;
  botOpenId?: string;
}

export interface ScheduleInfo {
  key: string;
  title: string;
  cadence: string;
  description: string;
  enabled: boolean;
  nextRunAt: ISODate | null;
  stage: 'planned' | 'active';
}

// ---------------------------------------------------------------------------
// 群组
// ---------------------------------------------------------------------------

export type GroupStatus = 'active' | 'paused' | 'archived';

export interface GroupStats {
  totalTasks: number;
  activeTasks: number;
  dueSoonTasks: number;
  overdueTasks: number;
  completedRetained: number;
  archivedTasks: number;
  nextDueAt: ISODate | null;
}

export interface GroupItem {
  id: string;
  chatId: string;
  name: string;
  projectName: string;
  description: string;
  status: GroupStatus;
  adminOpenIds: string[];
  ownerOpenId: string;
  ownerName: string;
  memberCount: number;
  bitableUrl: string;
  bitableAppToken: string;
  bitableTaskTableId: string;
  bitableBriefTableId: string;
  source: string;
  joinedAt: ISODate | null;
  lastActivityAt: ISODate | null;
  lastBriefAt: ISODate | null;
  lastSyncedAt: ISODate | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  stats: GroupStats;
}

export interface GroupCreateInput {
  chatId: string;
  name?: string;
  projectName?: string;
  description?: string;
  adminOpenIds?: string[];
  ownerOpenId?: string;
  ownerName?: string;
  bitableUrl?: string;
  bitableAppToken?: string;
  bitableTaskTableId?: string;
  bitableBriefTableId?: string;
  status?: GroupStatus;
}

export interface GroupUpdateInput {
  name?: string;
  projectName?: string;
  description?: string;
  adminOpenIds?: string[];
  ownerOpenId?: string;
  ownerName?: string;
  bitableUrl?: string;
  bitableAppToken?: string;
  bitableTaskTableId?: string;
  bitableBriefTableId?: string;
  status?: GroupStatus;
}

export interface GroupListResponse {
  items: GroupItem[];
  summary: {
    total: number;
    active: number;
    paused: number;
    archived: number;
  };
}

export interface GroupDetailResponse {
  group: GroupItem;
  tasks: TaskItem[];
  recentArchives: TaskItem[];
  recentRuns: JobRunItem[];
  recentBriefs: WeeklyBriefItem[];
}

// ---------------------------------------------------------------------------
// 任务与存档
// ---------------------------------------------------------------------------

export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'done' | 'cancelled';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type ArchiveStatus = 'none' | 'retained' | 'archived' | 'archive_failed';
export type DueState = 'overdue' | 'due_soon' | 'normal' | 'none' | 'done';

export interface TaskItem {
  id: string;
  taskNo: string;
  title: string;
  description: string;
  groupId: string;
  chatId: string;
  groupName: string;
  projectName: string;
  ownerOpenId: string;
  ownerName: string;
  status: TaskStatus;
  priority: TaskPriority;
  startAt: ISODate | null;
  dueAt: ISODate | null;
  completedAt: ISODate | null;
  progress: number;
  sourceType: string;
  sourceRef: string;
  sourceExcerpt: string;
  bitableRecordId: string;
  createdByType: string;
  createdByOpenId: string;
  createdByName: string;
  reminderStage: string;
  lastRemindedAt: ISODate | null;
  archiveStatus: ArchiveStatus;
  archiveBatchId: string;
  archivedAt: ISODate | null;
  archiveFilePath: string;
  archiveSha256: string;
  resultNote: string;
  tags: string[];
  lastSyncedAt: ISODate | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  updatedBy: string;
  // ---- 派生字段 ----
  dueState: DueState;
  retentionUntil: ISODate | null;
  daysRemaining: number | null;
}

export interface TaskCounts {
  all: number;
  todo: number;
  in_progress: number;
  blocked: number;
  done: number;
  cancelled: number;
}

export interface TaskListResponse {
  items: TaskItem[];
  pagination: Pagination;
  counts: TaskCounts;
}

export interface LocalBackupInfo {
  available: boolean;
  filePath: string;
  sha256: string;
  size: number | null;
  verified: boolean;
  note: string;
}

export interface TaskDetailResponse {
  task: TaskItem;
  group: GroupItem | null;
  localBackup: LocalBackupInfo | null;
  archiveBatch: ArchiveBatchItem | null;
  /** 当前登录用户的操作权限（由 API 按任务授权设置实时判定）。 */
  permissions?: {
    canDelete: boolean;
  };
}

export interface TaskDeleteResult {
  id: string;
  taskNo: string;
  title: string;
  groupId: string;
  bitableRecordId: string;
  /** 多维表格对应记录是否已删除（无记录/未绑定多维表格时为 false）。 */
  bitableRecordDeleted: boolean;
}

export interface ArchiveSummary {
  all: number;
  retained: number;
  archived: number;
  failed: number;
  dueForArchive: number;
}

export interface ArchiveListResponse {
  items: TaskItem[];
  pagination: Pagination;
  summary: ArchiveSummary;
}

export interface ArchiveDetailResponse {
  task: TaskItem;
  group: GroupItem | null;
  localBackup: LocalBackupInfo | null;
  archiveBatch: ArchiveBatchItem | null;
}

// ---------------------------------------------------------------------------
// 自动化、运行记录、归档批次、审计
// ---------------------------------------------------------------------------

export interface ArchiveBatchItem {
  id: string;
  batchKey: string;
  status: string;
  scope: string;
  chatId: string;
  groupName: string;
  taskCount: number;
  fileCount: number;
  fileName: string;
  filePath: string;
  fileSha256: string;
  fileSize: number;
  deletedBitableCount: number;
  deleteFailedCount: number;
  errorMessage: string;
  startedAt: ISODate | null;
  finishedAt: ISODate | null;
  triggeredBy: string;
  createdBy: string;
  createdAt: ISODate;
  fileExists: boolean;
}

export interface JobRunItem {
  id: string;
  jobKey: string;
  jobType: string;
  status: string;
  groupId: string;
  chatId: string;
  groupName: string;
  scheduledFor: ISODate | null;
  startedAt: ISODate | null;
  finishedAt: ISODate | null;
  durationMs: number | null;
  attempt: number;
  triggeredBy: string;
  summary: string;
  errorMessage: string;
  details: unknown;
  createdAt: ISODate;
}

export interface WeeklyBriefItem {
  id: string;
  briefKey: string;
  groupId: string;
  chatId: string;
  groupName: string;
  weekStart: string;
  weekEnd: string;
  title: string;
  content: string;
  status: string;
  messageId: string;
  generatedAt: ISODate | null;
  sentAt: ISODate | null;
  errorMessage: string;
  modelUsed: string;
  createdAt: ISODate;
}

export interface AuditLogItem {
  id: string;
  actorType: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  summary: string;
  detail: unknown;
  ip: string;
  createdAt: ISODate;
}

export interface AutomationResponse {
  schedules: ScheduleInfo[];
  runs: JobRunItem[];
  runsTotal: number;
  batches: ArchiveBatchItem[];
  briefs: WeeklyBriefItem[];
  stats: {
    weeklyBriefsSent: number;
    remindersSent: number;
    archivedTasks: number;
  };
}

// ---------------------------------------------------------------------------
// 总览
// ---------------------------------------------------------------------------

export interface DashboardData {
  generatedAt: ISODate;
  config: {
    botName: string;
    modelName: string;
    modelReady: boolean;
    feishuReady: boolean;
    webhookReady: boolean;
    setupReady: boolean;
    steps: SetupStep[];
  };
  stats: {
    groups: number;
    activeGroups: number;
    activeTasks: number;
    dueSoonTasks: number;
    overdueTasks: number;
    completedThisWeek: number;
    retainedTasks: number;
    archivedTasks: number;
  };
  distribution: Array<{ status: TaskStatus; count: number }>;
  upcoming: TaskItem[];
  recentArchives: TaskItem[];
  groups: GroupItem[];
  recentRuns: JobRunItem[];
  recentAudit: AuditLogItem[];
  automation: {
    weeklyBriefEnabled: boolean;
    weeklyBriefLabel: string;
    reminderEnabled: boolean;
    reminderLeadHours: number;
    archiveEnabled: boolean;
    archiveRetentionDays: number;
  };
}

// ---------------------------------------------------------------------------
// 对话记录（群内 @ 来报 与 来报回复）
// ---------------------------------------------------------------------------

export interface ConversationParticipant {
  openId: string;
  name: string;
  role: 'user' | 'bot';
}

export interface ConversationMessagePreview {
  content: string;
  senderName: string;
  senderType: string;
  isAtBot: boolean;
  sentAt: ISODate | null;
}

export interface ConversationItem {
  id: string;
  threadKey: string;
  chatId: string;
  groupId: string;
  groupName: string;
  title: string;
  type: string;
  status: string;
  summary: string;
  messageCount: number;
  participants: ConversationParticipant[];
  lastMessageAt: ISODate | null;
  createdAt: ISODate;
  lastMessage: ConversationMessagePreview | null;
}

export interface ConversationMessageItem {
  id: string;
  messageKey: string;
  conversationKey: string;
  chatId: string;
  senderOpenId: string;
  senderName: string;
  senderType: string;
  content: string;
  messageType: string;
  isAtBot: boolean;
  sentAt: ISODate;
  direction: 'incoming' | 'outgoing';
}

export interface BotConnectionInfo {
  enabled: boolean;
  state: 'disabled' | 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';
  ok: boolean;
  message: string;
  botName: string;
  botOpenId: string;
  lastEventAt: ISODate | null;
  lastErrorAt: ISODate | null;
  lastError: string;
}

export interface ConversationListResponse {
  items: ConversationItem[];
  pagination: Pagination;
  summary: {
    conversations: number;
    messages: number;
    incoming: number;
    outgoing: number;
  };
  connection: BotConnectionInfo;
  groups: Array<{ id: string; projectName: string }>;
  now: ISODate;
}

export interface ConversationMessagesResponse {
  conversation: ConversationItem;
  items: ConversationMessageItem[];
  pagination: Pagination;
}
