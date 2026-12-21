/**
 * 时间展示统一使用 Asia/Shanghai（除非调用方显式传入其他 IANA 时区）。
 * 用 Intl 直接取时区部件，避免依赖浏览器本地时区或额外时区插件。
 */
export const DEFAULT_TIMEZONE = 'Asia/Shanghai';

interface DateParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    partsFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getParts(value: string | number | Date | null | undefined, timeZone = DEFAULT_TIMEZONE): DateParts | null {
  const date = toDate(value);
  if (!date) return null;
  try {
    const map: Record<string, string> = {};
    for (const part of partsFormatter(timeZone).formatToParts(date)) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    return {
      year: map.year,
      month: map.month,
      day: map.day,
      hour: map.hour === '24' ? '00' : map.hour,
      minute: map.minute,
      second: map.second,
    };
  } catch {
    return null;
  }
}

export function toMillis(value: string | null | undefined): number | null {
  const date = toDate(value);
  return date ? date.getTime() : null;
}

/** 2026-12-21 */
export function formatDate(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${p.year}-${p.month}-${p.day}` : '—';
}

/** 2026-12-21 17:08 */
export function formatDateTime(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` : '—';
}

/** 同年省略年份：12-21 17:08；跨年带年份 */
export function formatCompactDateTime(
  value: string | null | undefined,
  timeZone = DEFAULT_TIMEZONE,
  reference: Date = new Date(),
): string {
  const p = getParts(value, timeZone);
  if (!p) return '—';
  const now = getParts(reference, timeZone);
  return now && now.year === p.year
    ? `${p.month}-${p.day} ${p.hour}:${p.minute}`
    : `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 12月21日 17:08 */
export function formatMonthDayTime(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${Number(p.month)}月${Number(p.day)}日 ${p.hour}:${p.minute}` : '—';
}

/** 12月21日 */
export function formatMonthDay(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${Number(p.month)}月${Number(p.day)}日` : '—';
}

/** 17:08 */
export function formatTime(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${p.hour}:${p.minute}` : '—';
}

/** 2026年12月21日 17:08 */
export function formatFullDate(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${p.year}年${Number(p.month)}月${Number(p.day)}日 ${p.hour}:${p.minute}` : '—';
}

/** 2026年12月21日 */
export function formatChineseDate(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${p.year}年${Number(p.month)}月${Number(p.day)}日` : '—';
}

/** <input type="date"> 使用的 YYYY-MM-DD */
export function formatDateInput(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(value, timeZone);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

/** 星期一 / 周一 */
export function formatWeekday(value: string | number | Date, timeZone = DEFAULT_TIMEZONE, style: 'long' | 'short' = 'long'): string {
  const date = toDate(value);
  if (!date) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', { timeZone, weekday: style }).format(date);
  } catch {
    return '';
  }
}

/** 2026年12月21日 · 星期一 */
export function formatTodayLine(now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): string {
  const p = getParts(now, timeZone);
  if (!p) return '';
  return `${p.year}年${Number(p.month)}月${Number(p.day)}日 · ${formatWeekday(now, timeZone)}`;
}

export function getHourInZone(now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): number {
  const p = getParts(now, timeZone);
  return p ? Number(p.hour) : now.getHours();
}

export function getGreeting(now: Date = new Date(), timeZone = DEFAULT_TIMEZONE): string {
  const hour = getHourInZone(now, timeZone);
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 13) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

/** 刚刚 / 5 分钟前 / 3 小时后 / 12-20 */
export function formatRelative(value: string | null | undefined, nowMs: number = Date.now()): string {
  const ms = toMillis(value);
  if (ms === null) return '—';
  const diff = ms - nowMs;
  const abs = Math.abs(diff);
  const future = diff > 0;
  if (abs < 45_000) return '刚刚';
  if (abs < 3_600_000) {
    const minutes = Math.max(1, Math.round(abs / 60_000));
    return future ? `${minutes} 分钟后` : `${minutes} 分钟前`;
  }
  if (abs < 86_400_000) {
    const hours = Math.max(1, Math.round(abs / 3_600_000));
    return future ? `${hours} 小时后` : `${hours} 小时前`;
  }
  if (abs < 30 * 86_400_000) {
    const days = Math.max(1, Math.round(abs / 86_400_000));
    return future ? `${days} 天后` : `${days} 天前`;
  }
  return formatDate(new Date(ms).toISOString());
}

/** 仅对 30 天内的过去/未来时间返回相对时间；更早的时间返回空字符串，避免与绝对日期重复。 */
export function formatRecentRelative(value: string | null | undefined, nowMs: number = Date.now()): string {
  const ms = toMillis(value);
  if (ms === null) return '';
  return Math.abs(ms - nowMs) < 30 * 86_400_000 ? formatRelative(value, nowMs) : '';
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const value = Math.max(0, ms);
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) {
    const seconds = value / 1000;
    return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} 秒`;
  }
  const totalSeconds = Math.round(value / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes} 分 ${seconds} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('zh-CN').format(value);
}

export function percentOf(part: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.round((part / total) * 100);
}

export function shortHash(hash: string | null | undefined, length = 10): string {
  if (!hash) return '—';
  return hash.length > length + 1 ? `${hash.slice(0, length)}…` : hash;
}

export function truncateMiddle(text: string | null | undefined, max = 28): string {
  if (!text) return '—';
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  const tail = Math.floor((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function truncateText(text: string | null | undefined, max = 48): string {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 距离今天 N 天前的日期，格式 YYYY-MM-DD（Asia/Shanghai） */
export function dateInputDaysAgo(days: number, timeZone = DEFAULT_TIMEZONE): string {
  return formatDate(new Date(Date.now() - days * 86_400_000).toISOString(), timeZone);
}

/** 判断 ISO 字符串是否落在某个 Asia/Shanghai 自然日内（仅用于轻量展示） */
export function isToday(value: string | null | undefined, timeZone = DEFAULT_TIMEZONE): boolean {
  if (!value) return false;
  return formatDate(value, timeZone) === formatDate(new Date().toISOString(), timeZone);
}
