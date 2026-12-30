import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findAll: vi.fn(),
  findById: vi.fn(),
}));

vi.mock('../../server/eadaf', () => ({
  getEadafClient: () => ({ findAll: mocks.findAll, findById: mocks.findById }),
}));

import { getConversationMessages } from '../../server/store';

const CONV_ID = 'conv-1';
const CHAT_ID = 'oc_1';
const THREAD_KEY = `chat:${CHAT_ID}`;

const conversationRow = {
  id: CONV_ID,
  threadKey: THREAD_KEY,
  chatId: CHAT_ID,
  groupId: 'g1',
  title: '美甲 · 群内对话',
  messageCount: 5,
  participantsJson: '[]',
  lastMessageAt: '2026-12-30T08:04:00.000Z',
};

function messageRow(index: number, overrides: Record<string, unknown> = {}) {
  const isBot = index % 2 === 0;
  return {
    id: `msg-${index}`,
    messageKey: `om_${index}`,
    conversationKey: THREAD_KEY,
    chatId: CHAT_ID,
    senderOpenId: isBot ? 'ou_bot' : 'ou_user',
    senderName: isBot ? '小董' : '方言',
    senderType: isBot ? 'bot' : 'user',
    content: `消息 ${index}`,
    messageType: 'text',
    isAtBot: !isBot,
    sentAt: `2026-12-30T08:0${index}:00.000Z`,
    ...overrides,
  };
}

// 故意乱序返回，验证服务端一定按 sentAt 倒序而不是依赖存储顺序。
const messageRows = [messageRow(2), messageRow(5), messageRow(1), messageRow(4), messageRow(3)];

beforeEach(() => {
  mocks.findAll.mockReset();
  mocks.findById.mockReset();
  mocks.findById.mockResolvedValue(conversationRow);
  mocks.findAll.mockImplementation(async (service: string) => {
    if (service === 'groupFind') return [{ id: 'g1', projectName: '美甲', chatId: CHAT_ID }];
    if (service === 'messageFind') return messageRows;
    return [];
  });
});

describe('历史对话消息按时间倒序（DESC）分页', () => {
  it('第 1 页返回最新消息，且每页内部从新到旧', async () => {
    const page1 = await getConversationMessages(CONV_ID, { page: 1, pageSize: 2 });
    expect(page1.items.map((item) => item.content)).toEqual(['消息 5', '消息 4']);
    expect(page1.items[0].sentAt).toBe('2026-12-30T08:05:00.000Z');
    expect(page1.pagination).toMatchObject({ page: 1, pageSize: 2, total: 5, totalPages: 3 });
  });

  it('后续页继续向更早消息翻页（page2: 3,2；page3: 1）', async () => {
    const page2 = await getConversationMessages(CONV_ID, { page: 2, pageSize: 2 });
    expect(page2.items.map((item) => item.content)).toEqual(['消息 3', '消息 2']);
    const page3 = await getConversationMessages(CONV_ID, { page: 3, pageSize: 2 });
    expect(page3.items.map((item) => item.content)).toEqual(['消息 1']);
  });

  it('方向筛选与关键词搜索后仍保持倒序', async () => {
    const incoming = await getConversationMessages(CONV_ID, { page: 1, pageSize: 10, direction: 'incoming' });
    expect(incoming.items.map((item) => item.content)).toEqual(['消息 5', '消息 3', '消息 1']);

    const searched = await getConversationMessages(CONV_ID, { page: 1, pageSize: 10, q: '消息' });
    expect(searched.items.map((item) => item.content)).toEqual(['消息 5', '消息 4', '消息 3', '消息 2', '消息 1']);
  });

  it('会话列表的 lastMessage 仍是最新一条', async () => {
    const result = await getConversationMessages(CONV_ID, { page: 1, pageSize: 100 });
    expect(result.conversation.lastMessage?.content).toBe('消息 5');
    expect(result.conversation.lastMessage?.sentAt).toBe('2026-12-30T08:05:00.000Z');
  });
});
