import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createDeepSeekChat: vi.fn() }));
vi.mock('../../server/deepseek', () => ({ createDeepSeekChat: mocks.createDeepSeekChat }));

import { summarizeMeeting } from '../../server/meeting';

const config = {
  timezone: 'Asia/Shanghai',
  model: { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test', model: 'deepseek-flash' },
} as any;

const source = {
  kind: 'docx' as const,
  url: 'https://icnokjhvovww.feishu.cn/docx/WJ1FdIv2RoLjjixT5Dlc06qvnkP',
  title: '智能纪要：美甲会议沟通 2026年12月30日',
  text: '会议记录正文……',
};

function taskList(count: number) {
  return Array.from({ length: count }, (_item, index) => ({
    title: `任务${index + 1}`,
    description: `说明${index + 1}`,
    ownerName: '陆世平',
    startAt: null,
    dueAt: null,
    priority: 'medium',
  }));
}

function validOutput(count = 14) {
  return JSON.stringify({
    documentTitle: '12月30日 美甲项目沟通会纪要',
    markdown: '## 会议摘要\n本次会议围绕车间建设、设备部署与年后活动安排展开讨论。\n\n## 待办任务\n- 逐条落实。',
    tasks: taskList(count),
  });
}

beforeEach(() => {
  mocks.createDeepSeekChat.mockReset();
});

describe('会议纪要整理：结构化输出预算与截断重试', () => {
  it('关闭深度思考 + JSON 模式 + 8192 预算，完整解析 14 个任务', async () => {
    mocks.createDeepSeekChat.mockResolvedValue({
      content: validOutput(14),
      model: 'deepseek-flash',
      latencyMs: 1000,
      finishReason: 'stop',
    });
    const result = await summarizeMeeting({ config, source, requesterName: '方言', now: new Date('2026-12-30T08:10:00Z') });
    expect(result.tasks).toHaveLength(14);
    expect(result.tasks[0].ownerName).toBe('陆世平');
    expect(result.documentTitle).toContain('美甲');
    expect(result.markdown).toContain('原始会议纪要：');
    expect(result.markdown).toContain(source.url);
    const params = mocks.createDeepSeekChat.mock.calls[0][0];
    expect(params).toMatchObject({ disableThinking: true, jsonMode: true, maxTokens: 8192 });
  });

  it('首次输出被 length 截断时，第二次提高预算并在提示里要求压缩篇幅，最终成功', async () => {
    mocks.createDeepSeekChat
      .mockResolvedValueOnce({
        content: '{"documentTitle":"标题","markdown":"## 会议摘要\\n写到一半',
        model: 'deepseek-flash',
        latencyMs: 900,
        finishReason: 'length',
        reasoningTokens: 3291,
      })
      .mockResolvedValueOnce({
        content: validOutput(14),
        model: 'deepseek-flash',
        latencyMs: 1000,
        finishReason: 'stop',
      });
    const result = await summarizeMeeting({ config, source, requesterName: '方言' });
    expect(result.tasks).toHaveLength(14);
    expect(mocks.createDeepSeekChat).toHaveBeenCalledTimes(2);
    const second = mocks.createDeepSeekChat.mock.calls[1][0];
    expect(second.maxTokens).toBe(12288);
    expect(second.disableThinking).toBe(true);
    expect(second.jsonMode).toBe(true);
    expect(second.messages[1].content).toContain('输出因篇幅被截断');
  });

  it('两次都被截断时报错明确指出截断原因，且不出现重复句号', async () => {
    mocks.createDeepSeekChat.mockResolvedValue({
      content: '{"documentTitle":"标题","markdown":"## 摘要\\n没写完',
      model: 'deepseek-flash',
      latencyMs: 900,
      finishReason: 'length',
      reasoningTokens: 3000,
    });
    await expect(summarizeMeeting({ config, source, requesterName: '方言' })).rejects.toThrow(/AI 输出被截断/);
    await expect(summarizeMeeting({ config, source, requesterName: '方言' })).rejects.not.toThrow(/。。/);
  });

  it('会议纪要抽取最多保留 20 个任务', async () => {
    mocks.createDeepSeekChat.mockResolvedValue({
      content: validOutput(25),
      model: 'deepseek-flash',
      latencyMs: 1000,
      finishReason: 'stop',
    });
    const result = await summarizeMeeting({ config, source, requesterName: '方言' });
    expect(result.tasks).toHaveLength(20);
  });
});
