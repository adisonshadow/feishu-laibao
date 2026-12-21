import fs from 'node:fs';
import { APP_FULL_NAME } from '../shared/constants';
import { createApp, warmUp } from './app';
import { startBotRuntime, stopBotRuntime } from './bot';
import { startScheduler, stopScheduler } from './scheduler';
import { assertRuntimeSecrets, readEnv } from './env';
import { logger } from './logger';

async function main(): Promise<void> {
  const env = readEnv();
  assertRuntimeSecrets(env);
  fs.mkdirSync(env.archiveDir, { recursive: true });

  if (!env.eadaf.configured) {
    logger.warn('EADAF 应用尚未配置，管理后台数据接口将返回 503；请先运行 pnpm setup:eadaf');
  }

  await warmUp();
  const app = createApp();
  const server = app.listen(env.port, env.host, () => {
    logger.info(`${APP_FULL_NAME} · 管理后台已启动`, {
      url: `http://${env.host === '0.0.0.0' ? '127.0.0.1' : env.host}:${env.port}`,
      env: env.nodeEnv,
      eadaf: env.eadaf.baseUrl,
    });
    logger.info(
      env.sso.enabled
        ? `EADAF 单点登录已启用（${env.sso.frontendUrl}）；回调地址 ${env.sso.redirectUri}`
        : 'EADAF 单点登录尚未配置（缺少 EADAF_APP_ID / EADAF_APP_SECRET / EADAF_FRONTEND），登录页将提示配置缺失',
    );
    if (env.sso.devLoginEnabled) {
      logger.warn('本地开发免 SSO 登录已启用：/auth/dev-login（仅限本机回环地址或非生产环境；生产公网请确保 ALLOW_DEV_LOGIN 未开启）');
    }
    // 飞书长连接：默认自动启动（可用 FEISHU_WS_ENABLED=false 关闭，本地开发请关闭以免与线上抢事件）。
    startBotRuntime();
    // 阶段二调度器：到期提醒 / 每周简报 / 30 天归档（SCHEDULER_ENABLED=false 可关闭；本地开发请关闭避免重复发送）。
    startScheduler();
  });

  const shutdown = (signal: string) => {
    logger.info(`收到 ${signal}，正在关闭服务…`);
    stopScheduler();
    stopBotRuntime();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error(`[fspm] 启动失败：${(error as Error)?.message || error}`);
  process.exitCode = 1;
});
