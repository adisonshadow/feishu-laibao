import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import { ZodError } from 'zod';
import { APP_FULL_NAME, APP_VERSION } from '../shared/constants';
import { attachAuth, requireAuth, requireFetchHeader } from './auth';
import { EadafError } from './eadaf';
import { HttpError } from './errors';
import { ROOT_DIR, readEnv } from './env';
import { logger, safeError } from './logger';
import {
  automationRunSchema,
  archiveListQuerySchema,
  auditQuerySchema,
  batchQuerySchema,
  configUpdateSchema,
  conversationListQuerySchema,
  conversationMessagesQuerySchema,
  groupCreateSchema,
  groupUpdateSchema,
  pingGroupSchema,
  runsQuerySchema,
  taskListQuerySchema,
  testFeishuSchema,
  testModelSchema,
} from './schemas';
import {
  createGroup,
  ensureConfigRow,
  exportArchivesCsv,
  getArchiveDetail,
  getAutomation,
  getConfigResponse,
  getConversationMessages,
  getDashboard,
  getGroupDetail,
  getTaskDetail,
  healthCheck,
  listArchiveBatches,
  listArchives,
  listAuditLogs,
  listConversations,
  listGroups,
  listRuns,
  listTasks,
  pingGroup,
  recordAudit,
  resolveArchiveDownload,
  testFeishu,
  testModel,
  updateConfig,
  updateGroup,
} from './store';
import { getBotConnectionInfo, refreshBotConnection } from './bot';
import { registerAuthRoutes } from './sso';
import { runAutomationJob } from './scheduler';
import { canDeleteTasks, deleteTaskAsAuthorizedAdmin } from './task-admin';

function clientIp(req: Request): string {
  return String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 路由层先校验 UUID，避免把非法 ID 传给 EADAF 后透出底层数据库错误。 */
function assertUuidParam(value: string, notFoundCode: string, message: string): void {
  if (!UUID_RE.test(value)) throw new HttpError(404, notFoundCode, message);
}

function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  const env = readEnv();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (env.isProduction) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' data:; connect-src 'self'; object-src 'none'",
    );
  }
  next();
}

