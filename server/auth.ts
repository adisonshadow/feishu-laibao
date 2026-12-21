import type { NextFunction, Request, Response } from 'express';
import { randomToken, safeEqualText } from './crypto';
import { readEnv } from './env';
import { HttpError } from './errors';
import { logger } from './logger';

export const SESSION_COOKIE = 'fspm_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface SessionRecord {
  username: string;
  displayName: string;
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

export function createSession(username: string, displayName: string): { token: string; expiresAt: number } {
  pruneSessions();
  const token = randomToken(32);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(token, { username, displayName, expiresAt });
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

export function attachAuth(req: Request, _res: Response, next: NextFunction): void {
  const record = readSession(req);
  if (record) {
    req.auth = { username: record.username, displayName: record.displayName, expiresAt: record.expiresAt };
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

export function verifyAdminCredentials(username: string, password: string): boolean {
  const env = readEnv();
  if (!env.admin.password) return false;
  return safeEqualText(username, env.admin.username) && safeEqualText(password, env.admin.password);
}

interface LoginAttempt {
  failures: number;
  windowStart: number;
}

const loginAttempts = new Map<string, LoginAttempt>();
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;

export function checkLoginRateLimit(ip: string): void {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (record && now - record.windowStart > LOGIN_WINDOW_MS) {
    loginAttempts.delete(ip);
    return;
  }
  if (record && record.failures >= LOGIN_MAX_FAILURES) {
    const waitMinutes = Math.ceil((LOGIN_WINDOW_MS - (now - record.windowStart)) / 60_000);
    throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `尝试次数过多，请在 ${waitMinutes} 分钟后重试`);
  }
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record || now - record.windowStart > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { failures: 1, windowStart: now });
  } else {
    record.failures += 1;
  }
  logger.warn('管理员登录失败', { ip });
}

export function clearLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}
