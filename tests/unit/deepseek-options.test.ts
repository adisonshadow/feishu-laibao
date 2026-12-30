import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDeepSeekChat } from '../../server/deepseek';

/**
 * createDeepSeekChat 的扩展参数与返回值约定：
 * - disableThinking → thinking: { type: 'disabled' }（避免推理 token 挤占正文预算）
 * - jsonMode → response_format: { type: 'json_object' }（结构化抽取强制合法 JSON）
 * - maxTokens 上限提升到 16384（会议纪要 8192 不再被截断到 4096）
 * - 返回值新增 finishReason / reasoningTokens，供调用方识别截断
 * - 兼容端点不认识扩展参数返回 400 时，自动去掉扩展参数重试一次
 *
 * 全部用 mock global fetch，不访问网络、不需要真实密钥。
 */

const ENDPOINT = 'https://api.deepseek.com/chat/completions';
const API_KEY = 'sk-unit-test-fake-key';

interface StubReply {
  status: number;
  body: unknown;
}

interface CapturedCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, any>;
}

/** 用按序返回的响应替换 global fetch，并记录每次请求的 URL/头/JSON body。 */
function stubFetch(replies: StubReply[]): { fetchMock: ReturnType<typeof vi.fn>; calls: CapturedCall[] } {
  const calls: CapturedCall[] = [];
  const fetchMock = vi.fn(async (url: any, init: any = {}) => {
    calls.push({
      url: String(url),
      headers: (init.headers || {}) as Record<string, string>,
      body: JSON.parse(String(init.body || '{}')),
    });
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

function successBody(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    id: 'chatcmpl-unit-test',
    model: 'deepseek-flash',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: '{"ok":true}' },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 34, total_tokens: 46 },
    ...overrides,
  };
}

function baseParams(overrides: Record<string, any> = {}) {
  return {
    baseUrl: 'https://api.deepseek.com',
    apiKey: API_KEY,
    model: 'deepseek-flash',
    messages: [
      { role: 'system' as const, content: '你是结构化抽取助手，只输出 JSON。' },
      { role: 'user' as const, content: '请整理下面的任务清单。' },
    ],
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createDeepSeekChat 请求扩展参数', () => {
  it('disableThinking:true 时请求体带 thinking:{type:"disabled"}，不带 response_format', async () => {
    const { calls } = stubFetch([{ status: 200, body: successBody() }]);

    const result = await createDeepSeekChat(baseParams({ disableThinking: true, temperature: 0 }));

    expect(result.content).toBe('{"ok":true}');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(ENDPOINT);
    expect(calls[0].headers.Authorization).toBe(`Bearer ${API_KEY}`);
    expect(calls[0].body.thinking).toEqual({ type: 'disabled' });
    expect(calls[0].body.response_format).toBeUndefined();
    // 原有基础字段保持不变
    expect(calls[0].body.model).toBe('deepseek-flash');
    expect(calls[0].body.messages).toHaveLength(2);
    expect(calls[0].body.temperature).toBe(0);
    expect(calls[0].body.stream).toBe(false);
  });

  it('jsonMode:true 时请求体带 response_format:{type:"json_object"}，不带 thinking', async () => {
    const { calls } = stubFetch([{ status: 200, body: successBody() }]);

    await createDeepSeekChat(baseParams({ jsonMode: true }));

    expect(calls).toHaveLength(1);
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' });
    expect(calls[0].body.thinking).toBeUndefined();
  });

  it('同时传 disableThinking 与 jsonMode 时两个扩展参数都带上', async () => {
    const { calls } = stubFetch([{ status: 200, body: successBody() }]);

    await createDeepSeekChat(baseParams({ disableThinking: true, jsonMode: true }));

    expect(calls).toHaveLength(1);
    expect(calls[0].body.thinking).toEqual({ type: 'disabled' });
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' });
  });

  it('未传扩展参数时不发送 thinking / response_format', async () => {
    const { calls } = stubFetch([{ status: 200, body: successBody() }]);

    await createDeepSeekChat(baseParams());

    expect(calls).toHaveLength(1);
    expect(calls[0].body.thinking).toBeUndefined();
    expect(calls[0].body.response_format).toBeUndefined();
  });

  it('maxTokens 8192 原样发送（不会被截断到 4096），16384 仍允许，超过 16384 封顶', async () => {
    const { calls } = stubFetch([
      { status: 200, body: successBody() },
      { status: 200, body: successBody() },
      { status: 200, body: successBody() },
    ]);

    await createDeepSeekChat(baseParams({ maxTokens: 8192 }));
    await createDeepSeekChat(baseParams({ maxTokens: 16384 }));
    await createDeepSeekChat(baseParams({ maxTokens: 99999 }));

    expect(calls[0].body.max_tokens).toBe(8192);
    expect(calls[1].body.max_tokens).toBe(16384);
    expect(calls[2].body.max_tokens).toBe(16384);
  });
});

