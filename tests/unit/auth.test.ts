import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SESSION_COOKIE, createSession, destroySession, readSession } from '../../server/auth';
import { buildAuthorizeUrl, createPkcePair, sanitizeRedirect } from '../../server/sso';

describe('EADAF SSO 会话与授权辅助', () => {
  it('会话可创建、读取与销毁，并保留 EADAF 用户资料', () => {
    const session = createSession({
      username: 'fang',
      displayName: '方',
      eadafUserId: 'eadaf-user-1',
      roleCodes: ['SUPER_ADMIN'],
      authSource: 'eadaf',
    });
    expect(session.token.length).toBeGreaterThan(20);
    expect(session.expiresAt).toBeGreaterThan(Date.now());
    const record = readSession({ cookies: { [SESSION_COOKIE]: session.token } } as any);
    expect(record).not.toBeNull();
    expect(record?.username).toBe('fang');
    expect(record?.displayName).toBe('方');
    expect(record?.eadafUserId).toBe('eadaf-user-1');
    expect(record?.roleCodes).toEqual(['SUPER_ADMIN']);
    expect(record?.authSource).toBe('eadaf');
    destroySession(session.token);
    expect(readSession({ cookies: { [SESSION_COOKIE]: session.token } } as any)).toBeNull();
  });

  it('sanitizeRedirect 只允许站内相对路径，阻断开放重定向', () => {
    expect(sanitizeRedirect('/groups?tab=active')).toBe('/groups?tab=active');
    expect(sanitizeRedirect('/conversations')).toBe('/conversations');
    expect(sanitizeRedirect('https://evil.example/x')).toBe('/');
    expect(sanitizeRedirect('//evil.example/x')).toBe('/');
    expect(sanitizeRedirect('/login?redirect=/x')).toBe('/');
    expect(sanitizeRedirect('/auth/callback')).toBe('/');
    expect(sanitizeRedirect('javascript:alert(1)')).toBe('/');
    expect(sanitizeRedirect(undefined)).toBe('/');
  });

  it('PKCE S256 与 EADAF 授权 URL：参数正确且不泄露 client_secret', () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier.length).toBeGreaterThan(30);
    expect(challenge).toBe(crypto.createHash('sha256').update(verifier).digest('base64url'));
    const url = new URL(
      buildAuthorizeUrl({
        frontendUrl: 'https://eadaf.jiayuanzhizao.com',
        appId: '950a05f9-2a2f-4949-95ee-a777f78d1a41',
        redirectUri: 'https://laibao.jiayuanzhizao.com/auth/callback',
        state: 'state-abc',
        challenge,
        nonce: 'nonce-xyz',
      }),
    );
    expect(url.origin).toBe('https://eadaf.jiayuanzhizao.com');
    expect(url.pathname).toBe('/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('950a05f9-2a2f-4949-95ee-a777f78d1a41');
    expect(url.searchParams.get('redirect_uri')).toBe('https://laibao.jiayuanzhizao.com/auth/callback');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid profile');
    expect(url.searchParams.get('state')).toBe('state-abc');
    expect(url.searchParams.get('code_challenge')).toBe(challenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.toString()).not.toContain('client_secret');
  });
});
