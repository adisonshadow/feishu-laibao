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
    password: string;
    displayName: string;
  };
  sessionSecret: string;
  configEncryptionKey: string;
  archiveDir: string;
  /** 是否在本进程启动飞书长连接（同一应用多实例时只有随机一个会收到事件；本地开发应设 false）。 */
  feishuWsEnabled: boolean;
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
  return {
    nodeEnv: str('NODE_ENV', 'development'),
    isProduction: str('NODE_ENV', 'development') === 'production',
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
      password: str('ADMIN_PASSWORD'),
      displayName: str('ADMIN_DISPLAY_NAME', '平台管理员'),
    },
    sessionSecret: str('SESSION_SECRET'),
    configEncryptionKey: str('CONFIG_ENCRYPTION_KEY'),
    archiveDir: path.isAbsolute(archiveDirRaw) ? archiveDirRaw : path.resolve(ROOT_DIR, archiveDirRaw),
    feishuWsEnabled: bool('FEISHU_WS_ENABLED', true),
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
  if (!env.admin.password) missing.push('ADMIN_PASSWORD');
  if (!env.sessionSecret) missing.push('SESSION_SECRET');
  if (!env.configEncryptionKey) missing.push('CONFIG_ENCRYPTION_KEY');
  if (missing.length) {
    throw new Error(`缺少必要环境变量：${missing.join(', ')}。请先运行 pnpm setup:eadaf 或按 .env.example 配置。`);
  }
  if (env.configEncryptionKey.length < 32) {
    throw new Error('CONFIG_ENCRYPTION_KEY 至少需要 32 个字符（推荐 64 位 hex）');
  }
}
