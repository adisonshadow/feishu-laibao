import { describe, expect, it } from 'vitest';
import { __test__, buildReplyMessages } from '../../server/bot';
import type { BotRuntimeConfig } from '../../server/store';
import type { TaskItem } from '../../shared/types';

const BOT_ID = 'ou_bot_123';
const NOW = new Date('2026-12-21T12:00:00.000Z');

function config(overrides: Partial<BotRuntimeConfig> = {}): BotRuntimeConfig {
  return {
    botName: 'AI 项目经理',
    promptGuidance: '',
    botPersona: '',
    timezone: 'Asia/Shanghai',
    model: {
      provider: 'deepseek',
  model: 'deepseek-flash',
      baseUrl: 'https://api.deepseek.com',
      apiKey: 'sk-test-secret-value-123456',
      temperature: 0.2,
      maxTokens: 2048,
    },
    feishu: {
      appId: 'cli_test',
      appSecret: 'test-secret',
      domain: 'https://open.feishu.cn',
      botName: '来报',
      botOpenId: BOT_ID,
    },
    configUpdatedAt: null,
    ...overrides,
  };
}

describe('飞书群内 @ 消息解析', () => {
  it('识别 @ 来报 并把占位符替换为展示文本，同时从 prompt 中剔除 @ 机器人', () => {
    const parsed = __test__.parseMessageText('text', JSON.stringify({ text: '@_user_1 gogogo' }), [
      { key: '@_user_1', name: '来报', id: { open_id: BOT_ID } },
    ], BOT_ID);
    expect(parsed.isAtBot).toBe(true);
    expect(parsed.displayText).toBe('@来报 gogogo');
    expect(parsed.promptText).toBe('gogogo');
    expect(parsed.supported).toBe(true);
  });

  it('未 @ 机器人（只 @ 其他成员）时 isAtBot=false，并保留 @ 姓名', () => {
    const parsed = __test__.parseMessageText('text', JSON.stringify({ text: '@_user_1 看一下进度' }), [
      { key: '@_user_1', name: '张三', id: { open_id: 'ou_other_1' } },
    ], BOT_ID);
    expect(parsed.isAtBot).toBe(false);
    expect(parsed.displayText).toBe('@张三 看一下进度');
    expect(parsed.promptText).toBe('@张三 看一下进度');
  });

  it('解析 v2 扁平事件：chat/sender/message/mentions 与毫秒时间戳', () => {
    const event = {
      sender: { sender_type: 'user', sender_id: { open_id: 'ou_user_1' } },
      message: {
        message_id: 'om_1',
        chat_id: 'oc_1',
        chat_type: 'group',
        message_type: 'text',
        content: JSON.stringify({ text: '@_user_1 gogogo' }),
        create_time: String(Date.parse('2026-12-21T11:58:00.000Z')),
        mentions: [{ key: '@_user_1', name: '来报', id: { open_id: BOT_ID } }],
      },
    };
    const parsed = __test__.parseIncomingMessageEvent(event, BOT_ID);
    expect(parsed).not.toBeNull();
    expect(parsed).toMatchObject({
      messageId: 'om_1',
      chatId: 'oc_1',
      senderOpenId: 'ou_user_1',
      senderType: 'user',
      isAtBot: true,
      promptText: 'gogogo',
      sentAt: '2026-12-21T11:58:00.000Z',
    });
  });

  it('非文本消息返回占位展示且标记 supported=false', () => {
    const parsed = __test__.parseMessageText('image', '{}', [], BOT_ID);
    expect(parsed.supported).toBe(false);
    expect(parsed.displayText).toContain('图片');
  });
});

describe('群内回复生成', () => {
  it('清理模型输出的 @ 前缀与 at 标签并截断', () => {
    const cleaned = __test__.cleanReplyText('@来报 收到。<at user_id="ou_x">张三</at>\n\n\n\n好的 ' + 'x'.repeat(1600));
    expect(cleaned.startsWith('收到。')).toBe(true);
    expect(cleaned).not.toContain('<at');
    expect(cleaned.length).toBeLessThanOrEqual(1500);
  });

  it('prompt 包含群名、任务事实与无任务兜底，且不把 API Key 带入提示词', () => {
    const task = {
      taskNo: 'T-20261221-0001',
      title: '完成美甲活动页面',
      status: 'in_progress',
      ownerName: '方言',
      dueAt: '2026-12-23T09:00:00.000Z',
    } as unknown as TaskItem;
    const messages = buildReplyMessages({
      config: config({ promptGuidance: '语气务实。' }),
      groupName: '美甲',
      senderName: '方言',
      senderOpenId: 'ou_user_1',
      userText: 'gogogo',
      tasks: [task],
      recent: [{ senderName: '方言', senderType: 'user', content: '上次进度如何', sentAt: '2026-12-21T11:00:00.000Z' }],
      now: NOW,
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('美甲');
    expect(messages[0].content).toContain('T-20261221-0001');
    expect(messages[0].content).toContain('完成美甲活动页面');
    expect(messages[0].content).toContain('语气务实');
    expect(messages[0].content).not.toContain('sk-test-secret-value-123456');
    expect(messages[1].content).toContain('gogogo');
    expect(messages[1].content).toContain('方言');
    expect(messages[1].content).not.toContain('sk-test');
  });

  it('无任务时明确给出“暂无任务记录”事实，不编造任务', () => {
    const messages = buildReplyMessages({
      config: config(),
      groupName: '美甲',
      senderName: '方言',
      senderOpenId: 'ou_user_1',
      userText: 'gogogo',
      tasks: [],
      recent: [],
      now: NOW,
    });
    expect(messages[0].content).toContain('暂无任务记录');
    expect(messages[0].content).toContain('不要编造');
  });

  it('人格设定单独作为配置注入，且不再被默认“不要卖萌”规则否定', () => {
    const messages = buildReplyMessages({
      config: config({ botPersona: '女性化，软妹，项目经理，喜欢央求人' }),
      groupName: '美甲',
      senderName: '方言',
      senderOpenId: 'ou_user_1',
      userText: 'gogogo',
      tasks: [],
      recent: [],
      now: NOW,
    });
    const system = messages[0].content;
    expect(system).toContain('【人格设定');
    expect(system).toContain('女性化，软妹，项目经理，喜欢央求人');
    expect(system).toContain('只影响性格、语气、称呼与表达');
    expect(system).not.toContain('不要卖萌');
  });
});