describe('createDeepSeekChat 返回值：finishReason 与 reasoningTokens', () => {
  it('返回 finishReason=stop 与 usage.completion_tokens_details.reasoning_tokens', async () => {
    stubFetch([
      {
        status: 200,
        body: successBody({
          usage: {
            prompt_tokens: 100,
            completion_tokens: 500,
            total_tokens: 600,
            completion_tokens_details: { reasoning_tokens: 321 },
          },
        }),
      },
    ]);

    const result = await createDeepSeekChat(baseParams({ disableThinking: true, jsonMode: true }));

    expect(result.content).toBe('{"ok":true}');
    expect(result.model).toBe('deepseek-flash');
    expect(result.finishReason).toBe('stop');
    expect(result.reasoningTokens).toBe(321);
    expect(result.usage).toMatchObject({ promptTokens: 100, completionTokens: 500, totalTokens: 600 });
    expect(typeof result.latencyMs).toBe('number');
  });

  it('finish_reason=length 时仍返回 finishReason=length，供调用方识别输出被截断', async () => {
    const truncated = successBody({
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: '{"intent":"create_tasks","tasks":[{"title":"未写完' },
          finish_reason: 'length',
        },
      ],
    });
    stubFetch([{ status: 200, body: truncated }]);

    const result = await createDeepSeekChat(baseParams({ maxTokens: 4096 }));

    expect(result.finishReason).toBe('length');
    expect(result.reasoningTokens).toBeUndefined();
    expect(result.content).toContain('create_tasks');
  });
});

describe('createDeepSeekChat 兼容回退：扩展参数触发 400 时去掉参数重试一次', () => {
  it('带 thinking/jsonMode 的请求返回 400 后，去掉特殊参数重试一次并成功', async () => {
    const { fetchMock, calls } = stubFetch([
      {
        status: 400,
        body: { error: { message: 'Unrecognized request argument supplied: thinking', type: 'invalid_request_error' } },
      },
      { status: 200, body: successBody() },
    ]);

    const result = await createDeepSeekChat(
      baseParams({ disableThinking: true, jsonMode: true, maxTokens: 8192, temperature: 0.2 }),
    );

    expect(result.content).toBe('{"ok":true}');
    expect(result.finishReason).toBe('stop');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(2);

    // 第一次：带扩展参数
    expect(calls[0].body.thinking).toEqual({ type: 'disabled' });
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' });
    expect(calls[0].body.max_tokens).toBe(8192);

    // 第二次：扩展参数全部去掉，其余请求内容不变
    expect(calls[1].body.thinking).toBeUndefined();
    expect(calls[1].body.response_format).toBeUndefined();
    expect(calls[1].body.max_tokens).toBe(8192);
    expect(calls[1].body.model).toBe(calls[0].body.model);
    expect(calls[1].body.messages).toEqual(calls[0].body.messages);
    expect(calls[1].body.temperature).toBe(calls[0].body.temperature);
    expect(calls[1].url).toBe(calls[0].url);
  });

  it('不带扩展参数的请求返回 400 时不重试，直接抛出可读错误', async () => {
    const { fetchMock } = stubFetch([
      { status: 400, body: { error: { message: 'model not found' } } },
      { status: 200, body: successBody() },
    ]);

    await expect(createDeepSeekChat(baseParams({ maxTokens: 1024 }))).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('重试后仍失败时只重试一次，并抛出包含状态码与原因的 Error', async () => {
    const { fetchMock, calls } = stubFetch([
      { status: 400, body: { error: { message: 'unknown parameter thinking' } } },
      { status: 400, body: { error: { message: 'invalid response_format' } } },
      { status: 200, body: successBody() },
    ]);

    await expect(createDeepSeekChat(baseParams({ disableThinking: true }))).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(calls[0].body.thinking).toEqual({ type: 'disabled' });
    expect(calls[1].body.thinking).toBeUndefined();
  });
});
