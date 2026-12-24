import { describe, expect, it } from 'vitest';
import {
  isEadafNewerThanBitable,
  planBitableTaskPull,
  resolveOwnerOpenId,
} from '../../server/bitable-sync';

const NOW = '2026-12-24T00:30:00.000Z';
const START_ISO = '2026-12-23T01:00:00.000Z';
const DUE_ISO = '2026-12-23T10:00:00.000Z';
const DONE_ISO = '2026-12-23T09:00:00.000Z';

function taskRow(overrides: Record<string, any> = {}) {
  return {
    id: 'task-1',
    taskNo: 'T-20261223-0001',
    groupId: 'g1',
    title: '安排下午会议并协调参会人员',
    description: '协调大家时间并通知参会人员',
    ownerName: '薛昭',
    ownerOpenId: 'ou_xuezhao',
    status: 'todo',
    priority: 'medium',
    startAt: START_ISO,
    dueAt: DUE_ISO,
    completedAt: null,
    progress: 0,
    archiveStatus: 'none',
    tagsJson: { items: [] },
    lastModifiedAt: '2026-12-23T06:03:00.000Z',
    lastSyncedAt: '2026-12-23T06:03:04.000Z',
    ...overrides,
  };
}

function recordFor(row: Record<string, any>, overrides: Record<string, any> = {}) {
  return {
    recordId: 'rec1',
    fields: {
      任务标题: row.title,
      任务编号: row.taskNo,
      负责人: row.ownerName,
      状态: '待开始',
      优先级: '中',
      计划开始: Date.parse(row.startAt),
      截止日期: Date.parse(row.dueAt),
      '进度(%)': row.progress,
      备注: row.description,
      ...overrides,
    },
  };
}

describe('多维表格 → EADAF 同步计划', () => {
  it('人工改为「已完成」：同步状态，并补齐完成时间、进度 100 与 retained', () => {
    const row = taskRow();
    const record = recordFor(row, { 状态: '已完成' });
    const plan = planBitableTaskPull(record, row, { now: NOW });

    expect(plan.changed).toBe(true);
    expect(plan.updates).toMatchObject({
      status: 'done',
      progress: 100,
      completedAt: NOW,
      archiveStatus: 'retained',
    });
    expect(Object.keys(plan.updates).sort()).toEqual(['archiveStatus', 'completedAt', 'progress', 'status']);
    expect(plan.changes.map((change) => change.field).sort()).toEqual(['archiveStatus', 'completedAt', 'progress', 'status']);
    expect(plan.warnings).toEqual([]);
  });

  it('「已完成」有实际完成日期时使用它，不覆盖成同步时间', () => {
    const row = taskRow();
    const plan = planBitableTaskPull(
      recordFor(row, { 状态: '已完成', 实际完成日期: Date.parse(DONE_ISO) }),
      row,
      { now: NOW },
    );
    expect(plan.updates.completedAt).toBe(DONE_ISO);
    expect(plan.updates.progress).toBe(100);
    expect(plan.updates.status).toBe('done');
  });

  it('已完成的 EADAF 任务与表格一致（进度可能还显示 0）时不产生循环更新', () => {
    const row = taskRow({ status: 'done', progress: 100, completedAt: DONE_ISO, archiveStatus: 'retained' });
    const record = recordFor(row, { 状态: '已完成', '进度(%)': 0, 实际完成日期: Date.parse(DONE_ISO) });
    const plan = planBitableTaskPull(record, row, { now: NOW });
    expect(plan.changed).toBe(false);
    expect(plan.updates).toEqual({});
  });

  it('人工改为「已取消」：清理完成时间/归档状态，不按已完成处理', () => {
    const row = taskRow({
      status: 'done',
      progress: 100,
      completedAt: DONE_ISO,
      archiveStatus: 'retained',
    });
    const record = recordFor(row, { 状态: '已取消', '进度(%)': 0, 实际完成日期: Date.parse(DONE_ISO) });
    const plan = planBitableTaskPull(record, row, { now: NOW });
    expect(plan.changed).toBe(true);
    expect(plan.updates).toMatchObject({
      status: 'cancelled',
      completedAt: null,
      archiveStatus: 'none',
      progress: 0,
    });
    expect(plan.updates.completedAt).toBeNull();
  });

  it('人工改负责人/优先级/日期/进度/标题/备注/标签都能回写', () => {
    const row = taskRow();
    const record = recordFor(row, {
      任务标题: '新的标题',
      负责人: '方言',
      状态: '进行中',
      优先级: '紧急',
      计划开始: Date.parse('2026-12-24T01:00:00.000Z'),
      截止日期: Date.parse('2026-12-25T10:00:00.000Z'),
      '进度(%)': 40,
      备注: '新的说明',
      标签: ['重点', '跨团队'],
    });
    const plan = planBitableTaskPull(record, row, { now: NOW });

    expect(plan.updates).toMatchObject({
      title: '新的标题',
      ownerName: '方言',
      status: 'in_progress',
      priority: 'urgent',
      startAt: '2026-12-24T01:00:00.000Z',
      dueAt: '2026-12-25T10:00:00.000Z',
      progress: 40,
      description: '新的说明',
      tagsJson: { items: ['重点', '跨团队'] },
    });
    expect(plan.updates).not.toHaveProperty('ownerOpenId');
    expect(plan.updates).not.toHaveProperty('completedAt');
    expect(plan.changes.map((change) => change.field)).toContain('ownerName');
  });

  it('清空可选日期/备注会同步为 null/空字符串；无效值只告警不覆盖', () => {
    const row = taskRow();
    const cleared = planBitableTaskPull(recordFor(row, { 计划开始: undefined, 截止日期: undefined, 备注: '' }), row, { now: NOW });
    expect(cleared.updates.startAt).toBeNull();
    expect(cleared.updates.dueAt).toBeNull();
    expect(cleared.updates.description).toBe('');

    const invalid = planBitableTaskPull(
      recordFor(row, { 状态: '看不懂的状态', 优先级: '超紧急', '进度(%)': 150, 截止日期: 'not-a-date' }),
      row,
      { now: NOW },
    );
    expect(invalid.changed).toBe(false);
    expect(invalid.updates).toEqual({});
    expect(invalid.warnings.length).toBeGreaterThanOrEqual(4);
  });

  it('没有差异时是 noop', () => {
    const row = taskRow();
    const plan = planBitableTaskPull(recordFor(row), row, { now: NOW });
    expect(plan.changed).toBe(false);
    expect(plan.changes).toEqual([]);
  });
});

