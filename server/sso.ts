import crypto from 'node:crypto';
import type { Express, Request, Response as ExpressResponse } from 'express';
import type { AuthUser } from '../shared/types';
import {
  LOGIN_STATE_COOKIE,
  LOGIN_STATE_TTL_MS,
  SESSION_COOKIE,
  cookieOptions,
  createSession,
  destroySession,
  loginStateCookieOptions,
  readSession,
  type SessionProfile,
} from './auth';
import { readEnv } from './env';
import { HttpError } from './errors';
import { logger, safeError } from './logger';
import { getAppMeta, recordAudit } from './store';

interface SsoHandshake {
  verifier: string;
  redirect: string;
  expiresAt: number;
}

const handshakes = new Map<string, SsoHandshake>();

function pruneHandshakes(now = Date.now()): void {
  for (const [state, item] of handshakes) {
    if (item.expiresAt <= now) handshakes.delete(state);
  }
}
const handshakeCleanup = setInterval(() => pruneHandshakes(), 5 * 60 * 1000);
handshakeCleanup.unref?.();

class SsoError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SsoError';
    this.code = code;
  }
}

/** 只允许站内相对路径作为登录后 redirect，防止开放重定向。 */
export function sanitizeRedirect(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const value = raw.trim();
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/login') || value.startsWith('/auth/')) return '/';
  if (/[\r\n]/.test(value) || value.length > 500) return '/';
  return value;
}

