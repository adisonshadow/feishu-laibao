#!/usr/bin/env node
// 清理 scripts/seed-demo.mjs 产生的演示数据与本地归档文件。
// 仅删除 .state/demo-ids.json 里记录的 ID，不影响真实用户数据。
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { tokenForApplication } from './eadaf-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_FILE = path.join(ROOT, '.state', 'demo-ids.json');
const base = process.env.EADAF_API_BASE;
const appId = process.env.EADAF_APP_ID;
const appSecret = process.env.EADAF_APP_SECRET;
if (!fs.existsSync(STATE_FILE)) {
  console.log('没有发现 .state/demo-ids.json，无需清理演示数据。');
  process.exit(0);
}
if (!base || !appId || !appSecret) throw new Error('缺少 EADAF 应用凭据，请先运行 setup:eadaf');

const ids = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
const token = await tokenForApplication({ baseUrl: base, applicationId: appId, appSecret });
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' };

async function remove(servicePath, id) {
  const res = await fetch(`${base}/api/v1/data/${servicePath}/${encodeURIComponent(id)}`, { method: 'DELETE', headers });
  if (!res.ok) {
    const text = await res.text();
    console.warn(`  ! 删除失败 ${servicePath}/${id} HTTP ${res.status}: ${text.slice(0, 160)}`);
    return false;
  }
  return true;
}

const sets = [
  ['tasks', 'FSPM/project/TaskDeleteOne'],
  ['groups', 'FSPM/project/GroupDeleteOne'],
  ['batches', 'FSPM/archive/ArchiveBatchDeleteOne'],
  ['briefs', 'FSPM/project/WeeklyBriefDeleteOne'],
  ['runs', 'FSPM/ops/JobRunDeleteOne'],
  ['auditLogs', 'FSPM/ops/AuditLogDeleteOne'],
];
let removed = 0;
for (const [key, service] of sets) {
  for (const id of ids[key] || []) {
    if (await remove(service, id)) removed += 1;
  }
}
for (const relative of ids.files || []) {
  const full = path.resolve(ROOT, relative);
  const dataRoot = path.resolve(ROOT, 'data');
  if (full.startsWith(dataRoot + path.sep) && fs.existsSync(full)) {
    fs.rmSync(full, { force: true });
    console.log('  已删除演示归档文件', relative);
  }
}
// 清理空的演示归档目录（只在为空时）
for (const dir of ['data/archives/2026/12', 'data/archives/2026', 'data/archives']) {
  const full = path.join(ROOT, dir);
  try {
    if (fs.existsSync(full) && fs.readdirSync(full).length === 0) fs.rmdirSync(full);
  } catch { /* ignore */ }
}
fs.rmSync(STATE_FILE, { force: true });
console.log(`演示数据清理完成：已删除 ${removed} 条 EADAF 记录与相关本地文件。`);
