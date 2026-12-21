import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const moduleFilePath = fileURLToPath(import.meta.url);
const moduleDir = path.dirname(moduleFilePath);

// 兼容两种运行位置：
// 1) 源码运行：<root>/server/env.ts → ROOT_DIR=<root>（.env 在 <root>/.env）
// 2) 单文件打包：<root>/dist/server/index.mjs 或 <root>/server/index.mjs → 向上找到含 .env 的目录。
// 也支持显式 FSPM_ROOT 覆盖。
function resolveRootDir(): string {
  if (process.env.FSPM_ROOT) return path.resolve(process.env.FSPM_ROOT);
  const candidates = [path.resolve(moduleDir, '..'), path.resolve(moduleDir, '..', '..'), path.resolve(moduleDir, '..', '..', '..')];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, '.env'))) return dir;
  }
  return candidates[0];
}

export const ROOT_DIR = resolveRootDir();
export const ENV_FILE = path.join(ROOT_DIR, '.env');

/** 轻量 .env 读取（不覆盖已有进程环境变量），仅服务端使用。 */
function loadDotEnv(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index < 1) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv(ENV_FILE);

function str(name: string, fallback = ''): string {
  return (process.env[name] ?? fallback).trim();
}

function bool(name: string, fallback = false): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

function int(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

export interface AppEnv {
  nodeEnv: string;
  isProduction: boolean;
  host: string;
  port: number;
  appBaseUrl: string;
  publicBaseUrl: string;
  trustProxy: boolean;
  eadaf: {
    baseUrl: string;
    appId: string;
    appSecret: string;
    configured: boolean;
  };
  admin: {
    username: string;
    displayName: string;
  };
  sessionSecret: string;
  configEncryptionKey: string;
  archiveDir: string;
  /** 是否在本进程启动飞书长连接（同一应用多实例时只有随机一个会收到事件；本地开发应设 false）。 */
  feishuWsEnabled: boolean;
  /** 是否在本进程启动阶段二调度器（到期提醒 / 每周简报 / 30 天归档）；本地开发应设 false，避免与线上重复发送。 */
  schedulerEnabled: boolean;
  /** EADAF 单点登录（OAuth2 授权码 + PKCE）。使用 EADAF_APP_ID / EADAF_APP_SECRET 作为 client 凭据。 */
  sso: {
    enabled: boolean;
    frontendUrl: string;
    redirectUri: string;
    appId: string;
    appSecret: string;
    /** 仅本地/开发：允许免 SSO 的 dev-login（生产公网域名下强制关闭）。 */
    devLoginEnabled: boolean;
    /** 可选：只允许拥有这些 EADAF 角色码的用户登录；为空表示所有能通过 EADAF 应用授权的用户均可。 */
    allowedRoleCodes: string[];
  };
  defaults: {
    botName: string;
    modelName: string;
    modelBaseUrl: string;
    deepseekApiKey: string;
  };
}

export function readEnv(): AppEnv {
  const appBaseUrl = str('APP_BASE_URL', 'http://127.0.0.1:6099').replace(/\/+$/, '');
  const eadafBaseUrl = str('EADAF_API_BASE').replace(/\/+$/, '');
  const appId = str('EADAF_APP_ID');
  const appSecret = str('EADAF_APP_SECRET');
  const archiveDirRaw = str('ARCHIVE_DIR', './data/archives');
  const nodeEnv = str('NODE_ENV', 'development');
  const loopbackOrigin = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(appBaseUrl);
  const ssoFrontendUrl = str('EADAF_FRONTEND', eadafBaseUrl).replace(/\/+$/, '');
  const ssoRedirectUri = str('SSO_REDIRECT_URI', `${appBaseUrl}/auth/callback`);
  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    host: str('HOST', '127.0.0.1'),
    port: int('PORT', 6099),
    appBaseUrl,
    publicBaseUrl: str('PUBLIC_BASE_URL', appBaseUrl).replace(/\/+$/, ''),
    trustProxy: bool('TRUST_PROXY', false),
    eadaf: {
      baseUrl: eadafBaseUrl,
      appId,
      appSecret,
      configured: Boolean(eadafBaseUrl && appId && appSecret),
    },
    admin: {
      username: str('ADMIN_USERNAME', 'admin'),
      displayName: str('ADMIN_DISPLAY_NAME', '平台管理员'),
    },
    sessionSecret: str('SESSION_SECRET'),
    configEncryptionKey: str('CONFIG_ENCRYPTION_KEY'),
    archiveDir: path.isAbsolute(archiveDirRaw) ? archiveDirRaw : path.resolve(ROOT_DIR, archiveDirRaw),
  feishuWsEnabled: bool('FEISHU_WS_ENABLED', true),
  schedulerEnabled: bool('SCHEDULER_ENABLED', true),
    sso: {
      enabled: Boolean(appId && appSecret && ssoFrontendUrl && ssoRedirectUri),
      frontendUrl: ssoFrontendUrl,
      redirectUri: ssoRedirectUri,
      appId,
      appSecret,
      // 生产公网（非本机回环）即使误设 ALLOW_DEV_LOGIN 也不会启用；本地 127.0.0.1 / localhost 可用于无 SSO 调试。
      devLoginEnabled: bool('ALLOW_DEV_LOGIN', false) && (!(nodeEnv === 'production') || loopbackOrigin),
      allowedRoleCodes: str('SSO_ALLOWED_ROLE_CODES')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    },
    defaults: {
      botName: str('DEFAULT_BOT_NAME', 'AI 项目经理'),
      modelName: str('DEFAULT_MODEL_NAME', 'deepseek-chat'),
      modelBaseUrl: str('DEFAULT_MODEL_BASE_URL', 'https://api.deepseek.com'),
      deepseekApiKey: str('DEEPSEEK_API_KEY'),
    },
  };
}

export function assertRuntimeSecrets(env: AppEnv): void {
  const missing: string[] = [];
  if (!env.configEncryptionKey) missing.push('CONFIG_ENCRYPTION_KEY');
  if (missing.length) {
    throw new Error(`缺少必要环境变量：${missing.join(', ')}。请先运行 pnpm setup:eadaf 或按 .env.example 配置。`);
  }
  if (env.configEncryptionKey.length < 32) {
    throw new Error('CONFIG_ENCRYPTION_KEY 至少需要 32 个字符（推荐 64 位 hex）');
  }
}
