import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/**
 * 最小官方 E2E 冒烟（EADAF SSO 版）：
 * - 登录守卫 + 点击「使用 EADAF 账号登录」→ 跳转 EADAF 授权页（可对公网运行，无需凭据）；
 * - 本地 ALLOW_DEV_LOGIN=1 时用 /auth/dev-login 跳过 SSO，走查总览/群组/任务/存档/历史对话/自动化/配置/404。
 * 更完整的视觉/边界/故障注入/配置保存与恢复由 QA 报告与 .state/qa 脚本覆盖（不随仓库交付）。
 * 运行：本机 `pnpm test:e2e`（需要 .env ALLOW_DEV_LOGIN=1）；公网只跑登录入口用例（另一条自动跳过）。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENV: Record<string, string> = {};
for (const raw of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i < 1) continue;
  let value = line.slice(i + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  ENV[line.slice(0, i).trim()] = value;
}

const DEEPSEEK_KEY = ENV.DEEPSEEK_API_KEY || '';
const BASE_URL = (process.env.E2E_BASE_URL || 'http://127.0.0.1:6099').replace(/\/+$/, '');
const IS_LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(BASE_URL);
const CAN_DEV_LOGIN = ENV.ALLOW_DEV_LOGIN === '1' && ENV.NODE_ENV !== 'production' ? true : ENV.ALLOW_DEV_LOGIN === '1' && IS_LOOPBACK;

function maskSecret(value: string): string {
  if (!value) return '';
  return value.length <= 8 ? '•'.repeat(6) : `${value.slice(0, 4)}…${value.slice(-4)}`;
}

async function login(page: Page): Promise<void> {
  // 生产只走 EADAF SSO；自动化用本地 dev-login 跳过 EADAF 登录页（仅 127.0.0.1/localhost 生效）。
  await page.goto('/auth/dev-login?redirect=/', { waitUntil: 'domcontentloaded' });
  await page.locator('.app-sidebar').waitFor({ timeout: 15_000 });
}

test.describe.configure({ mode: 'serial' });

test('登录守卫与 EADAF 单点登录入口', async ({ page }) => {
  // 未登录访问受保护页 → /login?redirect=...
  await page.goto('/archives', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login\?redirect=%2Farchives/);
  await expect(page.getByRole('heading', { name: '使用 EADAF 账号登录' })).toBeVisible();
  const loginText = await page.locator('body').innerText();
  expect(loginText).toContain('来报');
  expect(loginText).toContain('飞书 AI 虚拟项目经理');
  expect(loginText).toContain('EADAF 单点登录');
  // 已移除本地账号/密码登录表单
  expect(await page.locator('input[type="password"]').count()).toBe(0);
  expect(await page.locator('#login-username').count()).toBe(0);

  // 点击「使用 EADAF 账号登录」→ 离开来报，进入 EADAF 授权 / 登录页
  const ssoLink = page.getByRole('link', { name: /使用 EADAF 账号登录/ });
  await expect(ssoLink).toBeVisible();
  const href = await ssoLink.getAttribute('href');
  expect(href).toContain('/auth/login?redirect=');
  await ssoLink.click();
  await page.waitForURL(/eadaf\.jiayuanzhizao\.com\/(oauth\/authorize|auth\/login)/, { timeout: 25_000 });
  const target = new URL(page.url());
  expect(target.hostname).toBe('eadaf.jiayuanzhizao.com');
  if (target.pathname.startsWith('/oauth/authorize')) {
    expect(target.searchParams.get('client_id')).toBeTruthy();
    expect(target.searchParams.get('response_type')).toBe('code');
    expect(target.searchParams.get('code_challenge_method')).toBe('S256');
    expect(target.searchParams.get('redirect_uri')).toContain('/auth/callback');
  }
});

test('总览与核心页面只读走查（本地 dev-login；公网 EADAF SSO 需人工登录后验证）', async ({ page }) => {
  test.skip(!CAN_DEV_LOGIN, '公网生产使用 EADAF SSO，自动化只读走查仅在本机 ALLOW_DEV_LOGIN=1 运行');
  await login(page);

  // 总览
  await expect(page.getByText('配置就绪度').first()).toBeVisible();
  await expect(page.getByText('项目脉搏').first()).toBeVisible();
  await expect(page.locator('.app-sidebar')).toContainText('EADAF 数据引擎');
  const dashText = await page.locator('body').innerText();
  expect(dashText).toContain('来报');

  // 项目群组 → 详情（若有演示数据）
  await page.locator('.app-sidebar').getByRole('link', { name: /项目群组/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: '项目群组' })).toBeVisible();
  const groupCards = page.locator('.group-card');
  if ((await groupCards.count()) > 0) {
    await groupCards.first().getByRole('link').first().click();
    await expect(page.locator('#group-title')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/在飞书群里/).first()).toBeVisible();
    await page.goto('/groups', { waitUntil: 'domcontentloaded' });
  }

  // 项目任务
  await page.locator('.app-sidebar').getByRole('link', { name: /项目任务/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: '项目任务' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: '按任务状态筛选' })).toBeVisible();

  // 历史任务存档 + 已归档详情（若演示数据存在）
  await page.locator('.app-sidebar').getByRole('link', { name: /历史存档/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: '历史任务存档' })).toBeVisible();
  await expect(page.getByText(/30\s*天/).first()).toBeVisible();
  const archiveRows = page.locator('.archive-table__row');
  if ((await archiveRows.count()) > 0) {
    const archivedRow = archiveRows.filter({ hasText: '灰度名单与放量策略确认' });
    const target = (await archivedRow.count()) ? archivedRow : archiveRows.first();
    await target.locator('button[aria-label*="归档详情"]').click();
    const drawer = page.locator('.drawer').first();
    await expect(drawer).toBeVisible({ timeout: 15_000 });
    await expect(drawer).toContainText(/归档/);
    await page.locator('[aria-label="关闭归档详情"]').click();
    await expect(drawer).toBeHidden();
  }

  // 历史对话记录（@来报 与 来报回复；空态或已有数据都应可打开）
  await page.locator('.app-sidebar').getByRole('link', { name: /历史对话/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: '历史对话记录' })).toBeVisible();
  await expect(page.getByText(/长连接/).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('conversations.png'), fullPage: true });

  // 自动化（阶段二计划标注）
  await page.locator('.app-sidebar').getByRole('link', { name: /自动化/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: '自动化与运行记录' })).toBeVisible();
  await expect(page.getByText(/每周六 11:00/).first()).toBeVisible();
  await expect(page.getByText(/阶段二/).first()).toBeVisible();

  // 配置中心：密钥只显示掩码；长连接为默认；Webhook 参数为可选；不泄露完整 Key
  await page.locator('.app-sidebar').getByRole('link', { name: /配置中心/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: '配置中心' })).toBeVisible();
  const cfg = page.locator('.config-page').first();
  const cfgText = await cfg.innerText();
  expect(cfgText).toContain('长连接');
  expect(cfgText).toContain('可选 · Webhook 兼容');
  if (DEEPSEEK_KEY) {
    expect(cfgText).not.toContain(DEEPSEEK_KEY);
    expect(cfgText).toContain(maskSecret(DEEPSEEK_KEY));
  }
  // 配置页不应出现要求必须填写 Encrypt Key 才能就绪的旧口径
  expect(cfgText).not.toContain('还缺 Verification Token 或 Encrypt Key');

  // 404 页面
  await page.goto('/this-page-does-not-exist', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: '这个页面走丢了' })).toBeVisible();
  await page.locator('.nf__actions').getByRole('link', { name: /返回总览/ }).click();
  await expect(page).toHaveURL(/\/$/);
});
