#!/usr/bin/env node
// 仅用于本地演示/验收截图的数据种子；真实交付前用 scripts/clean-demo.mjs 清理。
// 不写入任何真实密钥；不修改配置行。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { tokenForApplication } from './eadaf-lib.mjs';

dayjs.extend(utc);
dayjs.extend(timezone);

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const STATE_FILE = path.join(ROOT, '.state', 'demo-ids.json');
const ARCHIVE_DIR = path.resolve(ROOT, process.env.ARCHIVE_DIR || './data/archives');
const TZ = 'Asia/Shanghai';
const base = process.env.EADAF_API_BASE;
const appId = process.env.EADAF_APP_ID;
const appSecret = process.env.EADAF_APP_SECRET;
if (!base || !appId || !appSecret) throw new Error('缺少 EADAF_API_BASE / EADAF_APP_ID / EADAF_APP_SECRET，请先运行 setup:eadaf');

const token = await tokenForApplication({ baseUrl: base, applicationId: appId, appSecret });
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' };

async function api(method, servicePath, { body, query } = {}) {
  const url = new URL(`${base}/api/v1/data/${servicePath}`);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) throw new Error(`${method} ${servicePath} -> ${res.status}: ${text.slice(0, 400)}`);
  return json?.data;
}
const insert = async (service, fields) => (await api('POST', service, { body: { body: fields } }))?.item;
const remove = async (service, id) => { await api('DELETE', `${service}/${encodeURIComponent(id)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cleanupExisting() {
  if (!fs.existsSync(STATE_FILE)) return;
  const ids = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const sets = [
    ['tasks', 'FSPM/project/TaskDeleteOne'],
    ['groups', 'FSPM/project/GroupDeleteOne'],
    ['batches', 'FSPM/archive/ArchiveBatchDeleteOne'],
    ['briefs', 'FSPM/project/WeeklyBriefDeleteOne'],
    ['runs', 'FSPM/ops/JobRunDeleteOne'],
    ['auditLogs', 'FSPM/ops/AuditLogDeleteOne'],
  ];
  for (const [key, service] of sets) {
    for (const id of ids[key] || []) {
      try { await remove(service, id); } catch (e) { console.warn('清理旧演示数据失败', key, id, e.message); }
    }
  }
  for (const file of ids.files || []) {
    try { const p = path.resolve(ROOT, file); if (p.startsWith(path.resolve(ROOT, 'data'))) fs.rmSync(p, { force: true }); } catch { /* ignore */ }
  }
  fs.rmSync(STATE_FILE, { force: true });
  console.log('已清理上一轮演示数据');
}

const ids = { groups: [], tasks: [], batches: [], briefs: [], runs: [], auditLogs: [], files: [] };
const now = dayjs();
const iso = (offsetHours = 0) => now.add(offsetHours, 'hour').toISOString();
const localClock = (offsetDays, hour = 10, minute = 0) => now.add(offsetDays, 'day').hour(hour).minute(minute).second(0).millisecond(0);
const localIso = (offsetDays, hour, minute = 0) => localClock(offsetDays, hour, minute).toISOString();
const prevSaturday = (() => {
  let d = now.day(6).hour(11).minute(0).second(0).millisecond(0);
  if (!d.isBefore(now)) d = d.subtract(7, 'day');
  return d;
})();
const weekStart = prevSaturday.subtract(5, 'day').format('YYYY-MM-DD');
const weekEnd = prevSaturday.format('YYYY-MM-DD');

await cleanupExisting();

// ---------------------------------------------------------------------------
// 群组
// ---------------------------------------------------------------------------
const groupA = await insert('FSPM/project/GroupInsertOne', {
  chatId: 'oc_7f3a9c2e4b6d8f10a2c4e6b8d0f2a4c6',
  name: '星火计划项目组',
  projectName: '「星火计划」产品发布',
  description: '面向企业客户的新版本发布项目：回归、压测、公告与灰度同步推进。',
  status: 'active',
  adminOpenIds: { items: ['ou_3f9a1c2d4e5f6a7b8c9d0e1f2a3b4c5d', 'ou_22bb33cc44dd55ee66ff77aa88bb99cc'] },
  ownerOpenId: 'ou_3f9a1c2d4e5f6a7b8c9d0e1f2a3b4c5d',
  ownerName: '林晓',
  memberCount: 18,
  bitableAppToken: 'bascnDemoStarProject',
  bitableTaskTableId: 'tblDemoStarTasks',
  bitableBriefTableId: 'tblDemoStarBriefs',
  bitableUrl: 'https://demo.feishu.cn/base/bascnDemoStarProject?table=tblDemoStarTasks',
  source: 'bot',
  joinedAt: iso(-18 * 24),
  lastActivityAt: iso(-2),
  lastBriefAt: prevSaturday.toISOString(),
  lastSyncedAt: iso(-0.2),
  settingsJson: {},
  createdBy: 'admin',
  updatedBy: 'admin',
});
ids.groups.push(groupA.id);
console.log('groupA', groupA.id);

const groupB = await insert('FSPM/project/GroupInsertOne', {
  chatId: 'oc_3b8e1d5a7c9f2e4a6b8d0c2e4f6a8b0c',
  name: '官网 3.0 项目群',
  projectName: '官网 3.0 改版',
  description: '官网品牌升级与信息架构改版，覆盖首页、核心产品页与 SEO 迁移。',
  status: 'active',
  adminOpenIds: { items: ['ou_7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f'] },
  ownerOpenId: 'ou_7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f',
  ownerName: '许宁',
  memberCount: 9,
  bitableAppToken: 'bascnDemoWebsite',
  bitableTaskTableId: 'tblDemoWebsiteTasks',
  bitableBriefTableId: 'tblDemoWebsiteBriefs',
  bitableUrl: 'https://demo.feishu.cn/base/bascnDemoWebsite?table=tblDemoWebsiteTasks',
  source: 'bot',
  joinedAt: iso(-12 * 24),
  lastActivityAt: iso(-5),
  lastBriefAt: prevSaturday.toISOString(),
  lastSyncedAt: iso(-0.4),
  settingsJson: {},
  createdBy: 'admin',
  updatedBy: 'admin',
});
ids.groups.push(groupB.id);
console.log('groupB', groupB.id);

// ---------------------------------------------------------------------------
// 任务
// ---------------------------------------------------------------------------
const owner = {
  chen: { ownerName: '陈墨', ownerOpenId: 'ou_11aa22bb33cc44dd55ee66ff77aa88bb' },
  zhou: { ownerName: '周航', ownerOpenId: 'ou_22bb33cc44dd55ee66ff77aa88bb99cc' },
  lin: { ownerName: '林晓', ownerOpenId: 'ou_3f9a1c2d4e5f6a7b8c9d0e1f2a3b4c5d' },
  su: { ownerName: '苏晴', ownerOpenId: 'ou_44dd55ee66ff77aa88bb99cc00dd11ee' },
  xu: { ownerName: '许宁', ownerOpenId: 'ou_7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f' },
  shen: { ownerName: '沈遥', ownerOpenId: 'ou_55ee66ff77aa88bb99cc00dd11ee22ff' },
};

async function addTask(group, fields) {
  const taskNo = `T-${fields._no}`;
  delete fields._no;
  const row = await insert('FSPM/project/TaskInsertOne', {
    taskNo,
    groupId: group.id,
    chatId: group.chatId,
    status: 'todo',
    priority: 'medium',
    progress: 0,
    sourceType: 'chat',
    reminderStage: 'none',
    archiveStatus: 'none',
    tagsJson: { items: [] },
    createdByType: 'ai',
    ...owner.lin,
    ...fields,
  });
  ids.tasks.push(row.id);
  return row;
}

const task1 = await addTask(groupA, {
  _no: '1201',
  title: '发布前最终回归测试',
  description: '覆盖登录、下单、支付与消息通知四条核心链路，重点验证本次改动涉及的边界场景。',
  ...owner.chen,
  status: 'in_progress',
  priority: 'high',
  startAt: iso(-48),
  dueAt: iso(18),
  progress: 72,
  sourceType: 'chat',
  sourceRef: 'om_demo_1201',
  sourceExcerpt: '大家把回归范围再对一下，明天下午前要给结论；陈墨牵头，重点看支付回调。',
  bitableRecordId: 'recDemoStar1201',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['发布', '质量'] },
  lastSyncedAt: iso(-0.2),
  updatedBy: 'ai_pm',
});

const task2 = await addTask(groupA, {
  _no: '1202',
  title: '压测报告评审与容量结论',
  description: '确认压测中发现的写入延迟抖动是否由数据库连接池配置导致，输出扩容建议。',
  ...owner.zhou,
  status: 'blocked',
  priority: 'urgent',
  startAt: iso(-96),
  dueAt: iso(-24),
  progress: 45,
  sourceType: 'meeting',
  sourceRef: 'meeting_demo_1202',
  sourceExcerpt: '压测发现写入延迟抖动，需要基础设施组确认是否扩容；周航负责跟进评审结论。',
  bitableRecordId: 'recDemoStar1202',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['风险', '性能'] },
  lastSyncedAt: iso(-0.2),
  updatedBy: 'ai_pm',
});

const task3 = await addTask(groupA, {
  _no: '1203',
  title: '发布公告与客户通知定稿',
  description: '完成对外发布公告、重点客户定向通知邮件与站内信文案，法务与市场确认后定稿。',
  ...owner.lin,
  status: 'todo',
  priority: 'medium',
  startAt: iso(24),
  dueAt: iso(72),
  progress: 10,
  sourceType: 'chat',
  sourceRef: 'om_demo_1203',
  sourceExcerpt: '公告初稿我来起草，周三前给到大家确认；重点客户名单从 CRM 里拉。',
  bitableRecordId: 'recDemoStar1203',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['发布', '文案'] },
  lastSyncedAt: iso(-0.2),
  updatedBy: 'ai_pm',
});

const task4 = await addTask(groupA, {
  _no: '1204',
  title: '发布演练与回滚预案确认',
  description: '按发布清单做一次桌面演练，确认回滚触发条件、负责人和通信模板。',
  ...owner.chen,
  status: 'todo',
  priority: 'high',
  startAt: iso(48),
  dueAt: iso(120),
  progress: 0,
  sourceType: 'meeting',
  sourceRef: 'meeting_demo_1204',
  sourceExcerpt: '发布前要安排一次完整演练，特别是回滚步骤；陈墨和运维一起过一遍。',
  bitableRecordId: 'recDemoStar1204',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['发布', '风险'] },
  lastSyncedAt: iso(-0.2),
  updatedBy: 'ai_pm',
});

const task5 = await addTask(groupA, {
  _no: '1205',
  title: '核心链路埋点验收',
  description: '核对核心转化漏斗 12 个埋点字段与看板口径，确认告警阈值生效。',
  ...owner.su,
  status: 'done',
  priority: 'medium',
  startAt: iso(-120),
  dueAt: iso(-24),
  completedAt: iso(-3),
  progress: 100,
  sourceType: 'chat',
  sourceRef: 'om_demo_1205',
  sourceExcerpt: '埋点已经全部上线，麻烦苏晴今天走一遍验收。',
  bitableRecordId: 'recDemoStar1205',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  archiveStatus: 'retained',
  resultNote: '核心 12 个埋点已验收通过，看板与告警正常。',
  tagsJson: { items: ['数据', '验收'] },
  lastSyncedAt: iso(-2),
  updatedBy: 'ai_pm',
});

const task6 = await addTask(groupA, {
  _no: '1206',
  title: '帮助中心 FAQ 与客服话术更新',
  description: '补充新版本功能说明、常见问题与客服应答话术，并同步到帮助中心。',
  ...owner.lin,
  status: 'done',
  priority: 'low',
  startAt: iso(-144),
  dueAt: iso(-48),
  completedAt: iso(-50),
  progress: 100,
  sourceType: 'chat',
  sourceRef: 'om_demo_1206',
  sourceExcerpt: 'FAQ 已经整理好，客服同学也确认过话术，今天可以关单。',
  bitableRecordId: 'recDemoStar1206',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  archiveStatus: 'retained',
  resultNote: 'FAQ 18 条、客服话术 6 条已上线。',
  tagsJson: { items: ['文档', '客户成功'] },
  lastSyncedAt: iso(-50),
  updatedBy: 'ai_pm',
});

// ---------------------------------------------------------------------------
// 归档批次 + 两个已归档任务
// ---------------------------------------------------------------------------
const batchKey = `ARCHIVE-${now.subtract(1, 'day').format('YYYYMMDD')}-030000-demo`;
const archiveRelPath = `${now.format('YYYY')}/${now.format('MM')}/archive-${batchKey}.jsonl`;
const archiveAbsPath = path.join(ARCHIVE_DIR, archiveRelPath);
fs.mkdirSync(path.dirname(archiveAbsPath), { recursive: true });

const archiveSnapshots = [
  {
    archivedAt: iso(-27),
    taskNo: 'T-1207',
    title: '灰度名单与放量策略确认',
    ownerName: '周航',
    ownerOpenId: owner.zhou.ownerOpenId,
    completedAt: iso(-32 * 24),
    resultNote: '首批 50 家灰度客户名单已确认，放量节奏按 10% → 30% → 100% 分三批。',
    sourceExcerpt: '灰度名单已经和销售对齐，先放 50 家，周三看指标再决定下一步。',
    bitableRecordId: 'recDemoStar1207',
    tags: ['发布', '灰度'],
  },
  {
    archivedAt: iso(-27),
    taskNo: 'T-1208',
    title: '旧版接口下线与文档迁移',
    ownerName: '苏晴',
    ownerOpenId: owner.su.ownerOpenId,
    completedAt: iso(-36 * 24),
    resultNote: '旧版 6 个接口已下线并完成调用方迁移，API 文档已更新。',
    sourceExcerpt: '旧接口调用方都确认迁移完了，可以走下线流程。',
    bitableRecordId: 'recDemoStar1208',
    tags: ['技术', '迁移'],
  },
];
const jsonl = archiveSnapshots.map((snap) => JSON.stringify({ manifestVersion: 1, batchKey, ...snap })).join('\n') + '\n';
fs.writeFileSync(archiveAbsPath, jsonl, 'utf8');
const fileSha256 = crypto.createHash('sha256').update(jsonl, 'utf8').digest('hex');
const fileSize = Buffer.byteLength(jsonl, 'utf8');
const manifest = {
  manifestVersion: 1,
  batchKey,
  generatedAt: localIso(-1, 3, 1),
  timezone: TZ,
  retentionDays: 30,
  taskCount: archiveSnapshots.length,
  fileCount: 1,
  algorithm: 'sha256',
  sha256: fileSha256,
  files: [{ path: archiveRelPath, sha256: fileSha256, count: archiveSnapshots.length, tasks: archiveSnapshots.map((s2) => ({ id: s2.taskNo, taskNo: s2.taskNo, title: s2.title })) }],
};
ids.files.push(path.relative(ROOT, archiveAbsPath).split(path.sep).join('/'));

const batch = await insert('FSPM/archive/ArchiveBatchInsertOne', {
  batchKey,
  status: 'completed',
  scope: 'all',
  groupName: '「星火计划」产品发布',
  taskCount: archiveSnapshots.length,
  fileCount: 1,
  fileName: `archive-${batchKey}.jsonl`,
  filePath: archiveRelPath,
  fileSha256,
  fileSize,
  manifestJson: manifest,
  deletedBitableCount: 2,
  deleteFailedCount: 0,
  errorMessage: '',
  startedAt: localIso(-1, 3, 0),
  finishedAt: localIso(-1, 3, 1),
  triggeredBy: 'schedule',
  createdBy: 'scheduler',
});
ids.batches.push(batch.id);

const task7 = await addTask(groupA, {
  _no: '1207',
  title: '灰度名单与放量策略确认',
  description: '与销售运营确认首批灰度客户名单及分批放量节奏。',
  ...owner.zhou,
  status: 'done',
  priority: 'high',
  startAt: iso(-40 * 24),
  dueAt: iso(-28 * 24),
  completedAt: iso(-32 * 24),
  progress: 100,
  sourceType: 'chat',
  sourceRef: 'om_demo_1207',
  sourceExcerpt: '灰度名单已经和销售对齐，先放 50 家，周三看指标再决定下一步。',
  bitableRecordId: 'recDemoStar1207',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  archiveStatus: 'archived',
  archiveBatchId: batchKey,
  archivedAt: localIso(-1, 3, 1),
  archiveFilePath: archiveRelPath,
  archiveSha256: fileSha256,
  resultNote: archiveSnapshots[0].resultNote,
  tagsJson: { items: archiveSnapshots[0].tags },
  lastSyncedAt: localIso(-1, 3, 1),
  updatedBy: 'scheduler',
});

const task8 = await addTask(groupA, {
  _no: '1208',
  title: '旧版接口下线与文档迁移',
  description: '下线旧版 6 个接口，完成调用方迁移与 API 文档更新。',
  ...owner.su,
  status: 'done',
  priority: 'medium',
  startAt: iso(-45 * 24),
  dueAt: iso(-32 * 24),
  completedAt: iso(-36 * 24),
  progress: 100,
  sourceType: 'meeting',
  sourceRef: 'meeting_demo_1208',
  sourceExcerpt: '旧接口调用方都确认迁移完了，可以走下线流程。',
  bitableRecordId: 'recDemoStar1208',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  archiveStatus: 'archived',
  archiveBatchId: batchKey,
  archivedAt: localIso(-1, 3, 1),
  archiveFilePath: archiveRelPath,
  archiveSha256: fileSha256,
  resultNote: archiveSnapshots[1].resultNote,
  tagsJson: { items: archiveSnapshots[1].tags },
  lastSyncedAt: localIso(-1, 3, 1),
  updatedBy: 'scheduler',
});

await addTask(groupA, {
  _no: '1209',
  title: '旧版数据看板改版评审',
  description: '原计划评审旧版看板改版方案，因优先级调整取消。',
  ...owner.lin,
  status: 'cancelled',
  priority: 'low',
  startAt: iso(-10 * 24),
  dueAt: iso(-8 * 24),
  progress: 0,
  sourceType: 'chat',
  sourceRef: 'om_demo_1209',
  sourceExcerpt: '看板改版先缓一缓，这一版聚焦发布，不纳入范围。',
  bitableRecordId: 'recDemoStar1209',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['已取消'] },
  lastSyncedAt: iso(-8 * 24),
  updatedBy: 'ai_pm',
});

// Group B tasks
const task10 = await addTask(groupB, {
  _no: '2201',
  title: '首页视觉稿终审',
  description: '完成首页首屏、产品价值区与客户案例区的视觉终审，输出交付标注。',
  ...owner.xu,
  status: 'in_progress',
  priority: 'high',
  startAt: iso(-48),
  dueAt: iso(48),
  progress: 60,
  sourceType: 'chat',
  sourceRef: 'om_demo_2201',
  sourceExcerpt: '首屏主视觉再收一版，周三终审后冻结设计稿，许宁负责。',
  bitableRecordId: 'recDemoWeb2201',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['设计'] },
  lastSyncedAt: iso(-0.4),
  updatedBy: 'ai_pm',
});

const task11 = await addTask(groupB, {
  _no: '2202',
  title: '设计规范同步到组件库',
  description: '把新版色彩、字体、间距与圆角规范同步到前端组件库，并发布 v2 版本。',
  ...owner.shen,
  status: 'in_progress',
  priority: 'medium',
  startAt: iso(-24),
  dueAt: iso(20),
  progress: 35,
  sourceType: 'meeting',
  sourceRef: 'meeting_demo_2202',
  sourceExcerpt: '组件库这周四之前要能给出可用的版本，沈遥牵头，先覆盖按钮、表单和卡片。',
  bitableRecordId: 'recDemoWeb2202',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['研发', '设计系统'] },
  lastSyncedAt: iso(-0.4),
  updatedBy: 'ai_pm',
});

await addTask(groupB, {
  _no: '2203',
  title: '改版文案与 SEO 元信息',
  description: '完成各页面标题、描述、关键词与 OG 信息，校对中英文版本。',
  ...owner.shen,
  status: 'todo',
  priority: 'low',
  startAt: iso(72),
  dueAt: iso(8 * 24),
  progress: 0,
  sourceType: 'chat',
  sourceRef: 'om_demo_2203',
  sourceExcerpt: '文案和 SEO 字段可以并行准备，等视觉定稿后统一校对。',
  bitableRecordId: 'recDemoWeb2203',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  tagsJson: { items: ['内容', 'SEO'] },
  lastSyncedAt: iso(-0.4),
  updatedBy: 'ai_pm',
});

await addTask(groupB, {
  _no: '2204',
  title: '旧版页面下线清单',
  description: '梳理 3.0 上线后需要下线的旧版页面与跳转规则，避免死链。',
  ...owner.xu,
  status: 'done',
  priority: 'medium',
  startAt: iso(-120),
  dueAt: iso(-72),
  completedAt: iso(-5 * 24),
  progress: 100,
  sourceType: 'meeting',
  sourceRef: 'meeting_demo_2204',
  sourceExcerpt: '旧页面清单和 301 跳转规则已经对齐，可以按清单执行。',
  bitableRecordId: 'recDemoWeb2204',
  createdByType: 'ai',
  createdByName: 'AI 项目经理',
  archiveStatus: 'retained',
  resultNote: '确认下线 14 个旧页面，301 跳转规则已交付研发。',
  tagsJson: { items: ['官网', '迁移'] },
  lastSyncedAt: iso(-5 * 24),
  updatedBy: 'ai_pm',
});

// ---------------------------------------------------------------------------
// 周报
// ---------------------------------------------------------------------------
const briefA = await insert('FSPM/project/WeeklyBriefInsertOne', {
  briefKey: `weekly:${groupA.id}:demo-week-1`,
  groupId: groupA.id,
  chatId: groupA.chatId,
  groupName: groupA.projectName,
  weekStart,
  weekEnd,
  title: `第 51 周项目周报｜${groupA.projectName}`,
  content: `## 本周进展\n- 完成核心链路埋点验收、帮助中心 FAQ 更新\n- 最终回归测试完成 72%，压测报告待基础设施组确认\n\n## 风险与阻塞\n- 压测写入延迟抖动，容量结论尚未闭环（@周航）\n\n## 下周计划\n- 周二完成回归测试，周四发布演练，周五发布公告定稿`,
  summaryJson: { completed: 2, inProgress: 2, overdue: 1, nextWeek: 2 },
  status: 'sent',
  messageId: 'om_demo_brief_star_001',
  generatedAt: prevSaturday.toISOString(),
  sentAt: prevSaturday.add(8, 'second').toISOString(),
  errorMessage: '',
  triggeredBy: 'schedule',
      modelUsed: 'deepseek-flash',
});
ids.briefs.push(briefA.id);

