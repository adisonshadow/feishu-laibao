# 来报 · 飞书 AI 虚拟项目经理（FSPM）

> **来报**（全称：**来报 · 飞书 AI 虚拟项目经理**，代号 FSPM）——把一个“会看板、会催办、会总结、会从讨论里拆任务”的 AI 虚拟项目经理接进公司的飞书群：
> 用**飞书多维表格**管理项目，用 **EADAF** 承载管理后台的数据与配置，用 **DeepSeek** 做问答、任务抽取与周报，用**本地归档**保证 30 天后的可恢复清理。

- 产品代号：**FSPM**（同时是 EADAF 应用 code 与数据 Scope）
- 当前阶段：**阶段一**（文档 + EADAF 数据模型与数据 API + Web 管理后台）已交付；**阶段二首版已上线（2026-12-21 20:00–20:15）**：飞书官方 SDK 长连接 + 群内 @ 来报 回复 + 历史对话记录；**阶段二其余**（任务抽取/确认流程、到期提醒与周报/归档调度、多维表格读写与同步、机器人入群自动登记、读全群讨论/历史消息、会议纪要）仍为规划设计、尚未实现。**真实 @ 事件端到端待用户补 `im:message.group_at_msg:readonly` 权限、配置 `im.message.receive_v1` 长连接事件并发布版本后验证**。
- 访问地址：本地 `http://127.0.0.1:6099`（`PORT=6099`）；**测试机公网 `https://laibao.jiayuanzhizao.com/`**（已上线，2026-12-21；HTTPS，Nginx 反代 `127.0.0.1:6099`；Docker 容器 `laibao-web` 运行 `dist/server/index.mjs`）
- 仓库/目录名沿用 `feishu-laibao`；产品主品牌已更名为「**来报**」（全称「来报 · 飞书 AI 虚拟项目经理」）；EADAF 应用 code 仍为 `FSPM`。
- 共同基线：[`docs/00-设计简报.md`](docs/00-设计简报.md)

> 安全约定：任何真实密钥、开发者密钥、管理员密码、Token、私钥路径、服务器 IP 均不写入仓库、文档、日志或提交记录。真实值只在本机 `.env`（已 gitignore）或生产密钥管理服务中；**不要读取/复制 `.env` 内容到文档、聊天或工单**。
>
> **交付时密钥状态**：`EADAF_DEV_SECRET` 仍留在本机 `.env`（供阶段二继续开发；运行时 BFF 不使用）；**上线前在 EADAF 禁用并移除**。DeepSeek Key 仅保存在本机 `.env` 与 EADAF 密文；若代码曾外发，建议轮换。其余管理员密码/会话密钥/加密主密钥/应用密钥仅在本机 `.env` 或 EADAF 密文。

## 交付状态（2026-12-21，已交付）

