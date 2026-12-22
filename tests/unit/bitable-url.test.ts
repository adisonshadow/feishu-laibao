import { describe, expect, it } from 'vitest';
import { buildBitableTaskTableUrl } from '../../server/bitable';

describe('多维表格任务表直链', () => {
  it('保留租户域名/Base 地址并附加 table 参数', () => {
    expect(
      buildBitableTaskTableUrl(
        'https://icnokjhvovww.feishu.cn/base/SX7Ub7bxXaoYOtsgvfLcz5ZfnFw',
        'tblkyvF19tkO2lVv',
      ),
    ).toBe('https://icnokjhvovww.feishu.cn/base/SX7Ub7bxXaoYOtsgvfLcz5ZfnFw?table=tblkyvF19tkO2lVv');
  });

  it('去掉旧 query/hash 再挂 table 参数；缺少地址或 tableId 时返回空', () => {
    expect(
      buildBitableTaskTableUrl('https://x.feishu.cn/base/app?from=from_copylink#top', 'tblABC'),
    ).toBe('https://x.feishu.cn/base/app?table=tblABC');
    expect(buildBitableTaskTableUrl('', 'tblABC')).toBe('');
    expect(buildBitableTaskTableUrl('https://x.feishu.cn/base/app', '')).toBe('');
    expect(buildBitableTaskTableUrl('not-a-url', 'tblABC')).toBe('');
  });
});
