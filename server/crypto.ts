import crypto from 'node:crypto';

const VERSION = 'v1';
const AAD = Buffer.from('fspm.config.v1', 'utf8');

function keyBuffer(keyHex: string): Buffer {
  const key = Buffer.from(keyHex, 'utf8');
  if (key.length === 32) return key;
  const hex = /^[0-9a-fA-F]{64}$/.test(keyHex) ? Buffer.from(keyHex, 'hex') : null;
  if (hex && hex.length === 32) return hex;
  return crypto.createHash('sha256').update(key).digest();
}

/** AES-256-GCM 加密配置密钥；输出 v1.<iv>.<tag>.<ciphertext>（base64url）。 */
export function encryptSecret(plaintext: string, keyHex: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer(keyHex), iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptSecret(payload: string, keyHex: string): string {
  if (!payload) return '';
  const parts = String(payload).split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('无法解密密文：格式不受支持');
  }
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuffer(keyHex), iv);
  decipher.setAAD(AAD);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function maskSecret(value: string, head = 4, tail = 4): string {
  const text = String(value || '');
  if (!text) return '';
  if (text.length <= head + tail) return '•'.repeat(Math.max(6, Math.min(text.length, 12)));
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function safeEqualText(a: string, b: string): boolean {
  const left = crypto.createHash('sha256').update(String(a)).digest();
  const right = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function randomId(prefix = ''): string {
  return `${prefix}${crypto.randomBytes(8).toString('hex')}`;
}

export function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}
