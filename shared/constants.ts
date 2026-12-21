import type { ArchiveStatus, DueState, GroupStatus, TaskPriority, TaskStatus } from './types';

export const APP_NAME = '来报';
export const APP_FULL_NAME = '来报 · 飞书 AI 虚拟项目经理';
export const APP_SHORT_NAME = 'FSPM';
export const APP_VERSION = '0.1.0';
export const TIMEZONE = 'Asia/Shanghai';
export const WEEKLY_BRIEF_LABEL = '每周六 11:00';
export const WEEKLY_BRIEF_CRON = '0 11 * * 6';
export const ARCHIVE_SCHEDULE_LABEL = '每日 03:00 扫描';
export const REMINDER_SCHEDULE_LABEL = '每 30 分钟扫描';
export const MAX_ARCHIVE_RETENTION_DAYS = 365;

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: '待开始',
  in_progress: '进行中',
  blocked: '已阻塞',
  done: '已完成',
  cancelled: '已取消',
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: '低',
  medium: '中',
  high: '高',
  urgent: '紧急',
};

export const ARCHIVE_STATUS_LABELS: Record<ArchiveStatus, string> = {
  none: '未归档',
  retained: '保留期',
  archived: '已归档',
  archive_failed: '归档失败',
};

export const GROUP_STATUS_LABELS: Record<GroupStatus, string> = {
  active: '运行中',
  paused: '已暂停',
  archived: '已归档',
};

export const DUE_STATE_LABELS: Record<DueState, string> = {
  overdue: '已逾期',
  due_soon: '即将到期',
  normal: '正常',
  none: '无截止时间',
  done: '已完成',
};

export const JOB_TYPE_LABELS: Record<string, string> = {
  weekly_brief: '周报生成',
  expiry_reminder: '到期提醒',
  archive_completed: '完成归档',
  bitable_sync: '多维表格同步',
  bot_event: '机器人事件',
  archive: '完成归档',
};

export const JOB_STATUS_LABELS: Record<string, string> = {
  queued: '排队中',
  running: '运行中',
  succeeded: '成功',
  failed: '失败',
  skipped: '已跳过',
  partial: '部分成功',
};

export const SOURCE_TYPE_LABELS: Record<string, string> = {
  chat: '群讨论',
  meeting: '会议纪要',
  manual: '手动创建',
  weekly_plan: '周计划',
  bitable: '多维表格',
  ai_plan: 'AI 计划',
  admin: '后台创建',
};

export const TASK_STATUS_OPTIONS: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: TASK_STATUS_LABELS.todo },
  { value: 'in_progress', label: TASK_STATUS_LABELS.in_progress },
  { value: 'blocked', label: TASK_STATUS_LABELS.blocked },
  { value: 'done', label: TASK_STATUS_LABELS.done },
  { value: 'cancelled', label: TASK_STATUS_LABELS.cancelled },
];

export const MODEL_SUGGESTIONS = [
  { value: 'deepseek-chat', label: 'deepseek-chat', hint: '推荐 · 通用任务抽取与问答' },
  { value: 'deepseek-reasoner', label: 'deepseek-reasoner', hint: '深度推理 · 复杂计划分析' },
  { value: 'deepseek-v4-pro', label: 'deepseek-v4-pro', hint: '更强推理 · 成本更高' },
  { value: 'deepseek-flash', label: 'deepseek-flash', hint: '快速 · 低延迟' },
];

export const CHAT_ID_PATTERN = /^oc_[A-Za-z0-9]{8,64}$/;
export const OPEN_ID_PATTERN = /^ou_[A-Za-z0-9]{8,64}$/;
