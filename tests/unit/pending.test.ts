import { describe, expect, it } from 'vitest';
import { __test__ as botTest } from '../../server/bot';
import {
  applyPendingUpdate,
  buildPendingDmText,
  isPendingResolved,
  missingDispatchDateFields,
  pendingMissingLabels,
  type PendingTaskRequest,
} from '../../server/pending';

function pending(overrides: Partial<PendingTaskRequest> = {}): PendingTaskRequest {
  return {
    id: 'p-1',
    createdAt: new Date().toISOString(),
    groupId: 'g-1',
    chatId: 'oc_1',
    groupName: '项目群',
    projectName: '美甲',
    requesterOpenId: 'ou_requester',
    requesterName: '方言',
    ownerOpenId: 'ou_owner',
    ownerName: '陆世平',
    title: '准备上线清单',
    description: '',
    priority: 'medium',
    startAt: null,
    dueAt: null,
    missing: ['startAt', 'dueAt'],
    startSkipped: false,
    dueSkipped: false,
    sourceType: 'chat',
    sourceRef: 'om_1',
    sourceMessageId: 'om_1',
    sourceExcerpt: '',
    dmMessageId: '',
    dmSentAt: '',
    attempts: 0,
    ...overrides,
  };
}

describe('任务缺时间 → 私信确认', () => {
  it('派发人已给出开始或截止任一明确时间就直接创建，仅两者皆缺失才进入确认', () => {
    // 用户原话：“截至到明天中午”已给出截止时间，不应因缺开始时间而私信负责人。
    expect(missingDispatchDateFields(null, '2026-12-25T04:00:00.000Z')).toEqual([]);
    expect(missingDispatchDateFields('2026-12-24T01:00:00.000Z', null)).toEqual([]);
    expect(missingDispatchDateFields('2026-12-24T01:00:00.000Z', '2026-12-25T04:00:00.000Z')).toEqual([]);
    expect(missingDispatchDateFields(null, null)).toEqual(['startAt', 'dueAt']);
    expect(missingDispatchDateFields('', '  ')).toEqual(['startAt', 'dueAt']);
  });

  it('多个负责人（如“方言、陆世平”）取最先匹配的群成员作为主负责人，确保能私信', () => {
    const members = new Map([
      ['ou_fang', '方言'],
      ['ou_lu', '陆世平'],
    ]);
    expect(botTest.resolveTaskOwner('方言、陆世平', 'ou_req', '提问人', members)).toEqual({ ownerOpenId: 'ou_fang', ownerName: '方言' });
    expect(botTest.resolveTaskOwner('陆世平、方言', 'ou_req', '提问人', members)).toEqual({ ownerOpenId: 'ou_lu', ownerName: '陆世平' });
    expect(botTest.resolveTaskOwner('', 'ou_req', '提问人', members)).toEqual({ ownerOpenId: 'ou_req', ownerName: '提问人' });
  });

  it('缺开始和/或截止时不算就绪；拿到时间或明确“不设”后才就绪', () => {
    expect(pendingMissingLabels(pending())).toEqual(['开始日期', '截止日期']);
    expect(isPendingResolved(pending())).toBe(false);
    expect(pendingMissingLabels(pending({ startAt: '2026-12-24T01:00:00.000Z' }))).toEqual(['截止日期']);
    expect(isPendingResolved(pending({ startAt: '2026-12-24T01:00:00.000Z', dueAt: '2026-12-26T10:00:00.000Z' }))).toBe(true);
    expect(isPendingResolved(pending({ startSkipped: true, dueSkipped: true }))).toBe(true);
    expect(isPendingResolved(pending({ startSkipped: true, dueSkipped: true, missing: ['startAt'] }))).toBe(true);
  });

  it('合并负责人回复的时间，并保证开始不晚于截止', () => {
    const item = pending();
    const updated = applyPendingUpdate(item, {
      id: 'p-1',
      startAt: '2026-12-26T10:00:00.000Z',
      dueAt: '2026-12-24T10:00:00.000Z',
    });
    expect(new Date(updated.startAt!).getTime()).toBeLessThan(new Date(updated.dueAt!).getTime());
    expect(isPendingResolved(updated)).toBe(true);
    expect(applyPendingUpdate(item, { id: 'p-1', startSkipped: true }).startSkipped).toBe(true);
  });

  it('私信文案列出任务与缺失字段，并告知可直接回复时间', () => {
    const text = buildPendingDmText('方言', [pending(), pending({ id: 'p-2', title: '确认上线时间', missing: ['dueAt'] })]);
    expect(text).toContain('【来报 · 任务时间确认】');
    expect(text).toContain('「准备上线清单」');
    expect(text).toContain('「确认上线时间」');
    expect(text).toContain('还缺：开始日期、截止日期');
    expect(text).toContain('还缺：截止日期');
    expect(text).toContain('请直接回复时间');
    expect(text).toContain('收到后我会创建任务并同步到多维表格');
  });

  it('批量/会议任务使用 update 模式：私信说明任务已创建、带任务编号，回复后回填', () => {
    const items = [
      pending({ id: 'u-1', mode: 'update', taskId: 'task-1', taskNo: 'T-20261230-0001', title: '确认设备培训时间' }),
      pending({ id: 'u-2', mode: 'update', taskId: 'task-2', taskNo: 'T-20261230-0002', title: '确认车间配套要求' }),
    ];
    const selfText = buildPendingDmText('陆世平', items);
    expect(selfText).toContain('以下任务已经创建给你');
    expect(selfText).toContain('T-20261230-0001 「确认设备培训时间」');
    expect(selfText).toContain('T-20261230-0002 「确认车间配套要求」');
    expect(selfText).toContain('回填到对应任务');
    expect(selfText).not.toContain('收到后我会创建任务');

    const otherText = buildPendingDmText('陆世平', [
      pending({ id: 'u-3', mode: 'update', taskId: 'task-3', taskNo: 'T-20261230-0003', title: '评估可视化项目方案', ownerName: '方言' }),
    ]);
    expect(otherText).toContain('陆世平 给你安排的以下任务已创建');
    expect(otherText).toContain('T-20261230-0003 「评估可视化项目方案」');
  });

  it('create 与 update 混合时使用通用文案，不误导为只创建或只回填', () => {
    const text = buildPendingDmText('陆世平', [
      pending({ id: 'm-1', title: '新建任务' }),
      pending({ id: 'm-2', mode: 'update', taskId: 'task-2', taskNo: 'T-20261230-0002', title: '已有任务' }),
    ]);
    expect(text).toContain('需要确认时间');
    expect(text).toContain('收到后我会创建或回填任务并同步到多维表格');
  });
});
