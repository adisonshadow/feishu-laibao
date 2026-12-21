import { defineConfig } from '@playwright/test';

const baseURL = (process.env.E2E_BASE_URL || 'http://127.0.0.1:6099').replace(/\/+$/, '');
const isLocal = ['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname);

/**
 * 端到端验收（真实 Chrome + 真实 BFF + EADAF）。
 * 约定：启动前最好已 `pnpm demo:seed` 并运行 BFF（start.cmd / pnpm start）；若 8787 未启动，
 * Playwright 会自动用 `node --import tsx server/index.ts` 拉起（reuseExistingServer）。
 * 测试本身只读演示数据，不保存配置/不删除演示记录；如无演示数据，部分断言会自动跳过。
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 75_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    channel: process.env.PW_CHANNEL || 'chrome',
    headless: true,
    viewport: { width: 1440, height: 1000 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
  webServer:
    isLocal && !process.env.E2E_NO_WEBSERVER
      ? {
          command: 'node --import tsx server/index.ts',
          url: `${baseURL}/healthz`,
          reuseExistingServer: true,
          timeout: 120_000,
          stdout: 'ignore',
          stderr: 'pipe',
        }
      : undefined,
});
