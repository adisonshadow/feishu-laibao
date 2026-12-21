#!/usr/bin/env node
// 对运行中的 BFF 做端到端冒烟验证（管理员登录 → 配置 → 模型测试 → 列表/详情/导出 → 退出）。
// 用法：node scripts/smoke-admin.mjs [baseUrl]
// 会读取 .env 里的管理员凭据；绝不打印密码/密钥/Token。可能创建少量审计记录与更新最近测试快照。
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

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
const base = (process.argv[2] || env.APP_BASE_URL || 'http://127.0.0.1:6099').replace(/\/+$/, '');
const isLoopback = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(base);
const devLoginEnabled = ['1', 'true', 'yes', 'on'].includes(String(env.ALLOW_DEV_LOGIN || '').toLowerCase()) && isLoopback;

let cookie = '';
const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
}
function expect(name, condition, detail = '') {
  record(name, Boolean(condition), condition ? '' : detail);
  return Boolean(condition);
}

function parseCookies(setCookies) {
  if (!setCookies?.length) return;
  cookie = setCookies.map((item) => item.split(';')[0]).join('; ');
}

async function call(method, urlPath, { body, headers = {}, expectStatus, raw = false } = {}) {
  const h = {
    Accept: 'application/json',
    ...(cookie ? { Cookie: cookie } : {}),
    ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' } : {}),
    ...headers,
  };
  let response;
  try {
    response = await fetch(`${base}${urlPath}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    throw new Error(`请求失败 ${method} ${urlPath}：${error.message}`);
  }
  parseCookies(response.headers.getSetCookie?.());
  let payload = null;
  let text = '';
  if (raw) {
    const buf = Buffer.from(await response.arrayBuffer());
    text = buf.toString('utf8');
  } else {
    text = await response.text();
    try { payload = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  }
  if (expectStatus) {
    expect(`${method} ${urlPath} → HTTP ${expectStatus}`, response.status === expectStatus, `实际 HTTP ${response.status}: ${text.slice(0, 200)}`);
  } else if (!response.ok) {
    record(`${method} ${urlPath} 成功`, false, `HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
  return { status: response.status, json: payload, text, buf: raw ? Buffer.from(text, 'utf8') : null, headers: response.headers };
}

async function main() {
  console.log(`\n冒烟验证目标：${base}\n`);

  // 健康与鉴权
  {
    const r = await call('GET', '/healthz');
    expect('健康检查可用', r.status === 200 && r.json?.ok === true && r.json?.eadaf?.reachable === true, `status=${r.status}`);
    const me = await call('GET', '/api/auth/me');
    expect('未登录 /api/auth/me 返回 authenticated=false', me.status === 200 && me.json?.data?.authenticated === false);
    await call('GET', '/api/admin/dashboard', { expectStatus: 401 });
    // call() 默认会带 X-Requested-With；这里显式清空以验证 CSRF 中间件。
    const csrf = await call('POST', '/api/auth/logout', { body: {}, headers: { 'X-Requested-With': '' }, expectStatus: 403 });
    expect('缺少 X-Requested-With 的写请求被拒绝', csrf.status === 403 && csrf.json?.error?.code === 'CSRF_REQUIRED', `status=${csrf.status}`);
  }

  // 登录
  {
    if (!devLoginEnabled) {
      console.error('来报已启用 EADAF 单点登录，自动冒烟需在本机 ALLOW_DEV_LOGIN=1（127.0.0.1/localhost）环境下运行。');
      process.exit(2);
    }
    const login = await call('POST', '/api/auth/dev-login', { body: {}, expectStatus: 200 });
    expect('本地 dev-login 成功并拿到 HttpOnly Cookie', Boolean(cookie) && Boolean(login.json?.data?.user?.username));
    expect(
      'dev-login 响应不回显密钥',
      !JSON.stringify(login.json || {}).includes(env.DEEPSEEK_API_KEY || '__never__') &&
        !JSON.stringify(login.json || {}).includes(env.EADAF_APP_SECRET || '__never__'),
    );
    const me = await call('GET', '/api/auth/me');
    expect('已登录会话有效', me.json?.data?.authenticated === true && me.json?.data?.user?.role === 'admin');
  }

  // 配置
  let feishuReady = false;
  {
    const cfgRes = await call('GET', '/api/admin/config', { expectStatus: 200 });
    const cfg = cfgRes.json?.data;
    feishuReady = Boolean(cfg?.status?.feishuReady);
    expect('配置接口返回模型/飞书/规则/状态', Boolean(cfg?.config?.model && cfg?.config?.feishu && cfg?.config?.rules && cfg?.status?.steps?.length === 4));
    expect('默认 DeepSeek Key 已配置且只显示掩码', cfg?.config?.model?.hasApiKey === true && /…|•/.test(cfg?.config?.model?.apiKeyMask || ''));
    const leaked =
      (env.DEEPSEEK_API_KEY && JSON.stringify(cfgRes.json).includes(env.DEEPSEEK_API_KEY)) ||
      (env.EADAF_APP_SECRET && JSON.stringify(cfgRes.json).includes(env.EADAF_APP_SECRET)) ||
      JSON.stringify(cfgRes.json).includes('Cipher');
    expect('配置响应不泄露明文密钥/密文字段', !leaked);
    expect('飞书事件回调路径已公布', cfg?.runtime?.eventCallbackPath === '/api/feishu/events');

    // 保存一次同样的基础字段，验证 PUT 与密钥留空不变
    const { config } = cfg;
    const put = await call('PUT', '/api/admin/config', {
      body: {
        botName: config.botName,
        timezone: config.timezone,
        promptGuidance: config.promptGuidance,
        modelProvider: config.model.provider,
        modelName: config.model.model,
        modelBaseUrl: config.model.baseUrl,
        modelTemperature: config.model.temperature,
        modelMaxTokens: config.model.maxTokens,
        feishuAppId: config.feishu.appId,
        feishuDomain: config.feishu.domain,
        weeklyBriefEnabled: config.rules.weeklyBriefEnabled,
        reminderEnabled: config.rules.reminderEnabled,
        reminderLeadHours: config.rules.reminderLeadHours,
        archiveEnabled: config.rules.archiveEnabled,
        archiveRetentionDays: config.rules.archiveRetentionDays,
      },
      expectStatus: 200,
    });
    expect('保存配置后模型 Key 保持已配置（留空不变）', put.json?.data?.config?.model?.hasApiKey === true);
    expect('保存配置不泄露密钥', !JSON.stringify(put.json || {}).includes(env.DEEPSEEK_API_KEY || '__never__'));

    const modelTest = await call('POST', '/api/admin/config/test-model', { body: {}, expectStatus: 200 });
    expect('DeepSeek 连通性测试成功', modelTest.json?.data?.ok === true && Boolean(modelTest.json?.data?.model), modelTest.json?.data?.message);
    const feishuTest = await call('POST', '/api/admin/config/test-feishu', { body: {}, expectStatus: 200 });
    expect('飞书测试接口可调用并返回结构', typeof feishuTest.json?.data?.ok === 'boolean' && typeof feishuTest.json?.data?.message === 'string');
  }

  // 数据读取
  let groups = [];
  let archivedId = null;
  let groupId = null;
  {
    const groupsRes = await call('GET', '/api/admin/groups', { expectStatus: 200 });
    groups = groupsRes.json?.data?.items || [];
    expect('群组列表结构正确', Array.isArray(groups) && typeof groupsRes.json?.data?.summary?.total === 'number');
    expect('群组均有 chat_id 与统计信息', groups.every((g) => typeof g.chatId === 'string' && g.stats && typeof g.stats.totalTasks === 'number'));

    const tasks = await call('GET', '/api/admin/tasks?pageSize=20&sort=due_asc', { expectStatus: 200 });
    const t = tasks.json?.data;
    expect('任务列表分页/计数结构正确', Boolean(t?.pagination && t?.counts && Array.isArray(t?.items)));
    expect('任务包含派生字段（dueState/archiveStatus）', (t?.items || []).every((x) => typeof x.dueState === 'string' && typeof x.archiveStatus === 'string'));

    const archives = await call('GET', '/api/admin/archives', { expectStatus: 200 });
    const a = archives.json?.data;
    expect('存档列表/汇总结构正确', Boolean(a?.pagination && a?.summary && Array.isArray(a?.items)));
    expect('存档仅包含已完成任务', (a?.items || []).every((x) => x.status === 'done'));
    archivedId = (a?.items || []).find((x) => x.archiveStatus === 'archived')?.id || null;

    const dash = await call('GET', '/api/admin/dashboard', { expectStatus: 200 });
    const d = dash.json?.data;
    expect('总览聚合结构完整', Boolean(d?.stats && d?.distribution?.length === 5 && Array.isArray(d?.upcoming) && d?.config?.steps?.length === 4));
    expect(
      '总览统计与群组/分布自洽',
      d?.stats?.groups === groups.length &&
        (d?.stats?.activeTasks || 0) >= (d?.stats?.dueSoonTasks || 0) + (d?.stats?.overdueTasks || 0) &&
        (d?.distribution || []).reduce((sum, x) => sum + x.count, 0) ===
          (d?.stats?.activeTasks || 0) + (d?.stats?.retainedTasks || 0) + (d?.stats?.archivedTasks || 0) + ((d?.distribution || []).find((x) => x.status === 'cancelled')?.count || 0),
    );

    const automation = await call('GET', '/api/admin/automation', { expectStatus: 200 });
    expect('自动化接口包含 4 个计划与运行/批次/周报', automation.json?.data?.schedules?.length === 4 && Array.isArray(automation.json?.data?.runs) && Array.isArray(automation.json?.data?.batches));
    expect('自动化计划明确标注阶段二', automation.json?.data?.schedules?.every((s) => s.stage === 'planned'));

    const audit = await call('GET', '/api/admin/audit-logs?pageSize=10', { expectStatus: 200 });
    expect('审计日志可读取且不含密钥', Array.isArray(audit.json?.data?.items) && !JSON.stringify(audit.json).includes(env.DEEPSEEK_API_KEY || '__never__'));

    if (groups.length) {
      groupId = groups[0].id;
      const detail = await call('GET', `/api/admin/groups/${groupId}`, { expectStatus: 200 });
      expect('群组详情包含统计、任务、归档与运行', Boolean(detail.json?.data?.group && Array.isArray(detail.json?.data?.tasks) && Array.isArray(detail.json?.data?.recentRuns)));
      if (!feishuReady) {
        const ping = await call('POST', `/api/admin/groups/${groupId}/ping`, { body: { text: '[冒烟] 测试消息' }, expectStatus: 409 });
        expect('未配置飞书时发送测试消息返回 409 引导配置', ping.status === 409 && ping.json?.error?.code === 'FEISHU_NOT_CONFIGURED', `status=${ping.status}`);
      } else {
        // 已配置飞书时不在冒烟里自动向真实群发消息，避免打扰；由管理员在群组页手动验证。
        record('已配置飞书：跳过自动向群发消息（避免打扰）', true);
      }
    }

    if (archivedId) {
      const detail = await call('GET', `/api/admin/archives/${archivedId}`, { expectStatus: 200 });
      const ad = detail.json?.data;
      expect('归档详情含本地备份校验结果', Boolean(ad?.task && ad?.localBackup && typeof ad?.localBackup?.verified === 'boolean'));
      expect('归档批次 fileExists 与本地文件一致', !ad?.archiveBatch || ad.archiveBatch.fileExists === ad.localBackup?.available);
      if (ad?.localBackup?.available) {
        const dl = await call('GET', `/api/admin/archives/${archivedId}/download`, { raw: true });
        expect('本地归档文件可下载', dl.status === 200 && dl.text.length > 0, `status=${dl.status}`);
        const exp = await call('GET', '/api/admin/archives/export?status=archived', { raw: true });
        expect('归档 CSV 可导出（带 BOM 与表头）', exp.status === 200 && exp.headers.get('content-type')?.includes('text/csv') && exp.text.includes('任务编号') && exp.buf?.[0] === 0xef);
      }
    }
  }

  // 退出
  {
    await call('POST', '/api/auth/logout', { body: {}, expectStatus: 200 });
    cookie = '';
    const me = await call('GET', '/api/auth/me');
    expect('退出后会话失效', me.json?.data?.authenticated === false);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n冒烟结果：${results.length - failed.length}/${results.length} 通过${failed.length ? `，${failed.length} 失败` : ''}`);
  if (failed.length) {
    console.error('失败项：');
    for (const f of failed) console.error(`  - ${f.name}${f.detail ? `：${f.detail}` : ''}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`\n冒烟执行异常：${error.message}`);
  process.exitCode = 1;
});
