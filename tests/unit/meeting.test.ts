import { describe, expect, it } from 'vitest';
import { extractMeetingLink } from '../../server/meeting';

describe('会议纪要链接识别', () => {
  it('识别飞书妙记链接（含 meetings 子域与查询串）', () => {
    const link = extractMeetingLink('帮我整理这篇会议纪要：https://icnokjhvovww.feishu.cn/minutes/obcnAbCdEf1234567890xyz?from=meeting');
    expect(link).toEqual({
      kind: 'minutes',
      token: 'obcnAbCdEf1234567890xyz',
      url: 'https://icnokjhvovww.feishu.cn/minutes/obcnAbCdEf1234567890xyz?from=meeting',
    });
  });

  it('识别 docx / wiki 链接，并剥离中文标点', () => {
    expect(extractMeetingLink('摘要：https://x.feishu.cn/docx/AbCdEfGh12345678）。')?.kind).toBe('docx');
    expect(extractMeetingLink('见 https://x.feishu.cn/wiki/WikiToken12345678，请整理')?.token).toBe('WikiToken12345678');
  });

  it('不把多维表格、普通网址当作会议纪要链接', () => {
    expect(extractMeetingLink('https://x.feishu.cn/base/SX7Ub7bxXaoYOtsgvfLcz5ZfnFw?table=tblABC')).toBeNull();
    expect(extractMeetingLink('https://example.com/minutes/1234567890')).toBeNull();
    expect(extractMeetingLink('今天开会讨论项目进度')).toBeNull();
  });
});
