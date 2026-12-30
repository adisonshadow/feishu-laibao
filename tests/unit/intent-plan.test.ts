import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createDeepSeekChat: vi.fn() }));
vi.mock('../../server/deepseek', () => ({ createDeepSeekChat: mocks.createDeepSeekChat }));

import { planIntent } from '../../server/intent';

const config = {
  timezone: 'Asia/Shanghai',
  model: { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test', model: 'deepseek-flash' },
} as any;

function tasksJson(count: number) {
  return JSON.stringify({
    intent: 'create_tasks',
    tasks: Array.from({ length: count }, (_item, index) => ({
      title: `任务${index + 1}`,
      description: `说明${index + 1}`,
      ownerName: '陆世平',
      startAt: null,
      dueAt: null,
      priority: 'medium',
    })),
  });
}

beforeEach(() => {
  mocks.createDeepSeekChat.mockReset();
});

describe('任务规划：批量清单完整抽取与推理模型预算', () => {
  it('关闭思考/JSON 模式/4096 预算，14 条待办全部保留（不再截到 5 条）', async () => {
    mocks.createDeepSeekChat.mockResolvedValue({
      content: tasksJson(14),
      model: 'deepseek-flash',
      latencyMs: 1000,
      finishReason: 'stop',
    });
    const plan = await planIntent({ config, groupName: '美甲', senderName: '方言', text: '# 待办\n* [ ] 事项一\n* [ ] 事项二' });
    expect(plan.intent).toBe('create_tasks');
    expect(plan.tasks).toHaveLength(14);
    const params = mocks.createDeepSeekChat.mock.calls[0][0];
    expect(params).toMatchObject({ disableThinking: true, jsonMode: true, maxTokens: 4096 });
    expect(params.messages[0].content).toContain('逐条全部抽取');
    expect(params.messages[0].content).toContain('1–20');
  });

  it('长清单不会被 3000 字截断', async () => {
    mocks.createDeepSeekChat.mockResolvedValue({
      content: tasksJson(1),
      model: 'deepseek-flash',
      latencyMs: 1000,
      finishReason: 'stop',
    });
    const longText = `# 待办\n${'* [ ] 很长的待办事项说明，'.repeat(400)}\n最后一条收尾事项`;
    await planIntent({ config, groupName: '美甲', senderName: '方言', text: longText });
    const userContent = mocks.createDeepSeekChat.mock.calls[0][0].messages[1].content;
    expect(userContent).toContain('最后一条收尾事项');
  });

  it('输出被截断时回退 query 并给出可读错误', async () => {
    mocks.createDeepSeekChat.mockResolvedValue({
      content: '{"intent":"create_tasks","tasks":[{"title":"写到一半',
      model: 'deepseek-flash',
      latencyMs: 900,
      finishReason: 'length',
    });
    const plan = await planIntent({ config, groupName: '美甲', senderName: '方言', text: '# 待办' });
    expect(plan.intent).toBe('query');
    expect(plan.error).toContain('模型输出被截断');
  });
});
