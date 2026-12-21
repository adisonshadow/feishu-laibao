#!/usr/bin/env node
// 把 BFF 打成单文件 ESM，便于在只带 Node.js 的测试机/容器里运行（无需安装 node_modules）。
// 产物：dist/server/index.mjs；配合 dist/web 与根目录 .env 使用。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outfile = path.join(ROOT, 'dist', 'server', 'index.mjs');
fs.mkdirSync(path.dirname(outfile), { recursive: true });

const result = await build({
  entryPoints: [path.join(ROOT, 'server', 'index.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile,
  minify: false,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
  banner: {
    // 某些 CommonJS 依赖在 ESM 产物里会引用 require / __dirname / __filename
    // （飞书官方 SDK 的 getSdkVersion 就读取 __dirname，做 user-agent 版本探测）。
    // 用 Node 原生能力补齐这些 ESM 中默认不存在的符号作为兜底。
    js: [
      "import { createRequire as __fspmCreateRequire } from 'node:module';",
      "import { fileURLToPath as __fspmFileURLToPath } from 'node:url';",
      "import { dirname as __fspmDirname } from 'node:path';",
      'const require = __fspmCreateRequire(import.meta.url);',
      'const __filename = __fspmFileURLToPath(import.meta.url);',
      'const __dirname = __fspmDirname(__filename);',
    ].join('\n'),
  },
});

if (!fs.existsSync(outfile)) throw new Error('server bundle 未生成');
const stat = fs.statSync(outfile);
console.log(`[build-server] 完成：dist/server/index.mjs（${(stat.size / 1024).toFixed(1)} KB）${result.warnings.length ? `，warnings=${result.warnings.length}` : ''}`);
