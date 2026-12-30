import { describe, expect, it } from 'vitest';
import { __test__, buildReplyMessages } from '../../server/bot';
import type { BotRuntimeConfig } from '../../server/store';

/**
 * 批量任务/会议任务的“缺时间”处理与群内回复防编造约束：
 * - 13 项、14 项这类批量清单或会议纪要抽取的任务，缺开始/截止时间时直接创建（待排期），
 *   不能每条都走私信负责人确认，否则整批任务会卡住、群里看不到创建结果；
 * - 单条聊天派发仍保留“缺时间 → 私信确认”的流程；
 * - 群内问答的系统提示必须明确“不要编造已执行/已读取”，防止用户说“重试一次”时
 *   模型嘴上说“已重试/已读取”，实际没有执行任何动作。
 */

const BOT_ID = 'ou_bot_123';
const NOW = new Date('2026-12-23T08:00:00.000Z');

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

function replyMessages(params: { userText?: string; configOverrides?: Partial<BotRuntimeConfig> } = {}) {
  return buildReplyMessages({
    config: config(params.configOverrides),
    groupName: '来报项目群',
    senderName: '陆世平',
    senderOpenId: 'ou_user_1',
    userText: params.userText ?? '重试一次',
    tasks: [],
    recent: [],
    now: NOW,
  });
}

describe('shouldCreateWithoutDates：批量/会议任务缺时间直接创建', () => {
  it('真实 14 项清单（多任务、chat 来源）→ 直接创建，不走私信待确认', () => {
    expect(__test__.shouldCreateWithoutDates(14, 'chat')).toBe(true);
  });

  it('多条聊天任务（≥2 条）→ 直接创建', () => {
    expect(__test__.shouldCreateWithoutDates(2, 'chat')).toBe(true);
    expect(__test__.shouldCreateWithoutDates(13, 'chat')).toBe(true);
    expect(__test__.shouldCreateWithoutDates(14)).toBe(true);
  });

  it('会议纪要抽取（sourceType=meeting）→ 即使只有 1 条、缺时间也直接创建', () => {
    expect(__test__.shouldCreateWithoutDates(1, 'meeting')).toBe(true);
    expect(__test__.shouldCreateWithoutDates(8, 'meeting')).toBe(true);
  });

  it('单条聊天任务仍保留“缺时间先私信负责人确认”的流程 → false', () => {
    expect(__test__.shouldCreateWithoutDates(1, 'chat')).toBe(false);
    expect(__test__.shouldCreateWithoutDates(1)).toBe(false);
    expect(__test__.shouldCreateWithoutDates(1, 'unknown')).toBe(false);
  });

  it('空任务列表（chat）不触发直接创建', () => {
    expect(__test__.shouldCreateWithoutDates(0, 'chat')).toBe(false);
  });
});

describe('buildReplyMessages：系统提示禁止编造已执行/已读取', () => {
  it('系统提示包含“不要编造已执行或已读取的动作”的要求', () => {
    const [system] = replyMessages({ userText: '重试一次' });

    expect(system.role).toBe('system');
    expect(system.content).toContain('不要编造已执行或已读取的动作');
    expect(system.content).toContain('不要声称“已读取/已重试/已创建/已处理”');
    expect(system.content).toContain('重试/再读一遍/重新整理');
    expect(system.content).toContain('请直接说明需要用户补充链接/内容，或说明当前无法执行');
  });

  it('用户说“重试一次”时，第 8 条约束仍在系统提示中（不因消息内容被省略）', () => {
    const messages = replyMessages({ userText: '重试一次' });
    const systemPrompt = messages[0].content;

    expect(systemPrompt).toMatch(/不要编造已执行或已读取的动作/);
    expect(systemPrompt).toMatch(/8\.\s*不要编造已执行或已读取的动作/);
    // 用户消息只作为待回答内容进入 user 消息，系统提示不会混进用户消息
    expect(messages[1].role).toBe('user');
    expect(messages[1].content).toContain('重试一次');
    expect(messages[1].content).not.toContain('不要编造已执行或已读取的动作');
  });

  it('既有的“不编造任务事实”约束仍保留，且不泄露 API Key', () => {
    const [system] = replyMessages({ userText: '本周进展怎么样？' });

    expect(system.content).toContain('不要编造任务号、负责人、进度或截止时间');
    expect(system.content).toContain('暂无任务记录');
    expect(system.content).not.toContain('sk-test-secret-value-123456');
  });

  it('配置了人格设定时，防编造规则依然保留', () => {
    const [system] = replyMessages({
      userText: '再读一遍',
      configOverrides: { botPersona: '女性化，软妹，项目经理，喜欢央求人' },
    });

    expect(system.content).toContain('人格设定');
    expect(system.content).toContain('不要编造已执行或已读取的动作');
  });

  it('批量/会议任务口径：先创建并立即私信负责人确认时间，不默认说成待排期', () => {
    const [system] = replyMessages({ userText: '根据会议内容生成任务' });
    expect(system.content).toContain('立即私信负责人确认开始/截止时间');
    expect(system.content).toContain('回填到对应任务并同步多维表格');
    expect(system.content).toContain('不要默认说成“待排期”');
  });
});
