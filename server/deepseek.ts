export interface DeepSeekTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  model?: string;
}

function normalizeChatEndpoint(baseUrl: string): string {
  const trimmed = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) throw new Error('模型 API Base URL 必须以 http(s):// 开头');
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

function explainDeepSeekError(status: number, payload: any, fallback: string): string {
  const apiMessage = String(payload?.error?.message || payload?.message || fallback || '').slice(0, 300);
  if (status === 401) return 'DeepSeek API Key 无效或已失效（401），请检查密钥';
  if (status === 402) return 'DeepSeek 账户余额不足（402），请充值后重试';
  if (status === 429) return 'DeepSeek 请求过于频繁或额度受限（429），请稍后重试';
  if (status === 400) return `DeepSeek 请求参数有误（400）：${apiMessage}`;
  if (status >= 500) return `DeepSeek 服务暂时不可用（${status}），请稍后重试`;
  return `DeepSeek 调用失败（${status}）：${apiMessage}`;
}

/** 用最小 chat 请求验证 DeepSeek Key / Base URL / 模型是否可用。 */
export async function testDeepSeekConnection(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
}): Promise<DeepSeekTestResult> {
  const started = Date.now();
  if (!params.apiKey) {
    return { ok: false, message: '尚未填写 DeepSeek API Key', latencyMs: 0 };
  }
  if (!params.model) {
    return { ok: false, message: '尚未填写模型名称', latencyMs: 0 };
  }
  let endpoint: string;
  try {
    endpoint = normalizeChatEndpoint(params.baseUrl);
  } catch (error) {
    return { ok: false, message: (error as Error).message, latencyMs: 0 };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: params.model,
        messages: [{ role: 'user', content: '请只回复：OK' }],
        max_tokens: 48,
        temperature: 0,
        stream: false,
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    const raw = (error as Error)?.name === 'TimeoutError' ? '请求超时' : (error as Error).message;
    return { ok: false, message: `无法连接 DeepSeek API：${raw}`, latencyMs: Date.now() - started };
  }

  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* ignore */
  }
  if (!response.ok) {
    return {
      ok: false,
      message: explainDeepSeekError(response.status, payload, text),
      latencyMs: Date.now() - started,
    };
  }
  const choices = payload?.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return {
      ok: false,
      message: 'DeepSeek 返回异常：响应中没有 choices',
      latencyMs: Date.now() - started,
    };
  }
  const actualModel = String(payload?.model || params.model);
  const content = String(choices[0]?.message?.content || '').trim();
  const msg = content
    ? `连接成功，模型 ${actualModel} 返回「${content.slice(0, 24)}」`
    : `连接成功，模型 ${actualModel} 已响应`;
  return { ok: true, message: msg, latencyMs: Date.now() - started, model: actualModel };
}

export interface DeepSeekChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface DeepSeekChatResult {
  content: string;
  model: string;
  latencyMs: number;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

/** 生成一次非流式 chat 回复（阶段二群内 @ 回复用）；失败抛出带可读原因的 Error。 */
export async function createDeepSeekChat(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: DeepSeekChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<DeepSeekChatResult> {
  if (!params.apiKey) throw new Error('尚未配置 DeepSeek API Key');
  if (!params.model) throw new Error('尚未配置模型名称');
  const endpoint = normalizeChatEndpoint(params.baseUrl);
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        temperature: Math.max(0, Math.min(2, Number.isFinite(params.temperature) ? Number(params.temperature) : 0.2)),
        max_tokens: Math.max(64, Math.min(2048, Math.trunc(params.maxTokens || 1024))),
        stream: false,
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 45_000),
    });
  } catch (error) {
    const raw = (error as Error)?.name === 'TimeoutError' ? '请求超时' : (error as Error).message;
    throw new Error(`无法连接 DeepSeek API：${raw}`);
  }
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    /* ignore */
  }
  if (!response.ok) {
    throw new Error(explainDeepSeekError(response.status, payload, text));
  }
  const choices = payload?.choices;
  const content = Array.isArray(choices) ? String(choices[0]?.message?.content || '').trim() : '';
  if (!content) {
    throw new Error('DeepSeek 返回为空或格式异常');
  }
  return {
    content,
    model: String(payload?.model || params.model),
    latencyMs: Date.now() - started,
    usage: payload?.usage
      ? {
          promptTokens: payload.usage.prompt_tokens,
          completionTokens: payload.usage.completion_tokens,
          totalTokens: payload.usage.total_tokens,
        }
      : undefined,
  };
}