describe('EADAF 较新时的冲突保护', () => {
  it('lastModifiedAt 晚于 lastSyncedAt 才判定 EADAF 较新', () => {
    expect(isEadafNewerThanBitable({ lastModifiedAt: '2026-12-23T06:03:05.000Z', lastSyncedAt: '2026-12-23T06:03:04.000Z' })).toBe(true);
    expect(isEadafNewerThanBitable({ lastModifiedAt: '2026-12-23T06:03:01.000Z', lastSyncedAt: '2026-12-23T06:03:04.000Z' })).toBe(false);
    expect(isEadafNewerThanBitable({ lastModifiedAt: '2026-12-23T06:03:04.000Z', lastSyncedAt: '2026-12-23T06:03:04.000Z' })).toBe(false);
    expect(isEadafNewerThanBitable({ lastModifiedAt: '2026-12-23T06:03:04.000Z' })).toBe(true);
    expect(isEadafNewerThanBitable({ updated_at: '2026-12-23T06:03:05.000Z', lastSyncedAt: '2026-12-23T06:03:04.000Z' })).toBe(true);
    expect(isEadafNewerThanBitable({})).toBe(false);
  });
});

describe('负责人 Open ID 解析', () => {
  const members = [
    { openId: 'ou_fang', name: '方言' },
    { openId: 'ou_xue', name: '薛昭' },
    { openId: 'ou_lu', name: '陆世平' },
    { openId: 'ou_wang1', name: '王小明' },
    { openId: 'ou_wang2', name: '王大明' },
  ];

  it('精确匹配优先，其次唯一的部分匹配，找不到/有歧义返回空', () => {
    expect(resolveOwnerOpenId('薛昭', members)).toBe('ou_xue');
    expect(resolveOwnerOpenId('世平', members)).toBe('ou_lu');
    expect(resolveOwnerOpenId('明', members)).toBe('');
    expect(resolveOwnerOpenId('不存在的人', members)).toBe('');
    expect(resolveOwnerOpenId('', members)).toBe('');
  });
});
