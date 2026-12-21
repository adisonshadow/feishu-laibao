import { OPEN_ID_PATTERN } from '@shared/constants';

export { truncateMiddle, truncateText } from '@/utils/time';

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

/** 复制文本：优先 Clipboard API，失败时退回临时 textarea + execCommand。 */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 继续走降级方案 */
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

/** 将「每行一个 / 逗号分隔」的 Open ID 文本解析为去重数组，并返回不合法项。 */
export function parseOpenIds(raw: string): { ids: string[]; invalid: string[] } {
  const tokens = raw
    .split(/[\s,，;；]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const unique = Array.from(new Set(tokens));
  const ids: string[] = [];
  const invalid: string[] = [];
  for (const token of unique) {
    if (OPEN_ID_PATTERN.test(token)) ids.push(token);
    else invalid.push(token);
  }
  return { ids, invalid };
}

/** 仅允许站内相对路径作为登录后的 redirect，防止开放重定向。 */
export function sanitizeRedirect(raw: string | null | undefined): string {
  if (!raw) return '/';
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/login')) return '/';
  return value;
}

export function buildLoginRedirect(pathname: string, search: string): string {
  const target = `${pathname || '/'}${search || ''}`;
  if (!target || target === '/login' || target.startsWith('/login?')) return '/login';
  return `/login?redirect=${encodeURIComponent(target)}`;
}

export function initialOf(name: string | null | undefined): string {
  const text = (name ?? '').trim();
  if (!text) return '?';
  const first = Array.from(text)[0] ?? '?';
  return /[a-z]/.test(first) ? first.toUpperCase() : first;
}

export function avatarTone(seed: string | null | undefined): number {
  let hash = 0;
  for (const ch of seed ?? '') {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash % 6;
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.trim();
  if (!isHttpUrl(text)) return null;
  return text;
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function errorMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** 将 Zod 校验 details 数组转成 { 字段名: 错误信息 }，用于后端字段错误映射。 */
export function parseFieldErrors(details: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!Array.isArray(details)) return result;
  for (const item of details) {
    if (item && typeof item === 'object') {
      const path = (item as { path?: unknown }).path;
      const message = (item as { message?: unknown }).message;
      if (typeof path === 'string' && path && typeof message === 'string' && message && !result[path]) {
        result[path] = message;
      }
    }
  }
  return result;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
