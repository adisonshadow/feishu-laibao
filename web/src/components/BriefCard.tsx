import { ArrowRightOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import type { WeeklyBriefItem } from '@shared/types';
import { Badge, CopyButton } from '@/components/ui';
import type { Tone } from '@/components/ui';
import { formatCompactDateTime, formatFullDate } from '@/utils/time';

const BRIEF_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  sent: { label: '已发送', tone: 'mint' },
  generated: { label: '已生成', tone: 'sky' },
  draft: { label: '草稿', tone: 'slate' },
  pending: { label: '待发送', tone: 'amber' },
  queued: { label: '待发送', tone: 'amber' },
  failed: { label: '发送失败', tone: 'coral' },
};

export function briefStatusMeta(status: string): { label: string; tone: Tone } {
  return BRIEF_STATUS_META[status] ?? { label: status || '未知状态', tone: 'neutral' };
}

/** 可折叠的周报卡片：标题、周区间、群组、发送状态与正文。 */
export function BriefCard({ brief }: { brief: WeeklyBriefItem }) {
  const meta = briefStatusMeta(brief.status);
  return (
    <details className="brief">
      <summary className="brief__summary">
        <span className="brief__summary-main">
          <span className="brief__title">{brief.title || `周报 ${brief.weekStart} ~ ${brief.weekEnd}`}</span>
          <span className="brief__meta-line">
            <span>
              {brief.weekStart} ~ {brief.weekEnd}
            </span>
            <span className="dot-sep" aria-hidden="true" />
            <span>{brief.groupName || '—'}</span>
            {brief.modelUsed ? (
              <>
                <span className="dot-sep" aria-hidden="true" />
                <span className="mono">{brief.modelUsed}</span>
              </>
            ) : null}
          </span>
        </span>
        <span className="brief__summary-side">
          <Badge tone={meta.tone} dot size="sm">
            {meta.label}
          </Badge>
          <span className="brief__time">{formatCompactDateTime(brief.sentAt || brief.generatedAt || brief.createdAt)}</span>
          <span className="brief__chevron" aria-hidden="true">
            <ArrowRightOutlined />
          </span>
        </span>
      </summary>
      <div className="brief__body">
        {brief.errorMessage ? (
          <div className="form-error" role="alert">
            <ExclamationCircleOutlined aria-hidden="true" />
            <span>{brief.errorMessage}</span>
          </div>
        ) : null}
        {brief.content ? (
          <div className="brief__content">{brief.content}</div>
        ) : (
          <p className="detail-empty">周报暂无正文内容。</p>
        )}
        <div className="brief__foot">
          <span>发送时间：{brief.sentAt ? formatFullDate(brief.sentAt) : '尚未发送'}</span>
          {brief.messageId ? (
            <span className="mono-inline">
              <span className="brief__mid">messageId: {brief.messageId}</span>
              <CopyButton text={brief.messageId} label="复制周报消息 ID" />
            </span>
          ) : null}
        </div>
      </div>
    </details>
  );
}