export function buildAuthorizeUrl(params: {
  frontendUrl: string;
  appId: string;
  redirectUri: string;
  state: string;
  challenge: string;
  nonce: string;
}): string {
  const url = new URL(`${params.frontendUrl.replace(/\/+$/, '')}/oauth/authorize`);
  url.searchParams.set('client_id', params.appId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid profile');
  url.searchParams.set('state', params.state);
  url.searchParams.set('nonce', params.nonce);
  url.searchParams.set('code_challenge', params.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export function buildLogoutUrl(params: { frontendUrl: string; appId: string; appBaseUrl: string }): string {
  const url = new URL(`${params.frontendUrl.replace(/\/+$/, '')}/auth/logout`);
  url.searchParams.set('app', params.appId);
  url.searchParams.set('post_logout_redirect_uri', `${params.appBaseUrl.replace(/\/+$/, '')}/login?logged_out=1`);
  url.searchParams.set('state', 'logged_out');
  return url.toString();
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

async function exchangeAuthorizationCode(code: string, verifier: string): Promise<{ access_token: string; refresh_token?: string; expires_in?: number }> {
  const env = readEnv();
  let response: Response;
  try {
    response = await fetch(`${env.eadaf.baseUrl}/api/v1/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        redirect_uri: env.sso.redirectUri,
        code_verifier: verifier,
        client_id: env.sso.appId,
        client_secret: env.sso.appSecret,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new SsoError('exchange_failed', `EADAF 换票请求失败：${(error as Error).message}`);
  }
  const json = (await response.json().catch(() => null)) as any;
  if (!response.ok || !json?.access_token) {
    throw new SsoError('exchange_failed', json?.error_description || json?.error || json?.message || `EADAF 换票失败（HTTP ${response.status}）`);
  }
  return { access_token: String(json.access_token), refresh_token: json.refresh_token, expires_in: json.expires_in };
}

/** 用 EADAF 用户令牌读取资料（/api/v1/auth/check），取得显示名、角色与首登改密标志。 */
export async function fetchSsoProfile(accessToken: string): Promise<{ profile: SessionProfile; mustChangePassword: boolean; roleCodes: string[] }> {
  const env = readEnv();
  let response: Response;
  try {
    response = await fetch(`${env.eadaf.baseUrl}/api/v1/auth/check`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new SsoError('profile_failed', `读取 EADAF 用户资料失败：${(error as Error).message}`);
  }
  const json = (await response.json().catch(() => null)) as any;
  if (!response.ok || !json?.data) {
    throw new SsoError('profile_failed', json?.message || `读取 EADAF 用户资料失败（HTTP ${response.status}）`);
  }
  const data = json.data;
  const userId = String(data.user_id || data.sub || '');
  if (!userId) throw new SsoError('profile_failed', 'EADAF 用户信息缺少 user_id');
  const username = String(data.username || userId.slice(0, 8));
  const displayName = String(data.name || data.username || 'EADAF 用户');
  const roleCodes = Array.isArray(data.role_codes) ? data.role_codes.map((item: unknown) => String(item)) : [];
  return {
    profile: {
      username,
      displayName,
      eadafUserId: userId,
      roleCodes,
      authSource: 'eadaf',
    },
    mustChangePassword: data.must_change_password === true,
    roleCodes,
  };
}

function toAuthUser(auth: NonNullable<Request['auth']>): AuthUser {
  return {
    username: auth.username,
    displayName: auth.displayName,
    role: 'admin',
    ...(auth.eadafUserId ? { eadafUserId: auth.eadafUserId } : {}),
    ...(auth.roleCodes?.length ? { roleCodes: auth.roleCodes } : {}),
    ...(auth.authSource ? { authSource: auth.authSource } : {}),
  };
}

function clientIp(req: Request): string {
  return String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function ssoFailRedirect(res: ExpressResponse, code: string): void {
  res.redirect(302, `/login?auth_error=${encodeURIComponent(code)}`);
}

/**
 * 注册 EADAF SSO 相关路由：
 * - GET  /auth/login        发起 OAuth2 授权码 + PKCE（302 到 EADAF 授权页）
 * - GET  /auth/callback     换票、读取 EADAF 资料、建立 BFF 会话
 * - GET  /auth/dev-login    仅本地/开发（ALLOW_DEV_LOGIN=1 且非生产公网）免 SSO 调试
 * - GET  /api/auth/me       当前用户与会话状态
 * - POST /api/auth/logout   清本地会话并返回 EADAF 单点登出地址
 * - POST /api/auth/dev-login JSON 版本地调试登录（供脚本）
 */
export function registerAuthRoutes(app: Express): void {
  app.get('/auth/login', (req: Request, res: ExpressResponse) => {
    const env = readEnv();
    if (!env.sso.enabled) {
      ssoFailRedirect(res, 'sso_not_configured');
      return;
    }
    pruneHandshakes();
    const redirect = sanitizeRedirect(req.query.redirect);
    const { verifier, challenge } = createPkcePair();
    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(16).toString('base64url');
    handshakes.set(state, { verifier, redirect, expiresAt: Date.now() + LOGIN_STATE_TTL_MS });
    res.cookie(LOGIN_STATE_COOKIE, state, loginStateCookieOptions(req));
    const url = buildAuthorizeUrl({
      frontendUrl: env.sso.frontendUrl,
      appId: env.sso.appId,
      redirectUri: env.sso.redirectUri,
      state,
      challenge,
      nonce,
    });
    res.redirect(302, url);
  });

  app.get('/auth/callback', async (req: Request, res: ExpressResponse) => {
    const env = readEnv();
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const handshake = handshakes.get(state);
    const fail = (code: string) => ssoFailRedirect(res, code);
    if (!handshake || handshake.expiresAt < Date.now()) {
      handshakes.delete(state);
      return fail('state_invalid');
    }
    if (req.cookies?.[LOGIN_STATE_COOKIE] !== state) {
      handshakes.delete(state);
      return fail('state_mismatch');
    }
    handshakes.delete(state);
    res.clearCookie(LOGIN_STATE_COOKIE, { path: '/' });

    const error = typeof req.query.error === 'string' ? req.query.error : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (error === 'access_denied') return fail('access_denied');
    if (error || !code) {
      logger.warn('EADAF SSO 回调未返回授权码', { error: error.slice(0, 80) });
      return fail(error === 'access_denied' ? 'access_denied' : 'missing_code');
    }

    try {
      const tokens = await exchangeAuthorizationCode(code, handshake.verifier);
      const { profile, mustChangePassword, roleCodes } = await fetchSsoProfile(tokens.access_token);
      if (mustChangePassword) {
        logger.warn('EADAF SSO 用户尚未修改初始密码', { username: profile.username });
        return fail('password_change_required');
      }
      if (env.sso.allowedRoleCodes.length && !roleCodes.some((role) => env.sso.allowedRoleCodes.includes(role))) {
        logger.warn('EADAF SSO 用户不在来报允许的角色范围内', { username: profile.username, roleCodes });
        return fail('forbidden');
      }
      // 同一浏览器再次登录时清理旧会话，避免会话固定。
      const existing = readSession(req);
      if (existing) destroySession(req.cookies?.[SESSION_COOKIE]);
      const session = createSession(profile);
      res.cookie(SESSION_COOKIE, session.token, cookieOptions(req));
      const target = sanitizeRedirect(handshake.redirect);
      recordAudit({
        actorName: profile.displayName,
        action: 'auth.login',
        targetType: 'session',
        targetLabel: 'EADAF 单点登录',
        summary: '通过 EADAF 单点登录',
        detail: { username: profile.username, eadafUserId: profile.eadafUserId || '', authSource: 'eadaf', roleCodes },
        ip: clientIp(req),
      }).catch(() => undefined);
      logger.info('EADAF SSO 登录成功', { username: profile.username, displayName: profile.displayName });
      return res.redirect(302, target);
    } catch (error) {
      logger.warn('EADAF SSO 登录失败', {
        error: safeError(error),
        code: error instanceof SsoError ? error.code : 'unknown',
      });
      return fail(error instanceof SsoError ? error.code : 'exchange_failed');
    }
  });

  app.get('/auth/dev-login', (req: Request, res: ExpressResponse) => {
    const env = readEnv();
    if (!env.sso.devLoginEnabled) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
      return;
    }
    const username = String(req.query.username || env.admin.username || 'deveadmin').slice(0, 64);
    const displayName = String(req.query.name || env.admin.displayName || '本地开发用户').slice(0, 64);
    const session = createSession({ username, displayName, eadafUserId: 'dev-local', roleCodes: ['DEV_LOCAL'], authSource: 'dev' });
    res.cookie(SESSION_COOKIE, session.token, cookieOptions(req));
    res.redirect(302, sanitizeRedirect(req.query.redirect));
  });

  app.post('/api/auth/dev-login', (req: Request, res: ExpressResponse) => {
    const env = readEnv();
    if (!env.sso.devLoginEnabled) {
      throw new HttpError(404, 'NOT_FOUND', '接口不存在');
    }
    const username = String((req.body || {}).username || env.admin.username || 'devadmin').slice(0, 64);
    const displayName = String((req.body || {}).displayName || env.admin.displayName || '本地开发用户').slice(0, 64);
    const existing = readSession(req);
    if (existing) destroySession(req.cookies?.[SESSION_COOKIE]);
    const session = createSession({ username, displayName, eadafUserId: 'dev-local', roleCodes: ['DEV_LOCAL'], authSource: 'dev' });
    res.cookie(SESSION_COOKIE, session.token, cookieOptions(req));
    res.json({
      data: {
        user: {
          username,
          displayName,
          role: 'admin' as const,
          eadafUserId: 'dev-local',
          roleCodes: ['DEV_LOCAL'],
          authSource: 'dev' as const,
        },
        meta: getAppMeta(),
      },
    });
  });

  app.get('/api/auth/me', (req: Request, res: ExpressResponse) => {
    res.json({
      data: {
        authenticated: Boolean(req.auth),
        ...(req.auth ? { user: toAuthUser(req.auth) } : {}),
        meta: getAppMeta(),
      },
    });
  });

  app.post('/api/auth/logout', (req: Request, res: ExpressResponse) => {
    const env = readEnv();
    const session = readSession(req);
    const isDevSession = session?.authSource === 'dev';
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) destroySession(token);
    const secure = env.appBaseUrl.startsWith('https://') || req.secure;
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure, path: '/' });
    const logoutUrl =
      !isDevSession && env.sso.enabled && env.sso.frontendUrl
        ? buildLogoutUrl({ frontendUrl: env.sso.frontendUrl, appId: env.sso.appId, appBaseUrl: env.appBaseUrl })
        : '';
    if (session) {
      recordAudit({
        actorName: session.displayName || session.username,
        action: 'auth.logout',
        targetType: 'session',
        targetLabel: 'EADAF 单点登录',
        summary: '退出登录',
        detail: { username: session.username, authSource: session.authSource || 'eadaf' },
        ip: clientIp(req),
      }).catch(() => undefined);
    }
    res.json({ data: { ok: true, ...(logoutUrl ? { logoutUrl } : {}) } });
  });
}