| 范围 | 状态 |
|---|---|
| 全套交付文档（00–10 + `docs/research/feishu-openapi.md` + 本 README + `docs/assets/screenshots/` 14 图） | ✅ **已交付**：阶段一最终验收（191 字段 / 时间戳 / 171 项 E2E）已回填；**阶段二首版（长连接 + @回复 + 历史对话）已同步**；QA 报告（`docs/10-QA验收报告.md`，阶段一快照）已落盘；演示数据已清理，后台为交付空态 |
| EADAF 应用 `FSPM`（显示名「来报」）：10 实体 / **191 字段** / 43 个单 operation 数据 API（37 业务读写 + 6 个预留 `deleteOne`） | ✅ 已初始化；新增 `AppConfig.lastSavedAt`、`Group.lastModifiedAt`、`Task.lastModifiedAt`；6 个删除服务仅技术预留/QA 清理，后台不暴露 |
| BFF（Express 5 + TypeScript）：登录/会话/CSRF/限流、配置加密与只写不读、模型/飞书连通性测试、群组管理、任务只读、历史存档与下载/CSV、总览、自动化、审计、健康检查 | ✅ 已实现；有实测证据（见下） |
| Web 管理后台（React 19 + Vite 8 + Ant Design 6）：登录、总览、项目群组、群组详情、项目任务、历史存档、**历史对话（新）**、自动化、配置中心 | ✅ 阶段一页面/样式/品牌「来报」完成；公网 QA E2E **171/171**（时间戳修复后新增 8 项断言；修复前 163/163）、响应式/a11y **45/45**、官方 E2E **2/2**（含历史对话页）；时间戳 P2 公网复测通过；ghost/登出等 P2 修复后复测通过；**无 P0 / 无 P1 / 无未关闭 P2**；**历史对话页**合成数据公网实测通过（1440/390 截图 48/49；真实 @ 数据待验证） |
| 单元测试 | ✅ **6 文件 30 项**通过（`pnpm test`；新增 `lastModifiedAt`/`lastSavedAt` 映射 2 项 + `tests/unit/bot.test.ts` 7 项：解析/占位/@他人不误触/v2 事件/非文本/输出清理/提示词边界） |
| 后台接口冒烟 | ✅ 50/50 通过（公网 50/50；本机 50/50；`pnpm smoke`，真实 BFF + EADAF + 演示数据） |
| 群组生命周期测试 | ✅ 11/11 通过（`pnpm qa:group`，自动清理） |
| QA API 边界与安全验证 | ✅ **公网 172/172**（本机 6099：170/170；QA `api-boundary`，`.state/qa/logs/`；覆盖鉴权/CSRF/安全头/非法 JSON/413/校验/筛选/日期/非法 UUID/路径穿越/CSV/敏感信息；公网多验 HSTS/production/Secure Cookie） |
| QA 时区与 CSV 注入边界 | ✅ 23/23 通过（QA `api-extras`；Asia/Shanghai 归日、`= + - @` 公式中和、转义） |
| QA 浏览器 E2E / 响应式 / 官方 E2E | ✅ `e2e-main` **171/171**（公网、真实 Chrome、1440×1000）；`e2e-responsive` **45/45**（1280/390/键盘；横向溢出 0、零控制台错误）；官方 `pnpm test:e2e` **2/2**（含历史对话页；`E2E_BASE_URL=https://laibao.jiayuanzhizao.com`） |
| 缺陷 / 时间戳修复 | ✅ **无 P0 / 无 P1 / 无未关闭 P2**；P2 全部修复并 QA 公网复测（ghost 按钮、登出提示、413、日期、非 UUID、CSV 注入、`pnpm test:e2e`）；**时间戳 P2-08 已修复并经 QA 公网复测通过**（配置“上次保存”两次刷新；临时群“最近更新”刷新/列表排第一；e2e-main 171/171 新增 8 项断言）；**P3 建议保留**（图标可访问名、Temperature 失焦自动夹取无显式提示） |
| 敏感信息扫描 | ✅ QA 全仓扫描真实 `.env` 值 0 命中、无密文/Token、无非回环 IP；`pnpm scan:secrets` 通过（docs-writer 终稿复扫 121 个文本文件通过，2026-12-21） |
| 类型检查 / 构建 | ✅ 阶段一 QA 复核 typecheck 0 / build exit 0；**阶段二首版**：`pnpm typecheck` 0 error、`pnpm build` 成功（web 新 assets；server bundle 约 **8.3 MB**，内嵌飞书 SDK + ESM `__dirname` shim；以实际构建输出为准） |
| 测试机部署（laibao） | ✅ 已上线：`https://laibao.jiayuanzhizao.com/` 可访问、`/healthz` 200、根 GET/HEAD 200；容器 `laibao-web`（镜像 `node:22-alpine`；`127.0.0.1:6099:6099`；卷 `/opt/laibao/app:/app`）；Nginx `server_tokens off`；CSP/HSTS/Secure Cookie/`TRUST_PROXY` 已验证；**阶段二首版已部署（20:00–20:15）**，测试机 `FEISHU_WS_ENABLED=true`（默认）且公网日志实测“飞书长连接已连接” |
| **飞书长连接 + @ 回复（阶段二首版）** | ✅ 已实现并上线：`@larksuiteoapi/node-sdk` **1.78.0**、`server/bot.ts`；服务启动自动建连 + 60s 对账；`im.message.receive_v1` → 过滤 → 3 秒内返回/后台串行队列 → 记录入站 → DeepSeek 基于**本群任务事实 + 最近对话**生成 1–4 句回复 → @ 提问人发送 → 记录出站；AI/发送失败有兜底与审计（`bot.reply`/`bot.reply_failed`）；`message_id` 去重；未接入/暂停/归档群礼貌回复。公网长连接状态 **connected**（botName=来报，botOpenId 已回写）；**真实 @ 事件端到端待用户补权限 + 配置事件 + 发版后验证** |
| **历史对话记录（阶段二首版）** | ✅ 新页面 `/conversations`（工作台 → 历史对话；标题“历史对话记录”）：左侧会话列表（搜索/项目群/分页）＋右侧气泡时间线（全部/@来报/来报回复 + 搜索 + 分页）；长连接状态条（已连接/已连接·待补权限/重连/失败/未启用）；统计（会话数/消息数/@来报/来报回复）；空态引导；1440 与 390 无横向溢出、0 console error（合成数据）；截图 `48-conversations-1440.png`、`49-conversations-mobile-390x844.png`（合成数据清理前） |
| **交付态数据 / 空态走查** | ✅ 已清理（lead，2026-12-21 17:50）：`pnpm demo:clean` 删除 **27** 条演示/演示审计与本地演示归档，`.state/demo-ids.json` 已删；随后清空全部 QA/测试审计；EADAF **config=1，groups/tasks/batches/briefs/runs/audits 均为 0**；本机与测试机 `data/archives` 为空；公网空态 Playwright 通过（总览“还差 3 步 / 25% / 1 of 4”等；0 console error）。**阶段二合成对话/消息测试数据已从 EADAF 清掉**（当前无真实 @ 对话记录） |
| 真实飞书凭据 / 权限 / 事件 / 多维表格 / 妙记 | 🟡 **已配置飞书凭据、测试消息成功；长连接 connected**；**当前缺 `im:message.group_at_msg:readonly`，且长连接事件 `im.message.receive_v1` 尚未配置/发布 → 真实 @ 无回复的两个原因**；测试凭据会列出缺失 scope（`11205`=机器人未开启、`99991672`=缺 scope）；补权限+配事件+发版后验证真实 @；多维表格/妙记仍规划 |
| 阶段二其余（首版未含） | 🧭 任务抽取/写入、管理员确认、到期提醒、周六周报、30 天归档执行器、多维表格同步、bot-added 自动登记、读全群讨论/历史消息、会议纪要：**已设计、未实现**（见 05、08） |
| 演示数据清理 | ✅ **已清理（交付为空态）**：`pnpm demo:clean` 已执行（lead，2026-12-21 17:50），随后清空 QA/测试审计；**截图与 QA 报告均为清理前演示数据状态**（保留作验收证据），不是当前交付态 |
| QA 完整报告 | ✅ 已落盘 [`docs/10-QA验收报告.md`](docs/10-QA验收报告.md)（约 420 行；**阶段一**快照：171 项 E2E、23 项单测、无 P0/P1/未关闭 P2；未含阶段二首版）；`docs/assets/screenshots/` 14 张：前 12 张为阶段一 QA 最终版，**48/49 为阶段二首版合成数据**（清理前）；均注明清理前演示/合成状态 |
| 上线前安全待办 | ⏳ `EADAF_DEV_SECRET` 仍在本机 `.env`（供阶段二开发；运行时 BFF 不使用）——**上线前在 EADAF 禁用并移除**；DeepSeek Key 仅本机 `.env` 与 EADAF 密文，若代码曾外发建议轮换 |