function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const started = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/api/') && req.path !== '/healthz') return;
    logger.info(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms`, {
      ip: clientIp(req),
      ...(req.auth ? { actor: req.auth.username } : {}),
    });
  });
  next();
}

export function createApp() {
  const env = readEnv();
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxy) app.set('trust proxy', 1);

  app.use(securityHeaders);
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(requestLogger);
  app.use(attachAuth);

  // 所有写 API 都要求同源自定义头（CSRF 防护）；GET/HEAD 不受影响。
  app.use('/api', requireFetchHeader);

  // ---------------- 公共 ----------------
  app.get(['/healthz', '/api/health'], async (_req, res) => {
    const check = await healthCheck();
    res.status(check.ok ? 200 : 503).json({
      ok: check.ok,
      service: 'fspm-admin',
      version: APP_VERSION,
      time: new Date().toISOString(),
      eadaf: check.eadaf,
    });
  });

  // EADAF 单点登录（OAuth2 授权码 + PKCE）与 BFF 会话路由：
  // GET /auth/login、GET /auth/callback、GET /auth/dev-login（仅本地）、/api/auth/me、/api/auth/logout 等。
  registerAuthRoutes(app);

  // ---------------- 需登录 ----------------
  app.use('/api/admin', requireAuth);

  app.get('/api/admin/dashboard', async (_req, res) => {
    res.json({ data: await getDashboard() });
  });

  app.get('/api/admin/config', async (_req, res) => {
    res.json({ data: await getConfigResponse() });
  });

  app.put('/api/admin/config', async (req, res) => {
    const input = configUpdateSchema.parse(req.body);
    const data = await updateConfig(input, req.auth!.username, clientIp(req));
    // 飞书凭据/域名变化后，长连接需要按新配置重连；失败不阻塞配置保存响应。
    void refreshBotConnection('config-update');
    res.json({ data });
  });

  app.post('/api/admin/config/test-model', async (req, res) => {
    const input = testModelSchema.parse(req.body || {});
    const data = await testModel(input, req.auth!.username, clientIp(req));
    res.json({ data });
  });

  app.post('/api/admin/config/test-feishu', async (req, res) => {
    const input = testFeishuSchema.parse(req.body || {});
    const data = await testFeishu(input, req.auth!.username, clientIp(req));
    void refreshBotConnection('feishu-test');
    res.json({ data });
  });

  app.get('/api/admin/groups', async (_req, res) => {
    res.json({ data: await listGroups() });
  });

  app.post('/api/admin/groups', async (req, res) => {
    const input = groupCreateSchema.parse(req.body);
    const group = await createGroup(input, req.auth!.username, clientIp(req));
    res.status(201).json({ data: group });
  });

  app.get('/api/admin/groups/:id', async (req, res) => {
    assertUuidParam(req.params.id, 'GROUP_NOT_FOUND', '群组不存在');
    res.json({ data: await getGroupDetail(req.params.id) });
  });

  app.patch('/api/admin/groups/:id', async (req, res) => {
    assertUuidParam(req.params.id, 'GROUP_NOT_FOUND', '群组不存在');
    const input = groupUpdateSchema.parse(req.body);
    const group = await updateGroup(req.params.id, input, req.auth!.username, clientIp(req));
    res.json({ data: group });
  });

  app.post('/api/admin/groups/:id/ping', async (req, res) => {
    assertUuidParam(req.params.id, 'GROUP_NOT_FOUND', '群组不存在');
    const input = pingGroupSchema.parse(req.body || {});
    const data = await pingGroup(req.params.id, input, req.auth!.username, clientIp(req));
    res.json({ data });
  });

  app.get('/api/admin/tasks', async (req, res) => {
    const query = taskListQuerySchema.parse(req.query);
    res.json({ data: await listTasks(query) });
  });

  app.get('/api/admin/tasks/:id', async (req, res) => {
    assertUuidParam(req.params.id, 'TASK_NOT_FOUND', '任务不存在');
    const detail = await getTaskDetail(req.params.id);
    const canDelete = await canDeleteTasks({
      username: req.auth!.username,
      displayName: req.auth!.displayName,
    });
    res.json({ data: { ...detail, permissions: { canDelete } } });
  });

  // 删除任务：仅「配置中心 → 任务授权设置」中的授权用户可操作；前端隐藏按钮之外，后端强制校验。
  app.delete('/api/admin/tasks/:id', async (req, res) => {
    assertUuidParam(req.params.id, 'TASK_NOT_FOUND', '任务不存在');
    const actor = { username: req.auth!.username, displayName: req.auth!.displayName };
    if (!(await canDeleteTasks(actor))) {
      await recordAudit({
        actorName: actor.displayName || actor.username,
        actorType: 'admin',
        action: 'task.delete_denied',
        targetType: 'task',
        targetId: req.params.id,
        summary: '未获授权的任务删除请求已拒绝',
        detail: { actorUsername: actor.username },
        ip: clientIp(req),
      });
      throw new HttpError(
        403,
        'TASK_DELETE_FORBIDDEN',
        '当前账号未获得任务删除授权，请联系管理员在「配置中心 → 任务授权设置」中添加',
      );
    }
    const result = await deleteTaskAsAuthorizedAdmin({
      taskId: req.params.id,
      actor,
      ip: clientIp(req),
    });
    res.json({ data: result });
  });

  // 顺序注意：export 必须在 :id 之前。
  app.get('/api/admin/archives/export', async (req, res) => {
    const query = archiveListQuerySchema.parse(req.query);
    const { csv, fileName, count } = await exportArchivesCsv(query);
    await recordAudit({
      actorName: req.auth!.username,
      action: 'archive.export',
      targetType: 'archive',
      targetLabel: '历史任务存档',
      summary: `导出归档数据 ${count} 条（CSV）`,
      detail: { filters: { status: query.status, groupId: query.groupId || '', search: query.search || '', from: query.from || '', to: query.to || '' }, count },
      ip: clientIp(req),
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(Buffer.from(csv, 'utf8'));
  });

  app.get('/api/admin/archives', async (req, res) => {
    const query = archiveListQuerySchema.parse(req.query);
    res.json({ data: await listArchives(query) });
  });

  app.get('/api/admin/archives/:id/download', async (req, res) => {
    assertUuidParam(req.params.id, 'ARCHIVE_NOT_FOUND', '归档记录不存在');
    const { fullPath, fileName } = await resolveArchiveDownload(req.params.id);
    await recordAudit({
      actorName: req.auth!.username,
      action: 'archive.download',
      targetType: 'archive',
      targetId: req.params.id,
      targetLabel: fileName,
      summary: `下载本地归档文件 ${fileName}`,
      ip: clientIp(req),
    });
    res.download(fullPath, fileName);
  });

  app.get('/api/admin/archives/:id', async (req, res) => {
    assertUuidParam(req.params.id, 'ARCHIVE_NOT_FOUND', '归档记录不存在');
    res.json({ data: await getArchiveDetail(req.params.id) });
  });

  app.get('/api/admin/archive-batches', async (req, res) => {
    const { limit } = batchQuerySchema.parse(req.query);
    res.json({ data: { items: await listArchiveBatches(limit) } });
  });

  app.get('/api/admin/runs', async (req, res) => {
    const query = runsQuerySchema.parse(req.query);
    res.json({ data: await listRuns(query) });
  });

  app.get('/api/admin/audit-logs', async (req, res) => {
    const query = auditQuerySchema.parse(req.query);
    res.json({ data: await listAuditLogs(query) });
  });

  app.get('/api/admin/automation', async (_req, res) => {
    res.json({ data: await getAutomation() });
  });

  // 手动触发阶段二自动化任务（到期提醒 / 每周简报 / 30 天归档 / 多维表格同步）；与定时调度共用幂等键。
  app.post('/api/admin/automation/run', async (req, res) => {
    const { jobType } = automationRunSchema.parse(req.body);
    const label =
      jobType === 'reminders'
        ? '到期提醒扫描'
        : jobType === 'weekly_brief'
          ? '每周简报'
          : jobType === 'bitable_sync'
            ? '多维表格同步'
            : '30 天归档扫描';
    const result = await runAutomationJob(jobType, { triggeredBy: 'manual', force: true });
    const summary = result.summary as unknown as Record<string, unknown>;
    await recordAudit({
      actorName: req.auth!.username,
      action: 'automation.run',
      targetType: 'automation',
      targetLabel: label,
      summary: `手动触发：${label}`,
      detail: {
        jobType,
        sent: summary.sent ?? null,
        checked: summary.checked ?? null,
        applied: summary.applied ?? null,
        pushed: summary.pushed ?? null,
        archivedTasks: summary.archivedTasks ?? null,
        batches: summary.batches ?? null,
        failed: summary.failed ?? null,
      },
      ip: clientIp(req),
    });
    res.json({ data: result });
  });

  // 阶段二首版：群内 @ 来报 与 来报回复的历史对话记录
  app.get('/api/admin/conversations', async (req, res) => {
    const query = conversationListQuerySchema.parse(req.query);
    const data = await listConversations(query);
    res.json({ data: { ...data, connection: getBotConnectionInfo(), now: new Date().toISOString() } });
  });

  app.get('/api/admin/conversations/:id/messages', async (req, res) => {
    assertUuidParam(req.params.id, 'CONVERSATION_NOT_FOUND', '对话记录不存在');
    const query = conversationMessagesQuerySchema.parse(req.query);
    res.json({ data: await getConversationMessages(req.params.id, query) });
  });

  // API 404（避免被 SPA fallback 吞掉）
  app.use('/api', (_req, _res, next) => {
    next(new HttpError(404, 'API_NOT_FOUND', '接口不存在'));
  });

  // ---------------- 静态站点 ----------------
  const webDist = path.join(ROOT_DIR, 'dist', 'web');
  const indexHtml = path.join(webDist, 'index.html');
  app.use(
    express.static(webDist, {
      index: false,
      etag: true,
      maxAge: env.isProduction ? '1h' : 0,
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api') || req.path === '/healthz') {
      next();
      return;
    }
    // 静态资源缺失（带扩展名）不应回落为 index.html，否则浏览器会收到 HTML 却按 JS/CSS 执行。
    if (path.extname(req.path)) {
      next();
      return;
    }
    if (fs.existsSync(indexHtml)) {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
      return;
    }
    res
      .status(503)
      .type('html')
      .send(
        `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${APP_FULL_NAME}</title><body style="font-family:system-ui;padding:48px;color:#0f172a"><h1>${APP_FULL_NAME}</h1><p>前端尚未构建。请先在项目根目录执行 <code>pnpm build</code>，再重启服务。</p><p>API 健康检查：<a href="/api/health">/api/health</a></p></body></html>`,
      );
  });

  // 404（静态资源等）
  app.use((_req, _res, next) => {
    next(new HttpError(404, 'NOT_FOUND', '页面或资源不存在'));
  });

  // 统一错误处理
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof ZodError) {
      const issues = error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: issues[0]?.message || '请求参数校验失败',
          details: issues,
        },
      });
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({
        error: { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) },
      });
      return;
    }
    if (error instanceof EadafError) {
      logger.error('EADAF 请求错误', { path: req.path, status: error.status, code: error.code, message: error.message.slice(0, 300) });
      // 只向客户端透出本项目自己构造、可操作的安全错误；其余上游细节仅写服务端日志，
      // 避免把数据库/校验错误原文暴露到浏览器。
      const safeCodes = new Set([
        'EADAF_NOT_CONFIGURED',
        'EADAF_UNREACHABLE',
        'EADAF_UPSTREAM',
        'EADAF_AUTH_FAILED',
        'EADAF_TOKEN_FAILED',
        'EADAF_PARTIAL',
      ]);
      const safe = safeCodes.has(error.code);
      res.status(error.status >= 500 ? error.status : 502).json({
        error: {
          code: error.code || 'EADAF_ERROR',
          message: safe ? error.message : 'EADAF 数据服务未能完成该请求，请检查输入或稍后重试',
        },
      });
      return;
    }
    const bodyError = error as { type?: string; status?: number; statusCode?: number; code?: string };
    if (bodyError?.type === 'entity.too.large' || bodyError?.status === 413 || bodyError?.statusCode === 413) {
      res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: '请求体超过 1MB 限制，请精简后重试' } });
      return;
    }
    if (bodyError?.type === 'entity.parse.failed' || (error instanceof SyntaxError && 'body' in (error as any))) {
      res.status(400).json({ error: { code: 'INVALID_JSON', message: '请求体不是有效的 JSON' } });
      return;
    }
    logger.error('未处理的服务端错误', { path: req.path, method: req.method, error: safeError(error) });
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: '服务器内部错误，请稍后重试' } });
  });

  return app;
}

export async function warmUp(): Promise<void> {
  try {
    await ensureConfigRow();
  } catch (error) {
    logger.warn('启动时初始化配置失败（稍后请求会重试）', { error: safeError(error) });
  }
}
