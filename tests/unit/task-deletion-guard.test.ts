import { describe, expect, it } from 'vitest';
import { TASK_DELETE_USER_LIMIT } from '../../shared/constants';
import { normalizeTaskDeleteAuthorizedUsers } from '../../server/store';
import { __test__ as guardTest, isTaskDeleteAuthorizedByFeishuOpenId } from '../../server/task-deletion-guard';

describe('任务删除授权（飞书账号）', () => {
  it('规范化飞书授权用户：以 open_id 为准、保留姓名、多用户去重、忽略旧 EADAF 用户名字符串', () => {
    const users = normalizeTaskDeleteAuthorizedUsers({
      items: [
        { openId: 'ou_fang00000001', name: '方言' },
        { openId: 'ou_lu0000000002', name: '陆世平' },
        { openId: 'ou_fang00000001', name: '方言重复' },
        { openId: 'not-an-openid', name: '无效' },
        'oldschool-eadaf-user',
        null,
      ],
    });
    expect(users).toEqual([
      { openId: 'ou_fang00000001', name: '方言' },
      { openId: 'ou_lu0000000002', name: '陆世平' },
    ]);
    expect(normalizeTaskDeleteAuthorizedUsers(null)).toEqual([]);
    expect(
      normalizeTaskDeleteAuthorizedUsers(
        Array.from({ length: TASK_DELETE_USER_LIMIT + 5 }, (_, i) => ({ openId: `ou_user${String(i).padStart(6, '0')}`, name: `用户${i}` })),
      ),
    ).toHaveLength(TASK_DELETE_USER_LIMIT);
  });

  it('只有名单中完全一致的飞书 open_id 才允许真实删除；未知/空操作者一律不算授权', () => {
    const users = [{ openId: 'ou_fang00000001', name: '方言' }, { openId: 'ou_lu0000000002', name: '陆世平' }];
    expect(isTaskDeleteAuthorizedByFeishuOpenId('ou_fang00000001', users)).toBe(true);
    expect(isTaskDeleteAuthorizedByFeishuOpenId('ou_unknown000003', users)).toBe(false);
    expect(isTaskDeleteAuthorizedByFeishuOpenId('', users)).toBe(false);
    expect(isTaskDeleteAuthorizedByFeishuOpenId('方言', users)).toBe(false);
    expect(isTaskDeleteAuthorizedByFeishuOpenId('ou_fang00000001', [])).toBe(false);
  });

  it('解析多维表格记录变更事件：只提取 record_deleted 与 operator_id.open_id', () => {
    const parsed = guardTest.readRecordChangedEvent({
      event: {
        file_token: 'app_token_x',
        table_id: 'tbl_task',
        operator_id: { open_id: 'ou_fang00000001' },
        action_list: [
          { action: 'record_edited', record_id: 'rec_edit' },
          { action: 'record_deleted', record_id: 'rec_deleted_1' },
          { action: 'record_deleted', record_id: 'rec_deleted_2' },
        ],
      },
    });
    expect(parsed).toEqual({
      fileToken: 'app_token_x',
      tableId: 'tbl_task',
      operatorOpenId: 'ou_fang00000001',
      deletedRecordIds: ['rec_deleted_1', 'rec_deleted_2'],
    });
    expect(
      guardTest.readRecordChangedEvent({
        event: { file_token: 'x', table_id: 't', operator_id: { open_id: 'ou_x' }, action_list: [{ action: 'record_edited' }] },
      }).deletedRecordIds,
    ).toEqual([]);
  });
});
