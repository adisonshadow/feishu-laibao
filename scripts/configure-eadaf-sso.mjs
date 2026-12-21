#!/usr/bin/env node
// 为「来报」的 EADAF 应用（FSPM）开启 OIDC 单点登录并登记回调地址（幂等，仅开发期使用开发者密钥）。
//
// 用法（必须显式给出生产回调地址，避免把本地地址写到平台）：
//   EADAF_SSO_REDIRECT_URI=https://laibao.jiayuanzhizao.com/auth/callback node scripts/configure-eadaf-sso.mjs
// 可选：EADAF_FRONTEND(默认 EADAF_API_BASE)、EADAF_SSO_FRONTEND_URL(默认 EADAF_FRONTEND)、--allow-local。
//
// 说明：SSO 复用应用统一密钥（EADAF_APP_ID / EADAF_APP_SECRET）；本脚本只更新 sso_enabled / sso_config，
// 不打印任何密钥，也不会改动已有的 sso_config.client_secret（EADAF 更新为合并语义）。

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { EadafClient } from './eadaf-lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const ENV_FILE = path.join(ROOT, '.env');
const APP_CODE = 'FSPM';
const allowLocal = process.argv.includes('--allow-local');

function log(message) {
  console.log(`[setup-sso] ${message}`);
}

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv(ENV_FILE);

const baseUrl = (process.env.EADAF_API_BASE || '').replace(/\/+$/, '');
const devSecret = process.env.EADAF_DEV_SECRET || '';
const frontendUrl = (process.env.EADAF_SSO_FRONTEND_URL || process.env.EADAF_FRONTEND || baseUrl).replace(/\/+$/, '');
const redirectUri = (process.env.EADAF_SSO_REDIRECT_URI || '').trim();

if (!baseUrl || !devSecret) throw new Error('缺少 EADAF_API_BASE / EADAF_DEV_SECRET（.env）');
if (!redirectUri) {
  throw new Error(
    '必须显式设置 EADAF_SSO_REDIRECT_URI，例如：\n  EADAF_SSO_REDIRECT_URI=https://laibao.jiayuanzhizao.com/auth/callback node scripts/configure-eadaf-sso.mjs',
  );
}
for (const [label, value] of [['redirect_uri', redirectUri], ['frontend_url', frontendUrl]]) {
  try {
    new URL(value);
  } catch {
    throw new Error(`${label} 不是有效的 http(s) 地址：${value}`);
  }
}
const isLoopback = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(redirectUri);
if (isLoopback && !allowLocal) {
  throw new Error('拒绝把回环地址登记到 EADAF 应用的 SSO 回调；如确需本地调试请加 --allow-local（或使用 /auth/dev-login）。');
}

const client = new EadafClient({ baseUrl, token: devSecret, label: 'EADAF(dev)' });
log('读取 EADAF 应用…');
const list = await client.listApplications({ code: APP_CODE, size: 20 });
const app = (list.items || []).find((item) => item.code === APP_CODE);
if (!app) throw new Error(`未找到 EADAF 应用 ${APP_CODE}`);
const current = await client.getApplication(app.application_id);
const currentConfig = current.sso_config || {};
const payload = {
  sso_enabled: true,
  sso_config: {
    protocol: 'OIDC',
    frontend_url: frontendUrl,
    redirect_uri: redirectUri,
    redirect_mode: currentConfig.redirect_mode || 'HEADER_REDIRECT',
    login_verify_enabled: false,
  },
};
const same =
  current.sso_enabled === true &&
  currentConfig.protocol === 'OIDC' &&
  currentConfig.frontend_url === frontendUrl &&
  currentConfig.redirect_uri === redirectUri &&
  (currentConfig.redirect_mode || 'HEADER_REDIRECT') === payload.sso_config.redirect_mode &&
  currentConfig.login_verify_enabled === false;
if (same) {
  log('SSO 配置已是最新，无需修改。');
} else {
  await client.updateApplication(app.application_id, payload);
  log('已开启 FSPM 应用 SSO（OIDC + PKCE 授权码）并登记回调地址。');
}
const after = await client.getApplication(app.application_id);
const cfg = after.sso_config || {};
const safe = {
  application_id: after.application_id,
  code: after.code,
  sso_enabled: after.sso_enabled,
  protocol: cfg.protocol,
  frontend_url: cfg.frontend_url,
  redirect_uri: cfg.redirect_uri,
  redirect_mode: cfg.redirect_mode,
  login_verify_enabled: cfg.login_verify_enabled,
  client_secret_configured: Boolean(cfg.client_secret),
};
log(JSON.stringify(safe));
if (after.sso_enabled !== true || cfg.redirect_uri !== redirectUri) throw new Error('SSO 配置校验失败（写入后读回不一致）');
log('完成。登录入口：/auth/login（BFF 使用 EADAF_APP_ID / EADAF_APP_SECRET 换票）。');