> 测试记录与“通过/已实现待验/待执行/未实现”口径见 [`docs/08-测试与验收清单.md`](docs/08-测试与验收清单.md)。**未执行的项目不要当成已通过**；`docs/08` §3 是当前唯一执行记录。

## 主要能力（阶段一 + 阶段二首版）

- **配置中心**：DeepSeek Key/模型/Base/温度/最大 Token/Bot 名称/补充指令；飞书 App ID + App Secret（必填）、Verification Token/Encrypt Key（**可选 · Webhook 兼容**）；周报/提醒/归档规则。密钥 **AES-256-GCM 加密存 EADAF、只写不读、界面只显示掩码、留空不变**。
- **连通性**：模型测试（DeepSeek 最小 chat）；飞书测试（**优先 2026-10 新 OAuth `client_credentials` 接口**，旧 `tenant_access_token/internal` 兼容回退；回填机器人 open_id/名称）；向群发送测试消息。
- **接入群组**：按 `chat_id`（`oc_…`）接入项目群，维护项目名/说明/管理员 Open ID/状态（`active`/`paused`/`archived`）/多维表格绑定；群详情含统计、近期任务、最近归档/周报/运行记录。
- **项目任务（只读）**：按群组/状态/关键词/排序/分页查看；详情抽屉；派生到期状态（逾期/即将到期/正常/无截止/已完成）。
- **历史任务存档**：保留期内/已归档/归档失败/批次视图；按群组、关键词、完成日期筛选；查看批次、本地备份哈希与 `LocalBackupInfo`；下载批次 JSONL、导出 CSV（20 列，含公式注入防护）。
- **自动化与运行记录**：展示 4 项固定策略（周六 11:00 周报、每 30 分钟到期扫描、每日 03:00 归档扫描、每 5 分钟多维表格同步）与运行记录/归档批次/周报记录/审计日志；阶段二前标注“计划中”。
- **群内 @ 来报 回复（阶段二首版，已上线）**：飞书官方 SDK 长连接接收 `im.message.receive_v1`；仅处理群聊中用户 @ 来报 的消息（忽略非 @、@他人、机器人自己）；3 秒内返回并后台串行处理；基于**本群任务事实 + 最近 8 条对话**生成 1–4 句回复（无任务明确说暂无、不编造）；@ 提问人发回群；`message_id` 去重；未接入/暂停/归档群礼貌回复；AI 失败兜底；写 `bot.reply`/`bot.reply_failed` 审计。**当前不写任务/不提醒/不生成周报**。
- **历史对话记录（阶段二首版，已上线）**：`/conversations` 查看每群对话（Conversation 每群一条 + Message 入站/出站）；会话列表/项目群/搜索/分页；气泡时间线（@来报 左、来报回复 右）、方向（全部/@来报/来报回复）+ 关键词筛选 + 分页；飞书长连接状态条（已连接/已连接·待补权限/重连/失败/未启用）；统计卡；空态引导；只读、无新增写 API。
- **安全**：管理员本地账号 + 12h 内存 Session（HttpOnly/SameSite=Lax Cookie）；写请求 `X-Requested-With: fetch`（CSRF）；登录限流 8 次/10 分钟/IP；安全响应头 + 生产 CSP；zod 校验；审计（不记密钥）；`/healthz` 健康检查。
- **演示数据**：`pnpm demo:seed` / `pnpm demo:clean`（仅用于演示/验收；不影响真实配置；**交付态已清理，后台为空态**；截图/QA 报告为清理前演示数据状态）。

**阶段二首版（已上线，2026-12-21 20:00–20:15）**：飞书官方 SDK 长连接 + 群内 @ 来报 回复 + 历史对话记录（详见 02/05/06/08）。

**阶段二其余（规划，未实现）**：任务自动抽取/写入、确认流程、到期提醒调度、周六 11:00 周报调度、多维表格同步、30 天归档执行器、机器人入群自动登记（`bot.added`）、读全群讨论/历史消息、会议纪要转写兜底。详见 [`docs/05-AI虚拟项目经理运行机制.md`](docs/05-AI虚拟项目经理运行机制.md)。

## 界面预览

> 以下截图由 QA/lead 在测试机 **https://laibao.jiayuanzhizao.com/** 截取（`docs/assets/screenshots/`，共 **14 张**）：前 12 张为阶段一 QA 最终版（含时间戳修复后界面），`48/49` 为阶段二首版「历史对话」页面（**合成测试数据**）。**全部截图反映清理前演示/合成数据状态**；lead 已于 2026-12-21 17:50 完成交付前清理，阶段二合成对话数据亦已清掉，当前后台为**空态**（总览“还差 3 步 / 25% / 1 of 4”、群组/任务/存档空态；历史对话“还没有历史对话”/群内 @ 引导，见 08 T-17/T-19A）；如需复现可 `pnpm demo:seed`，演示后 `pnpm demo:clean`。

