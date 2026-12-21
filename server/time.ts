import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';

dayjs.extend(utc);
dayjs.extend(timezone);

export const DEFAULT_TIMEZONE = 'Asia/Shanghai';

export function nowIso(): string {
  return new Date().toISOString();
}

export function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const parsed = dayjs(String(value));
  return parsed.isValid() ? parsed.toISOString() : null;
}

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('zh-CN', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** 某时刻在指定时区所在自然日的 [start, endExclusive)（ISO）。用于日期筛选。 */
export function localDateRange(dateText: string, tz = DEFAULT_TIMEZONE): { start: string; end: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!m) return null;
  const start = dayjs.tz(`${dateText} 00:00:00`, 'YYYY-MM-DD HH:mm:ss', tz);
  if (!start.isValid()) return null;
  return { start: start.toISOString(), end: start.add(1, 'day').toISOString() };
}

/** 本周一 00:00（指定时区）的 ISO 时间。 */
export function startOfWeekIso(now: Date | string = new Date(), tz = DEFAULT_TIMEZONE): string {
  const local = dayjs(now).tz(tz);
  const day = local.day(); // 0=周日
  const offset = (day + 6) % 7; // 周一=0
  return local.subtract(offset, 'day').startOf('day').toISOString();
}

export function endOfWeekIso(now: Date | string = new Date(), tz = DEFAULT_TIMEZONE): string {
  return dayjs(startOfWeekIso(now, tz)).add(7, 'day').toISOString();
}

export function addDaysIso(iso: string, days: number): string {
  return dayjs(iso).add(days, 'day').toISOString();
}

export function addHoursIso(iso: string, hours: number): string {
  return dayjs(iso).add(hours, 'hour').toISOString();
}

export function nextWeeklyBriefAt(now: Date = new Date(), tz = DEFAULT_TIMEZONE): string {
  // 每周六 11:00（周六 = day 6）
  const local = dayjs(now).tz(tz);
  let candidate = local.day(6).hour(11).minute(0).second(0).millisecond(0);
  if (!candidate.isAfter(local)) candidate = candidate.add(7, 'day');
  return candidate.toISOString();
}

export function nextDailyAt(hour: number, minute = 0, now: Date = new Date(), tz = DEFAULT_TIMEZONE): string {
  const local = dayjs(now).tz(tz);
  let candidate = local.hour(hour).minute(minute).second(0).millisecond(0);
  if (!candidate.isAfter(local)) candidate = candidate.add(1, 'day');
  return candidate.toISOString();
}

export function nextHalfHour(now: Date = new Date()): string {
  const d = new Date(now.getTime());
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  return d.toISOString();
}

export function formatLocalDateTime(
  iso: string | null | undefined,
  tz = DEFAULT_TIMEZONE,
  pattern = 'YYYY-MM-DD HH:mm',
): string {
  if (!iso) return '—';
  const d = dayjs(iso);
  if (!d.isValid()) return '—';
  return d.tz(tz).format(pattern);
}

export function fileStamp(now: Date = new Date(), tz = DEFAULT_TIMEZONE): string {
  return dayjs(now).tz(tz).format('YYYYMMDD-HHmmss');
}

export function daysUntil(iso: string, now: Date = new Date()): number {
  return Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000);
}
