// EADAF 数据模型单一事实来源。
// 由 scripts/setup-eadaf.mjs 读取，用于创建实体/字段、物化、发布数据 API。
// 修改字段后运行 `node --env-file=.env scripts/setup-eadaf.mjs` 即可幂等增量更新。
//
// 约定：
// - 字段 type 支持 EADAF PostgreSQL 方言：varchar / text / integer / bigint / numeric / boolean / timestamp / json
// - 平台自动维护 id、created_at、updated_at，这里不要声明这三个字段。
// - 所有业务字段均 nullable，默认值与唯一性由 BFF 校验和写入。

export const APP_CODE = 'FSPM';
export const APP_NAME = '来报';
export const APP_DESCRIPTION = '来报 — 飞书群内 AI 虚拟项目经理：多维表格任务管理、周报、到期提醒与本地归档';
export const TARGET_SCHEMA = 'bizdata_mat';

const str = (fieldKey, label, length = 255) => ({ fieldKey, label, type: 'varchar', length });
const text = (fieldKey, label) => ({ fieldKey, label, type: 'text' });
const bool = (fieldKey, label) => ({ fieldKey, label, type: 'boolean' });
const int = (fieldKey, label) => ({ fieldKey, label, type: 'integer' });
const bigint = (fieldKey, label) => ({ fieldKey, label, type: 'bigint' });
// EADAF 的 JSON 列在写入校验中只接受对象（record），直接写数组会被 400 拒绝。
// 因此列表型逻辑字段统一包装为 `{ "items": [...] }` 后写入 JSON 列；BFF 负责拆包，
// 对前端仍返回正常数组。对象型 JSON 字段直接存对象。
const json = (fieldKey, label) => ({ fieldKey, label, type: 'json' });
const ts = (fieldKey, label) => ({ fieldKey, label, type: 'timestamp' });
const money = (fieldKey, label) => ({ fieldKey, label, type: 'numeric', precision: 4, scale: 2 });

export const OPERATION_META = {
  find: { suffix: 'Find', name: '列表查询', description: '分页列表（limit/skip/filter）' },
  findById: { suffix: 'FindById', name: '按 ID 查询', description: '按主键查询单条记录' },
  insertOne: { suffix: 'InsertOne', name: '新增', description: '新增一条记录' },
  updateOne: { suffix: 'UpdateOne', name: '更新', description: '按主键更新记录' },
  deleteOne: { suffix: 'DeleteOne', name: '删除', description: '按主键删除记录' },
};

function makeEntity(key, code, label, description, fields, operations) {
  const parts = code.split(':');
  const entityName = parts[parts.length - 1];
  const scopeCode = parts.slice(0, -1).join(':');
  const services = operations.map((operation) => {
    const meta = OPERATION_META[operation];
    return {
      operation,
      suffix: meta.suffix,
      code: `${code}${meta.suffix}`,
      scopeCode,
      serviceSlug: `${entityName}${meta.suffix}`,
      name: `${label} - ${meta.name}`,
      description: `${label}：${meta.description}`,
    };
  });
  return { key, code, label, description, scopeCode, fields, services };
}

