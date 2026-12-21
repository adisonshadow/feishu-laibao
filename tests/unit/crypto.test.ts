import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, maskSecret, safeEqualText, sha256Hex } from '../../server/crypto';

const KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('配置密钥加密（AES-256-GCM）', () => {
  it('加密后解密可还原，且同一明文两次密文不同', () => {
    const plain = 'sk-test-secret-value-123456';
    const a = encryptSecret(plain, KEY);
    const b = encryptSecret(plain, KEY);
    expect(a).not.toContain(plain);
    expect(a).not.toBe(b);
    expect(a.startsWith('v1.')).toBe(true);
    expect(decryptSecret(a, KEY)).toBe(plain);
    expect(decryptSecret(b, KEY)).toBe(plain);
  });

  it('错误密钥 / 篡改密文无法解密', () => {
    const cipher = encryptSecret('hello', KEY);
    const otherKey = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
    expect(() => decryptSecret(cipher, otherKey)).toThrow();
    // 必须改动实际解码后的字节：仅改 base64url 末字符可能落在填充位，解码字节不变（测试会偶发通过）。
    const parts = cipher.split('.');
    const cipherBytes = Buffer.from(parts[3], 'base64url');
    cipherBytes[0] ^= 0x01;
    const tampered = [parts[0], parts[1], parts[2], cipherBytes.toString('base64url')].join('.');
    expect(() => decryptSecret(tampered, KEY)).toThrow();
  });

  it('支持 32 字符原始密钥与 64 位 hex 密钥', () => {
    const raw32 = 'abcdefghijklmnopqrstuvwxyz123456';
    expect(decryptSecret(encryptSecret('x', raw32), raw32)).toBe('x');
    expect(decryptSecret(encryptSecret('x', KEY), KEY)).toBe('x');
  });
});

describe('掩码与比较', () => {
  it('掩码只展示首尾少量字符', () => {
    expect(maskSecret('sk-test-secret-value-123456')).toBe('sk-t…3456');
    expect(maskSecret('short')).not.toContain('short');
    expect(maskSecret('')).toBe('');
  });

  it('常量时间比较与哈希工具', () => {
    expect(safeEqualText('admin', 'admin')).toBe(true);
    expect(safeEqualText('admin', 'Admin')).toBe(false);
    expect(sha256Hex('abc')).toHaveLength(64);
  });
});
