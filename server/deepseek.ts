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
