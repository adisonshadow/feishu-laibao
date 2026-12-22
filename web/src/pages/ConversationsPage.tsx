import { Fragment, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Input, Select } from 'antd';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  CloseOutlined,
  CommentOutlined,
  DisconnectOutlined,
  InfoCircleOutlined,
  LeftOutlined,
  MessageOutlined,
  ReloadOutlined,
  RightOutlined,
  RobotOutlined,
  SearchOutlined,
  SendOutlined,
  SettingOutlined,
  SyncOutlined,
  TeamOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import type {
  BotConnectionInfo,
  ConversationItem,
  ConversationMessageItem,
} from '@shared/types';
import {
  describeError,
  getConversationMessages,
  getConversations,
} from '@/api';
import { useApi, useDebouncedValue } from '@/hooks/useApi';
import { PageHeader } from '@/components/PageHeader';
import { BrandMark } from '@/components/BrandMark';
import {
  Avatar,
  Badge,
  CopyButton,
  EmptyState,
  ErrorState,
  Notice,
  PageTabs,
  Sk,
} from '@/components/ui';
import type { NoticeTone } from '@/components/ui';
import { cn, initialOf } from '@/utils/misc';
import {
  formatChineseDate,
  formatCompactDateTime,
  formatDate,
  formatFullDate,
  formatRelative,
  formatTime,
  formatWeekday,
  toMillis,
  truncateText,
} from '@/utils/time';