const briefB = await insert('FSPM/project/WeeklyBriefInsertOne', {
  briefKey: `weekly:${groupB.id}:demo-week-1`,
  groupId: groupB.id,
  chatId: groupB.chatId,
  groupName: groupB.projectName,
  weekStart,
  weekEnd,
  title: `第 51 周项目周报｜${groupB.projectName}`,
  content: `## 本周进展\n- 首页视觉稿完成第二版，等待终审\n- 旧版页面下线清单已确认\n\n## 下周计划\n- 周三视觉终审；周四组件库 v2 可用`,
  summaryJson: { completed: 1, inProgress: 2, overdue: 0, nextWeek: 2 },
  status: 'sent',
  messageId: 'om_demo_brief_web_001',
  generatedAt: prevSaturday.toISOString(),
  sentAt: prevSaturday.add(10, 'second').toISOString(),
  errorMessage: '',
  triggeredBy: 'schedule',
      modelUsed: 'deepseek-flash',
});
ids.briefs.push(briefB.id);

// ---------------------------------------------------------------------------
// 运行记录
// ---------------------------------------------------------------------------
const runs = [
  {
    jobKey: `weekly_brief:${groupA.id}:demo-week-1`,
    jobType: 'weekly_brief',
    status: 'succeeded',
    groupId: groupA.id,
    chatId: groupA.chatId,
    groupName: groupA.projectName,
    scheduledFor: prevSaturday.toISOString(),
    startedAt: prevSaturday.toISOString(),
    finishedAt: prevSaturday.add(8, 'second').toISOString(),
    durationMs: 8260,
    attempt: 1,
    triggeredBy: 'schedule',
    summary: '已生成并发送第 51 周项目简报，包含 2 项完成与 1 项风险',
    errorMessage: '',
    detailsJson: { briefId: briefA.id, messageId: 'om_demo_brief_star_001' },
  },
  {
    jobKey: `weekly_brief:${groupB.id}:demo-week-1`,
    jobType: 'weekly_brief',
    status: 'succeeded',
    groupId: groupB.id,
    chatId: groupB.chatId,
    groupName: groupB.projectName,
    scheduledFor: prevSaturday.toISOString(),
    startedAt: prevSaturday.add(2, 'second').toISOString(),
    finishedAt: prevSaturday.add(12, 'second').toISOString(),
    durationMs: 10120,
    attempt: 1,
    triggeredBy: 'schedule',
    summary: '已生成并发送第 51 周项目简报',
    errorMessage: '',
    detailsJson: { briefId: briefB.id, messageId: 'om_demo_brief_web_001' },
  },
  {
    jobKey: `archive_completed:2026-12-20`,
    jobType: 'archive_completed',
    status: 'succeeded',
    groupId: groupA.id,
    chatId: groupA.chatId,
    groupName: groupA.projectName,
    scheduledFor: localIso(-1, 3, 0),
    startedAt: localIso(-1, 3, 0),
    finishedAt: localIso(-1, 3, 1),
    durationMs: 41200,
    attempt: 1,
    triggeredBy: 'schedule',
    summary: '归档 2 条已完成任务：本地备份校验通过，已删除多维表格记录 2 条',
    errorMessage: '',
    detailsJson: { batchKey, taskCount: 2, fileSha256, deletedBitableCount: 2, deleteFailedCount: 0 },
  },
  {
    jobKey: `expiry_reminder:${groupA.id}:${task1.id}:lead`,
    jobType: 'expiry_reminder',
    status: 'succeeded',
    groupId: groupA.id,
    chatId: groupA.chatId,
    groupName: groupA.projectName,
    scheduledFor: iso(-2),
    startedAt: iso(-2),
    finishedAt: iso(-1.99),
    durationMs: 2200,
    attempt: 1,
    triggeredBy: 'schedule',
    summary: '已在群内 @陈墨 提醒：发布前最终回归测试将在 18 小时后到期',
    errorMessage: '',
    detailsJson: { taskId: task1.id, taskNo: task1.taskNo, ownerOpenId: owner.chen.ownerOpenId },
  },
  {
    jobKey: `bitable_sync:${groupA.id}:demo`,
    jobType: 'bitable_sync',
    status: 'succeeded',
    groupId: groupA.id,
    chatId: groupA.chatId,
    groupName: groupA.projectName,
    scheduledFor: iso(-1),
    startedAt: iso(-1),
    finishedAt: iso(-0.98),
    durationMs: 1840,
    attempt: 1,
    triggeredBy: 'schedule',
    summary: '同步多维表格变更 1 条：压测报告评审与容量结论 → 阻塞',
    errorMessage: '',
    detailsJson: { updated: 1, changedFields: ['status'] },
  },
];
for (const row of runs) {
  const inserted = await insert('FSPM/ops/JobRunInsertOne', row);
  ids.runs.push(inserted.id);
}