| 总览（配置向导 + 项目脉搏） | 项目群组（按 chat_id 接入） |
|---|---|
| ![总览](docs/assets/screenshots/04-dashboard-1440.png) | ![项目群组](docs/assets/screenshots/06-groups-1440.png) |
| **历史任务存档（30 天保留 / 本地归档）** | **归档详情（本地备份校验 + 下载）** |
| ![历史存档](docs/assets/screenshots/18-archives-1440.png) | ![归档详情](docs/assets/screenshots/19-archive-drawer-archived-1440.png) |
| **配置中心 · 模型服务（密钥只显示掩码）** | **配置中心 · 飞书应用与事件接入（默认长连接）** |
| ![模型配置](docs/assets/screenshots/27-config-model-1440.png) | ![飞书配置](docs/assets/screenshots/29-config-feishu-1440.png) |
| **项目任务** | **自动化与运行记录** |
| ![项目任务](docs/assets/screenshots/14-tasks-1440.png) | ![自动化](docs/assets/screenshots/25-automation-1440.png) |
| **历史对话记录（阶段二首版 · 合成数据）** | **历史对话 · 移动端（390）** |
| ![历史对话](docs/assets/screenshots/48-conversations-1440.png) | ![历史对话移动端](docs/assets/screenshots/49-conversations-mobile-390x844.png) |

更多：登录页 `01-login-1440.png`、群组详情 `13-group-detail-demo-1440.png`、运行规则 `31-config-rules-1440.png`、移动端 `47-mobile-groups-390x844.png`。

## 技术栈

- **运行时**：Node.js 24 LTS（当前验证 `v24.20.0`）、pnpm（当前 `12.14.0`）、TypeScript、tsx
- **后端**：Express 5、zod、cookie-parser、compression、dayjs；EADAF 数据 API（应用 Token）；DeepSeek REST；飞书 REST + **`@larksuiteoapi/node-sdk` 1.78.0 长连接（`WSClient`，`server/bot.ts`）**
- **前端**：React 19、Vite 8、Ant Design 6、React Router 7、@ant-design/icons
- **测试**：Vitest（单元 **30 项 / 6 文件**；含 `tests/unit/bot.test.ts` 7 项）、Playwright（E2E：`tests/e2e/admin.spec.ts` + `playwright.config.ts`，默认 `http://127.0.0.1:6099`，`E2E_BASE_URL` 可覆盖）、QA 浏览器/边界/响应式脚本、自研冒烟/生命周期/敏感扫描脚本；阶段二首版另有 lead 合成事件/合成对话/公网页面实测记录（见 08）
- **构建/部署**：Vite（前端）+ esbuild（`scripts/build-server.mjs` → 单文件服务端 bundle `dist/server/index.mjs`，阶段二首版约 8.3 MB、内嵌飞书 SDK + `__dirname` ESM shim）；测试机 Docker 容器 `laibao-web` + Nginx HTTPS 反代
- **数据**：EADAF（10 实体 / 191 字段 / 43 数据 API，物化到 `bizdata_mat`）；本地 `data/archives/`（归档 JSONL+manifest）；`data/` 与 `.state/`、`logs/` 均已 gitignore

## 快速开始（Windows / PowerShell 5.1）

> 当前机器只有 **Windows PowerShell 5.1（`powershell.exe`）**，没有 `pwsh`。请用根目录 `start.cmd` / `stop.cmd` / `status.cmd`（内部调用 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\*.ps1`）；PowerShell 7 可选 `pwsh`。

```powershell
cd D:\DEV\feishu-laibao
pnpm install

# 1) 准备本机 .env（从 .env.example 复制；真实值只放本机，不入库/不贴聊天）
#    至少填：EADAF_API_BASE、EADAF_DEV_SECRET（仅初始化；来自 EADAF 平台，管理员本机保存）
#    其余多数由 setup:eadaf 自动补齐并写回 .env（含随机 ADMIN_PASSWORD、SESSION_SECRET、CONFIG_ENCRYPTION_KEY、EADAF 应用密钥）

# 2) 幂等初始化 EADAF：应用 → 范围 → 应用密钥 → 10 实体/191 字段 → 模型校验 → 物化 → 43 个数据 API → 应用 Token 验证
pnpm setup:eadaf

# 3) 构建前端 + 服务端单文件 bundle，并启动后台（:6099，同时服务静态页与 /api）
pnpm build            # = build:web（dist/web）+ build:server（dist/server/index.mjs）
.\start.cmd           # 或前台：pnpm start；或运行 bundle：pnpm start:bundle

