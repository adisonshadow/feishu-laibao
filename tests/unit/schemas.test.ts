import { describe, expect, it } from 'vitest';
import { archiveListQuerySchema, configUpdateSchema, groupCreateSchema, groupUpdateSchema } from '../../server/schemas';

describe('配置与群组入参校验', () => {
  it('接受合法配置更新；密钥可留空/省略', () => {
    const parsed = configUpdateSchema.parse({
      botName: '小飞',
      modelName: 'deepseek-chat',
      modelBaseUrl: 'https://api.deepseek.com',
      modelTemperature: 0.3,
      modelMaxTokens: 2048,
      modelApiKey: '',
      feishuAppId: 'cli_xxx',
      reminderLeadHours: 48,
      archiveRetentionDays: 30,
    });
    expect(parsed.botName).toBe('小飞');
    expect(parsed.modelTemperature).toBe(0.3);
  });

  it('拒绝非法温度、Base URL、保留天数和群会话 ID', () => {
    expect(() => configUpdateSchema.parse({ modelTemperature: 3 })).toThrow();
    expect(() => configUpdateSchema.parse({ modelBaseUrl: 'ftp://bad' })).toThrow();
    expect(() => configUpdateSchema.parse({ archiveRetentionDays: 0 })).toThrow();
    expect(() => groupCreateSchema.parse({ chatId: 'oc_bad' })).toThrow();
    expect(() =>
      groupCreateSchema.parse({ chatId: 'oc_2d8675756450c9ca16ac1aeacd92c5e2', adminOpenIds: ['not_an_open_id'] }),
    ).toThrow();
  });

  it('群组更新允许只传部分字段；状态枚举受限', () => {
    expect(groupUpdateSchema.parse({ status: 'paused' })).toEqual({ status: 'paused' });
    expect(() => groupUpdateSchema.parse({ status: 'deleted' })).toThrow();
    expect(() => groupUpdateSchema.parse({ adminOpenIds: ['ou_12345678'] })).not.toThrow();
  });

  it('归档查询的默认值与日期格式', () => {
    const parsed = archiveListQuerySchema.parse({ page: '2', pageSize: '20', status: 'archived', from: '2026-12-01', to: '2026-12-21' });
    expect(parsed.page).toBe(2);
    expect(parsed.status).toBe('archived');
    expect(parsed.from).toBe('2026-12-01');
    const fallback = archiveListQuerySchema.parse({ page: 'abc', status: 'nonsense' });
    expect(fallback.page).toBe(1);
    expect(fallback.status).toBe('all');
    expect(() => archiveListQuerySchema.parse({ from: '2026-02-30' })).toThrow();
    expect(() => archiveListQuerySchema.parse({ from: 'bad-date' })).toThrow();
    expect(() => archiveListQuerySchema.parse({ to: '2026-13-01' })).toThrow();
  });
});
