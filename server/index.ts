import fs from 'node:fs';
import { APP_FULL_NAME } from '../shared/constants';
import { createApp, warmUp } from './app';
import { startBotRuntime, stopBotRuntime } from './bot';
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
    logger.info(`管理员账号：${env.admin.username}（密码见本机 .env 的 ADMIN_PASSWORD，不写入日志）`);
    // 飞书长连接：默认自动启动（可用 FEISHU_WS_ENABLED=false 关闭，本地开发请关闭以免与线上抢事件）。
    startBotRuntime();
  });

  const shutdown = (signal: string) => {
    logger.info(`收到 ${signal}，正在关闭服务…`);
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