# 4) 本地打开 http://127.0.0.1:6099；测试机公网 https://laibao.jiayuanzhizao.com/
#    用户名/密码见本机 .env 的 ADMIN_USERNAME / ADMIN_PASSWORD（setup 生成的随机口令只写入 .env，不打印）
```

- 停止/状态：`.\stop.cmd` / `.\status.cmd`；健康检查：`http://127.0.0.1:6099/healthz`；测试机公网 `curl -fsS https://laibao.jiayuanzhizao.com/healthz`。
- 开发模式：`pnpm dev`（API `tsx watch` :6099 + Vite :5173，打开 `http://127.0.0.1:5173`；`/api`、`/healthz` 代理到 6099）。
- **飞书 @ 回复启用（阶段二首版）**：飞书开发者后台开启机器人能力 → 权限管理申请 **必需** `im:message:send_as_bot`、`im:message.group_at_msg:readonly`（建议 `im:chat:readonly` 显示群成员姓名、`bitable:app` 后续）→ 事件与回调选「使用长连接接收事件」并添加 **`im.message.receive_v1`** → **创建并发布应用版本** → 把机器人拉进已接入且 `active` 的群 → 后台保存飞书凭据并测试/发测试消息 → 群里 `@来报`。**当前用户还缺 `im:message.group_at_msg:readonly`、事件订阅与发版，真实 @ 尚未验证**（见 04 §4/§5/§8.4）。
- **长连接单实例**：`FEISHU_WS_ENABLED` 默认 `true`；**测试机保持 true（已实测 connected）**；**本机 `.env` 设为 `false`**，避免与线上抢事件（同一应用多客户端时飞书随机投递）。本地开发可仍用 `pnpm dev`（不启动长连接）。
- 演示/验收数据：`pnpm demo:seed`（2 群/13 任务/1 归档批次/2 周报/5 运行记录/4 审计 + 演示归档文件）；**交付态已清理（空态）**；如需复现演示，用后执行 `pnpm demo:clean`。
- 校验命令：`pnpm test`（**30 项单测 / 6 文件**，含 bot 7 项）、`pnpm smoke`（50 项 API 冒烟，需运行中服务）、`pnpm qa:group`（11 项群组生命周期，自动清理）、`pnpm scan:secrets`（敏感信息扫描）、`pnpm typecheck`、`pnpm build`、`pnpm test:e2e`（Playwright E2E，阶段二首版公网 **2/2 含历史对话页**；`E2E_BASE_URL=https://laibao.jiayuanzhizao.com` 可跑公网）。
- 更完整的初始化、环境变量、备份恢复、轮换、排障与上线检查见 [`docs/07-部署运维与配置手册.md`](docs/07-部署运维与配置手册.md)。
- 飞书应用创建/权限/事件（默认长连接）/群接入/多维表格/会议兜底见 [`docs/04-飞书应用接入指南.md`](docs/04-飞书应用接入指南.md)。

### 关键环境变量（只列名称；真实值见本机 `.env`，绝不入文档）

`EADAF_API_BASE`、`EADAF_APP_ID`、`EADAF_APP_SECRET`、`EADAF_DEV_SECRET`（仅初始化）、`ADMIN_USERNAME`、`ADMIN_DISPLAY_NAME`、`ADMIN_PASSWORD`、`SESSION_SECRET`、`CONFIG_ENCRYPTION_KEY`、`ARCHIVE_DIR`、`DEEPSEEK_API_KEY`（首次引导，可选）、`DEFAULT_BOT_NAME`、`DEFAULT_MODEL_NAME`、`DEFAULT_MODEL_BASE_URL`、`NODE_ENV`、`HOST`、`PORT`、`APP_BASE_URL`、`PUBLIC_BASE_URL`（公网基地址；测试机为 `https://laibao.jiayuanzhizao.com`；长连接默认不需要回调）、**`FEISHU_WS_ENABLED`**（默认 `true`；本机 `.env` 设 `false`，测试机保持 true）、`TRUST_PROXY`。完整说明见 07 §3 与 `.env.example`。

## 文档索引

| 文档 | 内容 |
|---|---|
| [`docs/00-设计简报.md`](docs/00-设计简报.md) | 共同基线与关键决策（不要改） |
| [`docs/01-产品需求文档.md`](docs/01-产品需求文档.md) | 背景/目标、角色、用户旅程、FR-01–FR-38、BR 业务规则、NFR、阶段划分、假设、成功指标与验收口径；含阶段二首版（@回复/历史对话）状态 |
| [`docs/02-系统架构与部署.md`](docs/02-系统架构与部署.md) | 逻辑架构、组件职责、阶段一 + 阶段二首版实际拓扑、阶段二完整拓扑、关键时序（@回复已上线 / 讨论转任务/催办/周报/归档规划）、EADAF 角色、认证与密钥边界、失败处理、可观测性、扩展与安全 |
| [`docs/03-数据模型与存储设计.md`](docs/03-数据模型与存储设计.md) | 10 实体 191 字段完整表、关系、枚举与状态机、43 个数据 API 清单、多维表格映射、本地归档 JSONL/manifest/SHA-256、幂等键、保留与备份 |
| [`docs/04-飞书应用接入指南.md`](docs/04-飞书应用接入指南.md) | 自建应用/机器人/权限（必需 2 项 + 建议 2 项）/事件（长连接已上线，`im.message.receive_v1`）/Token/发布/拉群、管理员识别、多维表格、会议转写兜底、无回复排查、官方链接 |
| [`docs/05-AI虚拟项目经理运行机制.md`](docs/05-AI虚拟项目经理运行机制.md) | 阶段二首版 @ 回复实现（提示词/上下文/兜底/审计）；完整设计的意图路由、JSON 契约、工具白名单、任务抽取与确认、提醒、周报、归档、幂等/降级、Prompt 注入、隐私、指标 |
| [`docs/06-Web管理后台设计.md`](docs/06-Web管理后台设计.md) | 信息架构、页面布局/交互/空态/错误态、**历史对话记录页**、设计语言、配置校验、后台 API 契约（含对话 2 个只读接口）、登录安全、响应式/可访问性、实现范围 |
| [`docs/07-部署运维与配置手册.md`](docs/07-部署运维与配置手册.md) | 环境要求、环境变量表（含 `FEISHU_WS_ENABLED`）、初始化脚本、开发/生产启停（PS5 的 `start.cmd`）、首次登录、配置逐项、飞书权限/事件前置、**长连接运维与单实例**、健康检查、日志、归档备份、密钥轮换、故障排查、上线检查 |
| [`docs/08-测试与验收清单.md`](docs/08-测试与验收清单.md) | 阶段一最终验收记录（E2E 171/171、边界 172/172 等）+ **阶段二首版记录**（单测 30/30、长连接/对话存储/历史对话页：部分通过，真实 @ 待验证）；验收清单、安全/故障降级、上线检查、测试机部署 |
| [`docs/09-决策记录.md`](docs/09-决策记录.md) | 补充 ADR、遗留风险登记、待拍板事项、变更记录 |
| [`docs/10-QA验收报告.md`](docs/10-QA验收报告.md) | 独立 QA **阶段一**最终验收报告（约 420 行；171 项 E2E / 23 项单测，为阶段二首版之前快照）：最终结论、公网实测、逐页结果、P2 复测（含时间戳 P2-08）、P3 建议、证据索引；不含阶段二首版 |
| [`docs/research/feishu-openapi.md`](docs/research/feishu-openapi.md) | 飞书开放平台接入能力调研（2026-12-21；接口/scope/限制/官方链接/置信度/风险） |