export const ENTITIES = [
  makeEntity(
    'config',
    'FSPM:config:AppConfig',
    '应用配置',
    '全局单例配置（模型、Bot、飞书凭据密文、运行规则与测试状态）',
    [
      str('configKey', '配置标识', 64),
      str('botName', '虚拟项目经理名称', 100),
      str('timezone', '时区', 64),
      text('promptGuidance', '补充指令（自定义管理风格）'),
      text('botPersona', 'AI 人格设定（性格与语气）'),
      str('modelProvider', '模型提供商', 40),
      str('modelName', '模型名称', 80),
      str('modelBaseUrl', '模型 API Base URL'),
      text('modelApiKeyCipher', '模型 API Key（密文）'),
      str('modelApiKeyMask', '模型 API Key 掩码', 100),
      bool('modelHasApiKey', '是否已配置模型 Key'),
      money('modelTemperature', '模型温度'),
      int('modelMaxTokens', '最大输出 Token'),
      str('feishuAppId', '飞书 App ID', 100),
      text('feishuAppSecretCipher', '飞书 App Secret（密文）'),
      str('feishuAppSecretMask', '飞书 App Secret 掩码', 100),
      bool('feishuHasAppSecret', '是否已配置飞书 App Secret'),
      text('feishuVerificationTokenCipher', '飞书 Verification Token（密文）'),
      str('feishuVerificationTokenMask', '飞书 Verification Token 掩码', 100),
      bool('feishuHasVerificationToken', '是否已配置 Verification Token'),
      text('feishuEncryptKeyCipher', '飞书 Encrypt Key（密文）'),
      str('feishuEncryptKeyMask', '飞书 Encrypt Key 掩码', 100),
      bool('feishuHasEncryptKey', '是否已配置 Encrypt Key'),
      str('feishuDomain', '飞书开放平台地址'),
      str('feishuBotOpenId', '机器人 Open ID', 128),
      str('feishuBotName', '飞书侧机器人名称', 100),
      bool('weeklyBriefEnabled', '启用周六周报'),
      bool('reminderEnabled', '启用到期提醒'),
      int('reminderLeadHours', '到期提醒提前小时数'),
      bool('archiveEnabled', '启用 30 天归档'),
      int('archiveRetentionDays', '完成后保留天数'),
      json('taskDeleteAuthorizedUsers', '任务删除授权用户'),
      ts('lastSavedAt', '最近保存配置时间'),
      ts('lastModelTestAt', '最近模型测试时间'),
      bool('lastModelTestOk', '最近模型测试是否通过'),
      text('lastModelTestMessage', '最近模型测试结果'),
      ts('lastFeishuTestAt', '最近飞书测试时间'),
      bool('lastFeishuTestOk', '最近飞书测试是否通过'),
      text('lastFeishuTestMessage', '最近飞书测试结果'),
      int('configVersion', '配置版本'),
      str('updatedBy', '最近修改人', 100),
    ],
    ['find', 'findById', 'insertOne', 'updateOne'],
  ),

  makeEntity(
    'group',
    'FSPM:project:Group',
    '项目群组',
    '接入的项目群，以飞书 chat_id 唯一识别；一个群对应一个项目',
    [
      str('chatId', '飞书会话 ID', 128),
      str('name', '飞书群名称', 200),
      str('projectName', '项目名称', 200),
      text('description', '项目说明'),
      str('status', '状态', 32),
      json('adminOpenIds', '群管理员 Open ID 列表'),
      str('ownerOpenId', '群主 Open ID', 128),
      str('ownerName', '群主姓名', 100),
      int('memberCount', '群成员数'),
      str('bitableAppToken', '多维表格 App Token', 200),
      str('bitableTaskTableId', '任务表 Table ID', 128),
      str('bitableBriefTableId', '周报表 Table ID', 128),
      text('bitableUrl', '多维表格链接'),
      str('source', '接入来源', 32),
      ts('joinedAt', '接入时间'),
      ts('lastModifiedAt', '最近编辑群组资料时间'),
      ts('lastActivityAt', '最近群活动时间'),
      ts('lastBriefAt', '最近周报时间'),
      ts('lastSyncedAt', '最近同步时间'),
      json('settingsJson', '群级覆盖配置'),
      str('createdBy', '创建人', 100),
      str('updatedBy', '更新人', 100),
    ],
    ['find', 'findById', 'insertOne', 'updateOne', 'deleteOne'],
  ),

  makeEntity(
    'task',
    'FSPM:project:Task',
    '项目任务',
    '任务主数据；与飞书多维表格任务表双向映射，归档后保留快照元数据',
    [
      str('taskNo', '任务编号', 40),
      str('groupId', '所属群组记录 ID', 64),
      str('chatId', '飞书会话 ID', 128),
      str('title', '任务标题', 500),
      text('description', '任务描述'),
      str('ownerOpenId', '负责人 Open ID', 128),
      str('ownerName', '负责人姓名', 100),
      str('status', '状态', 24),
      str('priority', '优先级', 16),
      ts('startAt', '计划开始时间'),
      ts('dueAt', '计划截止时间'),
      ts('completedAt', '完成时间'),
      int('progress', '进度百分比'),
      str('sourceType', '来源类型', 24),
      str('sourceRef', '来源引用（消息/会议 ID）', 255),
      text('sourceExcerpt', '来源摘录'),
      str('bitableRecordId', '多维表格记录 ID', 128),
      str('createdByType', '创建者类型', 24),
      str('createdByOpenId', '创建者 Open ID', 128),
      str('createdByName', '创建者姓名', 100),
      str('reminderStage', '提醒阶段', 24),
      ts('lastRemindedAt', '最近提醒时间'),
      str('archiveStatus', '归档状态', 24),
      str('archiveBatchId', '归档批次 ID', 80),
      ts('archivedAt', '归档时间'),
      str('archiveFilePath', '本地备份文件相对路径', 500),
      str('archiveSha256', '归档快照 SHA-256', 128),
      text('resultNote', '完成说明/交付结果'),
      json('tagsJson', '标签'),
      ts('lastSyncedAt', '最近同步时间'),
      ts('lastModifiedAt', '最近修改任务时间'),
      str('updatedBy', '最近修改人', 100),
    ],
    ['find', 'findById', 'insertOne', 'updateOne', 'deleteOne'],
  ),

  makeEntity(
    'archiveBatch',
    'FSPM:archive:ArchiveBatch',
    '归档批次',
    '一次本地备份并删除多维表格记录的批次，含文件、哈希与删除结果',
    [
      str('batchKey', '批次号', 80),
      str('status', '批次状态', 24),
      str('scope', '范围', 32),
      str('chatId', '飞书会话 ID', 128),
      str('groupName', '项目群名称', 200),
      int('taskCount', '任务数'),
      int('fileCount', '文件数'),
      str('fileName', '备份文件名'),
      str('filePath', '本地相对路径', 500),
      str('fileSha256', '备份文件 SHA-256', 128),
      bigint('fileSize', '备份文件字节数'),
      json('manifestJson', '清单与各任务摘要'),
      int('deletedBitableCount', '已删除多维表格记录数'),
      int('deleteFailedCount', '删除失败数'),
      text('errorMessage', '错误信息'),
      ts('startedAt', '开始时间'),
      ts('finishedAt', '结束时间'),
      str('triggeredBy', '触发方式', 24),
      str('createdBy', '操作人', 100),
    ],
    ['find', 'findById', 'insertOne', 'updateOne', 'deleteOne'],
  ),

  makeEntity(
    'weeklyBrief',
    'FSPM:project:WeeklyBrief',
    '周报记录',
    '每周六 11:00 生成的周报内容与发送状态',
    [
      str('briefKey', '周报幂等键', 128),
      str('groupId', '群组记录 ID', 64),
      str('chatId', '飞书会话 ID', 128),
      str('groupName', '项目群名称', 200),
      str('weekStart', '周起始日（YYYY-MM-DD）', 10),
      str('weekEnd', '周结束日（YYYY-MM-DD）', 10),
      str('title', '标题', 200),
      text('content', '周报正文'),
      json('summaryJson', '统计与结构化摘要'),
      str('status', '状态', 24),
      str('messageId', '飞书消息 ID', 160),
      ts('generatedAt', '生成时间'),
      ts('sentAt', '发送时间'),
      text('errorMessage', '错误信息'),
      str('triggeredBy', '触发方式', 24),
      str('modelUsed', '生成模型', 80),
    ],
    ['find', 'findById', 'insertOne', 'updateOne', 'deleteOne'],
  ),

  makeEntity(
    'jobRun',
    'FSPM:ops:JobRun',
    '运行记录',
    '调度与异步任务的运行记录；jobKey 用于幂等去重',
    [
      str('jobKey', '幂等键', 180),
      str('jobType', '任务类型', 40),
      str('status', '状态', 24),
      str('groupId', '群组记录 ID', 64),
      str('chatId', '飞书会话 ID', 128),
      str('groupName', '项目群名称', 200),
      ts('scheduledFor', '计划时间'),
      ts('startedAt', '开始时间'),
      ts('finishedAt', '结束时间'),
      int('durationMs', '耗时（毫秒）'),
      int('attempt', '尝试次数'),
      str('triggeredBy', '触发方式', 24),
      text('summary', '摘要'),
      text('errorMessage', '错误信息'),
      json('detailsJson', '明细'),
    ],
    ['find', 'findById', 'insertOne', 'updateOne', 'deleteOne'],
  ),

  makeEntity(
    'auditLog',
    'FSPM:ops:AuditLog',
    '操作审计',
    '管理后台操作审计（配置、群组、测试等）；不记录任何密钥明文',
    [
      str('actorType', '操作者类型', 24),
      str('actorName', '操作者', 100),
      str('action', '动作', 64),
      str('targetType', '对象类型', 40),
      str('targetId', '对象 ID', 100),
      str('targetLabel', '对象名称', 200),
      text('summary', '摘要'),
      json('detailJson', '脱敏明细'),
      str('ip', '来源 IP', 64),
    ],
    ['find', 'insertOne', 'deleteOne'],
  ),

  makeEntity(
    'conversation',
    'FSPM:agent:Conversation',
    '会话',
    '群内提问、讨论、会议纪要等 AI 会话的索引与摘要',
    [
      str('threadKey', '会话幂等键', 160),
      str('chatId', '飞书会话 ID', 128),
      str('groupId', '群组记录 ID', 64),
      str('type', '类型', 24),
      str('title', '标题', 300),
      str('status', '状态', 24),
      text('summary', 'AI 摘要'),
      int('messageCount', '消息数'),
      json('participantsJson', '参与者'),
      json('linkedTaskIdsJson', '关联任务 ID'),
      ts('lastMessageAt', '最近消息时间'),
      str('createdByOpenId', '发起人 Open ID', 128),
    ],
    ['find', 'findById', 'insertOne', 'updateOne'],
  ),

  makeEntity(
    'message',
    'FSPM:agent:Message',
    '会话消息',
    '参与会话的飞书消息（触发消息与拉取到的上下文）；messageKey=飞书 message_id',
    [
      str('messageKey', '飞书 message_id', 160),
      str('conversationKey', '会话键', 160),
      str('chatId', '飞书会话 ID', 128),
      str('senderOpenId', '发送者 Open ID', 128),
      str('senderName', '发送者姓名', 100),
      str('senderType', '发送者类型', 24),
      text('content', '文本内容'),
      str('messageType', '消息类型', 24),
      bool('isAtBot', '是否 @ 机器人'),
      ts('sentAt', '发送时间'),
      json('rawJson', '原始事件摘要'),
    ],
    ['find', 'findById', 'insertOne'],
  ),

  makeEntity(
    'approval',
    'FSPM:agent:ApprovalRequest',
    '管理员待确认',
    'AI 遇到负责人/截止时间不明确时向群管理员发起的确认请求',
    [
      str('approvalKey', '确认请求幂等键', 160),
      str('chatId', '飞书会话 ID', 128),
      str('groupId', '群组记录 ID', 64),
      str('conversationKey', '会话键', 160),
      text('question', '问题'),
      text('context', '上下文'),
      json('optionsJson', '候选项'),
      json('adminOpenIds', '被询问的管理员 Open ID'),
      str('status', '状态', 24),
      text('answer', '回答'),
      str('answeredByOpenId', '回答人 Open ID', 128),
      ts('answeredAt', '回答时间'),
      str('rootMessageId', '机器人提问消息 ID', 160),
      ts('expiresAt', '过期时间'),
      json('draftJson', '待创建任务草稿'),
      str('resolvedTaskId', '最终创建的任务记录 ID', 64),
    ],
    ['find', 'findById', 'insertOne', 'updateOne'],
  ),
];

export const ENTITY_BY_KEY = Object.fromEntries(ENTITIES.map((entity) => [entity.key, entity]));

export const ALL_SERVICES = ENTITIES.flatMap((entity) => entity.services);

export function routePathForServiceCode(serviceCode) {
  return serviceCode.replace(/:/g, '/');
}

// Flatten to EADAF PUT /entities/:id/fields payload. Keep this deterministic.
export function fieldsToEadafPayload(entity) {
  return entity.fields.map((field, index) => {
    const typeormConfig = {
      type: field.type,
      nullable: true,
    };
    if (field.length != null) typeormConfig.length = field.length;
    if (field.precision != null) typeormConfig.precision = field.precision;
    if (field.scale != null) typeormConfig.scale = field.scale;
    return {
      fieldKey: field.fieldKey,
      columnInfo: { label: field.label },
      typeormConfig,
      sortOrder: index,
    };
  });
}
