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
  /** 模型结束原因；length 表示输出（含思考）耗尽 max_tokens 被截断。 */
  finishReason?: string;
  /** 仅推理模型返回：本次回答消耗的思考 token 数。 */
  reasoningTokens?: number;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

/**
 * 生成一次非流式 chat 回复；失败抛出带可读原因的 Error。
 *
 * 对 deepseek-flash 这类默认会深度思考的模型：
 * - 思考 token 与正文共用 max_tokens，小预算下正文会被截断（finish_reason=length）；
 * - 结构化抽取场景可传 disableThinking 关闭思考，并用 jsonMode 约束为合法 JSON；
 * - 若兼容端点不识别这些扩展参数（400），会自动去掉后重试一次。
 */
export async function createDeepSeekChat(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: DeepSeekChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** 关闭深度思考（仅对支持 thinking 参数的模型/端点生效）。 */
  disableThinking?: boolean;
  /** 要求模型只输出合法 JSON（response_format=json_object）。 */
  jsonMode?: boolean;
}): Promise<DeepSeekChatResult> {
  if (!params.apiKey) throw new Error('尚未配置 DeepSeek API Key');
  if (!params.model) throw new Error('尚未配置模型名称');
  const endpoint = normalizeChatEndpoint(params.baseUrl);
  const started = Date.now();
  const maxTokens = Math.max(64, Math.min(16384, Math.trunc(params.maxTokens || 1024)));
  const extras: Record<string, unknown> = {};
  if (params.disableThinking) extras.thinking = { type: 'disabled' };
  if (params.jsonMode) extras.response_format = { type: 'json_object' };
  const baseBody = {
    model: params.model,
    messages: params.messages,
    temperature: Math.max(0, Math.min(2, Number.isFinite(params.temperature) ? Number(params.temperature) : 0.2)),
    max_tokens: maxTokens,
    stream: false,
  };
  const call = async (withExtras: boolean): Promise<{ response: Response; text: string; payload: any }> => {
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(withExtras ? { ...baseBody, ...extras } : baseBody),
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
    return { response, text, payload };
  };

  let { response, text, payload } = await call(true);
  // 兼容端点可能不认识 thinking / response_format：带扩展参数 400 时退回标准请求再试一次。
  if (!response.ok && response.status === 400 && Object.keys(extras).length) {
    ({ response, text, payload } = await call(false));
  }
  if (!response.ok) {
    throw new Error(explainDeepSeekError(response.status, payload, text));
  }
  const choices = payload?.choices;
  const choice = Array.isArray(choices) ? choices[0] : null;
  const content = choice ? String(choice?.message?.content || '').trim() : '';
  const finishReason = choice?.finish_reason ? String(choice.finish_reason) : undefined;
  const reasoningTokensRaw = Number(payload?.usage?.completion_tokens_details?.reasoning_tokens);
  const reasoningTokens = Number.isFinite(reasoningTokensRaw) && reasoningTokensRaw > 0 ? reasoningTokensRaw : undefined;
  if (!content) {
    if (finishReason === 'length') {
      throw new Error(
        `模型输出被截断（finish_reason=length${reasoningTokens ? `，思考已消耗 ${reasoningTokens} tokens` : ''}），请提高最大输出 Token 或关闭深度思考`,
      );
    }
    throw new Error('DeepSeek 返回为空或格式异常');
  }
  return {
    content,
    model: String(payload?.model || params.model),
    latencyMs: Date.now() - started,
    finishReason,
    reasoningTokens,
    usage: payload?.usage
      ? {
          promptTokens: payload.usage.prompt_tokens,
          completionTokens: payload.usage.completion_tokens,
          totalTokens: payload.usage.total_tokens,
        }
      : undefined,
  };
}
