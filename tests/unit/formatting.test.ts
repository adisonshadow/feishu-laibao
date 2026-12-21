import { describe, expect, it } from 'vitest';
import {
  computeGroupStats,
  mapGroup,
  mapTask,
  packJsonList,
  parseJsonList,
  rulesFromConfigRow,
} from '../../server/formatting';
import { toIso } from '../../server/time';

const rules = { reminderLeadHours: 24, archiveRetentionDays: 30, timezone: 'Asia/Shanghai' };
const now = new Date('2026-12-21T09:00:00.000Z');
const groups = new Map([
  ['g1', { name: '星火计划项目组', projectName: '「星火计划」产品发布', chatId: 'oc_test' }],
]);

function baseRow(overrides: Record<string, any> = {}) {
  return {
    id: 't1',
    taskNo: 'T-0001',
    title: '回归测试',
    description: 'desc',
    groupId: 'g1',
    chatId: 'oc_test',
    status: 'in_progress',
    priority: 'high',
    progress: 40,
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-20T09:00:00.000Z',
    ...overrides,
  };
}

describe('任务映射与派生状态', () => {
  it('剩余 18 小时为 due_soon，逾期为 overdue，已完成优先为 done', () => {
    const soon = mapTask(baseRow({ dueAt: '2026-12-22T03:00:00.000Z' }), groups, rules, now);
    expect(soon.dueState).toBe('due_soon');
    expect(soon.groupName).toBe('星火计划项目组');
    expect(soon.projectName).toBe('「星火计划」产品发布');
    const overdue = mapTask(baseRow({ dueAt: '2026-12-20T03:00:00.000Z' }), groups, rules, now);
    expect(overdue.dueState).toBe('overdue');
    const done = mapTask(baseRow({ status: 'done', dueAt: '2026-12-20T03:00:00.000Z', completedAt: '2026-12-21T08:00:00.000Z' }), groups, rules, now);
    expect(done.dueState).toBe('done');
    expect(done.archiveStatus).toBe('retained');
    expect(done.retentionUntil).toBe('2027-01-20T08:00:00.000Z');
    expect(done.daysRemaining).toBe(30);
  });

  it('完成但无 completedAt 时回退到 updated_at；归档状态与剩余天数正确', () => {
    const done = mapTask(
      baseRow({ status: 'done', updatedAt: '2026-12-20T09:00:00.000Z', archiveStatus: 'none' }),
      groups,
      rules,
      now,
    );
    expect(done.completedAt).toBe('2026-12-20T09:00:00.000Z');
    expect(done.archiveStatus).toBe('retained');
    expect(done.daysRemaining).toBe(29);

    const archived = mapTask(
      baseRow({
        status: 'done',
        completedAt: '2026-11-19T09:00:00.000Z',
        archiveStatus: 'archived',
        archivedAt: '2026-12-20T19:00:00.000Z',
        archiveBatchId: 'ARCHIVE-1',
        archiveFilePath: '2026/12/archive.jsonl',
        archiveSha256: 'abc',
      }),
      groups,
      rules,
      now,
    );
    expect(archived.archiveStatus).toBe('archived');
    expect(archived.daysRemaining).toBeNull();
    expect(archived.dueState).toBe('done');
  });

  it('非完成任务不进入归档状态；JSON 列表兼容包装与数组', () => {
    expect(parseJsonList(packJsonList(['a', 'b']))).toEqual(['a', 'b']);
    expect(parseJsonList(['x'])).toEqual(['x']);
    expect(parseJsonList('{"items":["y"]}')).toEqual(['y']);
    const task = mapTask(baseRow({ status: 'blocked', archiveStatus: 'archived', tagsJson: { items: ['风险'] } }), groups, rules, now);
    expect(task.archiveStatus).toBe('none');
    expect(task.tags).toEqual(['风险']);
    expect(task.ownerName).toBe('');
    expect(toIso('bad')).toBeNull();
  });
});

describe('群组统计', () => {
  it('统计进行中、即将到期、逾期、保留与归档数量', () => {
    const tasks = [
      mapTask(baseRow({ id: 'a', status: 'in_progress', dueAt: '2026-12-22T03:00:00.000Z' }), groups, rules, now),
      mapTask(baseRow({ id: 'b', status: 'blocked', dueAt: '2026-12-20T03:00:00.000Z' }), groups, rules, now),
      mapTask(baseRow({ id: 'c', status: 'todo', dueAt: '2026-12-28T03:00:00.000Z' }), groups, rules, now),
      mapTask(baseRow({ id: 'd', status: 'done', completedAt: '2026-12-20T08:00:00.000Z' }), groups, rules, now),
      mapTask(
        baseRow({
          id: 'e',
          status: 'done',
          completedAt: '2026-11-01T08:00:00.000Z',
          archiveStatus: 'archived',
          archiveFilePath: 'x.jsonl',
        }),
        groups,
        rules,
        now,
      ),
      mapTask(baseRow({ id: 'f', status: 'cancelled' }), groups, rules, now),
    ];
    const stats = computeGroupStats(tasks);
    expect(stats).toEqual({
      totalTasks: 6,
      activeTasks: 3,
      dueSoonTasks: 1,
      overdueTasks: 1,
      completedRetained: 1,
      archivedTasks: 1,
      nextDueAt: '2026-12-20T03:00:00.000Z',
    });
    const group = mapGroup(
      {
        id: 'g1',
        chatId: 'oc_test',
        name: '星火计划项目组',
        projectName: '「星火计划」产品发布',
        status: 'active',
        adminOpenIds: { items: ['ou_aaaaaaaa'] },
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
      stats,
    );
    expect(group.adminOpenIds).toEqual(['ou_aaaaaaaa']);
    expect(group.stats.activeTasks).toBe(3);
  });

  it('业务 lastModifiedAt 优先于平台 updated_at（EADAF PATCH 不刷新 updated_at）', () => {
    const task = mapTask(
      baseRow({
        updatedAt: '2026-12-01T00:00:00.000Z',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
        lastModifiedAt: '2026-12-21T08:00:00.000Z',
      }),
      groups,
      rules,
      now,
    );
    expect(task.updatedAt).toBe('2026-12-21T08:00:00.000Z');
    const group = mapGroup(
      {
        id: 'g1',
        chatId: 'oc_test',
        name: '星火计划项目组',
        status: 'active',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
        lastModifiedAt: '2026-12-21T08:00:00.000Z',
      },
      computeGroupStats([]),
    );
    expect(group.updatedAt).toBe('2026-12-21T08:00:00.000Z');
  });

  it('运行规则兜底默认值', () => {
    expect(rulesFromConfigRow(null)).toEqual({ reminderLeadHours: 24, archiveRetentionDays: 30, timezone: 'Asia/Shanghai' });
    expect(rulesFromConfigRow({ reminderLeadHours: '12', archiveRetentionDays: '7' })).toEqual({ reminderLeadHours: 12, archiveRetentionDays: 7, timezone: 'Asia/Shanghai' });
  });
});
