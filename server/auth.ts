import type { NextFunction, Request, Response } from 'express';
import { randomToken } from './crypto';
import { readEnv } from './env';
import { HttpError } from './errors';

export const SESSION_COOKIE = 'fspm_session';
export const LOGIN_STATE_COOKIE = 'fspm_login_state';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const LOGIN_STATE_TTL_MS = 10 * 60 * 1000;

export interface SessionProfile {
  username: string;
  displayName: string;
  eadafUserId?: string;
  roleCodes?: string[];
  authSource?: 'eadaf' | 'dev';
}

interface SessionRecord extends SessionProfile {
  expiresAt: number;
}

const sessions = new Map<string, SessionRecord>();

function pruneSessions(now = Date.now()): void {
  for (const [token, record] of sessions) {
    if (record.expiresAt <= now) sessions.delete(token);
  }
}

// 定期清理，unref 避免阻止进程退出。
const cleanupTimer = setInterval(() => pruneSessions(), 10 * 60 * 1000);
cleanupTimer.unref?.();

/** 建立 BFF 会话（仅保存 EADAF 返回的用户资料，不保存 EADAF 密码/令牌）。 */
export function createSession(profile: SessionProfile): { token: string; expiresAt: number } {
  pruneSessions();
  const token = randomToken(32);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(token, {
    username: profile.username,
    displayName: profile.displayName,
    ...(profile.eadafUserId ? { eadafUserId: profile.eadafUserId } : {}),
    roleCodes: profile.roleCodes || [],
    authSource: profile.authSource || 'eadaf',
    expiresAt,
  });
  return { token, expiresAt };
}

export function destroySession(token: string | undefined): void {
  if (token) sessions.delete(token);
}

export function readSession(req: Request): SessionRecord | null {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token || typeof token !== 'string') return null;
  const record = sessions.get(token);
  if (!record) return null;
  if (record.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return record;
}

export function cookieOptions(req: Request) {
  const env = readEnv();
  const secure = env.appBaseUrl.startsWith('https://') || req.secure;
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge: SESSION_TTL_MS,
  };
}

/** 登录握手（PKCE state）Cookie 选项：短 TTL；与会话 Cookie 分开。 */
export function loginStateCookieOptions(req: Request) {
  const env = readEnv();
  const secure = env.appBaseUrl.startsWith('https://') || req.secure;
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge: LOGIN_STATE_TTL_MS,
  };
}

export function attachAuth(req: Request, _res: Response, next: NextFunction): void {
  const record = readSession(req);
  if (record) {
    req.auth = {
      username: record.username,
      displayName: record.displayName,
      eadafUserId: record.eadafUserId || '',
      roleCodes: record.roleCodes || [],
      authSource: record.authSource || 'eadaf',
      expiresAt: record.expiresAt,
    };
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new HttpError(401, 'UNAUTHENTICATED', '登录已失效，请重新登录'));
    return;
  }
  next();
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * 自定义请求头 CSRF 防护：浏览器跨站表单无法设置 X-Requested-With；
 * 配合 SameSite=Lax Cookie，保证管理写接口不被跨站提交。
 */
export function requireFetchHeader(req: Request, _res: Response, next: NextFunction): void {
  if (!WRITE_METHODS.has(req.method)) {
    next();
    return;
  }
  const header = String(req.headers['x-requested-with'] || '').toLowerCase();
  if (header !== 'fetch') {
    next(new HttpError(403, 'CSRF_REQUIRED', '缺少同源请求标记，请刷新页面后重试'));
    return;
  }
  next();
}
