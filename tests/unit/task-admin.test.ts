import { describe, expect, it } from 'vitest';
import { TASK_DELETE_USER_LIMIT } from '../../shared/constants';
import { normalizeTaskDeleteAuthorizedUsers } from '../../server/store';
import { isTaskDeleteAuthorizedForActor } from '../../server/task-admin';

describe('任务删除授权设置', () => {
  it('规范化授权用户列表：支持多个用户、去空白、去重（忽略大小写）、兼容 JSON 包装', () => {
    expect(normalizeTaskDeleteAuthorizedUsers([' admin ', 'Fang', 'admin', '', '  ', 'fang'])).toEqual(['admin', 'Fang']);
    expect(normalizeTaskDeleteAuthorizedUsers({ items: ['admin', '方言', '方言'] })).toEqual(['admin', '方言']);
    expect(normalizeTaskDeleteAuthorizedUsers(null)).toEqual([]);
    expect(normalizeTaskDeleteAuthorizedUsers('bad-shape')).toEqual([]);
    expect(normalizeTaskDeleteAuthorizedUsers(Array.from({ length: TASK_DELETE_USER_LIMIT + 5 }, (_, i) => `u${i}`))).toHaveLength(
      TASK_DELETE_USER_LIMIT,
    );
  });

  it('只有名单中的用户名或显示名可以删除任务（忽略大小写），空名单拒绝所有人', () => {
    const allowed = ['admin', '方言', 'Fang'];
    expect(isTaskDeleteAuthorizedForActor({ username: 'admin' }, allowed)).toBe(true);
    expect(isTaskDeleteAuthorizedForActor({ username: 'ADMIN' }, allowed)).toBe(true);
    expect(isTaskDeleteAuthorizedForActor({ username: 'fang' }, allowed)).toBe(true);
    expect(isTaskDeleteAuthorizedForActor({ username: 'other', displayName: '方言' }, allowed)).toBe(true);
    expect(isTaskDeleteAuthorizedForActor({ username: 'other', displayName: '马骏' }, allowed)).toBe(false);
    expect(isTaskDeleteAuthorizedForActor({ username: 'admin' }, [])).toBe(false);
    expect(isTaskDeleteAuthorizedForActor({ username: '', displayName: '' }, allowed)).toBe(false);
  });
});