## 目录结构

```text
feishu-laibao/
├─ README.md                    本文件
├─ docs/                        交付文档 00–09 + 10-QA验收报告.md + research/ + assets/screenshots/（14 张：阶段一 12 + 历史对话 2）
├─ config/
│  └─ eadaf-schema.mjs          EADAF 数据模型单一事实来源（10 实体/191 字段/43 服务）
├─ server/                      BFF（Express 5 + TypeScript）
│  ├─ index.ts / app.ts         启动、路由、静态托管、安全头、错误处理
│  ├─ store.ts                  配置/群组/任务/归档/总览/审计/自动化/**对话记录**/健康检查
│  ├─ bot.ts                    阶段二首版：飞书长连接（WSClient）、@ 过滤/解析、串行队列、DeepSeek @ 回复、兜底/审计
│  ├─ eadaf.ts                  EADAF 数据 API 客户端（Token 缓存、分页、错误映射）
│  ├─ auth.ts / crypto.ts       会话/限流/CSRF；AES-256-GCM/掩码/SHA-256
│  ├─ feishu.ts / deepseek.ts   飞书访问凭证（新 OAuth 优先 + 旧回退）/机器人能力+scope 诊断/发消息；DeepSeek 测试与群内回复
│  ├─ formatting.ts / schemas.ts / time.ts / logger.ts / env.ts
├─ shared/                      types.ts（DTO 契约）、constants.ts（枚举/标签/调度文字/ID 正则）
├─ web/                         React + Vite 前端（src/pages 含 ConversationsPage、components、api.ts、theme.ts）
├─ scripts/
│  ├─ setup-eadaf.mjs           EADAF 幂等初始化（`pnpm setup:eadaf`）
│  ├─ build-server.mjs          esbuild → 单文件服务端 bundle `dist/server/index.mjs`（`pnpm build:server`）
│  ├─ seed-demo.mjs / clean-demo.mjs   演示数据（`pnpm demo:seed` / `demo:clean`；交付前清理）
│  ├─ smoke-admin.mjs           50 项接口冒烟（`pnpm smoke`，需运行中 BFF）
│  ├─ test-group-lifecycle.mjs  群组生命周期 11 项 QA（`pnpm qa:group`，自动清理）
│  ├─ scan-secrets.mjs          敏感信息扫描（`pnpm scan:secrets`）
│  ├─ start.ps1 / stop.ps1 / status.ps1   PS 5.1 启停/状态（读取 .env 的 PORT，默认 6099）
├─ tests/unit/                  Vitest 单元测试（6 文件 30 项；`bot.test.ts` 7 项）
├─ tests/e2e/admin.spec.ts      官方 Playwright E2E（默认 6099；`E2E_BASE_URL` 可覆盖）
├─ playwright.config.ts         E2E 配置（真实 Chrome；本地复用/自动拉起 BFF）
├─ start.cmd / stop.cmd / status.cmd   根目录 Windows 包装脚本
├─ dist/                        构建产物：`dist/web`（Vite）+ `dist/server/index.mjs`（测试机容器运行；gitignore）
├─ data/archives/               本地归档（gitignore；交付态已清空）
├─ .state/                      初始化结果/服务 PID/演示 ID（gitignore）
├─ logs/                        启动脚本日志（gitignore）
├─ .env.example                 环境变量模板（无真实值；git 跟踪）
├─ .env                         本机密钥（gitignore；文档/聊天绝不出现其内容）
└─ package.json / vite.config.ts / tsconfig.json / vitest.config.ts
```

## 关键约定