/** 将消息正文里的 http(s) 地址渲染成可点击链接（群消息里的链接在历史对话中也可直接打开）。 */
function linkifyMessageContent(text: string): ReactNode[] {
  const value = String(text || '');
  if (!value) return ['（空消息）'];
  return value.split(/(https?:\/\/[^\s<>"']+)/g).map((part, index) =>
    /^https?:\/\//.test(part) ? (
      <a key={index} className="conv-bubble__link" href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

/* -------------------------------------------------------------------------- */
/* 常量与工具                                                                   */
/* -------------------------------------------------------------------------- */

type MsgDirection = 'all' | 'incoming' | 'outgoing';

const DIRECTION_TABS: Array<{ key: MsgDirection; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'incoming', label: '@来报' },
  { key: 'outgoing', label: '来报回复' },
];

const CONN_META: Record<
  BotConnectionInfo['state'],
  { label: string; tone: NoticeTone; icon: ReactNode; hint: string }
> = {
  connected: {
    label: '飞书长连接已连接',
    tone: 'success',
    icon: <CheckCircleFilled />,
    hint: '已与飞书建立长连接，群内 @来报 的消息会实时同步到这里。',
  },
  connecting: {
    label: '正在连接飞书长连接',
    tone: 'info',
    icon: <SyncOutlined spin />,
    hint: '正在建立与飞书的长连接，请稍候；连接成功后群内消息会自动同步。',
  },
  idle: {
    label: '飞书长连接尚未启动',
    tone: 'warn',
    icon: <InfoCircleOutlined />,
    hint: '长连接尚未启动。请确认飞书应用凭据已保存，并已按步骤开启长连接事件订阅。',
  },
  reconnecting: {
    label: '飞书长连接重连中',
    tone: 'warn',
    icon: <SyncOutlined spin />,
    hint: '连接暂时中断，正在自动重连；历史对话仍可正常浏览。',
  },
  failed: {
    label: '飞书长连接连接失败',
    tone: 'danger',
    icon: <WarningOutlined />,
    hint: '当前无法接收群内新消息。请检查飞书应用凭据与长连接配置后重试；历史对话仍可正常浏览。',
  },
  disabled: {
    label: '飞书长连接未启用',
    tone: 'warn',
    icon: <DisconnectOutlined />,
    hint: '尚未启用长连接。请先在配置中心填写飞书应用凭据，并在飞书开放平台完成事件订阅与版本发布。',
  },
};

function connDotClass(state: BotConnectionInfo['state'], ok = true): string {
  if (state === 'connected') return ok ? 'status-dot--online' : 'status-dot--warn';
  if (state === 'connecting') return 'status-dot--checking';
  if (state === 'failed') return 'status-dot--offline';
  return 'status-dot--warn';
}

function dayLabel(iso: string, nowMs: number): string {
  const day = formatDate(iso);
  const nowDay = formatDate(new Date(nowMs).toISOString());
  if (day === nowDay) return '今天';
  const yesterday = formatDate(new Date(nowMs - 86_400_000).toISOString());
  if (day === yesterday) return '昨天';
  return `${formatChineseDate(iso)} · ${formatWeekday(iso, 'Asia/Shanghai', 'short')}`;
}

function messageTime(iso: string, nowMs: number): string {
  const day = formatDate(iso);
  const nowDay = formatDate(new Date(nowMs).toISOString());
  return day === nowDay ? formatTime(iso) : formatCompactDateTime(iso, 'Asia/Shanghai', new Date(nowMs));
}

function conversationTitle(conv: ConversationItem): string {
  return conv.title || `${conv.groupName || '项目群'} · 群内对话`;
}

function participantNames(conv: ConversationItem): { people: ConversationItem['participants']; names: string[]; more: number } {
  const humans = conv.participants.filter((p) => p.role !== 'bot');
  const people = humans.length > 0 ? humans : conv.participants;
  const names = Array.from(new Set(people.map((p) => p.name).filter(Boolean)));
  return { people, names, more: Math.max(0, names.length - 2) };
}

function buildPageNumbers(page: number, totalPages: number): number[] {
  // 最多显示 5 个页码（当前页居中），用于底部页码按钮
  const windowSize = Math.min(5, totalPages);
  let start = Math.max(1, page - Math.floor(windowSize / 2));
  start = Math.min(start, totalPages - windowSize + 1);
  return Array.from({ length: windowSize }, (_, index) => start + index);
}

/* -------------------------------------------------------------------------- */
/* 子组件：长连接状态条                                                         */
/* -------------------------------------------------------------------------- */

function ConnectionBanner({
  connection,
  nowMs,
  hasHistory,
  refreshing,
  onRefresh,
  onConfig,
}: {
  connection: BotConnectionInfo;
  nowMs: number;
  hasHistory: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onConfig: () => void;
}) {
  const meta = CONN_META[connection.state] ?? CONN_META.idle;
  const connected = connection.state === 'connected';
  const needsPermission = connected && !connection.ok;
  const botBits =
    connection.botName || connection.botOpenId ? (
      <span className="conv-conn__bot">
        <RobotOutlined aria-hidden="true" />
        <span>{connection.botName || '来报'}</span>
        {connection.botOpenId ? (
          <CopyButton text={connection.botOpenId} label="复制 Bot Open ID" successText="已复制 Bot Open ID" />
        ) : null}
      </span>
    ) : null;

  if (connected) {
    return (
      <div className={cn('conv-conn', needsPermission ? 'conv-conn--warn' : 'conv-conn--ok')} role="status">
        <span className="conv-conn__icon" aria-hidden="true">
          {needsPermission ? <WarningOutlined /> : <CheckCircleFilled />}
        </span>
        <div className="conv-conn__main">
          <div className="conv-conn__title">
            飞书长连接已连接
            {needsPermission ? (
              <Badge tone="amber" dot size="sm">
                已连接 · 待补权限
              </Badge>
            ) : (
              <Badge tone="mint" dot size="sm">
                实时接收中
              </Badge>
            )}
          </div>
          <p className="conv-conn__text">
            {connection.message ||
              (needsPermission
                ? '长连接已建立，但尚未完成权限或事件订阅配置，当前可能无法接收或回复群内消息。'
                : meta.hint)}
          </p>
          {needsPermission ? (
            <p className="conv-conn__hint">
              请到「配置中心 → 飞书应用与事件」按当前权限清单补齐权限、添加 im.message.receive_v1 并发布应用版本，然后点击刷新状态。
            </p>
          ) : null}
        </div>
        <div className="conv-conn__meta">
          {botBits}
          {connection.lastEventAt ? (
            <span className="conv-conn__event" title={formatFullDate(connection.lastEventAt)}>
              <ClockCircleOutlined aria-hidden="true" /> 最近事件 {formatRelative(connection.lastEventAt, nowMs)}
            </span>
          ) : (
            <span className="conv-conn__event">
              <ClockCircleOutlined aria-hidden="true" /> 等待首条群事件
            </span>
          )}
          {needsPermission ? (
            <Button size="small" icon={<SettingOutlined aria-hidden="true" />} onClick={onConfig}>
              去配置中心
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <Notice
      tone={meta.tone}
      icon={meta.icon}
      title={meta.label}
      action={
        <div className="notice-actions">
          <Button type="primary" size="small" icon={<SettingOutlined aria-hidden="true" />} onClick={onConfig}>
            去配置中心
          </Button>
          <Button size="small" icon={<ReloadOutlined aria-hidden="true" />} loading={refreshing} onClick={onRefresh}>
            刷新状态
          </Button>
        </div>
      }
    >
      <p>{connection.message || meta.hint}</p>
      <p className="conv-conn__hint">
        {connection.state === 'reconnecting'
          ? '连接暂时中断，正在自动重连；'
          : connection.state === 'connecting'
            ? '正在建立长连接，请稍候；'
            : '当前暂不会接收新的群内消息；'}
        {hasHistory ? '历史对话仍可正常浏览。' : '请按页面下方步骤完成配置后再试。'}
      </p>
      {connection.lastEventAt || connection.lastErrorAt || botBits ? (
        <div className="conv-conn__meta conv-conn__meta--notice">
          {botBits}
          {connection.lastEventAt ? (
            <span className="conv-conn__event" title={formatFullDate(connection.lastEventAt)}>
              <ClockCircleOutlined aria-hidden="true" /> 最近事件 {formatRelative(connection.lastEventAt, nowMs)}
            </span>
          ) : null}
          {connection.lastErrorAt ? (
            <span className="conv-conn__event" title={formatFullDate(connection.lastErrorAt)}>
              <WarningOutlined aria-hidden="true" /> 最近失败 {formatRelative(connection.lastErrorAt, nowMs)}
            </span>
          ) : null}
        </div>
      ) : null}
    </Notice>
  );
}

/* -------------------------------------------------------------------------- */
/* 子组件：气泡 / 分页 / 骨架                                                   */
/* -------------------------------------------------------------------------- */

function MessageBubble({ message, nowMs }: { message: ConversationMessageItem; nowMs: number }) {
  const outgoing = message.direction === 'outgoing';
  const sender = message.senderName || (outgoing ? '来报' : '群成员');
  return (
    <div className={cn('conv-msg', outgoing ? 'conv-msg--outgoing' : 'conv-msg--incoming')}>
      {outgoing ? (
        <span className="conv-msg__bot" aria-hidden="true">
          <BrandMark size={30} />
        </span>
      ) : (
        <span className="conv-msg__avatar" aria-hidden="true">
          <Avatar name={sender} toneSeed={message.senderOpenId || sender} size={30} />
        </span>
      )}
      <div className="conv-msg__col">
        <div className="conv-msg__meta">
          {outgoing ? (
            <>
              <Badge tone="primary" size="sm" icon={<RobotOutlined />}>
                来报回复
              </Badge>
              <span className="conv-msg__sender">来报</span>
            </>
          ) : (
            <>
              <span className="conv-msg__sender">{sender}</span>
              {message.isAtBot ? (
                <Badge tone="amber" size="sm">
                  @来报
                </Badge>
              ) : null}
            </>
          )}
          <time
            className="conv-msg__time"
            dateTime={message.sentAt}
            title={`${formatFullDate(message.sentAt)} · ${formatRelative(message.sentAt, nowMs)}`}
          >
            {messageTime(message.sentAt, nowMs)}
          </time>
        </div>
        <div className={cn('conv-bubble', !outgoing && message.isAtBot && 'is-at')}>
          {linkifyMessageContent(message.content)}
        </div>
      </div>
    </div>
  );
}

function ThreadPager({
  page,
  totalPages,
  loading,
  onChange,
  compact = false,
}: {
  page: number;
  totalPages: number;
  loading: boolean;
  onChange: (page: number) => void;
  compact?: boolean;
}) {
  if (totalPages <= 1) return null;
  if (compact) {
    return (
      <div className="conv-pager" role="group" aria-label="消息分页">
        <Button
          size="small"
          className="conv-pager__icon-btn"
          icon={<LeftOutlined aria-hidden="true" />}
          onClick={() => onChange(page - 1)}
          disabled={loading || page <= 1}
          aria-label="上一页消息"
          title="上一页"
        />
        <span className="conv-pager__label" aria-live="polite">
          {page} / {totalPages}
        </span>
        <Button
          size="small"
          className="conv-pager__icon-btn"
          icon={<RightOutlined aria-hidden="true" />}
          onClick={() => onChange(page + 1)}
          disabled={loading || page >= totalPages}
          aria-label="下一页消息"
          title="下一页"
        />
      </div>
    );
  }
  return (
    <div className="conv-pager conv-pager--text" role="group" aria-label="消息分页">
      <Button
        size="small"
        icon={<ArrowLeftOutlined aria-hidden="true" />}
        onClick={() => onChange(page - 1)}
        disabled={loading || page <= 1}
        aria-label="上一页消息"
      >
        上一页
      </Button>
      <span className="conv-pager__label" aria-live="polite">
        第 {page} / {totalPages} 页
      </span>
      <Button
        size="small"
        onClick={() => onChange(page + 1)}
        disabled={loading || page >= totalPages}
        aria-label="下一页消息"
      >
        下一页
        <ArrowRightOutlined aria-hidden="true" />
      </Button>
    </div>
  );
}

function MessagesSkeleton() {
  return (
    <div className="conv-messages conv-messages--skeleton" role="status" aria-label="正在加载消息">
      <div className="conv-day">
        <span className="sk" style={{ width: 62, height: 16, borderRadius: 99 }} />
      </div>
      {[0, 1, 2, 3, 4].map((index) => {
        const outgoing = index === 1 || index === 3;
        return (
          <div className={cn('conv-sk-msg', outgoing && 'conv-sk-msg--right')} key={index}>
            <Sk w={30} h={30} r={outgoing ? 9 : 15} />
            <div className="conv-sk-msg__col">
              <Sk w={outgoing ? 104 : 88} h={9} />
              <Sk
                w={outgoing ? (index === 1 ? 300 : 220) : index === 0 ? 360 : 250}
                h={index === 0 ? 74 : 48}
                r={13}
                style={{ marginTop: 7 }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ConversationsSkeleton() {
  return (
    <div className="conv-skeleton" role="status" aria-label="正在加载历史对话">
      <div className="sk" style={{ width: '100%', height: 66, borderRadius: 16 }} />
      <div className="conv-stats">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="conv-stat card conv-stat--skeleton" key={index}>
            <Sk w={36} h={36} r={10} />
            <div>
              <Sk w={44} h={9} />
              <Sk w={36} h={22} style={{ marginTop: 8 }} />
            </div>
          </div>
        ))}
      </div>
      <div className="conv-layout">
        <div className="card conv-list-card">
          <div style={{ padding: '16px 16px 10px' }}>
            <Sk w={104} h={16} />
          </div>
          <div style={{ padding: '0 12px 10px' }}>
            <Sk w="100%" h={40} r={10} />
            <Sk w="100%" h={40} r={10} style={{ marginTop: 8 }} />
          </div>
          <div style={{ padding: '2px 10px 12px' }}>
            {Array.from({ length: 4 }, (_, index) => (
              <div className="conv-sk-item" key={index}>
                <Sk w={36} h={36} r={11} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Sk w="58%" h={12} />
                  <Sk w="38%" h={9} style={{ marginTop: 8 }} />
                  <Sk w="88%" h={9} style={{ marginTop: 8 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="card conv-thread-card">
          <div style={{ padding: '17px 18px 14px', borderBottom: '1px solid var(--line-soft)' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <Sk w={42} h={42} r={12} />
              <div style={{ flex: 1 }}>
                <Sk w={200} h={16} />
                <Sk w={280} h={10} style={{ marginTop: 9 }} />
              </div>
            </div>
          </div>
          <div style={{ padding: '12px 18px', borderBottom: '1px dashed var(--line-soft)' }}>
            <Sk w={260} h={34} r={10} />
          </div>
          <MessagesSkeleton />
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 子组件：空态（无会话时的配置指引）                                            */
/* -------------------------------------------------------------------------- */

function OnboardingCard({
  connected,
  needsPermission,
  refreshing,
  onRefresh,
  onConfig,
}: {
  connected: boolean;
  needsPermission?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onConfig: () => void;
}) {
  return (
    <div className="card conv-onboarding">
      <EmptyState
        variant="groups"
        title={
          connected || needsPermission ? '还没有历史对话' : '群里 @来报 提问后，对话会出现在这里'
        }
        description={
          connected
            ? '长连接已连接。去飞书群里 @来报 提问后，提问与来报的回复会自动记录在这里；如果没有出现，请确认已订阅 im.message.receive_v1 并已发布应用版本。'
            : needsPermission
              ? '长连接已连接，但还缺少接收 @ 消息的权限或事件订阅。请按下方步骤补齐必需权限、添加 im.message.receive_v1 并发布应用版本，然后刷新状态。'
            : '群成员 @来报 的提问与来报的回复都会自动记录在这里。当前长连接未连接，请按下方步骤完成飞书应用配置。'
        }
        actions={
          <>
            <Button type="primary" icon={<SettingOutlined aria-hidden="true" />} onClick={onConfig}>
              去配置中心
            </Button>
            <Button icon={<ReloadOutlined aria-hidden="true" />} loading={refreshing} onClick={onRefresh}>
              刷新状态
            </Button>
          </>
        }
      />
      <div className="conv-guide">
        <div className="conv-guide__head">
          <span className="conv-guide__icon" aria-hidden="true">
            {connected ? <CheckCircleFilled /> : <InfoCircleOutlined />}
          </span>
          <div>
            <strong>{connected ? '长连接已连接，去群里 @来报 试试' : '按以下 3 步开启群内 @ 记录'}</strong>
            <p>
              {connected
                ? '以下步骤可供核对；配置完成后在群里 @来报 提问，对话会自动出现在这里。'
                : '需要完成飞书凭据配置、权限开通与长连接事件订阅；完成后在群里 @来报 即可。'}
            </p>
          </div>
        </div>
        <ol className="conv-guide__steps">
          <li>
            <span className="conv-guide__num">01</span>
            <div>
              <strong>在配置中心填写飞书凭据</strong>
              <p>
          填写 <code className="mono">App ID</code> 与 <code className="mono">App Secret</code>，并测试飞书凭据通过。飞书官方
                SDK 长连接已启用，无需公网回调地址。
              </p>
            </div>
          </li>
          <li>
            <span className="conv-guide__num">02</span>
            <div>
              <strong>在飞书后台开通权限</strong>
              <p>
                必需：<code className="mono">im:message:send_as_bot</code>（发送机器人消息）与{' '}
                <code className="mono">im:message.group_at_msg:readonly</code>（读取群内 @ 消息）；建议：
                <code className="mono">im:chat:readonly</code>（显示群成员姓名）、<code className="mono">bitable:app</code>
                （后续多维表格）。
              </p>
            </div>
          </li>
          <li>
            <span className="conv-guide__num">03</span>
            <div>
              <strong>订阅事件并发布版本</strong>
              <p>
                飞书开放平台 → 事件与回调 → 选择「使用长连接接收事件」→ 添加 <code className="mono">im.message.receive_v1</code> →
                创建并发布应用版本。
              </p>
            </div>
          </li>
        </ol>
        {!connected ? (
          <div className="conv-guide__note">
            <InfoCircleOutlined aria-hidden="true" />
            {needsPermission
              ? '长连接已连接，但还缺少必需权限或事件订阅；完成以上步骤并发布版本后，点击「刷新状态」再去群里 @来报 提问。'
              : '当前长连接未连接；完成以上步骤后点击「刷新状态」，连接成功再到群里 @来报 提问。'}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 页面                                                                         */
/* -------------------------------------------------------------------------- */

export function ConversationsPage() {
  const navigate = useNavigate();
  const goConfig = () => navigate('/config?section=feishu');

  /* ---------- 会话列表（服务端筛选 q / groupId / 分页） ---------- */
  const [convSearchInput, setConvSearchInput] = useState('');
  const [groupId, setGroupId] = useState('');
  const [convPage, setConvPage] = useState(1);
  const debouncedConvSearch = useDebouncedValue(convSearchInput, 350);
  const effectiveConvSearch = convSearchInput.trim() === '' ? '' : debouncedConvSearch.trim();
  const hasListFilter = Boolean(convSearchInput.trim() || groupId);

  useEffect(() => {
    setConvPage(1);
  }, [effectiveConvSearch, groupId]);

  const listState = useApi(
    () =>
      getConversations({
        page: convPage,
        pageSize: 50,
        groupId: groupId || undefined,
        q: effectiveConvSearch || undefined,
      }),
    [convPage, groupId, effectiveConvSearch],
    { keepPreviousData: true },
  );
  const { data: listData, error: listError, loading: listLoading, reload: reloadList } = listState;

  /* ---------- 会话选择 & 消息（方向 / 关键词 / 分页） ---------- */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [direction, setDirection] = useState<MsgDirection>('all');
  const [msgSearchInput, setMsgSearchInput] = useState('');
  const [msgPage, setMsgPage] = useState(1);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const debouncedMsgSearch = useDebouncedValue(msgSearchInput, 350);
  const effectiveMsgSearch = msgSearchInput.trim() === '' ? '' : debouncedMsgSearch.trim();
  const hasMsgFilter = direction !== 'all' || Boolean(msgSearchInput.trim());

  useEffect(() => {
    setMsgPage(1);
  }, [effectiveMsgSearch]);

  const msgState = useApi(
    () =>
      getConversationMessages(selectedId as string, {
        page: msgPage,
        pageSize: 100,
        direction,
        q: effectiveMsgSearch || undefined,
      }),
    [selectedId, msgPage, direction, effectiveMsgSearch],
    { enabled: Boolean(selectedId), keepPreviousData: true },
  );
  const { data: msgData, error: msgError, loading: msgLoading, reload: reloadMessages } = msgState;

  // 打开页面 / 筛选后自动选中第一条会话；当前选中项不在列表里时回退到第一条。
  useEffect(() => {
    if (!listData) return;
    const items = listData.items;
    if (items.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      setMobileChatOpen(false);
      return;
    }
    if (!selectedId || !items.some((item) => item.id === selectedId)) {
      setSelectedId(items[0].id);
      setMsgPage(1);
      setDirection('all');
      setMsgSearchInput('');
      setMobileChatOpen(false);
    }
  }, [listData, selectedId]);

  // 选中会话变化时重置消息筛选（手动点击时也已在 handler 内同步重置，避免额外请求）。
  useEffect(() => {
    setMsgPage(1);
    setDirection('all');
    setMsgSearchInput('');
  }, [selectedId]);

  // 列表 / 消息页码越界保护（筛选后总数变少时回到最后一页）。
  useEffect(() => {
    if (listData && listData.pagination.totalPages > 0 && convPage > listData.pagination.totalPages) {
      setConvPage(listData.pagination.totalPages);
    }
  }, [listData, convPage]);
  useEffect(() => {
    if (msgData && msgData.pagination.totalPages > 0 && msgPage > msgData.pagination.totalPages) {
      setMsgPage(msgData.pagination.totalPages);
    }
  }, [msgData, msgPage]);

  const summary = listData?.summary;
  const connection = listData?.connection ?? null;
  const nowMs = toMillis(listData?.now) ?? Date.now();
  const listItems = listData?.items ?? [];
  const groups = listData?.groups ?? [];
  const selectedFromList = selectedId ? listItems.find((item) => item.id === selectedId) ?? null : null;
  const msgMatches = Boolean(msgData && selectedId && msgData.conversation.id === selectedId);
  const activeConv: ConversationItem | null = msgMatches ? (msgData as NonNullable<typeof msgData>).conversation : selectedFromList;
  const messageItems = msgMatches ? (msgData as NonNullable<typeof msgData>).items : [];
  const threadPagination = msgMatches ? (msgData as NonNullable<typeof msgData>).pagination : null;
  const threadResolving = Boolean(selectedId) && !msgMatches;
  const showMessageSkeleton = Boolean(selectedId) && threadResolving && !msgError;
  const showThreadError = Boolean(selectedId) && threadResolving && Boolean(msgError);
  const showStaleError = Boolean(msgError) && msgMatches;
  const refreshing = (listLoading && Boolean(listData)) || (msgLoading && Boolean(msgData));
  const connected = connection?.state === 'connected' && Boolean(connection.ok);
  const needsPermission = connection?.state === 'connected' && !connection.ok;
  const connMeta = connection ? CONN_META[connection.state] ?? CONN_META.idle : null;

  const refreshAll = () => {
    reloadList();
    if (selectedId) reloadMessages();
  };

  /* ---------- 交互 ---------- */
  const handleSelectConversation = (id: string) => {
    setMobileChatOpen(true);
    if (id === selectedId) return;
    setSelectedId(id);
    setMsgPage(1);
    setDirection('all');
    setMsgSearchInput('');
  };

  const handleDirectionChange = (key: string) => {
    if (key !== 'all' && key !== 'incoming' && key !== 'outgoing') return;
    setDirection(key);
    setMsgPage(1);
  };

  const handleMsgPage = (next: number) => {
    if (msgLoading) return;
    const total = threadPagination?.totalPages ?? 1;
    setMsgPage(Math.min(Math.max(1, next), Math.max(1, total)));
    // 翻页后滚到时间线顶部，便于从最早一条开始读
    const card = document.querySelector('.conv-thread-card');
    if (card && typeof window !== 'undefined') {
      const top = card.getBoundingClientRect().top + window.scrollY - 84;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
    }
  };

  const clearMessageFilters = () => {
    setDirection('all');
    setMsgSearchInput('');
    setMsgPage(1);
  };

  const clearListFilters = () => {
    setConvSearchInput('');
    setGroupId('');
    setConvPage(1);
  };

  /* ---------- 页头 ---------- */
  const header = (
    <PageHeader
      eyebrow="CONVERSATIONS · 群内对话"
      title="历史对话记录"
      description="群成员 @来报 的提问与来报的回复都会记录在这里。可按会话、项目群、方向与关键词回看，并实时查看飞书长连接状态。"
      meta={
        listData && summary ? (
          <>
            <span className="head-meta">
              <span
                className={cn(
                  'status-dot',
                  connMeta ? connDotClass(connection?.state ?? 'idle', Boolean(connection?.ok)) : 'status-dot--checking',
                )}
                aria-hidden="true"
              />
              {connection?.state === 'connected' && !connection.ok ? '飞书长连接已连接 · 待补权限' : connMeta?.label ?? '长连接状态未知'}
            </span>
            <span className="head-meta head-meta--muted">
              共 {summary.conversations} 个会话 · {summary.messages} 条消息
            </span>
            {connection?.lastEventAt ? (
              <span className="head-meta head-meta--muted" title={formatFullDate(connection.lastEventAt)}>
                最近事件 {formatRelative(connection.lastEventAt, nowMs)}
              </span>
            ) : (
              <span className="head-meta head-meta--muted">尚未收到群事件</span>
            )}
          </>
        ) : undefined
      }
      actions={
        <>
          <Button
            icon={<ReloadOutlined spin={refreshing} aria-hidden="true" />}
            onClick={refreshAll}
            disabled={!listData && listLoading}
          >
            {refreshing ? '刷新中…' : '刷新'}
          </Button>
          <Button icon={<SettingOutlined aria-hidden="true" />} onClick={goConfig}>
            配置中心
          </Button>
        </>
      }
    />
  );

  /* ---------- 首屏加载 / 首屏错误 ---------- */
  if (!listData && listLoading) {
    return (
      <div className="page-enter conv-page">
        {header}
        <ConversationsSkeleton />
      </div>
    );
  }

  if (!listData && listError) {
    return (
      <div className="page-enter conv-page">
        {header}
        <div className="card">
          <ErrorState
            error={listError}
            title="历史对话加载失败"
            description={`${describeError(listError)} 请确认 BFF 服务、飞书长连接与 EADAF 数据服务正常后重试。`}
            onRetry={reloadList}
            extra={
              <Button icon={<SettingOutlined aria-hidden="true" />} onClick={goConfig}>
                检查飞书配置
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  if (!listData || !summary) return null;

  const totalConversations = summary.conversations;
  const globalEmpty = totalConversations === 0 && !hasListFilter;
  const filteredEmpty = listItems.length === 0 && !globalEmpty;

  const renderList = () => (
    <>
      <div className="conv-list-card__head">
        <div className="conv-list-card__title-row">
          <h2 className="conv-list-card__title">
            <MessageOutlined aria-hidden="true" /> 会话列表
          </h2>
          <span className="conv-list-card__count">
            {hasListFilter ? `筛选到 ${listData.pagination.total} / 全部 ${summary.conversations}` : `共 ${summary.conversations}`} 个
          </span>
        </div>
      </div>
      <div className="conv-list__tools">
        <Input
          className="search-input conv-list__search"
          prefix={<SearchOutlined aria-hidden="true" />}
          placeholder="搜索会话标题、群名或消息内容…"
          value={convSearchInput}
          onChange={(event) => setConvSearchInput(event.target.value)}
          allowClear
          aria-label="搜索会话"
          onPressEnter={() => setConvPage(1)}
        />
        <Select
          className="conv-group-select"
          value={groupId || 'all'}
          onChange={(value) => setGroupId(value === 'all' ? '' : value)}
          options={[
            { value: 'all', label: '全部项目群' },
            ...groups.map((group) => ({ value: group.id, label: group.projectName || '未命名项目' })),
          ]}
          showSearch
          optionFilterProp="label"
          aria-label="按项目群筛选会话"
          placeholder="全部项目群"
        />
        {hasListFilter ? (
          <button type="button" className="conv-clear-link" onClick={clearListFilters}>
            <CloseOutlined aria-hidden="true" /> 清除搜索与群组筛选
          </button>
        ) : null}
      </div>
      <div className="conv-list__scroll" aria-label="会话列表">
        {listItems.map((conv, index) => {
          const active = conv.id === selectedId;
          const { people, names, more } = participantNames(conv);
          const last = conv.lastMessage;
          const lastAt = conv.lastMessageAt || conv.createdAt;
          const preview = last ? truncateText(last.content.replace(/\s+/g, ' '), 110) : '';
          const lastSender = last ? last.senderName || (last.senderType === 'bot' ? '来报' : '群成员') : '';
          return (
            <button
              type="button"
              key={conv.id}
              className={cn('conv-item', active && 'is-active')}
              onClick={() => handleSelectConversation(conv.id)}
              aria-current={active ? 'true' : undefined}
              aria-label={`查看会话：${conversationTitle(conv)}，${conv.messageCount} 条消息`}
            >
              <span className={cn('conv-item__tile', `conv-item__tile--${index % 4}`)} aria-hidden="true">
                {initialOf(conv.groupName || conv.title || '会')}
              </span>
              <span className="conv-item__main">
                <span className="conv-item__top">
                  <span className="conv-item__title">{conversationTitle(conv)}</span>
                  <time className="conv-item__time" dateTime={lastAt} title={formatFullDate(lastAt)}>
                    {formatRelative(lastAt, nowMs)}
                  </time>
                </span>
                <span className="conv-item__group">
                  <TeamOutlined aria-hidden="true" /> {conv.groupName || '未命名项目群'}
                </span>
                <span className={cn('conv-item__preview', !last && 'conv-item__preview--empty')}>
                  {last ? (
                    <>
                      <span className="conv-item__preview-name">{lastSender}：</span>
                      {preview || '（空消息）'}
                    </>
                  ) : (
                    '暂无消息记录'
                  )}
                </span>
                <span className="conv-item__foot">
                  <span className="conv-item__count">
                    <MessageOutlined aria-hidden="true" /> {conv.messageCount} 条
                  </span>
                  {people.length > 0 ? (
                    <span className="conv-item__people" title={names.join('、')}>
                      <span className="conv-avatars" aria-hidden="true">
                        {people.slice(0, 3).map((person, personIndex) => (
                          <Avatar
                            key={`${person.openId || person.name}-${personIndex}`}
                            name={person.name}
                            toneSeed={person.openId || person.name}
                            size={17}
                          />
                        ))}
                      </span>
                      <span className="conv-item__names">
                        {names.slice(0, 2).join('、')}
                        {more > 0 ? ` +${more}` : ''}
                      </span>
                    </span>
                  ) : (
                    <span className="conv-item__people">暂无参与者</span>
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {listData.pagination.totalPages > 1 ? (
        <div className="conv-list__foot">
          <span>
            第 {listData.pagination.page} / {listData.pagination.totalPages} 页
          </span>
          <div className="conv-pager" role="group" aria-label="会话列表分页">
            <Button
              size="small"
              className="conv-pager__icon-btn"
              icon={<LeftOutlined aria-hidden="true" />}
              onClick={() => setConvPage(Math.max(1, convPage - 1))}
              disabled={listLoading || convPage <= 1}
              aria-label="上一页会话"
              title="上一页会话"
            />
            <span className="conv-pager__label">
              {listData.pagination.page} / {listData.pagination.totalPages}
            </span>
            <Button
              size="small"
              className="conv-pager__icon-btn"
              icon={<RightOutlined aria-hidden="true" />}
              onClick={() => setConvPage(Math.min(listData.pagination.totalPages, convPage + 1))}
              disabled={listLoading || convPage >= listData.pagination.totalPages}
              aria-label="下一页会话"
              title="下一页会话"
            />
          </div>
        </div>
      ) : null}
    </>
  );

  const renderThread = () => {
    if (!activeConv) {
      return (
        <div className="conv-pick">
          <EmptyState
            variant="briefs"
            compact
            title="从左侧选择一个会话"
            description="选择会话后即可查看群内 @来报 的提问、来报的回复与完整时间线。"
            actions={
              <Button className="conv-back-btn" size="small" icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={() => setMobileChatOpen(false)}>
                返回会话列表
              </Button>
            }
          />
        </div>
      );
    }

    const title = conversationTitle(activeConv);
    const { names, more } = participantNames(activeConv);
    const participantLabel = names.length > 0 ? `${names.slice(0, 3).join('、')}${more > 0 || names.length > 3 ? ` 等 ${activeConv.participants.length} 人` : ''}` : '暂无参与者';
    const firstPage = threadPagination?.page ?? msgPage;
    const totalPages = threadPagination?.totalPages ?? 1;
    const totalMessages = threadPagination?.total ?? activeConv.messageCount;

    return (
      <>
        <div className="conv-thread__head">
          <Button
            className="conv-back-btn"
            size="small"
            icon={<ArrowLeftOutlined aria-hidden="true" />}
            onClick={() => setMobileChatOpen(false)}
            aria-label="返回会话列表"
          >
            会话列表
          </Button>
          <span className={cn('conv-thread__tile', `conv-item__tile--${Math.max(0, listItems.findIndex((item) => item.id === activeConv.id)) % 4}`)} aria-hidden="true">
            {initialOf(activeConv.groupName || activeConv.title || '会')}
          </span>
          <div className="conv-thread__title-wrap">
            <div className="conv-thread__title-row">
              <h2 className="conv-thread__title">{title}</h2>
              <Badge tone="primary" size="sm">
                群内对话
              </Badge>
            </div>
            <div className="conv-thread__meta">
              <span className="conv-thread__meta-item">
                <TeamOutlined aria-hidden="true" /> {activeConv.groupName || '未命名项目群'}
              </span>
              <span className="conv-chat-id" title={activeConv.chatId}>
                <span className="mono">{activeConv.chatId}</span>
                <CopyButton text={activeConv.chatId} label="复制群会话 ID" successText="已复制 chatId" />
              </span>
              <span className="conv-thread__meta-item">
                <MessageOutlined aria-hidden="true" /> {activeConv.messageCount} 条消息
              </span>
              {activeConv.lastMessageAt ? (
                <span className="conv-thread__meta-item" title={formatFullDate(activeConv.lastMessageAt)}>
                  <ClockCircleOutlined aria-hidden="true" /> 最近 {formatRelative(activeConv.lastMessageAt, nowMs)}
                </span>
              ) : null}
              <span className="conv-thread__meta-item conv-thread__meta-item--people" title={participantLabel}>
                <span className="conv-avatars" aria-hidden="true">
                  {activeConv.participants.slice(0, 4).map((person, personIndex) => (
                    <Avatar
                      key={`${person.openId || person.name}-${personIndex}`}
                      name={person.name}
                      toneSeed={person.openId || person.name}
                      size={18}
                    />
                  ))}
                </span>
                <span>{participantLabel}</span>
              </span>
            </div>
          </div>
          <div className="conv-thread__actions">
            {activeConv.groupId ? (
              <Link to={`/groups/${activeConv.groupId}`} className="text-link conv-thread__group-link">
                <TeamOutlined aria-hidden="true" /> 查看项目群
              </Link>
            ) : null}
          </div>
        </div>

        <div className="conv-toolbar">
          <PageTabs items={DIRECTION_TABS} value={direction} onChange={handleDirectionChange} ariaLabel="按消息方向筛选" />
          <Input
            className="search-input conv-toolbar__search"
            prefix={<SearchOutlined aria-hidden="true" />}
            placeholder="搜索消息内容…"
            value={msgSearchInput}
            onChange={(event) => setMsgSearchInput(event.target.value)}
            allowClear
            aria-label="搜索消息内容"
          />
          {hasMsgFilter ? (
            <Button
              type="text"
              size="small"
              className="conv-toolbar__clear"
              icon={<CloseOutlined aria-hidden="true" />}
              onClick={clearMessageFilters}
            >
              清除筛选
            </Button>
          ) : null}
          <span className="conv-toolbar__spacer" />
          <span className="conv-toolbar__count" aria-live="polite">
            {threadPagination
              ? `共 ${threadPagination.total} 条${hasMsgFilter ? ' · 已筛选' : ''}`
              : msgLoading
                ? '加载中…'
                : `共 ${activeConv.messageCount} 条`}
          </span>
          {threadPagination ? (
            <ThreadPager page={firstPage} totalPages={totalPages} loading={msgLoading} onChange={handleMsgPage} compact />
          ) : null}
          <Button
            className="conv-toolbar__refresh"
            icon={<ReloadOutlined spin={msgLoading && msgMatches} aria-hidden="true" />}
            onClick={reloadMessages}
            disabled={msgLoading && threadResolving}
          >
            刷新
          </Button>
        </div>

        {showStaleError ? (
          <div className="conv-inline-notice">
            <Notice
              tone="warn"
              title="消息刷新失败，当前展示上一次加载的内容"
              action={
                <Button size="small" icon={<ReloadOutlined aria-hidden="true" />} onClick={reloadMessages}>
                  重试
                </Button>
              }
            >
              {describeError(msgError)}
            </Notice>
          </div>
        ) : null}

        {showMessageSkeleton ? (
          <MessagesSkeleton />
        ) : showThreadError ? (
          <div className="conv-inline-error">
            <ErrorState
              compact
              error={msgError}
              title={msgError?.code === 'CONVERSATION_NOT_FOUND' ? '会话不存在或已被删除' : '消息加载失败'}
              description={
                msgError?.code === 'CONVERSATION_NOT_FOUND'
                  ? '该会话可能已被清理，或已不在当前列表中。刷新会话列表查看其他会话。'
                  : undefined
              }
              onRetry={reloadMessages}
              extra={
                <Button
                  icon={<ReloadOutlined aria-hidden="true" />}
                  onClick={() => {
                    setSelectedId(null);
                    reloadList();
                  }}
                >
                  刷新会话列表
                </Button>
              }
            />
          </div>
        ) : messageItems.length === 0 ? (
          <div className="conv-inline-empty">
            <EmptyState
              variant="search"
              compact
              title={hasMsgFilter ? '没有符合条件的消息' : '这个会话还没有消息'}
              description={
                hasMsgFilter
                  ? '当前方向与关键词下没有匹配的消息，试试更换关键词，或清除筛选查看全部消息。'
                  : '群成员 @来报 的提问与来报的回复会出现在这里。'
              }
              actions={
                hasMsgFilter ? (
                  <Button icon={<CloseOutlined aria-hidden="true" />} onClick={clearMessageFilters}>
                    清除消息筛选
                  </Button>
                ) : (
                  <Button icon={<ReloadOutlined aria-hidden="true" />} onClick={reloadMessages}>
                    刷新消息
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className={cn('conv-messages', msgLoading && 'is-refreshing')} aria-busy={msgLoading}>
            {messageItems.map((message, index) => {
              const currentDay = formatDate(message.sentAt);
              const previousDay = index > 0 ? formatDate(messageItems[index - 1].sentAt) : null;
              return (
                <Fragment key={message.id}>
                  {currentDay !== previousDay ? (
                    <div className="conv-day">
                      <span>{dayLabel(message.sentAt, nowMs)}</span>
                    </div>
                  ) : null}
                  <MessageBubble message={message} nowMs={nowMs} />
                </Fragment>
              );
            })}
          </div>
        )}

        {threadPagination && threadPagination.total > 0 ? (
          <div className="conv-thread__foot">
            <span className="conv-thread__foot-info">
              第 {threadPagination.page} / {threadPagination.totalPages} 页 · 共 {threadPagination.total} 条消息 · 每页 {threadPagination.pageSize} 条
              {threadPagination.totalPages > 1 ? ' · 翻页从最早一条开始阅读' : ''}
            </span>
            {threadPagination.totalPages > 1 ? (
              <>
                <div className="conv-page-numbers" role="group" aria-label="消息页码">
                  {buildPageNumbers(threadPagination.page, threadPagination.totalPages).map((pageNumber) => (
                    <button
                      key={pageNumber}
                      type="button"
                      className={cn('conv-page-num', pageNumber === threadPagination.page && 'is-active')}
                      onClick={() => handleMsgPage(pageNumber)}
                      disabled={msgLoading}
                      aria-label={`第 ${pageNumber} 页消息`}
                      aria-current={pageNumber === threadPagination.page ? 'page' : undefined}
                    >
                      {pageNumber}
                    </button>
                  ))}
                </div>
                <ThreadPager
                  page={threadPagination.page}
                  totalPages={threadPagination.totalPages}
                  loading={msgLoading}
                  onChange={handleMsgPage}
                />
              </>
            ) : null}
          </div>
        ) : null}
      </>
    );
  };

  /* ---------- 渲染 ---------- */
  return (
    <div className="page-enter conv-page">
      {header}

      {listError ? (
        <Notice
          tone="warn"
          title="会话列表刷新失败，当前展示上一次加载的数据"
          action={
            <Button size="small" icon={<ReloadOutlined aria-hidden="true" />} onClick={reloadList}>
              重试
            </Button>
          }
        >
          {describeError(listError)}
        </Notice>
      ) : null}

      {connection ? (
        <ConnectionBanner
          connection={connection}
          nowMs={nowMs}
          hasHistory={totalConversations > 0}
          refreshing={refreshing}
          onRefresh={refreshAll}
          onConfig={goConfig}
        />
      ) : null}

      <div className="conv-stats" aria-label="对话统计">
        <div className="conv-stat card">
          <span className="conv-stat__icon tone-bg-indigo" aria-hidden="true">
            <MessageOutlined />
          </span>
          <div className="conv-stat__body">
            <span className="conv-stat__label">会话数</span>
            <span className="conv-stat__value">{summary.conversations}</span>
          </div>
        </div>
        <div className="conv-stat card">
          <span className="conv-stat__icon tone-bg-violet" aria-hidden="true">
            <CommentOutlined />
          </span>
          <div className="conv-stat__body">
            <span className="conv-stat__label">消息数</span>
            <span className="conv-stat__value">{summary.messages}</span>
          </div>
        </div>
        <div className="conv-stat card">
          <span className="conv-stat__icon tone-bg-amber" aria-hidden="true">
            <SendOutlined />
          </span>
          <div className="conv-stat__body">
            <span className="conv-stat__label">@来报</span>
            <span className="conv-stat__value">{summary.incoming}</span>
          </div>
        </div>
        <div className="conv-stat card">
          <span className="conv-stat__icon tone-bg-mint" aria-hidden="true">
            <RobotOutlined />
          </span>
          <div className="conv-stat__body">
            <span className="conv-stat__label">来报回复</span>
            <span className="conv-stat__value">{summary.outgoing}</span>
          </div>
        </div>
      </div>

      {globalEmpty ? (
                    <OnboardingCard
                      connected={connected}
                      needsPermission={needsPermission}
                      refreshing={refreshing}
                      onRefresh={refreshAll}
                      onConfig={goConfig}
                    />
      ) : filteredEmpty ? (
        <div className="card conv-filter-empty">
          <EmptyState
            variant="search"
            title="没有找到匹配的会话"
            description={
              effectiveConvSearch || convSearchInput.trim()
                ? `没有与「${convSearchInput.trim()}」匹配的会话${groupId ? '（已限定项目群）' : ''}。试试更换关键词、切换项目群，或清除筛选查看全部会话。`
                : '当前项目群下没有会话记录，切换其他项目群或清除筛选后再看看。'
            }
            actions={
              <>
                <Button icon={<CloseOutlined aria-hidden="true" />} onClick={clearListFilters}>
                  清除搜索与群组筛选
                </Button>
                <Button icon={<ReloadOutlined aria-hidden="true" />} onClick={refreshAll} loading={refreshing}>
                  刷新
                </Button>
              </>
            }
          />
        </div>
      ) : (
        <div className={cn('conv-layout', mobileChatOpen && 'is-mobile-chat')}>
          <section className={cn('card conv-list-card', listLoading && 'is-loading')} aria-label="会话列表" aria-busy={listLoading}>
            {renderList()}
          </section>
          <section
            className={cn('card conv-thread-card', msgLoading && msgMatches && 'is-loading')}
            aria-label="消息时间线"
            aria-busy={msgLoading}
          >
            {renderThread()}
          </section>
        </div>
      )}
    </div>
  );
}
