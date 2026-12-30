import { describe, expect, it } from 'vitest';
import { classifyBitableAction, looksLikeAssistantWorkRequest, planIntent } from '../../server/intent';

describe('群内意图：多维表格优化不能被误判成建任务', () => {
  it('“帮我优化项目管理的多维表格，现在有点简陋” → 优化多维表格动作', () => {
    expect(classifyBitableAction('帮我优化 项目管理的多维表格，现在有点简陋')).toBe('bitable_optimize');
    expect(looksLikeAssistantWorkRequest('帮我优化 项目管理的多维表格，现在有点简陋')).toBe(true);
  });

  it('“升级多维表格 / 加看板 / 加字段” → 优化动作；初始化仍归初始化', () => {
    expect(classifyBitableAction('帮我升级一下多维表格，加个看板和甘特图')).toBe('bitable_optimize');
    expect(classifyBitableAction('多维表格有点简陋')).toBe('bitable_optimize');
    expect(classifyBitableAction('初始化多维表格')).toBe('bitable_init');
  });

  it('明确说“建个任务：优化多维表格”时，不被多维表格动作抢走', () => {
    expect(classifyBitableAction('帮我建个任务：优化多维表格，明天前完成')).toBeNull();
    expect(looksLikeAssistantWorkRequest('帮我建个任务：优化多维表格，明天前完成')).toBe(false);
  });

  it('普通建任务/完成/查询请求不被误判为多维表格动作', () => {
    expect(classifyBitableAction('帮我建个任务：完成发布，明天下午前')).toBeNull();
    expect(classifyBitableAction('完成任务 T-20261221-0001')).toBeNull();
    expect(classifyBitableAction('本周进展怎么样？')).toBeNull();
  });
});

describe('会议纪要意图不误建任务', () => {
  const config = {
    timezone: 'Asia/Shanghai',
    model: { model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', apiKey: '' },
  } as any;

  it('带妙记链接 → meeting，且保留链接', async () => {
    const plan = await planIntent({
      config,
      groupName: '美甲',
      senderName: '方言',
      text: '帮我整理这篇会议纪要，做成文档和任务：https://icnokjhvovww.feishu.cn/minutes/obcnAbCdEf1234567890xyz',
    });
    expect(plan.intent).toBe('meeting');
    expect(plan.meetingUrl).toContain('/minutes/obcnAbCdEf1234567890xyz');
    expect(plan.tasks).toEqual([]);
  });

  it('说整理会议纪要但没贴链接 → meeting（无链接，由回复提示补链接）', async () => {
    const plan = await planIntent({ config, groupName: '美甲', senderName: '方言', text: '把会议纪要整理成文档和任务' });
    expect(plan.intent).toBe('meeting');
    expect(plan.meetingUrl).toBe('');
  });

  it('“根据会议内容生成任务”即使没贴链接也走会议链路（由机器人从最近失败纪要补链接重试）', async () => {
    const plan = await planIntent({ config, groupName: '美甲', senderName: '陆世平', text: '根据会议内容生成任务' });
    expect(plan.intent).toBe('meeting');
    expect(plan.meetingUrl).toBe('');
  });
});
