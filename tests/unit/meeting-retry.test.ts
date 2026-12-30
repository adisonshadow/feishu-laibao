import { describe, expect, it } from 'vitest';
import { findLatestMeetingRequest, findRetryMeetingUrl, isMeetingRetryCommand } from '../../server/meeting';

/**
 * 群内“重试”会议整理：
 * - 用户只发“重试一次/再试一次/重试”等纯指令时，从最近对话里找回上一次失败的会议链接并重跑；
 * - 最近一次会议已经成功（回复含“并整理完成”）时不能重复整理、重复建文档；
 * - 不把“重试一下这个任务”之类的任务指令当成会议重试。
 */

const MINUTES_URL = 'https://icnokjhvovww.feishu.cn/minutes/obcnAbCdEf1234567890xyz';
const DOCX_URL = 'https://x.feishu.cn/docx/AbCdEfGh12345678';

interface ReplyLike {
  messageKey?: string;
  senderType?: string;
  content?: string;
  sentAt?: string;
}

const userMessage = (messageKey: string, content: string, sentAt: string): ReplyLike => ({
  messageKey,
  senderType: 'user',
  content,
  sentAt,
});
const botMessage = (messageKey: string, content: string, sentAt: string): ReplyLike => ({
  messageKey,
  senderType: 'bot',
  content,
  sentAt,
});

const READ_FAILURE_REPLY = `已读取「12月项目周会」，但 AI 整理会议纪要时出错：会议纪要 AI 整理失败：会议纪要 AI 输出被截断（finish_reason=length）。请稍后再 @我 重试一次。`;
const NOT_READY_REPLY = '暂时读不到这篇会议纪要：妙记仍在生成中（转写/AI 纪要尚未就绪），请稍等几分钟再试。';
const SUCCESS_REPLY = '已读取会议纪要「12月项目周会」，并整理完成。\n\n会议纪要文档：https://x.feishu.cn/docx/MeetingDoc123';

describe('isMeetingRetryCommand：纯重试指令识别', () => {
  it.each(['重试一次', '再试一次', '重试', '重试一下', '再试', '重来', '再读一遍', '重新整理', '重试一次吧', ' 再试一次！ '])(
    '“%s” → true',
    (text) => {
      expect(isMeetingRetryCommand(text)).toBe(true);
    },
  );

  it.each([
    '重试一下这个任务',
    '重试这个任务',
    '把上面的会议重试一次',
    '重试一下会议整理',
    '不用重试了',
    '再试一次会议纪要',
    '重新整理项目进展',
    '帮我整理这篇会议纪要',
    '本周进展怎么样？',
    '你好',
    '',
  ])('“%s” → false', (text) => {
    expect(isMeetingRetryCommand(text)).toBe(false);
  });
});