1. **品牌与地址**：产品主品牌「**来报**」，全称「**来报 · 飞书 AI 虚拟项目经理**」；技术代号/EADAF 应用 code 始终 `FSPM`，EADAF 应用显示名「来报」已确认。本地 `http://127.0.0.1:6099`；测试机 `https://laibao.jiayuanzhizao.com/`（已上线；Nginx → 127.0.0.1:6099；`APP_BASE_URL`/`PUBLIC_BASE_URL` 为该 HTTPS 地址；`TRUST_PROXY=1`；Docker 容器 `laibao-web`，镜像 `node:22-alpine`、`127.0.0.1:6099:6099`、卷 `/opt/laibao/app:/app`，运行 `dist/server/index.mjs`）。
2. **数据模型以 `config/eadaf-schema.mjs` 为单一事实来源**：10 实体 / **191 字段** / **43 个单 operation 数据 API**（含 6 个 `deleteOne`：Task、Group、ArchiveBatch、WeeklyBrief、JobRun、AuditLog，仅技术预留/QA 清理；**BFF 不暴露删除接口、UI 无删除入口**）。字段/枚举见 03、`shared/constants.ts`、`shared/types.ts`。
3. **EADAF 数据约定**：所有业务字段 nullable，默认/必填/枚举由 BFF 校验；不写 `id`/`created_at`/`updated_at`；JSON 列只接受对象 —— 列表型字段（`tagsJson`、`adminOpenIds`、`participantsJson`、`linkedTaskIdsJson`、`optionsJson`）以 `{"items":[...]}` 存储，BFF 负责包装/拆包；timestamp 列不写显式 `null`（新建省略、更新不传）。
4. **时间戳与“最近保存/最近更新”**：EADAF 数据 API 的 PATCH **不刷新**平台 `updated_at`，业务字段替代：`AppConfig.lastSavedAt`（配置真实保存写）、`Group.lastModifiedAt`（群组新建/编辑写）、`Task.lastModifiedAt`（任务业务修改写；**阶段二所有任务写入/同步必须维护**）。读取层 `updatedAt` 优先业务字段，旧行回退平台 `updated_at`（配置再回退 `lastModelTestAt`，任务再回退 `created_at`）。
5. **归档口径（阶段二）**：`batchKey=ARCHIVE-YYYYMMDD-HHmmss-<4位随机>`；`ARCHIVE_DIR/YYYY/MM/archive-<batchKey>.jsonl` + `.manifest.json`；`Task.archiveBatchId=ArchiveBatch.batchKey`；`Task.archiveSha256`=批次 JSONL 文件 SHA-256；下载为批次整文件；严格“先本地备份 + SHA-256 校验，再删多维表格”。
6. **调度口径**：周报每周六 11:00（Asia/Shanghai，`0 11 * * 6`）；到期提醒每 30 分钟扫描、同一阶段只提醒一次（`lead`/`overdue`）；归档每日 03:00 扫描；同步每 5 分钟（阶段二）。时区固定 `Asia/Shanghai`。
7. **飞书长连接已上线（阶段二首版）**：官方 `@larksuiteoapi/node-sdk` 1.78.0 `WSClient`（`server/bot.ts`）出站 WebSocket，无需公网回调；服务启动自动建连 + 60s 对账（补 scope 后自动刷新状态）；**同一应用多客户端随机投递 → 单实例运行；本机 `.env` 设 `FEISHU_WS_ENABLED=false`，测试机保持 true（默认）**。当前仅订阅 `im.message.receive_v1`（群内 @ 消息）；`bot.added/deleted` 尚未订阅；Webhook + Encrypt Key/Verification Token 仍为可选兼容（未实现）。`setupReady` 口径不变：`modelReady ∧ feishuReady ∧ webhookReady(=feishuReady) ∧ groupsReady`。
8. **管理员识别**：后台 `adminOpenIds` 为权威；飞书 `chat.owner_id` 自动入库/兜底；`user_manager_id_list` 仅候选（需实测）；均缺失时群内 @群主询问并请其指定，管理员后台补配后生效。
9. **密钥安全**：密钥只写不读、仅掩码；`CONFIG_ENCRYPTION_KEY` 只在 `.env`，丢失/更换会导致已存凭据不可解；`EADAF_DEV_SECRET` 仍留在本机 `.env`（供阶段二继续开发；运行时 BFF 不使用），**上线前在 EADAF 禁用并移除**；DeepSeek Key 仅本机 `.env` 与 EADAF 密文，若代码曾外发建议轮换；`.env`/`.env.*` 除外模板均已 gitignore；**不要读取/复制 `.env` 到任何文档/聊天/截图**。
10. **演示数据**：`pnpm demo:seed` 仅用于验收/截图；**已清理（lead，2026-12-21 17:50；交付为空态）**：删除 27 条演示/演示审计与本地演示归档、`.state/demo-ids.json` 已删，随后清空 QA/测试审计；EADAF config=1、其余 0；本机与测试机 `data/archives` 为空；空态走查通过。**截图/QA 报告是清理前演示数据状态**；如重新 seed，交付/上线前须再 `pnpm demo:clean`。
11. **验收口径**：阶段一已通过独立 QA 公网最终验收（**无 P0 / 无 P1 / 无未关闭 P2**；E2E 171/171 含新增 8 项时间戳断言、响应式/a11y 45/45、官方 E2E 2/2（阶段二首版含历史对话页复跑）、边界 172/172、单测 23/23；时间戳 P2 公网复测通过）；P3 建议保留（图标可访问名、Temperature 自动夹取）。`setup:eadaf` 由 lead 多次幂等复跑通过（含 188→191 字段物料化、EADAF 应用改名「来报」、新增 delete 服务；最终 10/191/43）。**演示数据已清理并通过空态走查（lead，2026-12-21 17:50）**。**阶段二首版（2026-12-21 20:00–20:15）**：`pnpm test` **30/30**（6 文件）、typecheck 0、build 成功；长连接公网实测 connected；合成事件/单测/合成对话/历史对话页公网实测通过；**真实 @ 事件端到端待补 `im:message.group_at_msg:readonly` + 配置 `im.message.receive_v1` 长连接事件 + 发版后验证**（未写通过）。QA 报告 [docs/10-QA验收报告.md](docs/10-QA验收报告.md) 是阶段一快照（23/23、171 项 E2E），不含阶段二首版；阶段二其余能力仍规划/未实现，未执行项如实列明。
12. **阶段二首版范围（已上线）**：① 长连接（官方 SDK，`im.message.receive_v1`）；② 群内 @ 来报 → 基于**本群任务事实 + 最近对话**的只读回复（不写任务、不抽取、不提醒、不生成周报）；③ 对话存储（每群一条 `Conversation.threadKey=chat:{chatId}`、`type=group_chat`，`Message` 入/出站以飞书 `message_id` 去重；191 字段不变）；④ `/conversations` 历史对话记录页 + 两个只读 API（无写 API）；⑤ 长连接状态/缺权限提示、未接入/暂停/归档群礼貌回复、AI 失败兜底、`bot.reply`/`bot.reply_failed` 审计。**未做**：任务抽取/确认/状态更新、提醒、周报、多维表格、归档执行器、bot 入群自动登记、读全群/历史消息、会议纪要、Webhook 回调。

