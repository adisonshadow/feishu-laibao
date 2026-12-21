#!/usr/bin/env node
// 群组管理 API 生命周期测试：新增 → 查重 → 详情 → 编辑/暂停 → 非法校验 → 清理。
// 使用 BFF 真实接口 + EADAF 应用 Token 清理测试群组与产生的审计记录；不改动演示数据。
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { EadafClient, tokenForApplication } from './eadaf-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = {};
for (const raw of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i < 1) continue;
  let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, i).trim()] = v;
}
const base = (env.APP_BASE_URL || 'http://127.0.0.1:6099').replace(/\/+$/, '');
const results = [];
function expect(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${!ok && detail ? ` — ${detail}` : ''}`);
}
let cookie = '';
async function call(method, p, body) {
  const r = await fetch(`${base}${p}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const sc = r.headers.getSetCookie?.() || [];
  if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: r.status, json, text };
}

const appToken = await tokenForApplication({ baseUrl: env.EADAF_API_BASE, applicationId: env.EADAF_APP_ID, appSecret: env.EADAF_APP_SECRET });
const eadaf = new EadafClient({ baseUrl: env.EADAF_API_BASE, token: appToken, label: 'APP' });

const suffix = Math.random().toString(36).slice(2, 10);
const chatId = `oc_qa${suffix}${Math.random().toString(36).slice(2, 12)}`;
let groupId = null;
let auditBefore = new Set();

async function auditIds() {
  const data = await eadaf.findData('FSPM/ops/AuditLogFind', { limit: 100 });
  return new Set((data.items || []).map((x) => x.id));
}

try {
  if (String(env.ALLOW_DEV_LOGIN || '').toLowerCase() !== '1' && String(env.ALLOW_DEV_LOGIN || '').toLowerCase() !== 'true') {
    throw new Error('来报已启用 EADAF 单点登录；本自动测试需在本机 ALLOW_DEV_LOGIN=1 环境运行');
  }
  const login = await call('POST', '/api/auth/dev-login', {});
  expect('本地 dev-login 登录', login.status === 200);
  auditBefore = await auditIds();

  const create = await call('POST', '/api/admin/groups', {
    chatId,
    name: 'QA 临时项目群',
    projectName: '[QA] 临时项目群',
    description: '自动化测试，完成后自动清理',
    adminOpenIds: ['ou_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
    ownerName: '测试管理员',
    bitableUrl: 'https://example.feishu.cn/base/bascnQaTemporary',
  });
  groupId = create.json?.data?.id || null;
  expect('POST /groups 创建成功（201）', create.status === 201 && Boolean(groupId), `status=${create.status} ${create.text.slice(0, 200)}`);
  expect('新建群组 chatId/项目名/管理员/统计正确', create.json?.data?.chatId === chatId && create.json?.data?.projectName === '[QA] 临时项目群' && create.json?.data?.adminOpenIds?.[0] === 'ou_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' && create.json?.data?.stats?.totalTasks === 0);

  const dup = await call('POST', '/api/admin/groups', { chatId });
  expect('重复 chatId 返回 409 CHAT_ID_EXISTS', dup.status === 409 && dup.json?.error?.code === 'CHAT_ID_EXISTS', `status=${dup.status}`);

  const list = await call('GET', '/api/admin/groups');
  expect('列表包含新群组', list.status === 200 && list.json?.data?.items?.some((g) => g.id === groupId));

  const detail = await call('GET', `/api/admin/groups/${groupId}`);
  expect('群组详情可读取', detail.status === 200 && detail.json?.data?.group?.chatId === chatId && Array.isArray(detail.json?.data?.tasks));

  const patch = await call('PATCH', `/api/admin/groups/${groupId}`, { projectName: '[QA] 临时项目群（已编辑）', status: 'paused', adminOpenIds: [] });
  expect('PATCH 群组更新成功并生效', patch.status === 200 && patch.json?.data?.status === 'paused' && patch.json?.data?.projectName === '[QA] 临时项目群（已编辑）' && patch.json?.data?.adminOpenIds?.length === 0, `status=${patch.status}`);

  const badStatus = await call('PATCH', `/api/admin/groups/${groupId}`, { status: 'deleted' });
  expect('非法状态被拒绝（400）', badStatus.status === 400 && badStatus.json?.error?.code === 'VALIDATION_ERROR');

  const badChat = await call('POST', '/api/admin/groups', { chatId: 'not-a-chat-id' });
  expect('非法 chat_id 被拒绝（400）', badChat.status === 400 && badChat.json?.error?.code === 'VALIDATION_ERROR');

  const missing = await call('GET', '/api/admin/groups/00000000-0000-4000-8000-000000000000');
  expect('不存在的群组返回 404', missing.status === 404 && missing.json?.error?.code === 'GROUP_NOT_FOUND', `status=${missing.status}`);

  // 若飞书尚未配置，验证 ping 的引导错误；若已配置则跳过（不向真实群发测试消息）。
  const cfg = await call('GET', '/api/admin/config');
  if (!cfg.json?.data?.status?.feishuReady) {
    const ping = await call('POST', `/api/admin/groups/${groupId}/ping`, {});
    expect('未配置飞书时 ping 返回 409 FEISHU_NOT_CONFIGURED', ping.status === 409 && ping.json?.error?.code === 'FEISHU_NOT_CONFIGURED');
  }
} catch (error) {
  expect('测试执行无异常', false, error.message);
} finally {
  try {
    const after = await auditIds();
    if (groupId) await eadaf.deleteData('FSPM/project/GroupDeleteOne', groupId);
    for (const id of after) {
      if (!auditBefore.has(id)) await eadaf.deleteData('FSPM/ops/AuditLogDeleteOne', id);
    }
    console.log('已清理 QA 临时群组与本次产生的审计记录。');
  } catch (error) {
    console.warn('清理 QA 数据失败：', error.message, 'groupId=', groupId);
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n群组生命周期测试：${results.length - failed.length}/${results.length} 通过`);
if (failed.length) process.exitCode = 1;
