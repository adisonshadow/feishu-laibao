function timestamp(): string {
  return new Date().toISOString();
}

function write(level: string, message: string, extra?: Record<string, unknown>): void {
  const line = `[${timestamp()}] [${level}] ${message}`;
  if (extra && Object.keys(extra).length) {
    try {
      console[level === 'error' ? 'error' : 'log'](`${line} ${JSON.stringify(extra)}`);
    } catch {
      console.log(line);
    }
  } else {
    console[level === 'error' ? 'error' : 'log'](line);
  }
}

export const logger = {
  info(message: string, extra?: Record<string, unknown>): void {
    write('info', message, extra);
  },
  warn(message: string, extra?: Record<string, unknown>): void {
    write('warn', message, extra);
  },
  error(message: string, extra?: Record<string, unknown>): void {
    write('error', message, extra);
  },
};

/** 只保留错误消息与可选状态码；绝不把 token、密钥、完整请求体写日志。 */
export function safeError(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 500);
  return String(error).slice(0, 500);
}
