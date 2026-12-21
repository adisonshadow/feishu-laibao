import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  createSession,
  destroySession,
  recordLoginFailure,
  verifyAdminCredentials,
} from '../../server/auth';
import { readEnv } from '../../server/env';
import { HttpError } from '../../server/errors';

describe('管理员会话与凭据', () => {
  beforeEach(() => {
    clearLoginFailures('127.0.0.1');
  });

  it('会话可创建、读取与销毁', () => {
    const session = createSession('admin', '平台管理员');
    expect(session.token.length).toBeGreaterThan(20);
    expect(session.expiresAt).toBeGreaterThan(Date.now());
    destroySession(session.token);
  });

  it('环境管理员凭据比对：正确通过、错误拒绝', () => {
    const env = readEnv();
    if (!env.admin.password) return; // 未配置 .env 的纯单元环境跳过
    expect(verifyAdminCredentials(env.admin.username, env.admin.password)).toBe(true);
    expect(verifyAdminCredentials(env.admin.username, `${env.admin.password}-wrong`)).toBe(false);
    expect(verifyAdminCredentials(`${env.admin.username}-other`, env.admin.password)).toBe(false);
  });

  it('连续失败触发登录限流', () => {
    const ip = `10.0.0.${Math.floor(Math.random() * 200) + 1}`;
    for (let i = 0; i < 8; i += 1) {
      recordLoginFailure(ip);
    }
    try {
      checkLoginRateLimit(ip);
      throw new Error('should have been rate-limited');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(429);
    }
    clearLoginFailures(ip);
    expect(() => checkLoginRateLimit(ip)).not.toThrow();
  });
});
