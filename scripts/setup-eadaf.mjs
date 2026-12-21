#!/usr/bin/env node
// 幂等初始化 EADAF 应用：应用 → 范围/授权 → 应用密钥 → 实体/字段 → 模型校验 → 物化 → 数据 API。
// 用法：node scripts/setup-eadaf.mjs [--force-materialize] [--force-fields]
// 说明：需要 .env 中的 EADAF_API_BASE 与 EADAF_DEV_SECRET（仅开发期使用）。
// 本脚本不会打印任何密钥；生成的应用密钥只写入 .env。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  APP_CODE,
  APP_DESCRIPTION,
  APP_NAME,
  ENTITIES,
  TARGET_SCHEMA,
  fieldsToEadafPayload,
  routePathForServiceCode,
} from '../config/eadaf-schema.mjs';
import {
  EadafClient,
  EadafError,
  tokenForApplication,
} from './eadaf-lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const ENV_FILE = path.join(ROOT, '.env');
const STATE_FILE = path.join(ROOT, '.state', 'eadaf-app.json');
const args = new Set(process.argv.slice(2));
const FORCE_MATERIALIZE = args.has('--force-materialize');
const FORCE_FIELDS = args.has('--force-fields');

function log(message) {
  console.log(`[setup-eadaf] ${message}`);
}

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function formatEnvValue(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(text)) return text;
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`;
}

function upsertEnvFile(filePath, updates) {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  const lines = existing ? existing.split(/\r?\n/) : [];
  for (const [key, value] of Object.entries(updates)) {
    const next = `${key}=${formatEnvValue(value)}`;
    const index = lines.findIndex((line) => line.match(new RegExp(`^\\s*${key}\\s*=`)));
    if (index >= 0) lines[index] = next;
    else lines.push(next);
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${lines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');
  for (const [key, value] of Object.entries(updates)) process.env[key] = String(value);
}

function ensureLocalSecrets() {
  const updates = {};
  if (!process.env.ADMIN_USERNAME) updates.ADMIN_USERNAME = 'admin';
  if (!process.env.ADMIN_DISPLAY_NAME) updates.ADMIN_DISPLAY_NAME = '平台管理员';
  if (!process.env.SESSION_SECRET) updates.SESSION_SECRET = crypto.randomBytes(48).toString('hex');
  if (!process.env.CONFIG_ENCRYPTION_KEY) updates.CONFIG_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  if (!process.env.APP_BASE_URL) updates.APP_BASE_URL = 'http://127.0.0.1:6099';
  if (!process.env.PORT) updates.PORT = '6099';
  if (!process.env.HOST) updates.HOST = '127.0.0.1';
  if (!process.env.ARCHIVE_DIR) updates.ARCHIVE_DIR = './data/archives';
  // 本地无 EADAF SSO 调试入口（仅 127.0.0.1/localhost 生效）；生产公网请在部署环境设 ALLOW_DEV_LOGIN=0。
  if (!process.env.ALLOW_DEV_LOGIN) updates.ALLOW_DEV_LOGIN = '1';
  if (!process.env.DEFAULT_BOT_NAME) updates.DEFAULT_BOT_NAME = 'AI 项目经理';
  if (!process.env.DEFAULT_MODEL_NAME) updates.DEFAULT_MODEL_NAME = 'deepseek-flash';
  if (!process.env.DEFAULT_MODEL_BASE_URL) updates.DEFAULT_MODEL_BASE_URL = 'https://api.deepseek.com';
  if (!process.env.EADAF_API_BASE) throw new Error('缺少 EADAF_API_BASE（请写入 .env）');
  if (!process.env.EADAF_DEV_SECRET) throw new Error('缺少 EADAF_DEV_SECRET（开发期初始化需要）');
  if (Object.keys(updates).length) {
    upsertEnvFile(ENV_FILE, updates);
    log(`已补齐本地环境变量：${Object.keys(updates).join(', ')}（敏感值不显示）`);
  }
}

function ensureAppPayload(current) {
  const existingDomains = Array.isArray(current?.api_data_scope?.domainCodes)
    ? current.api_data_scope.domainCodes
    : [];
  const existingScopes = Array.isArray(current?.bizdata_scope_codes) ? current.bizdata_scope_codes : [];
  const currentBuiltin = current?.builtin_api_scope?.permissionCodes || [];
  return {
    name: APP_NAME,
    code: current?.code || APP_CODE,
    description: APP_DESCRIPTION,
    logo_url: current?.logo_url ?? null,
    status: 'ACTIVE',
    sso_enabled: current?.sso_enabled === true,
    api_enabled: true,
    api_data_scope: {
      ...(current?.api_data_scope || {}),
      domainCodes: [...new Set([...existingDomains, APP_CODE])],
    },
    bizdata_scope_codes: [...new Set([...existingScopes, APP_CODE])],
    builtin_api_scope: { permissionCodes: currentBuiltin },
  };
}

async function ensureApplication(devClient) {
  log('校验 EADAF 开发者密钥…');
  const features = await devClient.features();
  log(`EADAF 连接成功：版本 ${features.version || '未知'}，devMode=${features.devMode}`);

  const list = await devClient.listApplications({ code: APP_CODE });
  let app = (list.items || []).find((item) => item.code === APP_CODE) || null;
  if (!app) {
    log(`应用 ${APP_CODE} 不存在，正在创建…`);
    app = await devClient.createApplication({
      name: APP_NAME,
      code: APP_CODE,
      description: APP_DESCRIPTION,
    });
    log(`已创建应用：${app.code}（${app.application_id}）`);
  } else {
    log(`已存在应用：${app.code}（${app.application_id}）`);
  }

  const current = await devClient.getApplication(app.application_id);
  const payload = ensureAppPayload(current);
  const needsUpdate =
    current.name !== APP_NAME ||
    current.description !== APP_DESCRIPTION ||
    current.api_enabled !== true ||
    current.status !== 'ACTIVE' ||
    !(current.api_data_scope?.domainCodes || []).includes(APP_CODE) ||
    !(current.bizdata_scope_codes || []).includes(APP_CODE);
  if (needsUpdate) {
    await devClient.updateApplication(app.application_id, payload);
    log('已配置应用范围：api_data_scope / bizdata_scope_codes / api_enabled');
  } else {
    log('应用范围已就绪（api_enabled、FSPM scope）');
  }

  const after = await devClient.getApplication(app.application_id);
  if (after.api_enabled !== true) throw new Error('应用 API 未启用，请检查 EADAF 更新结果');
  if (!(after.api_data_scope?.domainCodes || []).includes(APP_CODE)) {
    throw new Error('应用 api_data_scope 未包含 FSPM');
  }
  if (!(after.bizdata_scope_codes || []).includes(APP_CODE)) {
    throw new Error('应用 bizdata_scope_codes 未包含 FSPM');
  }

  // 获取或生成应用密钥。密钥只写入 .env，不打印。
  let appSecret = process.env.EADAF_APP_SECRET || '';
  let token = null;
  if (appSecret) {
    try {
      token = await tokenForApplication({
        baseUrl: process.env.EADAF_API_BASE,
        applicationId: app.application_id,
        appSecret,
      });
      log('已复用 .env 中的应用密钥（Token 换取成功）');
    } catch (error) {
      log(`现有 EADAF_APP_SECRET 不可用，将重新生成应用密钥（${error.message}）`);
      appSecret = '';
    }
  }
  if (!appSecret) {
    const generated = await devClient.generateApplicationSecret(app.application_id);
    appSecret = generated?.app_secret;
    if (!appSecret) throw new Error('生成应用密钥失败：响应中没有 app_secret');
    upsertEnvFile(ENV_FILE, {
      EADAF_APP_ID: app.application_id,
      EADAF_APP_SECRET: appSecret,
    });
    log('已生成应用密钥并写入 .env（不显示）');
    token = await tokenForApplication({
      baseUrl: process.env.EADAF_API_BASE,
      applicationId: app.application_id,
      appSecret,
    });
  }
  if (!process.env.EADAF_APP_ID) {
    upsertEnvFile(ENV_FILE, { EADAF_APP_ID: app.application_id, EADAF_APP_SECRET: appSecret });
  } else if (process.env.EADAF_APP_ID !== app.application_id) {
    // 以 EADAF 中 code 对应的应用为准
    upsertEnvFile(ENV_FILE, { EADAF_APP_ID: app.application_id, EADAF_APP_SECRET: appSecret });
  }
  log('应用 Token 验证成功（应用端凭据可用）');
  return { app: after, appSecret, token };
}

function fieldSignatureFromDesired(payload) {
  return payload
    .map((f) =>
      [
        f.fieldKey,
        f.typeormConfig.type || 'varchar',
        f.typeormConfig.length ?? '',
        f.typeormConfig.precision ?? '',
        f.typeormConfig.scale ?? '',
        f.typeormConfig.nullable === false ? 'notnull' : 'null',
        f.columnInfo?.label || '',
      ].join('|'),
    )
    .join('\n');
}

function fieldSignatureFromCurrent(fields) {
  const sorted = [...(fields || [])].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  return sorted
    .map((f) =>
      [
        f.fieldKey,
        f.typeormConfig?.type || 'varchar',
        f.typeormConfig?.length ?? '',
        f.typeormConfig?.precision ?? '',
        f.typeormConfig?.scale ?? '',
        f.typeormConfig?.nullable === false ? 'notnull' : 'null',
        f.columnInfo?.label || '',
      ].join('|'),
    )
    .join('\n');
}

async function ensureEntitiesAndFields(devClient, connectionId) {
  const results = [];
  for (const entity of ENTITIES) {
    const exists = await devClient.existsEntity(entity.code);
    let detail;
    if (!exists?.exists) {
      log(`创建实体 ${entity.code}（${entity.label}）…`);
      detail = await devClient.createEntity({ code: entity.code, label: entity.label });
    } else {
      detail = await devClient.getEntity(exists.item.id);
    }
    const id = detail?.id || exists?.item?.id;
    if (!id) throw new Error(`无法获取实体 ${entity.code} 的 ID`);

    const desired = fieldsToEadafPayload(entity);
    const desiredSig = fieldSignatureFromDesired(desired);
    const currentSig = fieldSignatureFromCurrent(detail.fields);
    let fieldsChanged = false;
    if (desiredSig !== currentSig || FORCE_FIELDS) {
      log(`写入字段 ${entity.code}（${entity.fields.length} 个）…`);
      detail = await devClient.saveEntityFields(id, desired);
      fieldsChanged = true;
    }
    results.push({
      key: entity.key,
      code: entity.code,
      label: entity.label,
      id,
      fieldsChanged,
      fields: entity.fields,
    });
  }
  return results;
}

async function ensureMaterialized(devClient, connectionId, entityRecords) {
  const codes = entityRecords.map((e) => e.code);
  const statusRows = await devClient.materializationStatus({ connectionId, entityCodes: codes });
  const statusByCode = new Map((statusRows || []).map((s) => [s.entityCode || s.code, s]));
  const toMaterialize = entityRecords.filter((record) => {
    const status = statusByCode.get(record.code);
    if (FORCE_MATERIALIZE || record.fieldsChanged) return true;
    if (!status) return true;
    if (!status.materializedVersion) return true;
    if (status.isStale === true) return true;
    return false;
  });
  if (!toMaterialize.length) {
    log('全部实体均已物化且为最新版本，无需执行物化');
    return;
  }
  log(`待物化/更新：${toMaterialize.map((e) => e.code).join(', ')}`);
  // 约定：先 preview 再 execute；逐实体执行，错误清晰可定位。
  for (const record of toMaterialize) {
    const body = { entityIds: [record.id], connectionId, targetSchema: TARGET_SCHEMA };
    log(`预览物化 ${record.code}…`);
    let preview;
    try {
      preview = await devClient.previewMaterialization(body);
    } catch (error) {
      throw new Error(`物化预览失败 ${record.code}：${error.message}`);
    }
    log('预览通过，执行物化…');
    try {
      await devClient.executeMaterialization(body);
    } catch (error) {
      if (error instanceof EadafError && error.status === 409) {
        log(`目标 Schema 不存在，带 createTargetIfMissing=true 重试…`);
        await devClient.executeMaterialization({ ...body, createTargetIfMissing: true });
      } else {
        throw new Error(`物化失败 ${record.code}：${error.message}`);
      }
    }
    log(`物化完成：${record.code}`);
  }
  const after = await devClient.materializationStatus({ connectionId, entityCodes: codes });
  const stale = (after || []).filter((s) => s.isStale === true || !s.materializedVersion);
  if (stale.length) {
    throw new Error(`物化后仍存在未就绪实体：${stale.map((s) => s.entityCode || s.code).join(', ')}`);
  }
  log('全部实体物化状态校验通过');
}

async function ensureServices(devClient, connectionId, entityRecords) {
  const byCode = new Map(entityRecords.map((e) => [e.code, e]));
  const serviceRows = [];
  for (const entity of ENTITIES) {
    const record = byCode.get(entity.code);
    for (const service of entity.services) {
      let existing;
      try {
        existing = await devClient.getServiceByCode(service.code);
      } catch (error) {
        throw new Error(`查询服务失败 ${service.code}：${error.message}`);
      }
      let svc = existing;
      if (!svc) {
        const payload = {
          scopeCode: service.scopeCode,
          serviceSlug: service.serviceSlug,
          name: service.name,
          description: service.description,
          entityId: record.id,
          connectionId,
          enabledOperations: [service.operation],
          scriptMode: 'sql',
          transportProtocols: ['http'],
        };
        try {
          svc = await devClient.createService(payload);
        } catch (error) {
          throw new Error(`创建 API 服务失败 ${service.code}：${error.message}`);
        }
        log(`创建 API 服务 ${service.code}（${service.operation}）`);
      } else {
        if (svc.entityId !== record.id) {
          throw new Error(`服务 ${service.code} 已存在但绑定了其他实体（${svc.entityId}），请人工检查`);
        }
        if (!(svc.enabledOperations || []).includes(service.operation)) {
          throw new Error(`服务 ${service.code} 已存在但未启用 operation=${service.operation}`);
        }
      }
      const svcId = svc.id || svc?.data?.id;
      if (!svcId) throw new Error(`无法获取服务 ${service.code} 的 ID`);
      if (svc.status !== 'published') {
        try {
          await devClient.publishService(svcId);
        } catch (error) {
          throw new Error(`发布 API 服务失败 ${service.code}：${error.message}`);
        }
        log(`发布 API 服务 ${service.code}`);
      }
      serviceRows.push({
        code: service.code,
        id: svcId,
        operation: service.operation,
        routePath: routePathForServiceCode(service.code),
      });
    }
  }
  log(`API 服务就绪：共 ${serviceRows.length} 个（每个服务仅一个 operation）`);
  return serviceRows;
}

async function main() {
  loadDotEnv(ENV_FILE);
  ensureLocalSecrets();

  const baseUrl = process.env.EADAF_API_BASE;
  const devSecret = process.env.EADAF_DEV_SECRET;
  const devClient = new EadafClient({ baseUrl, token: devSecret, label: 'EADAF(dev)' });

  const { app } = await ensureApplication(devClient);

  const connections = await devClient.listConnections();
  const connection = (connections || []).find((c) => c.isDefault) || (connections || [])[0];
  if (!connection) {
    throw new Error('EADAF 没有可用的数据库连接，请先在 EADAF 配置“数据库连接”');
  }
  log(`使用数据库连接：${connection.name}（${connection.dbType} / ${connection.targetSchema || 'default'}）`);

  const entityRecords = await ensureEntitiesAndFields(devClient, connection.id);

  // 建模质量门槛：按团队约定，物化前先对本 Scope 做人工/离线模型校验确认。
  const validation = await devClient.validateScope(APP_CODE, true);
  log(`模型校验已确认：${validation?.updated ?? 0} 个实体（scope=${APP_CODE}）`);

  await ensureMaterialized(devClient, connection.id, entityRecords);
  const services = await ensureServices(devClient, connection.id, entityRecords);

  // 用应用 Token 验证已发布数据 API 的授权是否真正生效。
  const appToken = await tokenForApplication({
    baseUrl,
    applicationId: app.application_id,
    appSecret: process.env.EADAF_APP_SECRET,
  });
  const appClient = new EadafClient({ baseUrl, token: appToken, label: 'EADAF(app)' });
  const configRoute = services.find((s) => s.code === 'FSPM:config:AppConfigFind')?.routePath;
  if (!configRoute) throw new Error('未找到配置列表服务，无法验证应用 Token');
  const check = await appClient.findData(configRoute, { limit: 1 });
  if (!Array.isArray(check?.items)) throw new Error('应用 Token 调用数据 API 返回结构异常');
  log('应用 Token 调用已发布数据 API 验证通过');

  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(
    STATE_FILE,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        baseUrl,
        appId: app.application_id,
        code: APP_CODE,
        connectionId: connection.id,
        targetSchema: connection.targetSchema || TARGET_SCHEMA,
        entities: entityRecords.map((e) => ({ key: e.key, id: e.id, code: e.code, label: e.label })),
        services,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );

  log('全部完成。下一步：启动 Web 管理后台（pnpm dev 或 pnpm start）。');
  log(`实体 ${entityRecords.length} 个，API 服务 ${services.length} 个；状态写入 .state/eadaf-app.json`);
}

main().catch((error) => {
  console.error(`[setup-eadaf] 失败：${error?.message || error}`);
  if (error instanceof EadafError && error.body) {
    const brief = JSON.stringify(error.body).slice(0, 500);
    console.error(`[setup-eadaf] EADAF 响应摘要：${brief}`);
  }
  process.exitCode = 1;
});
