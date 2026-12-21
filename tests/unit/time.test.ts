import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  formatLocalDateTime,
  isValidTimeZone,
  localDateRange,
  nextDailyAt,
  nextHalfHour,
  nextWeeklyBriefAt,
  startOfWeekIso,
} from '../../server/time';

describe('Asia/Shanghai 时间规则', () => {
  it('周报固定为每周六 11:00（Asia/Shanghai）', () => {
    // 2026-12-21 16:00 上海（周一）→ 2026-12-26 11:00 上海 = 03:00Z
    expect(nextWeeklyBriefAt(new Date('2026-12-21T08:00:00.000Z'))).toBe('2026-12-26T03:00:00.000Z');
    // 周六 10:00 上海 → 当天 11:00
    expect(nextWeeklyBriefAt(new Date('2026-12-26T02:00:00.000Z'))).toBe('2026-12-26T03:00:00.000Z');
    // 周六 12:00 上海 → 下周六
    expect(nextWeeklyBriefAt(new Date('2026-12-26T04:00:00.000Z'))).toBe('2027-01-02T03:00:00.000Z');
    // 周日 → 下周六
    expect(nextWeeklyBriefAt(new Date('2026-12-27T04:00:00.000Z'))).toBe('2027-01-02T03:00:00.000Z');
  });

  it('自然周从周一 00:00 开始', () => {
    expect(startOfWeekIso(new Date('2026-12-21T08:00:00.000Z'))).toBe('2026-12-20T16:00:00.000Z');
    expect(startOfWeekIso(new Date('2026-12-26T04:00:00.000Z'))).toBe('2026-12-20T16:00:00.000Z');
    expect(startOfWeekIso(new Date('2026-12-27T16:30:00.000Z'))).toBe('2026-12-27T16:00:00.000Z');
  });

  it('按上海自然日计算日期筛选边界', () => {
    const range = localDateRange('2026-12-21');
    expect(range).toEqual({ start: '2026-12-20T16:00:00.000Z', end: '2026-12-21T16:00:00.000Z' });
    expect(localDateRange('bad')).toBeNull();
  });

  it('每日 03:00 归档时间与半个小时的提醒窗口', () => {
    expect(nextDailyAt(3, 0, new Date('2026-12-21T09:00:00.000Z'))).toBe('2026-12-21T19:00:00.000Z');
    expect(nextDailyAt(3, 0, new Date('2026-12-21T20:00:00.000Z'))).toBe('2026-12-22T19:00:00.000Z');
    expect(nextHalfHour(new Date('2026-12-21T09:10:00.000Z'))).toBe('2026-12-21T09:30:00.000Z');
    expect(nextHalfHour(new Date('2026-12-21T09:30:00.000Z'))).toBe('2026-12-21T10:00:00.000Z');
  });

  it('时区校验与本地格式化', () => {
    expect(isValidTimeZone('Asia/Shanghai')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(formatLocalDateTime('2026-12-21T09:00:00.000Z')).toBe('2026-12-21 17:00');
    expect(addDaysIso('2026-12-21T09:00:00.000Z', 30)).toBe('2027-01-20T09:00:00.000Z');
  });
});