## 常见入口

- 健康检查：`GET /healthz`（别名 `/api/health`）→ `{ok, service, version, time, eadaf:{configured, reachable, error?}}`
- 登录：`POST /api/auth/login`（需 `X-Requested-With: fetch`）→ 设置 `fspm_session` Cookie
- 后台 API：`/api/admin/dashboard`、`/api/admin/config`（+ `/test-model`、`/test-feishu`）、`/api/admin/groups`（+ `/:id`、`/:id/ping`）、`/api/admin/tasks`（+ `/:id`）、`/api/admin/archives`（+ `/:id`、`/:id/download`、`/export`）、`/api/admin/archive-batches`、`/api/admin/runs`、`/api/admin/audit-logs`、`/api/admin/automation`、**`/api/admin/conversations`**、**`/api/admin/conversations/:id/messages`**（阶段二首版，只读）
- 契约摘要与字段以 [`docs/06-Web管理后台设计.md`](docs/06-Web管理后台设计.md)、[`shared/types.ts`](shared/types.ts)、[`server/app.ts`](server/app.ts) 为准。

## 已知限制（当前阶段）

- **阶段二首版已上线**：长连接 + 群内 @ 来报 回复 + 历史对话记录（详见 02/05/06/08）；**其余阶段二未实现**：任务抽取/确认/状态更新、到期提醒、周报、多维表格同步、30 天归档执行器、bot 入群自动登记、读全群/历史消息、会议纪要、Webhook 回调。自动化页仍展示规划中的调度策略（未启用调度器）。
- **真实 @ 事件端到端尚未验证**：飞书凭据已配置、测试消息成功、长连接已 connected；当前还缺 `im:message.group_at_msg:readonly` 权限，且需在飞书后台配置长连接事件 `im.message.receive_v1` 并发布版本；未通过前不宣称群内 @ 已可用。`botName=来报`、botOpenId 已回写。
- 单实例、单进程：Session/登录限流/调度在内存；**飞书长连接同一应用多客户端随机投递，仅单实例可接收事件**——本机 `.env` 设 `FEISHU_WS_ENABLED=false`，测试机保持 true；重启后需重新登录；阶段二调度/补偿未实现。
- 管理员账号仅本机 `.env` 一个；无网页改密、无 RBAC、无 EADAF SSO；成功登录会写审计，登出与失败登录当前不写审计。
- 后台任务只读、无任务编辑/删除；无公开注册/多租户/移动端原生 App。
- EADAF 数据 API 仅等值过滤、`limit≤100`：后台列表由 BFF 全量拉取后内存筛选/分页；数据量大时需优化。
- 当前飞书：凭据已配置、测试消息成功、长连接 connected；**真实 @ 待补 `im:message.group_at_msg:readonly`、配置 `im.message.receive_v1`、发版后验证**；历史对话页/接口仅用**合成数据**实测（已清理），真实 @ 对话尚无数据；**演示数据已清理（交付为空态；截图与 QA 报告为清理前演示数据状态）**；阶段二首版只读问答，不创建任务、不写多维表格；QA 已确认未覆盖项（故障注入、备份演练、Docker/Nginx 重启、多浏览器、`pnpm audit` 等）与阶段二首版未验证项见 08 §3.2/§9；P3 建议保留（图标可访问名、Temperature 自动夹取无显式提示）；`EADAF_DEV_SECRET` 仍在本机 `.env`（阶段二开发用），**上线前在 EADAF 禁用并移除**；QA 最终报告 [docs/10-QA验收报告.md](docs/10-QA验收报告.md) 为阶段一快照。
- 更多风险与关闭条件见 [`docs/09-决策记录.md`](docs/09-决策记录.md) §2。

---

*内部项目。文档与代码不一致处，以最终代码/环境为准并在评审中回改；所有“待核对/待验证”项见对应文档清单。*
