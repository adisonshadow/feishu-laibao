import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/**
 * 最小官方 E2E 冒烟：真实登录 → 总览 → 群组/任务/存档/自动化/配置只读 → 404。
 * 更完整的视觉/边界/故障注入/配置保存与恢复由 QA 报告与 .state/qa 脚本覆盖（不随仓库交付）。
 * 运行：pnpm demo:seed（如需演示数据）→ pnpm test:e2e。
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

const ADMIN_USER = ENV.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = ENV.ADMIN_PASSWORD;
const DEEPSEEK_KEY = ENV.DEEPSEEK_API_KEY || '';

if (!ADMIN_PASSWORD) {
  throw new Error('缺少 .env 的 ADMIN_PASSWORD，无法运行 E2E。请先完成 pnpm setup:eadaf。');
}

function maskSecret(value: string): string {
  if (!value) return '';
  return value.length <= 8 ? '•'.repeat(6) : `${value.slice(0, 4)}…${value.slice(-4)}`;
}

async function login(page: Page): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: '欢迎回来' }).waitFor({ timeout: 15_000 });
  await page.getByLabel('管理员账号').fill(ADMIN_USER);
  await page.getByLabel('登录密码').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /进入来报工作台/ }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.locator('.app-sidebar').waitFor({ timeout: 15_000 });
}

test.describe.configure({ mode: 'serial' });

test('登录守卫、错误口令、登录与登出', async ({ page }) => {
  // 未登录访问受保护页 → /login?redirect=...
  await page.goto('/archives', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/login\?redirect=%2Farchives/);
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  const loginText = await page.locator('body').innerText();
  expect(loginText).toContain('来报');
  expect(loginText).toContain('飞书 AI 虚拟项目经理');
  expect(loginText).not.toContain(ADMIN_PASSWORD);

  // 错误口令 → 可读错误，不泄露技术细节
  await page.getByLabel('管理员账号').fill(ADMIN_USER);
  await page.getByLabel('登录密码').fill('wrong-e2e-password');
  await page.getByRole('button', { name: /进入来报工作台/ }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible({ timeout: 10_000 });
  await expect(alert).toContainText('账号或密码不正确');
  await expect(alert).not.toContainText(/INVALID_CREDENTIALS|stack|EADAF/i);

  // 正确口令 → 回到原目标页
  await page.getByLabel('登录密码').fill(ADMIN_PASSWORD);
  await page.getByLabel('登录密码').press('Enter');
  await expect(page).toHaveURL(/\/archives$/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1, name: '历史任务存档' })).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain(ADMIN_PASSWORD);
  if (DEEPSEEK_KEY) expect(html).not.toContain(DEEPSEEK_KEY);

  // 登出 → 回登录页
  await page.locator('.app-sidebar [aria-label="退出登录"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '退出登录', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
});

test('总览与核心页面只读走查（群组/任务/存档/自动化/配置/404）', async ({ page }) => {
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
