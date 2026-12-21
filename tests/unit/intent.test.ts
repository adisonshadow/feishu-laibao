import { describe, expect, it } from 'vitest';
import { classifyBitableAction, looksLikeAssistantWorkRequest } from '../../server/intent';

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