describe('findRetryMeetingUrl：从上一次失败中找回会议链接', () => {
  it('用户发会议链接 → 机器人回复 AI 整理失败 → 返回该链接', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要，做成文档和任务：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', READ_FAILURE_REPLY, '2026-12-23T08:00:40.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBe(MINUTES_URL);
  });

  it('机器人回复“暂时读不到这篇会议纪要”同样视为可重试 → 返回链接', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `再帮忙读一下 ${DOCX_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', NOT_READY_REPLY, '2026-12-23T08:00:05.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBe(DOCX_URL);
  });

  it('最近一次会议已成功（回复“并整理完成”）→ null，避免重复创建文档/任务', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', SUCCESS_REPLY, '2026-12-23T08:01:00.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBeNull();
  });

  it('先失败、后一次新会议成功时，只认最近一条带链接的用户消息 → null', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', READ_FAILURE_REPLY, '2026-12-23T08:00:40.000Z'),
      userMessage('om_u2', `再整理这篇：${DOCX_URL}`, '2026-12-23T09:00:00.000Z'),
      botMessage('om_b2', SUCCESS_REPLY, '2026-12-23T09:01:00.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBeNull();
  });

  it('同一链接先失败、重试后成功时，旧的失败记录不再触发重复整理 → null', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', READ_FAILURE_REPLY, '2026-12-23T08:00:40.000Z'),
      userMessage('om_retry', '重试一次', '2026-12-23T08:01:00.000Z'),
      botMessage('om_b2', SUCCESS_REPLY, '2026-12-23T08:01:20.000Z'),
      botMessage('om_b3', '已初始化「美甲」的多维表格（经典项目管理模板）：当前本群暂无任务。', '2026-12-23T08:02:00.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBeNull();
  });

  it('同一链接先重试成功、之后再次失败时，以最近结果为准 → 可重试', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', READ_FAILURE_REPLY, '2026-12-23T08:00:40.000Z'),
      userMessage('om_retry1', '重试一次', '2026-12-23T08:01:00.000Z'),
      botMessage('om_b2', SUCCESS_REPLY, '2026-12-23T08:01:20.000Z'),
      userMessage('om_retry2', '再试一次', '2026-12-23T08:05:00.000Z'),
      botMessage('om_b3', READ_FAILURE_REPLY, '2026-12-23T08:05:10.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBe(MINUTES_URL);
  });

  it('找不到会议链接 → null', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', '帮我重试一次', '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', '收到，请问要重试哪篇会议纪要？', '2026-12-23T08:00:05.000Z'),
      userMessage('om_u2', '今天天气不错', '2026-12-23T08:01:00.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBeNull();
    expect(findRetryMeetingUrl([])).toBeNull();
  });

  it('有链接但机器人尚未回复 → null（不重复整理）', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBeNull();
  });

  it('跳过 currentMessageKey 对应的当前消息，继续向前找上一次失败的链接', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', READ_FAILURE_REPLY, '2026-12-23T08:00:40.000Z'),
      userMessage('om_retry', `重试一次 ${MINUTES_URL}`, '2026-12-23T08:02:00.000Z'),
    ];
    // 当前消息（om_retry）本身带链接，但它是本次重试指令，不能把“自己”当作上次失败的消息
    expect(findRetryMeetingUrl(recent, 'om_retry')).toBe(MINUTES_URL);
    // 不传 currentMessageKey 时，最近一条带链接的用户消息（om_retry）之后没有机器人回复 → null
    expect(findRetryMeetingUrl(recent)).toBeNull();
  });

  it('recent 传入顺序乱序时，按 sentAt 排序后再判断（最新一次成功 → null）', () => {
    const recent: ReplyLike[] = [
      botMessage('om_b1', SUCCESS_REPLY, '2026-12-23T08:01:00.000Z'),
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBeNull();
  });

  it('recent 乱序且最新一次失败时，仍返回对应链接', () => {
    const recent: ReplyLike[] = [
      botMessage('om_b1', READ_FAILURE_REPLY, '2026-12-23T08:00:40.000Z'),
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
    ];
    expect(findRetryMeetingUrl(recent)).toBe(MINUTES_URL);
  });
});

describe('findLatestMeetingRequest：区分失败/成功/进行中，供群回复避免“没找到失败链接”的误导', () => {
  it('最新会议已成功 → outcome=success 且返回链接', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', SUCCESS_REPLY, '2026-12-23T08:01:00.000Z'),
    ];
    expect(findLatestMeetingRequest(recent)).toEqual({ url: MINUTES_URL, outcome: 'success' });
    expect(findRetryMeetingUrl(recent)).toBeNull();
  });

  it('失败后同一链接重试成功 → outcome=success，不重复重试', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
      botMessage('om_b1', READ_FAILURE_REPLY, '2026-12-23T08:00:40.000Z'),
      userMessage('om_retry', '重试一次', '2026-12-23T08:01:00.000Z'),
      botMessage('om_b2', SUCCESS_REPLY, '2026-12-23T08:01:20.000Z'),
    ];
    expect(findLatestMeetingRequest(recent)).toEqual({ url: MINUTES_URL, outcome: 'success' });
  });

  it('有链接但机器人还没回复 → outcome=pending', () => {
    const recent: ReplyLike[] = [
      userMessage('om_u1', `帮我整理这篇会议纪要：${MINUTES_URL}`, '2026-12-23T08:00:00.000Z'),
    ];
    expect(findLatestMeetingRequest(recent)).toEqual({ url: MINUTES_URL, outcome: 'pending' });
  });

  it('找不到会议链接 → null', () => {
    expect(findLatestMeetingRequest([userMessage('om_u1', '你好', '2026-12-23T08:00:00.000Z')])).toBeNull();
  });
});
