#!/usr/bin/env node
// 敏感信息扫描：确认 .env 中的真实密钥/口令没有被写入仓库文件（含 dist、docs、tests）。
// 用法：node scripts/scan-secrets.mjs
// 排除：node_modules、.git、.env*、.state、data、logs（这些是本机运行数据，不应入库）。
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
const env = {};
if (fs.existsSync(envFile)) {
  for (const raw of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[line.slice(0, i).trim()] = v;
  }
}

const SECRET_KEYS = [
  'DEEPSEEK_API_KEY',
  'EADAF_DEV_SECRET',
  'EADAF_APP_SECRET',
  'ADMIN_PASSWORD',
  'SESSION_SECRET',
  'CONFIG_ENCRYPTION_KEY',
];
const secrets = SECRET_KEYS.map((key) => ({ key, value: env[key] || '' })).filter((item) => item.value.length >= 6);
if (!secrets.length) {
  console.error('未从 .env 读取到任何可扫描的密钥值；请确认 .env 存在。');
  process.exit(1);
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.state', 'data', 'logs', 'coverage', 'playwright-report', 'test-results']);
const SKIP_FILES = new Set(['.env', '.env.local', '.env.production', '.env.development']);
const findings = [];
let scanned = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
      continue;
    }
    if (entry.name.startsWith('.env') || SKIP_FILES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    let stat;
    try { stat = fs.statSync(full); } catch { continue; }
    if (!stat.isFile() || stat.size > 3_000_000) continue;
    // 跳过明显的二进制文件
    const buf = fs.readFileSync(full);
    if (buf.includes(0)) continue;
    const text = buf.toString('utf8');
    scanned += 1;
    for (const secret of secrets) {
      if (text.includes(secret.value)) {
        const lines = text.split(/\r?\n/);
        lines.forEach((line, index) => {
          if (line.includes(secret.value)) findings.push({ file: rel, line: index + 1, key: secret.key });
        });
      }
    }
    // 额外模式：飞书开发者密钥 / 本项目真实 DeepSeek Key 形态（排除明显占位符）
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (/eadaf_dev_[0-9a-f]{12}_[0-9a-f]{64}/.test(line)) {
        findings.push({ file: rel, line: index + 1, key: 'EADAF developer secret pattern' });
      }
    }
  }
}

walk(ROOT);
// 去重
const unique = [...new Map(findings.map((f) => [`${f.file}:${f.line}:${f.key}`, f])).values()];
if (unique.length) {
  console.error(`发现 ${unique.length} 处疑似敏感信息（扫描 ${scanned} 个文本文件）：`);
  for (const f of unique.slice(0, 50)) console.error(`  - ${f.file}:${f.line} ← ${f.key}`);
  process.exitCode = 1;
} else {
  console.log(`敏感信息扫描通过：扫描 ${scanned} 个文本文件，未发现 .env 中真实密钥/口令或 EADAF 开发者密钥形态。`);
}