// ---------------------------------------------------------------------------
// 演示审计（真实运行会由 BFF 写入；这里模拟管理员操作后的轨迹）
// ---------------------------------------------------------------------------
const audits = [
  {
    actorType: 'admin', actorName: 'admin', action: 'group.create', targetType: 'group', targetId: groupA.id, targetLabel: groupA.projectName,
    summary: '接入项目群「星火计划」产品发布', detailJson: { chatId: groupA.chatId, projectName: groupA.projectName }, ip: '127.0.0.1',
  },
  {
    actorType: 'admin', actorName: 'admin', action: 'group.create', targetType: 'group', targetId: groupB.id, targetLabel: groupB.projectName,
    summary: '接入项目群「官网 3.0 改版」', detailJson: { chatId: groupB.chatId, projectName: groupB.projectName }, ip: '127.0.0.1',
  },
  {
    actorType: 'admin', actorName: 'admin', action: 'config.update', targetType: 'config', targetId: 'default', targetLabel: '系统配置',
    summary: '更新配置：虚拟项目经理名称、周报与提醒策略', detailJson: { changedKeys: ['botName', 'weeklyBriefEnabled', 'reminderLeadHours'] }, ip: '127.0.0.1',
  },
  {
    actorType: 'admin', actorName: 'admin', action: 'group.ping', targetType: 'group', targetId: groupA.id, targetLabel: groupA.projectName,
    summary: '向群组发送测试消息', detailJson: { chatId: groupA.chatId, messageId: 'om_demo_ping_001' }, ip: '127.0.0.1',
  },
];
for (const row of audits) {
  const inserted = await insert('FSPM/ops/AuditLogInsertOne', row);
  ids.auditLogs.push(inserted.id);
}

fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
fs.writeFileSync(STATE_FILE, JSON.stringify(ids, null, 2) + '\n', 'utf8');
console.log(`\n演示数据已生成：${ids.groups.length} 群组 / ${ids.tasks.length} 任务 / ${ids.batches.length} 归档批次 / ${ids.briefs.length} 周报 / ${ids.runs.length} 运行记录 / ${ids.auditLogs.length} 审计`);
console.log('演示记录 ID 已写入 .state/demo-ids.json；真实交付前请运行 pnpm demo:clean。');
