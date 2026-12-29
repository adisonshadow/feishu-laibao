# 来报 · 飞书 AI 虚拟项目经理（FSPM）

> **来报**（全称：**来报 · 飞书 AI 虚拟项目经理**，代号 FSPM）——把一个“会看板、会催办、会总结、会从讨论里拆任务”的 AI 虚拟项目经理接进公司的飞书群：
> 用**飞书多维表格**管理项目，用 **EADAF** 承载管理后台的数据与配置，用 **DeepSeek** 做问答、任务抽取与周报；**EADAF 长期保留全部任务，多维表格里已完成任务只保留 30 天，到期直接删除表格记录**（不写本地归档文件）。

- 产品代号：**FSPM**（同时是 EADAF 应用 code 与数据 Scope）
- 此前阶段（**2026-12-23 17:00 更新，`faaac87` 等已部署**）：**A. 人格设定 botPersona**（EADAF config 新增 `botPersona`，config **40** 字段/10 实体 **192** 字段/43 服务；ConfigPage 运行规则「人格设定 · botPersona」1000 字、位于补充指令上方；只影响 AI 群回复与周报语气，不改事实/流程/权限/安全；留空=默认专业项目经理；原 `promptGuidance` 性格值「女性化，软妹，项目经理，喜欢央求人」已迁移到 botPersona 并清空（promptGuidance 改为管理风格/汇报偏好/边界 ≤1200）；prompt 单独人格段，有人格时不再硬性“不要卖萌/人家/拜托/啦/～”；周报 AI instructions 加人格（模板兜底不变）；确定性业务模板不受影响；bot.test +1 → **46/46（10 文件）**；typecheck 0、build+部署；DeepSeek 人设示例通过但**未发群**）。**B. 线上会议验证与执行（16:30–16:40）**：真实 docx `/docx/Fp8pdPP4kovfS7xwNCVc4xBGnRc`（1988 字）读取成功→1265 字纪要+7 任务（首跑 max_tokens 2048 空/截断→上限 4096、meeting 4096、目标 500–1100 字、重试 2 次）→真实创建并共享云文档 `https://icnokjhvovww.feishu.cn/docx/UVg7d5mI5oDUAixaPYwc3HU7nNe`（docx 创建+convert+descendant+permissions 全实测）→群内文档链接+待确认列表（@方言）；**私信方言 3 条、陆世平 3 条成功；薛昭 1 条失败 230013（不在应用可用范围）**→保留 pending 并群内 @提醒（`pendingUnsent`/dmErrors）；多负责人取最先匹配群成员（pending +1）；**remote pending 7 条（6 已发+1 薛昭）、尚无任务创建（等负责人回复）、真实 P2P 回复→自动建任务闭环尚未发生**。此前（2026-12-23 16:15，`d60ee74`）：**A. 会议纪要→文档+任务**（`server/meeting.ts`；`extractMeetingLink` 识别 `/minutes/`（含 meetings.feishu.cn）、`/docx/`、`/wiki/` 链接；`intent=meeting` 含链接或“把会议纪要整理成文档和任务”；无链接要求贴链接；读取妙记 `/minutes/v1/minutes/:token`+`/artifacts`（失败兜底 transcript）/docx `/docx/v1/documents/:id`+`/raw_content`/wiki `get_node`→docx；DeepSeek 整理 JSON `documentTitle`/`markdown`（摘要/关键结论/讨论要点/待办任务/风险待确认）/`tasks` 0–10（不编造负责人/时间）；创建 docx（`POST /docx/v1/documents` → `blocks/convert`（无 document_id，markdown）→ `descendant`（剥离 merge_info））→ 给群 `openchat`+提问人 `openid` 授 `edit` → URL `<tenant-origin>/docx/<id>`；失败给权限指引，**任务仍继续**）。**B. 缺时间先私信负责人确认**（`server/pending.ts`：所有建任务/会议抽取若缺 `startAt` 或 `dueAt` → **不立即建任务**，`sendUserText` P2P 私信负责人（同人合并一条；缺时间非群成员→群内报错不创建）；待确认存 `data/pending-task-requests.json`（TTL 7 天；含 group/chat/requester/owner/title/missing/sourceType/sourceRef/dmMessageId 等）；**P2P 事件入口** `handleMessageReceiveEvent` 接受 `chat_type=p2p`、无需 @；`handlePrivateTaskReply` 去重→`parsePendingDateReply`（DeepSeek；只抽明确时间；单日期同缺→09:00/18:00）→`applyPendingUpdate`→全部就绪 `createTaskFromDispatch` 建 EADAF Task（sourceType=meeting/chat）+Bitable→私信确认+群 @提问人/@负责人+历史/审计；未就绪私信追问；“不设开始/截止”→skip 后可创建）。**C. 权限**：新增 `FEISHU_MEETING_SCOPES`/`missingMeetingScopes`；需新增妙记 `minutes:minutes.basic:read`/`minutes:minutes.artifacts:read`/`minutes:minutes.transcript:export`、云文档 `docx:document:readonly`（wiki 加 `wiki:wiki:readonly`）、创建 `docx:document`/`docx:document.block:convert`/`docs:permission.member:create`、私信回复 `im:message.p2p_msg:readonly`；并按 04 §4.2B 配置妙记数据范围、文档加「小董」、发布版本。**测试**：typecheck 0；单测 **46/46（10 文件：新增 meeting 3、pending 3、intent +2）**；实测 planIntent（带妙记→meeting、无链接整理→meeting、问权限→query、缺开始→create_tasks(startAt null)）；合成 p2p 事件解析正确；真 DeepSeek：“明天开始，12月27日下午6点前完成”→start 2026-12-24 09:00 +08 / due 2026-12-27 18:00 +08；“不设开始时间，截止12月26日18:00”→startSkipped=true、due 正确；dummy 链接验证失败映射/指引。**未做/未验证**：真实妙记/docx 读取、docx 创建与共享、真实私信发送与负责人 P2P 回复（应用缺 scope/无真实链接，待用户开权限并发布后实测）；真实群 @ 触发新格式回复待验证。此前（`679fdce`）：**群消息任务表直链 + 历史对话链接识别**——新增 `server/bitable.ts:buildBitableTaskTableUrl(baseUrl, taskTableId)`：保留租户域名/Base、去掉旧 query/hash，仅挂 `?table=<taskTableId>`；当前任务表直链 `https://icnokjhvovww.feishu.cn/base/SX7Ub7bxXaoYOtsgvfLcz5ZfnFw?table=tblkyvF19tkO2lVv`（缺 URL/tableId 返回空）；`BitableOptimizeSummary.taskTableId`；群消息回复（`sendGroupText` msg_type=text，裸 URL 可点、独立成行）：**建任务成功**「已同步到多维表格任务表：\n<直链>」（仅全部同步成功）、**完成同步成功**「已同步多维表格：状态「已完成」、进度 100%。\n任务表直达：<直链>」、**初始化**保留「链接：Base」并追加「任务表直达：<直链>」、**优化** Base 链接后加「任务表直达：<直链>」；**历史对话页** `.conv-bubble` 内 http(s) URL 自动渲染为 `<a target=_blank class='conv-bubble__link'>`（出站蓝底用浅色链接），旧纠错消息里的 Base 链接本地 Playwright 验证可点（2 个链接）；新增 `tests/unit/bitable-url.test.ts` 2 项 → **单测 46/46（8 文件）**；typecheck 0、build+部署成功；**尚未由真实用户 @ 事件触发新格式群消息**（函数/链接逻辑已测，等用户发一条建任务消息验证飞书客户端链接可点）。此前（`ee71a18`）：**第四轮 UI/语义同步**：① 侧栏 **`.side-status` 整块删除**（dot/状态文字/aria 全无；`HEALTH_LABEL` 从 sidebar 移除；topbar 仍「系统运行正常 + 日期 + Asia/Shanghai」）；② **显示名更正**：`userDisplayName` 直接显示 EADAF 姓名 name/displayName，仅空时回退「管理员」——**当前 admin 的姓名即 admin → 显示 `admin`**（不再角色回退“超级管理员”）；fang/name=方→方；dev→平台管理员；Dashboard 同；③ **任务可分享 URL**：`/tasks?task=<taskId>`（保留现有 status/group/search/sort/page 参数），刷新/直达自动打开 TaskDrawer（列表找不到用 `getTaskDetail`），关闭用 replace 移除 `task`；hero「复制任务链接」→ 绝对地址 `${origin}/tasks?task=<id>`；④ **任务页「打开多维表格」**（在「刷新」前，`TableOutlined`、新窗口；当前群或首个有 bitableUrl 的群 → SX7…）；⑤ **归档新语义（重大）**：EADAF/来报**长期保留全部任务**，多维表格里已完成任务只保留 30 天，**到期直接删除多维表格记录**——**不再写本地 JSONL/manifest、不做 SHA-256、不生成归档文件、不提供下载**；`Task.archiveStatus=archived/archive_failed`、`archiveBatchId`、`archivedAt`，`archiveFilePath/archiveSha256=''`；`ArchiveBatch` 仅审计（file* 为空、fileCount=0）；旧 download/localBackup/file* 仅向后兼容保留（已废弃）；`data/archives` 不再使用。临时 done 任务实测 `scanned 3 / batches 1 / archivedTasks 1 / deleted 1`（EADAF 保留 archived、Bitable 记录消失、data/archives 0→0），随后清理；**当前任务：`T-20261222-0001` 吃3个苹果 todo、`T-20261221-0001` 完成… done retained；无 archive batches**。侧栏/登录 UI 精简（`b307c78`/`573e7eb`）保留；**未验证**：真实 30 天到期自动删除、删除失败重试、真实 1254043 分支；本地 Playwright（无 side-status、打开表格/刷新、task URL、归档页 copy、ArchiveDrawer 无本地备份/SHA/下载）+ 公网 bundle 校验；typecheck 0、单测 46/46；截图 `.state/p9-task-drawer-1440.png`、`.state/p9-archives-1440.png`、`.state/p9-archive-drawer-1440.png`（未入 docs/assets）。此前（`573e7eb`/`b307c78`）：侧栏/登录文案精简（旧状态/显示名口径以本轮为准）、版本徽标 `v0.1.0` 在来报右上、登录 h2=登录、无 login-security、左上 `.login-brand__top` 移除、页脚仅「来报 · 管理后台」。
- **最新（2026-12-24 08:30 更新）：多维表格 → EADAF 轮询同步已上线并部署**：`server/bitable-sync.ts` + `server/scheduler.ts` 每 60s tick 先 `runBitableSync` 再 `runReminderScan`（启动 4s 补做）；按 `bitableRecordId`（缺失时按任务编号）回读群任务表，人工改的状态（已完成/已取消等，含「已完成→progress=100、completedAt、archiveStatus=retained」「已取消/重开清理 completedAt/归档标记」）、负责人、优先级、进度、开始/截止、实际完成日期、标题/备注、标签均写回 EADAF；EADAF 较新（`lastModifiedAt > lastSyncedAt`）时以 EADAF 为准回写表格；同步失败的群本轮跳过候选提醒（宁可不发不误催）；手动运行新增「立即同步多维表格变更」（`jobType=bitable_sync`），Automation 的 `bitable_sync` 策略由 planned→active（每 1 分钟）。单测 **55/55（11 文件）**、typecheck 0、build+部署。实测：用户反馈的 `T-20261222-0002`、`T-20261223-0001` 与同样已手工关闭的 `T-20261222-0001`、`T-20261223-0008` 均已由 todo→done（进度 100/完成时间/retained），另补 `T-20261221-0001` 开始时间；同步后 `runReminderScan` 返回 sent=0；临时任务在表格改「已完成」→下一次调度 tick 自动写回 EADAF（schedule JobRun 1 条）→已清理；当前 12 条任务 5 done / 7 todo，表格与 EADAF 无差异。
- **2026-12-24 08:40 追加：任务缺时间确认口径修正**：派发人已给出开始或截止任一明确时间时，直接创建任务（另一项可为空，开始时间不是必填）；仅开始、截止都未给出时才私信负责人确认。修复「已说“截至到明天中午”仍因缺开始日期私信负责人」的问题；已直接创建 `T-20261224-0001`「创建名为 naili-official-website 的空仓库」（负责人马骏，截止 2026-12-25 12:00，开始未设置；已同步多维表格任务表）并从待确认中移除；单测 **56/56（11 文件）**、typecheck 0、build+部署。
- **此前（2026-12-28 14:10 初次实现，2026-12-29 已废弃）：任务授权设置 + 授权删除任务（曾误用 EADAF 账号）**：EADAF `AppConfig` 新增 `taskDeleteAuthorizedUsers`（json，label「任务删除授权用户」，存 `{items:[...]}`）→ config **41 字段** / 10 实体 **193 字段** / 43 服务；配置中心新增第 04 段「任务授权设置」（`/config?section=authorization`），支持多用户标签输入（EADAF 登录用户名或显示名，忽略大小写，最多 20 人）并可「加入当前账号」；**名单为空时默认任何人都不能删除**。任务详情抽屉底部新增「删除任务」：已授权账号可用；未授权账号按钮置灰并提示；后端 `DELETE /api/admin/tasks/:id` 实时校验授权名单，未授权返回 403 `TASK_DELETE_FORBIDDEN` 并写 `task.delete_denied` 审计；`GET /api/admin/tasks/:id` 增加 `permissions.canDelete`。授权删除流程：先删多维表格对应记录（1254043 视为已删；失败则中止且 EADAF 任务不删、可重试）→ 再删 EADAF Task → 写 `task.delete` 审计（保留任务快照）；无多维表格记录/绑定时仅删 EADAF。实测：临时任务 + 多维表格记录，未授权详情 `canDelete=false` / DELETE 403 且任务仍在，授权后详情 true / DELETE 200、EADAF 与 Bitable 记录均消失，随后清理并恢复授权名单 `[]`；单测 **58/58（12 文件）**（新增 task-admin 2 项）、typecheck 0、build+部署。
- **最新（2026-12-29 11:15 修订）：任务授权改用飞书账号 + 多维表格删除守卫**：按要求撤回上一版「后台删除按钮 + EADAF 登录用户名授权」。任务授权现在控制的是**飞书多维表格里的任务记录删除**：配置中心第 04 段从已接入项目群的飞书成员多选（存 `{ openId, name }[]`，最多 20 人）；任务详情不再提供后台删除按钮。新增 `server/task-deletion-guard.ts`：长连接注册 `drive.file.bitable_record_changed_v1`，按删除事件 `operator_id.open_id` 判断——授权飞书用户删除 → 同步删 EADAF 任务 + `task.delete` 审计；非授权/未知操作者删除 → 按 EADAF 最新快照重建记录（新 `record_id` 回填）+ `task.bitable_restore` 审计；归档删除用预期标记跳过；失败进入内存重试队列由调度器 tick 重试；`runBitableSync` 自动调用订阅云文档事件接口。已验证：用模拟事件跑通两分支（非授权删除自动恢复、授权删除后 EADAF 任务消失）、单测 **59/59（12 文件）**、typecheck 0、build+部署。**上线前置（2026-12-29 11:19 已完成并真实验收）**：用户已在飞书开发者后台添加事件 `drive.file.bitable_record_changed_v1` 并发布；实测调用 API 删除临时任务记录后约 6 秒收到真实事件，未授权操作者被自动恢复为新 `record_id` 的记录（写 `task.bitable_restore` 审计），临时数据随后已清理；当前授权名单由用户保存为陆世平、方言。
- **此前（2026-12-29 11:27 更新）：配置中心按现有 4 个分类拆成独立页面**：`/config/model` 模型服务、`/config/feishu` 飞书应用与事件、`/config/rules` 运行规则、`/config/authorization` 任务授权设置；`/config` 与旧 `?section=` 书签自动重定向。一次只渲染当前分类，侧栏当时 4 项为真实页面链接，切换分类重新加载并沿用未保存离开确认；上线前检查最初附在模型服务页（现已是独立的默认页）。单测 59/59、typecheck 0、build+部署，Playwright 本地 19 项验收通过。
- **此前（2026-12-29 11:31 更新）：上线前检查独立为第 00 页并设为配置中心默认页**：新增 `/config/guide`；侧栏顺序 00 上线前检查 → 01 模型服务 → 02 飞书应用与事件 → 03 运行规则 → 04 任务授权，首项显示就绪度 `4/4`。`/config`、旧无分类 `?section=` 书签及非法分类都回 `/config/guide`；模型服务页不再包含上线前检查。就绪度分数卡与就绪提示改为等宽左右两列，≤760px 自动单列。单测 59/59、typecheck 0、build+部署；Playwright 22 项验收通过。
- **最新（2026-12-29 11:38 更新）：飞书权限指引改为批量导入 JSON**：飞书页加入「复制权限 JSON」按钮，提供与当前飞书应用一致的 15 项应用身份权限 + 2 项用户身份权限；引导使用「权限管理 → 批量导入/导出权限 → 批量导入」一次配齐并发布。事件订阅清单补上 `drive.file.bitable_record_changed_v1`，移除过时的手工必需/建议权限清单。浏览器验证 11 项、typecheck、build、部署通过。
- 访问地址：本地 `http://127.0.0.1:6099`（`PORT=6099`）；**测试机公网 `https://laibao.jiayuanzhizao.com/`**（已上线，2026-12-21；HTTPS，Nginx 反代 `127.0.0.1:6099`；Docker 容器 `laibao-web` 运行 `dist/server/index.mjs`）
- 仓库/目录名沿用 `feishu-laibao`；产品主品牌已更名为「**来报**」（全称「来报 · 飞书 AI 虚拟项目经理」）；EADAF 应用 code 仍为 `FSPM`。
- 共同基线：[`docs/00-设计简报.md`](docs/00-设计简报.md)

> 安全约定：任何真实密钥、开发者密钥、Token、私钥路径、服务器 IP 均不写入仓库、文档、日志或提交记录。真实值只在本机 `.env`（已 gitignore）或生产密钥管理服务中；**不要读取/复制 `.env` 内容到文档、聊天或工单**。登录改由 EADAF SSO 完成，来报不保存用户密码；旧 `ADMIN_PASSWORD` 已从本机 `.env` 移除、`pnpm setup:eadaf` 不再生成。
>
> **交付时密钥状态**：`EADAF_DEV_SECRET` 仍留在本机 `.env`（供初始化/SSO 配置等开发期使用；运行时 BFF 不使用）；**上线前在 EADAF 禁用并移除**。DeepSeek Key 仅保存在本机 `.env` 与 EADAF 密文；若代码曾外发，建议轮换。其余会话密钥/加密主密钥/应用密钥仅在本机 `.env` 或 EADAF 密文。

## 交付状态（2026-12-21，已交付）

| 范围 | 状态 |
|---|---|
| 全套交付文档（00–10 + `docs/research/feishu-openapi.md` + 本 README + `docs/assets/screenshots/` 14 图） | ✅ **已交付**：阶段一最终验收（192 字段 / 时间戳 / 171 项 E2E）已回填；**阶段二首版（长连接 + @回复 + 历史对话）已同步**；**最新同步：EADAF SSO 登录 + @ 建任务 + @ 初始化多维表格（2026-12-21 21:00）**；QA 报告（`docs/10-QA验收报告.md`，阶段一快照）已落盘；演示数据已清理，用户实测后当前已有真实任务/对话/Bitable 数据 |
| EADAF 应用 `FSPM`（显示名「来报」）：10 实体 / **192 字段** / 43 个单 operation 数据 API（37 业务读写 + 6 个预留 `deleteOne`） | ✅ 已初始化；新增 `AppConfig.lastSavedAt`、`Group.lastModifiedAt`、`Task.lastModifiedAt`；6 个删除服务仅技术预留/QA 清理，后台不暴露 |
| BFF（Express 5 + TypeScript）：**EADAF SSO 登录/会话/CSRF**、配置加密与只写不读、模型/飞书测试、群组、任务/存档、历史对话、总览、自动化、审计、健康检查；**阶段二：长连接、@ 问答/@ 建任务/@ 初始化多维表格/@ 完成任务、调度器、手动运行** | ✅ 已实现；阶段一 QA + 阶段二用户实测/临时任务实测/本地 Playwright（见下） |
| Web 管理后台（React 19 + Vite 8 + Ant Design 6）：**EADAF SSO 登录页**、总览、群组、详情、任务、历史存档、历史对话、**自动化（调度器已启用 + 手动运行下拉）**、配置中心 | ✅ 阶段一旧登录版公网 QA 171/171、45/45（历史）；SSO 登录页完成（用户实测登录）；历史对话含真实记录；**自动化页本地 Playwright 验证**：调度器启用 Notice、不再显示旧“定时调度尚未启用”、手动菜单 4 项（含 2026-12-24 新增「立即同步多维表格变更」）、点击提醒返回“发送 0 条提醒”（幂等）；**完整 E2E 仍未重跑** |
| 单元测试 | ✅ **11 文件 55 项**通过（2026-12-24 新增 `tests/unit/bitable-sync.test.ts` 9 项；`pnpm test`；`auth.test.ts` 已改 **SSO helpers**；`bot.test.ts` 8 项（含人格 1）；新增 `tests/unit/intent.test.ts` 4 项、`tests/unit/bitable-url.test.ts` 2 项、`meeting.test.ts` 3 项、`pending.test.ts` 4 项、intent 共 6 项） |
| 后台接口冒烟 | ✅ 阶段一历史结果 50/50（旧本地登录版）；脚本已改为 **本地 dev-login**，**本轮未重跑** |
| 群组生命周期测试 | ✅ 阶段一历史结果 11/11（旧本地登录版）；脚本已改为 **本地 dev-login**，**本轮未重跑** |
| **调度器：提醒 / 周报 / 归档（21:20，`35fc39b`）** | ✅ 已部署并实测：`server/scheduler.ts` 每 60s tick + 启动 4s 补做；`SCHEDULER_ENABLED` 默认 true（本机 `.env` false、线上 true）；日志「阶段二调度器已启动」+ startup tick（remindersSent 0/weeklySent 0/archiveBatches 0）+ 长连接已连接。**到期提醒**：T-0001 lead 发送 1 条，二扫 `skipped=1`（`expiry_reminder:{taskId}:{stage}` + Task.reminderStage/lastRemindedAt + Message/JobRun）。**每周简报**：手动触发 2026-12-21~12-27 周报 **1 份 sent**（含 T-0001；DeepSeek 失败模板兜底；`weekly:{chatId}:{weekStart}` + JobRun；已 sent 不重发）。**30 天归档（2026-12-22 新语义，见下行/第四轮）**：临时 done 任务（completedAt 31 天前）→ 批次 1、直接删除 Bitable 1 条、Task archived（`archiveFilePath/Sha=''`）、data/archives 0→0；测试任务/批次/JobRun/审计已清理，当前 `T-20261222-0001` todo、`T-20261221-0001` done retained；无 archive batches（旧 JSONL 868B/SHA 流程为历史） |
| **多维表格优化 + 意图误判修复（21:40，`73e981b`）** | ✅ 已部署并实测：用户 21:32 说「帮我优化 项目管理的多维表格，现在有点简陋」被旧意图误判为建任务（虚构截止/负责人）→ 误建 **`T-20261221-0002`**；已修复（`classifyBitableAction`/`looksLikeAssistantWorkRequest`/prompt 防编造/`IntentKind=bitable_optimize`/`runBitableOptimizeAction`；新增 `intent.test.ts` 4 项 → 34/34）。误建任务、Bitable 记录、提醒 JobRun、相关审计已删；**原用户 Base 未动**；当前 Base 仍为「美甲 · 来报项目管理」，已升级：任务 **19 列**（+任务类型/里程碑/验收标准/实际完成日期/标签/前置任务/风险/阻塞）、项目 **12 列**（+项目阶段/健康度/项目目标/开始/计划完成/项目进度）、新增 **里程碑(10)/风险与问题(10)/周报(8)** 3 表、**5 新视图**（任务看板/任务甘特图/高优先级任务/未完成任务/项目看板）+原全部任务/项目列表、回填项目阶段=执行/健康度=正常/T-0001 实际完成日期/1 条周报；首次 `addedFields 13/addedTables 3/addedViews 3/populatedWeeklyBriefs 1/warnings 2`（筛选 API 坑已修+手动 patch 2 视图），二跑 0 变更；**真实群重发“优化多维表格”待验证；仪表盘/条件格式/甘特分组等更深视觉定制未做** |
| **手动运行（自动化页 + API）** | ✅ `POST /api/admin/automation/run jobType=reminders / weekly_brief / archive / bitable_sync`（admin+CSRF；`force=true`、`triggeredBy=manual`；共用幂等键；写 `automation.run` 审计）；Automation 页右上「手动运行」下拉 4 项（立即同步多维表格变更 / 立即执行到期提醒扫描 / 立即生成并发送本周周报 / 立即执行 30 天归档扫描）+ toast + reload；本地 Playwright 验证；**无到期任务归档 0**；**真实定时触发（周六 11:00 / 逾期跨越 / 03:00）未验证** |
| **群内完成任务** | ✅ `IntentKind=complete_task`：`完成任务 T-20261221-0001` / `T-… 已完成` / `把来报初步开发那个任务标记完成`（`taskQuery`）；`完成了吗？` 仍为 query。`completeChatTask` 按编号或标题归一化匹配（多候选要求编号）→ status=done/completedAt/progress=100/archiveStatus=retained/lastModifiedAt + `task.complete` 审计 → `updateBitableTaskRecord` 更新 Bitable 状态/进度/更新时间 → 回复确认 + 30 天保留期说明。**临时任务实测** completeChatTask→Bitable synced true→归档，随后清理；**真实群 @ 未实测**；未做负责人/管理员权限校验（任何群成员可标记完成，属当前缺口） |
| **EADAF 单点登录（2026-12-21 21:00）** | ✅ 已上线并用户实测：`server/sso.ts`（OAuth2 授权码 + PKCE S256）；`GET /auth/login` → EADAF 授权 → `GET /auth/callback` → BFF `fspm_session`；`POST /api/auth/logout` 返回 EADAF 单点登出 URL；`/api/auth/login` 本地密码登录已删除（404）；`ADMIN_PASSWORD` 已移除；FSPM 应用 `sso_enabled=true`，回调 `https://laibao.jiayuanzhizao.com/auth/callback`；`pnpm setup:sso`；本地回环 `ALLOW_DEV_LOGIN=1` 可用 `/auth/dev-login` |
| **@ 建任务 + @ 初始化多维表格（2026-12-21）** | ✅ 已上线并实测：`server/intent.ts`、`server/store.ts:createChatTask`（`T-YYYYMMDD-XXXX`）、`server/bitable.ts`（「项目」「任务」两表、群协作者、已有任务同步、无权限新建自有 Base）；实测任务 **`T-20261221-0001`**（负责人方言，截止 2026-12-22 18:00 +08，高优先级，已同步）；新 Base「美甲 · 来报项目管理」；原 Base 无权限未改动；确认消息已存历史。**@ 完成任务已上线；后台直接修改/删除任务、管理员确认仍未实现；Bitable→EADAF 回写/轮询同步已于 2026-12-24 上线** |
| QA API 边界与安全验证 | ✅ **公网 172/172**（本机 6099：170/170；QA `api-boundary`，`.state/qa/logs/`；覆盖鉴权/CSRF/安全头/非法 JSON/413/校验/筛选/日期/非法 UUID/路径穿越/CSV/敏感信息；公网多验 HSTS/production/Secure Cookie） |
| QA 时区与 CSV 注入边界 | ✅ 23/23 通过（QA `api-extras`；Asia/Shanghai 归日、`= + - @` 公式中和、转义） |
| QA 浏览器 E2E / 响应式 / 官方 E2E | 阶段一历史结果：`e2e-main` **171/171**、`e2e-responsive` **45/45**（旧本地登录版；见 docs/10）。**官方 E2E 已适配 SSO**：首条验证「登录守卫 → 点击 EADAF 登录 → 跳转 EADAF 授权页」（可公网运行），第二条仅本地 `ALLOW_DEV_LOGIN=1` 的 dev-login 走查；**本轮未重跑完整 E2E**；用户已实测 SSO 登录 |
| 缺陷 / 时间戳修复 | ✅ **无 P0 / 无 P1 / 无未关闭 P2**；P2 全部修复并 QA 公网复测（ghost 按钮、登出提示、413、日期、非 UUID、CSV 注入、`pnpm test:e2e`）；**时间戳 P2-08 已修复并经 QA 公网复测通过**（配置“上次保存”两次刷新；临时群“最近更新”刷新/列表排第一；e2e-main 171/171 新增 8 项断言）；**P3 建议保留**（图标可访问名、Temperature 失焦自动夹取无显式提示） |
| 敏感信息扫描 | ✅ QA 阶段一全仓扫描通过；`pnpm scan:secrets` 通过（docs-writer 本轮复扫，文件数以实际输出为准，2026-12-21） |
| 类型检查 / 构建 | ✅ 最新（2026-12-24）：`pnpm test` **55/55**（**11 文件**）、`pnpm typecheck` **0 error**、`pnpm build` **成功**（多维表格同步已部署；bundle 内嵌 SDK）；**未重跑完整 E2E**；本地 Playwright 验证自动化页；docs-writer 复跑单测/typecheck |
| **DeepSeek 可选模型更新（`3de8724`）** | ✅ 已上线并验证：`MODEL_SUGGESTIONS` 仅 `deepseek-flash`（快速 · 低延迟，在前/默认/推荐）与 `deepseek-v4-pro`（更强推理 · 成本更高）；`DEFAULT_MODEL_NAME`/Store fallback/setup/seed/单测/`.env.example`/EADAF 当前配置统一 `deepseek-flash`；ConfigPage aside/hint/placeholder 更新（两选项，无 `deepseek-chat`/`deepseek-reasoner`，支持自定义兼容模型）；本地 Playwright 验证下拉 2 项；公网 bundle `index-BZkTN2nz.js` 校验 hasFlash/hasV4Pro=true、hasOldChat/hasOldReasoner=false；typecheck 0、单测 46/46、部署成功；**旧名仅作历史/禁用说明**（docs/10 不改） |
| **UI 文案/布局精简 + 显示名（2026-12-22，`b307c78` / `573e7eb`）** | ✅ 已部署并验证：侧栏删旧工作台/数据引擎/角色环境/footnote（`sidebar__workspace`、`side-status__label`、`side-status__meta`、`side-admin__role`、`sidebar__footnote` 已从 JSX 删除）；状态胶囊仅 dot+文字（检测中/已连接/服务异常/服务不可达；degraded=服务异常；aria-label=服务状态）；`BrandWordmark` 版本徽标 `v0.1.0` 在来报右上（title `FSPM v0.1.0`）；`web/src/utils/user.ts:userDisplayName`（admin→admin（旧口径“超级管理员”已撤销，见 `ee71a18`）、fang/name=方→方、dev→平台管理员；name=username 或空回退角色）；登录 h2=「登录」、按钮仍「使用 EADAF 账号登录」、删 `login-security`、图标进 `login-card__intro`、foot 仅 `© 2026 来报 · 飞书 AI 虚拟项目经理`、左侧底部 `EADAF 统一身份认证 · 加密存储`；`app-foot` 仅「来报 · 管理后台」；`573e7eb` 移除左上 `.login-brand__top`（公网 `.login-brand__top`=0、左侧 `.brand-wordmark`=0、h2=登录）；本地 Playwright 1440/390 + 公网登录页复核；typecheck 0、单测 46/46 未变；**未重跑完整 E2E；旧 CSS 选择器部分残留；docs 截图仍旧版 UI；docs/10 未改** |
| **第四轮 UI/语义同步（2026-12-22，`ee71a18`）** | ✅ 已部署并验证：侧栏 `.side-status` 整块删除（topbar 保留服务状态/日期/Asia/Shanghai）；`userDisplayName` 改为直接显示 EADAF 姓名（admin→admin、fang/name=方→方、dev→平台管理员；空才回退管理员；**撤销“超级管理员”角色回退**）；任务可分享 URL `/tasks?task=<id>` + 刷新/直达打开 Drawer + hero「复制任务链接」（绝对地址；关闭 replace 移除 task）；TasksPage「打开多维表格」在刷新前（新窗口，当前群或首个有 Base 的群 → SX7…）；**归档改为直接删 Bitable**：EADAF 长期保留全部任务、多维表格已完成记录保留 30 天；不写 JSONL/manifest、不做 SHA-256、不生成文件/不提供下载；`Task.archiveStatus=archived/archive_failed`+`archiveBatchId`+`archivedAt`、`archiveFilePath/Sha=''`；`ArchiveBatch` 仅审计（file*=0）；UI（ArchivesPage/ArchiveDrawer/TaskDrawer/Automation/Config/GroupDetail/Dashboard/Login 卖点03）与 CSV 表头（去本地备份文件/归档SHA256）同步；`data/archives` 不再使用；旧 download/localBackup 保留兼容但已废弃；**实测**临时 done 任务（31 天前）scanned 3/batches 1/archivedTasks 1/deleted 1，EADAF archived、Bitable 已删、data/archives 0→0，随后清理；当前任务 `T-20261222-0001` todo、`T-20261221-0001` done retained；无 archive batches；本地 Playwright + 公网 bundle 校验；截图 `.state/p9-task-drawer-1440.png`、`.state/p9-archives-1440.png`、`.state/p9-archive-drawer-1440.png`；**未验证真实 30 天自动删除/删除失败重试**；docs/10 旧快照 |
| **会议纪要→文档+任务 + 缺时间私信确认（2026-12-23，`d60ee74`）** | ⏳ 已部署并 push：`server/meeting.ts`（链接识别/读取/AI 整理/docx 创建+共享/权限指引）、`server/pending.ts`（P2P 私信确认，`data/pending-task-requests.json` TTL 7 天）、P2P 事件入口；单测 **46/46（10 文件）**、typecheck 0；`planIntent`/合成 p2p/真 DeepSeek 时间解析已测；**真实妙记/docx 读取、docx 创建/授权、真实私信与 P2P 回复未实测**（缺 scope/无真实链接；需按 04 §4.2B 开通并发布）；详见 05 §2.6/§2.7、08 T-19O/P/Q、09 D-35/D-36 |
| **人格设定 botPersona + 线上会议验证（2026-12-23 17:00，`faaac87` 等）** | ✅ 已部署：config 40 字段/共 192 字段/43 服务（+`botPersona` text）；ConfigPage「人格设定 · botPersona」1000 字（补充指令上方；原 promptGuidance 性格值已迁移并清空；`#cfg-bot-persona` 17/1000、`#cfg-prompt-guidance` 空；截图 `.state/config-persona.png` 不提交）；prompt 人格段/有人格取消硬禁/周报 AI 加人格；确定性模板不受影响；**实测**真实 docx 1988 字→1265 字纪要+7 任务、真实创建共享 `https://icnokjhvovww.feishu.cn/docx/UVg7d5mI5oDUAixaPYwc3HU7nNe`；群内文档链接+待确认列表；私信方言3/陆世平3成功、薛昭1失败230013（保留 pending + 群内 @提醒）；**remote pending 7 条、尚无任务创建、真实 P2P 回复闭环未发生；妙记/wiki 真实读取未验；人格未发群**；单测 46/46（10 文件）、typecheck 0、build+部署；docs/10 未改 |
| **群消息任务表直链 + 历史对话链接（2026-12-22，`679fdce`）** | ✅ 已部署并验证：`buildBitableTaskTableUrl(baseUrl, taskTableId)`（保留租户域名/Base、去旧 query/hash、仅挂 `?table=`；缺参数返回空；当前直链 `…/base/SX7Ub7bxXaoYOtsgvfLcz5ZfnFw?table=tblkyvF19tkO2lVv`）；`BitableOptimizeSummary.taskTableId`；建任务成功（仅全部同步成功）/完成同步成功/初始化/优化四类群回复带独立成行的任务表直链（`sendGroupText` text 消息裸 URL 可点）；历史对话 `.conv-bubble` 内 http(s) 自动 `<a target=_blank class=conv-bubble__link>`（出站浅色）；新增 `tests/unit/bitable-url.test.ts` 2 项 → **46/46（8 文件）**；typecheck 0、build+部署成功；本地 Playwright 验证旧纠错消息 Base 链接可点（2 个）；**真实用户 @ 事件触发新格式群消息、飞书客户端点击链接尚未验证** |
| 测试机部署（laibao） | ✅ 已上线：`https://laibao.jiayuanzhizao.com/` 可访问、`/healthz` 200；容器 `laibao-web`（`node:22-alpine`、`127.0.0.1:6099:6099`、卷 `/opt/laibao/app:/app`）；Nginx、CSP/HSTS 已验证；**commit `35fc39b` 已部署**；公网日志确认「阶段二调度器已启动」+ startup tick（remindersSent 0/weeklySent 0/archiveBatches 0）+「飞书长连接已连接」；测试机 `FEISHU_WS_ENABLED=true`、`SCHEDULER_ENABLED=true` |
| **飞书长连接 + @ 问答（已上线并实测）** | ✅ `@larksuiteoapi/node-sdk` **1.78.0**、`server/bot.ts`；自动建连 + 60s 对账；`im.message.receive_v1` → 过滤 → 3 秒内返回/后台串行队列 → 记录入站 → 意图识别 → 问答或动作 → @ 提问人发送 → 记录出站；AI/发送失败兜底与审计（`bot.reply`/`bot.reply_failed`）；`message_id` 去重；未接入/暂停/归档群礼貌回复。公网长连接 **connected**（botName=来报）；**用户已在线实测 @ 回复/动作通过（2026-12-21）**；权限/事件/发版此前缺口已补齐 |
| **历史对话记录（已上线）** | ✅ `/conversations`（工作台 → 历史对话；标题“历史对话记录”）：会话列表 + 气泡时间线（全部/@来报/来报回复 + 搜索 + 分页）+ 长连接状态 + 统计 + 空态引导；合成数据公网实测 1440/390 无溢出、0 console error（截图 48/49，合成数据清理前）；**用户实测后已含真实 @ 对话/任务/多维表格初始化与补发确认消息记录** |
| **当前数据状态** | **23 日 17:00 最新**：**线上会议已真实创建文档 `https://icnokjhvovww.feishu.cn/docx/UVg7d5mI5oDUAixaPYwc3HU7nNe`**；群内已发文档链接+待确认列表；**remote `/opt/laibao/app/data/pending-task-requests.json` 有 7 条待确认（方言 3、陆世平 3 已发私信；薛昭 1 条 230013 待可用范围修复）**；**尚无任务创建（等负责人私信回复）**；任务仍为 `T-20261222-0001`「吃3个苹果」todo、`T-20261221-0001` done/retained（实际完成日期回填 Bitable）；误建 T-20261221-0002 已删；**无 archive batches**；归档临时测试任务/批次/JobRun/审计已清理；`data/archives` before/after 0；Base 仍「美甲 · 来报项目管理」（SX7…；5 表/19·12·10·10·8 字段/5+2 视图；项目1/任务1/周报1）；周报 1 份 sent；T-0001 lead 提醒记录保留；历史保留误判+更正；截图 48/49 仍清理前合成；新截图 `.state/p7-*`、`.state/p8-login-1440.png`、`.state/p9-task-drawer-1440.png`、`.state/p9-archives-1440.png`、`.state/p9-archive-drawer-1440.png`。 |
| 真实飞书凭据 / 权限 / 事件 / 多维表格 / 妙记 | ✅ 已实测：SSO 登录、@ 问答、@ 建任务、@ 初始化多维表格；T-0001 已完成并回填 Bitable；多维表格实跑优化升级（5 表/19·12·10·10·8 字段/5+2 视图）；提醒/周报真实发群；**归档直接删 Bitable 1 条（临时 done 任务）**；`bitable:app` 用于建表/同步/更新/优化/删除；真实群重发“优化多维表格”/真实群 @「完成任务」/真实 30 天到期自动删除/删除失败重试未验证；Bitable 回写同步已于 2026-12-24 上线；仪表盘/条件格式/甘特分组未做 |
| 阶段二其余（未含） | 🧭 后台直接修改负责人/截止时间、删除任务、管理员确认/审批流、bot-added 自动登记、读全群讨论/历史消息：**已设计、未实现**（见 05、08）。**多维表格→EADAF 轮询同步已于 2026-12-24 上线；提醒/周报/归档调度、手动运行、@ 完成、@ 优化多维表格、会议纪要已上线**（其余验证状态见 08） |
| 演示数据清理 | ✅ `pnpm demo:clean` 已执行（lead，2026-12-21 17:50），随后清空 QA/测试审计；阶段二合成对话数据亦已清；**截图与 QA 报告均为清理前演示/合成数据状态**。**注意：21:00 用户实测已产生真实任务/对话/Bitable 数据**，当前不是空态 |
| QA 完整报告 | ✅ 已落盘 [`docs/10-QA验收报告.md`](docs/10-QA验收报告.md)（约 420 行；**阶段一旧本地登录版**快照：171 项 E2E、23 项单测、无 P0/P1/未关闭 P2；**不含 SSO 登录与 @ 动作**）；`docs/assets/screenshots/` 14 张：前 12 张为阶段一 QA 最终版，**48/49 为历史对话页合成数据**（清理前）；均注明清理前演示/合成状态 |
| 上线前安全待办 | ⏳ `EADAF_DEV_SECRET` 仍在本机 `.env`（供阶段二开发；运行时 BFF 不使用）——**上线前在 EADAF 禁用并移除**；DeepSeek Key 仅本机 `.env` 与 EADAF 密文，若代码曾外发建议轮换 |

> 测试记录与“通过/已实现待验/待执行/未实现”口径见 [`docs/08-测试与验收清单.md`](docs/08-测试与验收清单.md)。**未执行的项目不要当成已通过**；`docs/08` §3 是当前唯一执行记录。

## 主要能力（阶段一 + 阶段二首版）

- **配置中心**：DeepSeek Key/模型/Base/温度/最大 Token/Bot 名称/补充指令；**模型选项仅 `deepseek-flash`（快速 · 低延迟，默认/推荐）与 `deepseek-v4-pro`（更强推理 · 成本更高），flash 在前；支持输入兼容 OpenAI 协议的自定义模型 ID；旧 `deepseek-chat`/`deepseek-reasoner` 不再建议**；飞书 App ID + App Secret（必填）、Verification Token/Encrypt Key（**可选 · Webhook 兼容**）；周报/提醒/归档规则。密钥 **AES-256-GCM 加密存 EADAF、只写不读、界面只显示掩码、留空不变**。
- **连通性**：模型测试（DeepSeek 最小 chat）；飞书测试（**优先 2026-10 新 OAuth `client_credentials` 接口**，旧 `tenant_access_token/internal` 兼容回退；回填机器人 open_id/名称）；向群发送测试消息。
- **接入群组**：按 `chat_id`（`oc_…`）接入项目群，维护项目名/说明/管理员 Open ID/状态（`active`/`paused`/`archived`）/多维表格绑定；群详情含统计、近期任务、最近归档/周报/运行记录。
- **项目任务（只读）**：按群组/状态/关键词/排序/分页查看；**任务可分享 URL** `/tasks?task=<taskId>`（保留 status/group/search/sort/page；刷新/直达自动打开右侧 TaskDrawer；列表找不到时 `getTaskDetail(taskId)`；关闭 replace 去掉 `task`）；TaskDrawer hero「复制任务链接」（绝对地址 `${origin}/tasks?task=<id>`，Dashboard 等打开也复制同一链接）；**PageHeader「打开多维表格」在「刷新」前**（`TableOutlined`、新窗口；当前 groupId 筛选群或首个有 `bitableUrl` 的群；当前= `https://icnokjhvovww.feishu.cn/base/SX7Ub7bxXaoYOtsgvfLcz5ZfnFw`）。
- **历史任务存档（新语义 `ee71a18`）**：保留期中/已归档/归档失败/批次视图；按群组、关键词、完成日期筛选；查看归档批次（任务数、删除成功/失败数、错误）与当前 EADAF 任务详情；**EADAF 长期保留全部任务**；**不再显示本地备份/SHA/文件，不再提供下载**；导出 CSV（18 列，已去掉本地备份文件/归档SHA256 两列；含公式注入防护）；「已归档」= 已从多维表格删除记录（EADAF 仍保留）。
- **自动化与运行记录（已启用）**：4 项策略卡 **全部 `active`**（2026-12-24 起 `bitable_sync` 也 active，每 1 分钟）；页头 Notice「调度器已启用」、手动运行下拉 4 项（立即同步多维表格变更 / 到期提醒 / 本周周报 / 30 天归档）、运行记录/归档批次/周报记录/审计。调度器每 60s tick + 启动 4s 补做：**先 `runBitableSync` 回读多维表格再 `runReminderScan`**；提醒按 24h/逾期阶段幂等；周报周六 11:00 后（周日补做）、已 sent 不重发；归档每日 03:00 后（启动补做）、无到期任务不产生记录。**真实定时触发（周六 11:00/逾期跨越/03:00）未验证；定时 tick 的表格回读同步已实测（临时任务下一次 tick 生效）**。
- **群内 @ 来报 问答（已上线并实测）**：长连接接收 `im.message.receive_v1`；仅处理群聊中用户 @ 来报 的消息；3 秒内返回/后台串行；基于**本群任务事实 + 最近 8 条对话**生成 1–4 句回复；@ 提问人发回群；`message_id` 去重；未接入/暂停/归档群礼貌回复；AI 失败兜底；写 `bot.reply`/`bot.reply_failed` 审计。提示词告知当前支持：查任务、建任务、**标记完成**、初始化多维表格；不能修改负责人/截止、删除任务、手动触发调度或回写 Bitable。
- **@ 建任务（已上线并实测）**：`@来报 帮我建个任务/分配个任务…明天下午前完成…` → `server/intent.ts` 意图识别 + DeepSeek 抽取（1–3 个任务）→ `createChatTask` 创建 EADAF Task（`T-YYYYMMDD-XXXX`，负责人默认提问人、截止/优先级/来源）→ 若已初始化则 `syncTaskToBitable` 写入任务表 → 群内回复任务号/负责人/截止/优先级与同步结果。**无管理员确认流程**；未匹配负责人时负责人 Open ID 留空、保留姓名。
- **@ 初始化多维表格（已上线并实测）**：`@来报 初始化多维表格` → `server/bitable.ts` 在已绑定 Base 上建/补齐「项目」「任务」两表（经典项目管理；项目表支持多项目，任务表所属项目单选、每任务一条记录，字段含任务编号/负责人/状态/优先级/计划开始/截止/进度/备注/来源/更新时间）；把群加为 `edit` 协作者；同步已有 EADAF 任务（按任务编号去重）；若原 Base 无应用编辑权限，则自动新建应用自有 Base「`{项目} · 来报项目管理`」并更新群绑定，**原表不动**。
- **群内 @ 完成任务（已上线；T-0001 已由用户完成）**：`完成任务 T-…` / `T-… 已完成` / `把 XX 那个任务标记完成` → `complete_task` → `completeChatTask` 按编号或标题归一化匹配（多候选要求编号；已完成为幂等提示）→ EADAF `status=done/completedAt/progress=100/archiveStatus=retained/lastModifiedAt` + `task.complete` 审计 → `updateBitableTaskRecord` 更新 Bitable 状态/进度/更新时间/实际完成日期 → 回复确认 + 保留期说明。**T-0001 已由用户完成（done/retained），实际完成日期已回填 Bitable**；**当前未校验操作者是否负责人/管理员**；真实群 @ 完成动作是否经长连接往返未专项确认。
- **@ 优化多维表格（已上线并实跑，`73e981b`）**：`帮我优化/升级 项目管理的多维表格，现在有点简陋` / `加字段/加视图/加看板` → `classifyBitableAction` 规则识别 `bitable_optimize`（明确“建个任务/待办”不被抢走）→ `runBitableOptimizeAction` → `optimizeGroupBitable`（幂等）：任务表 19 列（+任务类型/里程碑/验收标准/实际完成日期/标签/前置任务/风险/阻塞）、项目表 12 列（+项目阶段/健康度/项目目标/开始日期/计划完成日期/项目进度）、新增里程碑(10)/风险与问题(10)/周报(8) 3 表、新增任务看板/任务甘特图/高优先级任务/未完成任务/项目看板 5 视图；回填项目阶段=执行、健康度=正常、T-0001 实际完成日期、1 条既有周报；**`looksLikeAssistantWorkRequest` + prompt 防编造**修复旧意图误判。**首次 `addedFields 13/addedTables 3/addedViews 3/populatedWeeklyBriefs 1/warnings 2`（筛选 API 坑已修+手动 patch 2 视图）；二跑 0 变更**；**真实群重发“优化多维表格”待验证**；仪表盘/条件格式/甘特分组等更深视觉定制未做；Bitable 回写仍不支持。
- **EADAF 单点登录**：`GET /auth/login` → EADAF 授权页（OAuth2 授权码 + PKCE S256、state/nonce）→ `GET /auth/callback` 换票/读取用户资料 → 建立 `fspm_session` 会话；`POST /api/auth/logout` 清本地会话并返回 EADAF 单点登出 URL；`/api/auth/login` 已删除；本地回环可用 `ALLOW_DEV_LOGIN=1` 的 `/auth/dev-login`（生产公网 404）；不使用/不保存用户密码。
- **调度器（`server/scheduler.ts`；`SCHEDULER_ENABLED` 默认 true；本机 `.env` false、线上 true）**：`startScheduler()` 启动后 4s 补做一次（startup tick），之后每 60s tick；单实例防重入（`ticking`）。① 到期提醒：active 群、`todo/in_progress/blocked` 且 dueAt 的任务，`now>=due` → overdue、`now>=due-leadHours` → lead；每任务每阶段一次（Task.reminderStage + `expiry_reminder:{taskId}:{stage}`）；@负责人发群 + `Message`/`Conversation` + JobRun + `lastRemindedAt`。② 周报：周六 11:00 后至周结束（周日补做），active 群逐群；DeepSeek 生成、失败/空输出用模板（`modelUsed=template`）；`weekly:{chatId}:{weekStart}` + `weekly_brief:{groupId}:{weekStart}`；发群、历史、`Group.lastBriefAt`、JobRun；已 sent 跳过；失败 attempt≤3。③ **归档（2026-12-22 新语义）**：done 且 `completedAt+retentionDays` 到期 → **直接 `deleteBitableTaskRecord` 删除多维表格记录（1254043 视已删；无 recordId 直接归档）** → Task `archived`（失败 `archive_failed` 下轮重试）+ `archiveBatchId`/`archivedAt`、`archiveFilePath=''`/`archiveSha256=''` → `ArchiveBatch(status=completed, taskCount, deletedBitableCount, deleteFailedCount, manifestJson, fileCount=0, file* 空)` + JobRun `archive_completed:{batchKey}`；**不写本地 JSONL/manifest、不做 SHA-256、不生成/下载文件**；无到期任务不产生批次/JobRun。
- **多维表格 → EADAF 轮询同步（2026-12-24 已上线）**：`server/bitable-sync.ts`；调度器每 60s tick 先调用 `runBitableSync`（启动 4s 补做）。对每个已绑定 Bitable 的群回读全部任务记录，按 `bitableRecordId`（缺失时按 `任务编号`）匹配 EADAF Task；人工可编辑字段：状态（待开始/进行中/阻塞/已完成/已取消）、负责人（含群成员 openId 解析，找不到清空防 @ 错人）、优先级、进度、计划开始/截止日期、实际完成日期、标题、备注、标签。已完成→`status=done`+`progress=100`+`completedAt`（表格有实际完成日期则用之，否则同步时刻）+`archiveStatus=retained`；已取消/重开→清 `completedAt`、归档状态；同步写 `lastModifiedAt`/`lastSyncedAt`/`updatedBy=bitable_sync`+`task.bitable_sync` 审计。冲突：`lastModifiedAt > lastSyncedAt` 视为 EADAF 较新→按 EADAF 覆盖写回 Bitable；否则 Bitable 人工修改→写回 EADAF。单条/单群失败记入 summary+JobRun（有变更/失败或手动才写）并放入 `failedGroupIds`，提醒扫描跳过这些群的候选（不会用旧状态误催）；已归档任务忽略人工修改。手动运行 `jobType=bitable_sync`。
- **人格设定 botPersona（2026-12-23 17:00，`faaac87`）**：配置中心→运行规则「人格设定 · botPersona」文本域（1000 字上限，位于补充指令上方）；**只影响 AI 生成的群内回复与周报文案，不改变事实、流程规则、权限或安全限制**；留空=默认专业项目经理。原 `promptGuidance` 管理风格/汇报偏好/边界（≤1200）不再承载性格；生产原值“女性化，软妹，项目经理，喜欢央求人”已迁到 `botPersona` 并清空 `promptGuidance`。有人格时回复按人格语气、不再套用“不要卖萌/人家/拜托/啦/～”硬禁；无人格保持默认；周报 AI 加人格（模板兜底/确定性业务模板不受影响）。**实测 DeepSeek 人设示例通过但未发群**；真实群效果待用户验证。
- **会议纪要→文档+任务（2026-12-23，`d60ee74`）**：@小董 发飞书会议/云文档链接（`/minutes/`、`/docx/`、`/wiki/`；`meetings.feishu.cn` 也行，剥离中文标点）或说“把会议纪要整理成文档和任务” → `intent=meeting` → 读取（妙记 basic+artifacts，失败兜底 transcript；docx raw_content；wiki→docx）→ DeepSeek 整理 `documentTitle`/四段式 `markdown`/`tasks` 0–10（不编造负责人/时间）→ 创建 docx + 写 blocks + 给群/提问人 edit 授权 → 回复文档 URL + 任务结果；无链接要求贴链接；权限失败返回 `meetingPermissionGuide`（含缺失 scope），**任务仍继续**。**真实读取/创建/共享未实测**。
- **缺时间先私信负责人确认（2026-12-23，`d60ee74`；2026-12-24 08:40 口径修正）**：派发人（群 @/会议抽取）已给出**开始或截止任一明确时间** → **直接创建**（另一项可为空，开始时间不是必填）；仅开始、截止**都未给出**才 **不立即创建**；`sendUserText` P2P 私信负责人（同负责人多条合并一条；缺时间且负责人非群成员无法私信→群内报错不创建）；待确认记录存 `data/pending-task-requests.json`（**本地文件，非 EADAF；TTL 7 天**）；**P2P 事件** `chat_type=p2p` 无需 @ → `handlePrivateTaskReply` → `parsePendingDateReply`（DeepSeek；只抽明确时间；单日期同缺→开始 09:00/截止 18:00；冲突校正）→ `applyPendingUpdate` → 全部就绪 `createTaskFromDispatch` 创建 EADAF Task（`sourceType=meeting/chat`）+Bitable → 私信确认+群 @提问人/@负责人 通知+历史/审计；未就绪追问；明确“不设开始/截止”→ skip 后可创建。**真实私信/P2P 回复未实测**。
- **群消息任务表直链（2026-12-22，`679fdce`）**：`buildBitableTaskTableUrl` 生成 `?table=<taskTableId>` 直链；建任务成功回复「已同步到多维表格任务表：\n<直链>」（仅当全部任务同步成功；未初始化/失败文案不变）；完成任务同步成功「已同步多维表格：状态「已完成」、进度 100%。\n任务表直达：<直链>」；初始化/优化回复在 Base 链接后加「任务表直达：<直链>」；**是任务表直链，不是只到 Base 首页**；真实群消息链接点击待用户验证。
- **历史对话记录（阶段二首版，已上线；`679fdce` 起自动识别链接）**：`/conversations` 查看每群对话（Conversation 每群一条 + Message 入站/出站）；会话列表/项目群/搜索/分页；气泡时间线（@来报 左、来报回复 右）、方向（全部/@来报/来报回复）+ 关键词筛选 + 分页；飞书长连接状态条（已连接/已连接·待补权限/重连/失败/未启用）；统计卡；空态引导；只读、无新增写 API。
- **安全**：**EADAF 单点登录**（OAuth2 + PKCE；state Cookie + 一次性 handshake；登录换发 BFF 12h 内存 Session，HttpOnly/SameSite=Lax Cookie）；写请求 `X-Requested-With: fetch`（CSRF）；安全响应头 + 生产 CSP；zod 校验；审计（不记密钥；`auth.login`/`auth.logout` 写审计）；`/healthz` 健康检查。本地 `dev-login` 仅回环且非生产公网启用。
- **演示数据**：`pnpm demo:seed` / `pnpm demo:clean`（仅用于演示/验收；不影响真实配置；历史演示/合成数据已清理；**当前 EADAF 含用户实测产生的真实任务/对话/Bitable 数据**；截图/QA 报告为清理前演示/合成数据状态）。

**阶段二首版（已上线，2026-12-21 20:00–20:15）**：飞书官方 SDK 长连接 + 群内 @ 来报 回复 + 历史对话记录（详见 02/05/06/08）。

**阶段二已上线补充（2026-12-22 14:52，`ee71a18`）**：EADAF SSO 登录；@ 建任务/@ 初始化多维表格/@ 优化多维表格/@ 标记任务完成；调度器（到期/逾期提醒、每周简报、30 天归档）；自动化页手动运行；**任务可分享 URL + 复制链接 + 打开多维表格**；**归档改为 EADAF 长期保留全部任务、多维表格已完成记录 30 天后直接删除（不写本地备份、不做 SHA-256、不提供下载）**。**此前（2026-12-21 21:40，`73e981b`）**：@ 优化多维表格（5 表/19·12·10·10·8 字段/5+2 视图，原 Base 未动）；T-0001 已 done/retained；调度器（提醒/周报/旧归档）与手动运行。**事故修复**：“优化多维表格”曾被旧意图误判建任务（误建 T-0002 已删、原 Base 未动、群内纠错说明已存历史），已加规则/prompt/`bitable_optimize`/回归测试 4 项（34/34）。

**仍规划未实现**：后台直接修改负责人/截止时间、删除任务、管理员确认/审批流、机器人入群自动登记、读全群讨论/历史消息、会议纪要转写兜底。**2026-12-24 已上线**：多维表格 → EADAF 轮询同步（详见顶部更新；人工状态/负责人/优先级/进度/日期/标签写回 EADAF，每轮提醒前先同步）。**未验证**：妙记 `/minutes/` 与 `/wiki/` 真实读取、真实负责人 P2P 回复→自动建任务闭环、薛昭应用可用范围、真实群内人格效果（DeepSeek 示例未发群）、真实群 @ 触发新格式任务表直链、飞书客户端链接点击、真实 30 天到期自动删除、删除失败重试、真实 1254043 分支、真实定时触发（周六 11:00/逾期跨越/03:00）、真实群重发“优化多维表格”/真实群 @「完成任务」、无到期任务手动归档、完成操作越权校验；仪表盘/条件格式/甘特分组等更深视觉定制未做。详见 [`docs/05-AI虚拟项目经理运行机制.md`](docs/05-AI虚拟项目经理运行机制.md)。

## 界面预览

> 以下截图由 QA/lead 在测试机 **https://laibao.jiayuanzhizao.com/** 截取（`docs/assets/screenshots/`，共 **14 张**）：前 12 张为阶段一 QA 最终版（**旧本地登录版**；登录页截图不代表当前 EADAF SSO 登录页），`48/49` 为「历史对话」页面（**合成测试数据**）。**全部截图反映清理前演示/合成数据状态（旧版 UI）**；17:50 清理后曾为空态，**21:00 后当前已有真实任务/对话/Bitable 数据，21:20 起有真实提醒/周报/归档记录，21:40 起 T-0001 已由用户完成、Base 已升级**（见上）；**最新 UI 本地截图**：`.state/p7-login-1440.png`、`.state/p7-sidebar-1440.png`、`.state/p7-login-mobile-390.png`、`.state/p7-sidebar-mobile-390.png`、`.state/p8-login-1440.png`，以及自动化页 `.state/p4-automation-1440.png`（均未纳入 `docs/assets`，docs 截图仍 14 张旧版）；如需复现演示可 `pnpm demo:seed`，演示后 `pnpm demo:clean`。

| 总览（配置向导 + 项目脉搏） | 项目群组（按 chat_id 接入） |
|---|---|
| ![总览](docs/assets/screenshots/04-dashboard-1440.png) | ![项目群组](docs/assets/screenshots/06-groups-1440.png) |
| **历史任务存档（旧版截图：本地归档/下载已废弃；新语义见上）** | **归档详情（旧版截图：新 UI 已删本地备份/SHA/下载）** |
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
- **测试**：Vitest（单元 **46 项 / 10 文件**；`auth.test.ts` 已改 SSO helpers；含 `tests/unit/bot.test.ts` 7 项）、Playwright（E2E：`tests/e2e/admin.spec.ts` + `playwright.config.ts`；**SSO 版**：首条登录守卫→EADAF 授权跳转，第二条仅本地 `ALLOW_DEV_LOGIN=1` 的 dev-login 走查；本轮未重跑完整 E2E）、自研冒烟/生命周期（已改本地 dev-login，本轮未重跑）、敏感扫描脚本；用户实测 SSO 登录、@ 问答、@ 建任务、@ 初始化多维表格（见 08）
- **构建/部署**：Vite（前端）+ esbuild（`scripts/build-server.mjs` → 单文件服务端 bundle `dist/server/index.mjs`，阶段二首版约 8.3 MB、内嵌飞书 SDK + `__dirname` ESM shim）；测试机 Docker 容器 `laibao-web` + Nginx HTTPS 反代
- **数据**：EADAF（10 实体 / 192 字段 / 43 数据 API，物化到 `bizdata_mat`；**EADAF 长期保留全部任务**）；旧 `data/archives/`（归档 JSONL+manifest）**已废弃、不再写入（当前为空）**；`data/` 与 `.state/`、`logs/` 均已 gitignore

## 快速开始（Windows / PowerShell 5.1）

> 当前机器只有 **Windows PowerShell 5.1（`powershell.exe`）**，没有 `pwsh`。请用根目录 `start.cmd` / `stop.cmd` / `status.cmd`（内部调用 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\*.ps1`）；PowerShell 7 可选 `pwsh`。

```powershell
cd D:\DEV\feishu-laibao
pnpm install

# 1) 准备本机 .env（从 .env.example 复制；真实值只放本机，不入库/不贴聊天）
#    至少填：EADAF_API_BASE、EADAF_DEV_SECRET（仅初始化；来自 EADAF 平台，管理员本机保存）
#    setup:eadaf 会补齐 SESSION_SECRET、CONFIG_ENCRYPTION_KEY、EADAF 应用密钥等；不再生成 ADMIN_PASSWORD（本地密码登录已删除）
#    登录相关：EADAF_FRONTEND（默认 EADAF_API_BASE）、SSO_REDIRECT_URI（默认 ${APP_BASE_URL}/auth/callback）、ALLOW_DEV_LOGIN（本地回环调试用，生产公网不生效）

# 2) 幂等初始化 EADAF：应用 → 范围 → 应用密钥 → 10 实体/192 字段 → 模型校验 → 物化 → 43 个数据 API → 应用 Token 验证
pnpm setup:eadaf

# 3) 为 FSPM 应用开启 EADAF SSO（一次性；幂等；必须显式给生产回调地址）
#    EADAF_SSO_REDIRECT_URI=https://laibao.jiayuanzhizao.com/auth/callback pnpm setup:sso
#    （FSPM 已配置 sso_enabled=true；redirect_uri=https://laibao.jiayuanzhizao.com/auth/callback；frontend_url=https://eadaf.jiayuanzhizao.com）

# 4) 构建前端 + 服务端单文件 bundle，并启动后台（:6099，同时服务静态页与 /api）
pnpm build            # = build:web（dist/web）+ build:server（dist/server/index.mjs）
.\start.cmd           # 或前台：pnpm start；或运行 bundle：pnpm start:bundle

# 5) 登录：本地打开 http://127.0.0.1:6099 → 点击“使用 EADAF 账号登录”走 SSO（生产/测试机唯一方式）；
#    本地回环调试也可设 ALLOW_DEV_LOGIN=1 并访问 /auth/dev-login?redirect=/（仅非生产/回环；公网 404）
```

- 停止/状态：`.\stop.cmd` / `.\status.cmd`；健康检查：`http://127.0.0.1:6099/healthz`；测试机公网 `curl -fsS https://laibao.jiayuanzhizao.com/healthz`。
- 开发模式：`pnpm dev`（API `tsx watch` :6099 + Vite :5173，打开 `http://127.0.0.1:5173`；`/api`、`/healthz` 代理到 6099）。
- **飞书 @ 能力（已上线并实测）**：飞书开发者后台开启机器人能力 → 权限管理：**@ 问答**需 `im:message:send_as_bot`、`im:message.group_at_msg:readonly`；**@ 建任务同步/初始化多维表格**还必需 `bitable:app`；建议 `im:chat:readonly`（显示成员姓名，缺失回退占位名）→ 事件与回调选「使用长连接接收事件」并添加 **`im.message.receive_v1`** → **创建并发布应用版本** → 把机器人拉进已接入且 `active` 的群 → 后台保存飞书凭据并测试/发测试消息 → 群里 `@来报` 问答/建任务/初始化多维表格。**用户已实测通过（2026-12-21）**；此前缺 `im:message.group_at_msg:readonly`/未配置事件/未发版的问题已解决（见 04 §4/§5/§8.4）。
- **长连接单实例**：`FEISHU_WS_ENABLED` 默认 `true`；**测试机保持 true（已实测 connected）**；**本机 `.env` 设为 `false`**，避免与线上抢事件。
- **调度器单实例**：`SCHEDULER_ENABLED` 默认 `true`（线上 true）；**本机 `.env` 设 `false`**（避免与线上重复提醒/周报/归档）；`pnpm dev` 本地不启用。启动后日志「阶段二调度器已启动…」；启动 4s 后补做一次 tick，之后每 60s；手动运行可在自动化页右上「手动运行」或 `POST /api/admin/automation/run`。
- 演示/验收数据：`pnpm demo:seed`（2 群/13 任务/1 归档批次/2 周报/5 运行记录/4 审计 + 历史演示归档文件；**归档演示为旧本地文件流程，仅历史**）；历史演示/合成数据已清理；**当前有用户实测数据（`T-20261222-0001` todo、`T-20261221-0001` done retained、周报 1 份、提醒 1 条等）**；如需复现演示，用后执行 `pnpm demo:clean`。
- 校验命令：`pnpm test`（**34 项单测 / 7 文件**，含 bot 7 项；最新通过）、`pnpm typecheck`（最新 0 error）、`pnpm scan:secrets`、`pnpm build`；`pnpm smoke` 与 `pnpm qa:group` 已改本地 `dev-login`（需本机 `ALLOW_DEV_LOGIN=1`，**本轮未重跑**）；`pnpm test:e2e` 已改 SSO 首条登录入口 + 本地 dev-login 第二条（**本轮未重跑完整 E2E**；阶段一旧结果 2/2 见 `docs/10`）。
- 更完整的初始化、环境变量、备份恢复、轮换、排障与上线检查见 [`docs/07-部署运维与配置手册.md`](docs/07-部署运维与配置手册.md)。
- 飞书应用创建/权限/事件（默认长连接）/群接入/多维表格/会议兜底见 [`docs/04-飞书应用接入指南.md`](docs/04-飞书应用接入指南.md)。

### 关键环境变量（只列名称；真实值见本机 `.env`，绝不入文档）

`EADAF_API_BASE`、`EADAF_APP_ID`、`EADAF_APP_SECRET`、`EADAF_DEV_SECRET`（仅初始化/`setup:sso` 等开发维护）、`EADAF_FRONTEND`（SSO 前端地址；默认 `EADAF_API_BASE`；测试机 `https://eadaf.jiayuanzhizao.com`）、`SSO_REDIRECT_URI`（默认 `${APP_BASE_URL}/auth/callback`；测试机 `https://laibao.jiayuanzhizao.com/auth/callback`）、`ALLOW_DEV_LOGIN`（默认 `0`；仅本机回环/非生产公网调试）、`SSO_ALLOWED_ROLE_CODES`（可选，逗号分隔角色白名单）、`ADMIN_USERNAME`/`ADMIN_DISPLAY_NAME`（仅本地 dev-login 默认显示名；非登录凭据）、`SESSION_SECRET`、`CONFIG_ENCRYPTION_KEY`、`ARCHIVE_DIR`、`DEEPSEEK_API_KEY`（首次引导，可选）、`DEFAULT_BOT_NAME`、`DEFAULT_MODEL_NAME`、`DEFAULT_MODEL_BASE_URL`、`NODE_ENV`、`HOST`、`PORT`、`APP_BASE_URL`、`PUBLIC_BASE_URL`、**`FEISHU_WS_ENABLED`**（默认 `true`；本机 `.env` 设 `false`，测试机保持 true）、**`SCHEDULER_ENABLED`**（默认 `true`；本机 `.env` 设 `false`，线上 true）、`TRUST_PROXY`。**旧 `ADMIN_PASSWORD` 已移除**（本地密码登录已删除）。`pnpm setup:sso` 另用 `EADAF_SSO_REDIRECT_URI`（必填，显式生产回调）/`EADAF_SSO_FRONTEND_URL`。完整说明见 07 §3 与 `.env.example`。

## 文档索引

| 文档 | 内容 |
|---|---|
| [`docs/00-设计简报.md`](docs/00-设计简报.md) | 共同基线与关键决策（不要改） |
| [`docs/01-产品需求文档.md`](docs/01-产品需求文档.md) | 背景/目标、角色、用户旅程、FR-01–FR-38、BR 业务规则、NFR、阶段划分、假设、成功指标与验收口径；含阶段二首版（@回复/历史对话）状态 |
| [`docs/02-系统架构与部署.md`](docs/02-系统架构与部署.md) | 逻辑架构、组件职责、阶段一 + 阶段二首版实际拓扑、阶段二完整拓扑、关键时序（@回复已上线 / 讨论转任务/催办/周报/归档规划）、EADAF 角色、认证与密钥边界、失败处理、可观测性、扩展与安全 |
| [`docs/03-数据模型与存储设计.md`](docs/03-数据模型与存储设计.md) | 10 实体 192 字段完整表、关系、枚举与状态机、43 个数据 API 清单、多维表格映射、**归档新语义（直接删 Bitable；旧 JSONL/SHA-256 为历史设计）**、幂等键、保留与备份 |
| [`docs/04-飞书应用接入指南.md`](docs/04-飞书应用接入指南.md) | 自建应用/机器人/权限（必需 2 项 + 建议 2 项）/事件（长连接已上线，`im.message.receive_v1`）/Token/发布/拉群、管理员识别、多维表格、会议转写兜底、无回复排查、官方链接 |
| [`docs/05-AI虚拟项目经理运行机制.md`](docs/05-AI虚拟项目经理运行机制.md) | 阶段二首版 @ 回复实现（提示词/上下文/兜底/审计）；完整设计的意图路由、JSON 契约、工具白名单、任务抽取与确认、提醒、周报、归档、幂等/降级、Prompt 注入、隐私、指标 |
| [`docs/06-Web管理后台设计.md`](docs/06-Web管理后台设计.md) | 信息架构、页面布局/交互/空态/错误态、**历史对话记录页**、**侧栏/登录 UI 精简与显示名（`b307c78`/`573e7eb`）**、设计语言、配置校验、后台 API 契约（含对话 2 个只读接口）、登录安全、响应式/可访问性、实现范围 |
| [`docs/07-部署运维与配置手册.md`](docs/07-部署运维与配置手册.md) | 环境要求、环境变量表（含 `FEISHU_WS_ENABLED`）、初始化脚本、开发/生产启停（PS5 的 `start.cmd`）、首次登录、配置逐项、飞书权限/事件前置、**长连接运维与单实例**、健康检查、日志、归档备份、密钥轮换、故障排查、上线检查 |
| [`docs/08-测试与验收清单.md`](docs/08-测试与验收清单.md) | 阶段一最终验收记录（E2E 171/171、边界 172/172 等）+ **阶段二首版记录**（单测 46/46、长连接/对话存储/历史对话页：部分通过，真实 @ 已由用户实测通过（2026-12-21））；验收清单、安全/故障降级、上线检查、测试机部署 |
| [`docs/09-决策记录.md`](docs/09-决策记录.md) | 补充 ADR、遗留风险登记、待拍板事项、变更记录 |
| [`docs/10-QA验收报告.md`](docs/10-QA验收报告.md) | 独立 QA **阶段一**最终验收报告（约 420 行；171 项 E2E / 23 项单测，为阶段二首版之前快照）：最终结论、公网实测、逐页结果、P2 复测（含时间戳 P2-08）、P3 建议、证据索引；不含阶段二首版 |
| [`docs/research/feishu-openapi.md`](docs/research/feishu-openapi.md) | 飞书开放平台接入能力调研（2026-12-21；接口/scope/限制/官方链接/置信度/风险） |

## 目录结构

```text
feishu-laibao/
├─ README.md                    本文件
├─ docs/                        交付文档 00–09 + 10-QA验收报告.md + research/ + assets/screenshots/（14 张：阶段一 12 + 历史对话 2）
├─ config/
│  └─ eadaf-schema.mjs          EADAF 数据模型单一事实来源（10 实体/192 字段/43 服务）
├─ server/                      BFF（Express 5 + TypeScript）
│  ├─ index.ts / app.ts         启动、路由、静态托管、安全头、错误处理
│  ├─ store.ts                  配置/群组/任务/归档/总览/审计/自动化/**对话记录**/健康检查
│  ├─ bot.ts                    飞书长连接（WSClient）、@ 过滤/解析、串行队列、意图路由、@ 问答/建任务/初始化多维表格、兜底/审计
│  ├─ sso.ts                    EADAF OAuth2 授权码 + PKCE 登录/回调/单点登出、本地 dev-login（仅回环）
│  ├─ scheduler.ts               调度器：每 60s tick + 启动 4s 补做；到期提醒/每周简报/30 天归档；手动运行共用幂等键
│  ├─ intent.ts                 @ 意图识别 + DeepSeek 抽取（create_tasks / complete_task / bitable_init / query）
│  ├─ bitable.ts                多维表格「项目」「任务」两表初始化、群协作者、已有任务同步、新建 Base 兜底
│  ├─ eadaf.ts                  EADAF 数据 API 客户端（Token 缓存、分页、错误映射）
│  ├─ auth.ts / crypto.ts       会话/限流/CSRF；AES-256-GCM/掩码/SHA-256
│  ├─ feishu.ts / deepseek.ts   飞书访问凭证（新 OAuth 优先 + 旧回退）/机器人能力+scope 诊断/发消息；DeepSeek 测试与群内回复
│  ├─ formatting.ts / schemas.ts / time.ts / logger.ts / env.ts
├─ shared/                      types.ts（DTO 契约）、constants.ts（枚举/标签/调度文字/ID 正则）
├─ web/                         React + Vite 前端（src/pages 含 ConversationsPage、components、api.ts、theme.ts）
├─ scripts/
│  ├─ setup-eadaf.mjs           EADAF 幂等初始化（`pnpm setup:eadaf`）
│  ├─ configure-eadaf-sso.mjs   开启 FSPM 应用 EADAF SSO / 登记回调（`pnpm setup:sso`；需显式 EADAF_SSO_REDIRECT_URI）
│  ├─ build-server.mjs          esbuild → 单文件服务端 bundle `dist/server/index.mjs`（`pnpm build:server`）
│  ├─ seed-demo.mjs / clean-demo.mjs   演示数据（`pnpm demo:seed` / `demo:clean`；交付前清理）
│  ├─ smoke-admin.mjs           50 项接口冒烟（`pnpm smoke`，需运行中 BFF）
│  ├─ test-group-lifecycle.mjs  群组生命周期 11 项 QA（`pnpm qa:group`，自动清理）
│  ├─ scan-secrets.mjs          敏感信息扫描（`pnpm scan:secrets`）
│  ├─ start.ps1 / stop.ps1 / status.ps1   PS 5.1 启停/状态（读取 .env 的 PORT，默认 6099）
├─ tests/unit/                  Vitest 单元测试（10 文件 46 项；`auth.test.ts` 已改 SSO helpers；`bot.test.ts` 8 项（含人格 1）；`intent.test.ts` 4 项回归）
├─ tests/e2e/admin.spec.ts      官方 Playwright E2E（默认 6099；`E2E_BASE_URL` 可覆盖）
├─ playwright.config.ts         E2E 配置（真实 Chrome；本地复用/自动拉起 BFF）
├─ start.cmd / stop.cmd / status.cmd   根目录 Windows 包装脚本
├─ dist/                        构建产物：`dist/web`（Vite）+ `dist/server/index.mjs`（测试机容器运行；gitignore）
├─ data/archives/               旧本地归档目录（**已废弃、不再写入**；gitignore；当前为空）
├─ .state/                      初始化结果/服务 PID/演示 ID（gitignore）
├─ logs/                        启动脚本日志（gitignore）
├─ .env.example                 环境变量模板（无真实值；git 跟踪）
├─ .env                         本机密钥（gitignore；文档/聊天绝不出现其内容）
└─ package.json / vite.config.ts / tsconfig.json / vitest.config.ts
```

## 关键约定

1. **品牌与地址**：产品主品牌「**来报**」，全称「**来报 · 飞书 AI 虚拟项目经理**」；技术代号/EADAF 应用 code 始终 `FSPM`，EADAF 应用显示名「来报」已确认。本地 `http://127.0.0.1:6099`；测试机 `https://laibao.jiayuanzhizao.com/`（已上线；Nginx → 127.0.0.1:6099；`APP_BASE_URL`/`PUBLIC_BASE_URL` 为该 HTTPS 地址；`TRUST_PROXY=1`；Docker 容器 `laibao-web`，镜像 `node:22-alpine`、`127.0.0.1:6099:6099`、卷 `/opt/laibao/app:/app`，运行 `dist/server/index.mjs`）。
2. **数据模型以 `config/eadaf-schema.mjs` 为单一事实来源**：10 实体 / **192 字段** / **43 个单 operation 数据 API**（含 6 个 `deleteOne`：Task、Group、ArchiveBatch、WeeklyBrief、JobRun、AuditLog，仅技术预留/QA 清理；**BFF 不暴露删除接口、UI 无删除入口**）。字段/枚举见 03、`shared/constants.ts`、`shared/types.ts`。
3. **EADAF 数据约定**：所有业务字段 nullable，默认/必填/枚举由 BFF 校验；不写 `id`/`created_at`/`updated_at`；JSON 列只接受对象 —— 列表型字段（`tagsJson`、`adminOpenIds`、`participantsJson`、`linkedTaskIdsJson`、`optionsJson`）以 `{"items":[...]}` 存储，BFF 负责包装/拆包；timestamp 列不写显式 `null`（新建省略、更新不传）。
4. **时间戳与“最近保存/最近更新”**：EADAF 数据 API 的 PATCH **不刷新**平台 `updated_at`，业务字段替代：`AppConfig.lastSavedAt`（配置真实保存写）、`Group.lastModifiedAt`（群组新建/编辑写）、`Task.lastModifiedAt`（任务业务修改写；**阶段二所有任务写入/同步必须维护**）。读取层 `updatedAt` 优先业务字段，旧行回退平台 `updated_at`（配置再回退 `lastModelTestAt`，任务再回退 `created_at`）。
5. **归档口径（2026-12-22 新语义，`ee71a18`）**：**EADAF/来报长期保留全部任务**；多维表格中已完成任务只保留 `archiveRetentionDays`（默认 30）天；到期后 `runArchiveJob` **直接删除多维表格记录**（1254043 视为已删；无 recordId 直接归档）；成功 `archiveStatus=archived`、失败 `archive_failed`（下轮重试）；写 `archiveBatchId`/`archivedAt`，**`archiveFilePath=''`/`archiveSha256=''`**；`ArchiveBatch` 仅审计（taskCount、deletedBitableCount、deleteFailedCount、manifestJson；fileCount=0、file* 空）；`JobRun=archive_completed:{batchKey}`；**不写 JSONL/manifest、不做 SHA-256、不生成归档文件、不提供下载**；旧 download/localBackup/file*/data/archives 仅向后兼容（已废弃）；无到期任务不产生批次。
6. **调度口径（已上线，`35fc39b`）**：`server/scheduler.ts` 进程内每 **60s** tick + 启动 4s 补做；`SCHEDULER_ENABLED` 默认 true（本机 `.env` false、线上 true）。**到期提醒**：每轮扫描，24h 内→lead、逾期→overdue，每任务每阶段一次（`Task.reminderStage` + JobRun `expiry_reminder:{taskId}:{stage}`）；**周报**：周六 11:00 后至周结束（周日补做），`weekly:{chatId}:{weekStart}` + JobRun、已 sent 不重发、失败 attempt≤3；**归档（新语义）**：每日 03:00 后（启动补做），`completedAt+retentionDays` 到期→**直接删 Bitable 记录**（1254043 视已删；无 recordId 直接归档）→Task archived/archive_failed+archiveBatchId/archivedAt（archiveFilePath/Sha=''）→ArchiveBatch 仅审计（file*=0）+JobRun；**EADAF 长期保留全部任务；不写 JSONL/manifest、不做 SHA-256、不生成/下载文件**；无到期任务不产生记录。UI 计划时间/cadence 仍以半点/03:00 展示，实际 tick 以 60s 为准。时区固定 `Asia/Shanghai`；手动运行 `POST /api/admin/automation/run`（`force=true`、共用幂等键、`automation.run` 审计）。
7. **飞书长连接（已上线并实测）**：官方 `@larksuiteoapi/node-sdk` 1.78.0 `WSClient`（`server/bot.ts`）出站 WebSocket，无需公网回调；服务启动自动建连 + 60s 对账；**同一应用多客户端随机投递 → 单实例运行；本机 `.env` 设 `FEISHU_WS_ENABLED=false`，测试机保持 true（默认）**。当前仅订阅 `im.message.receive_v1`（群内 @ 消息）；`bot.added/deleted` 尚未订阅；Webhook 仍为可选兼容（未实现）。`setupReady` 口径不变：`modelReady ∧ feishuReady ∧ webhookReady(=feishuReady) ∧ groupsReady`。
8. **管理员识别**：后台 `adminOpenIds` 为权威；飞书 `chat.owner_id` 自动入库/兜底；`user_manager_id_list` 仅候选（需实测）；均缺失时群内 @群主询问并请其指定，管理员后台补配后生效。
9. **密钥安全**：密钥只写不读、仅掩码；`CONFIG_ENCRYPTION_KEY` 只在 `.env`，丢失/更换会导致已存凭据不可解；`EADAF_DEV_SECRET` 仍留在本机 `.env`（供阶段二继续开发；运行时 BFF 不使用），**上线前在 EADAF 禁用并移除**；DeepSeek Key 仅本机 `.env` 与 EADAF 密文，若代码曾外发建议轮换；`.env`/`.env.*` 除外模板均已 gitignore；**不要读取/复制 `.env` 到任何文档/聊天/截图**。
10. **演示数据**：`pnpm demo:seed` 仅用于验收/截图；**已清理（lead，2026-12-21 17:50；当时为交付空态；21:00 用户实测后已有真实数据）**：删除 27 条演示/演示审计与本地演示归档、`.state/demo-ids.json` 已删，随后清空 QA/测试审计；EADAF config=1、其余 0；本机与测试机 `data/archives` 为空；空态走查通过。**截图/QA 报告是清理前演示数据状态**；如重新 seed，交付/上线前须再 `pnpm demo:clean`。
11. **验收口径**：阶段一（旧本地登录版）通过独立 QA 公网验收（无 P0/P1/未关闭 P2；E2E 171/171、45/45、官方 2/2、边界 172/172、单测 23/23）；`setup:eadaf` 多次幂等（10/192/43）。**阶段二（2026-12-21）**：长连接 + @ 问答；SSO 登录、@ 建任务、@ 初始化多维表格（用户实测）；调度器（提醒/周报/归档）+ 手动运行 + @ 完成；`73e981b` @ 优化多维表格 + 意图误判修复（Base 升级 5 表/19·12·10·10·8 字段/5+2 视图；T-0001 done/retained）；`3de8724` 模型仅 `deepseek-flash`（默认/推荐）与 `deepseek-v4-pro`。**22 日**：`b307c78`/`573e7eb` UI 文案精简；**`ee71a18` 第四轮**——侧栏 `.side-status` 删除、显示名直接显示 EADAF 姓名（admin 姓名即 admin）、任务可分享 URL/复制链接、打开多维表格、**归档改为直接删 Bitable（不写本地文件/不做 SHA-256/不下载）**；临时 done 任务实测 `scanned 3/batches 1/archivedTasks 1/deleted 1`、data/archives 0→0、随后清理；当前 `T-20261222-0001` todo、`T-20261221-0001` done retained；无 archive batches。`pnpm test` **46/46（8 文件）**、`pnpm typecheck` **0**、`pnpm build` **成功**；**未重跑完整 E2E**；本地 Playwright（侧栏无 side-status、打开表格/刷新、task URL、归档页 copy、ArchiveDrawer 无本地备份/SHA/下载）+ 公网 bundle 校验。**未验证**：真实 30 天到期自动删除、删除失败重试、真实 1254043 分支、真实定时触发、真实群重发优化/真实群 @ 完成、无到期任务归档、完成越权校验。QA 报告 [docs/10-QA验收报告.md](docs/10-QA验收报告.md) 为阶段一旧登录版快照。
12. **阶段二已上线范围（2026-12-21）**：① 长连接（官方 SDK，`im.message.receive_v1`）；② 群内 @ 问答（本群任务事实 + 最近对话）；③ **@ 建任务**（DeepSeek 抽取 → EADAF Task `T-YYYYMMDD-XXXX`；默认负责人=提问人；已初始化则同步 Bitable）；④ **@ 初始化多维表格**（「项目」「任务」两表、群协作者、同步已有任务；无权限新建自有 Base，原表不动）；⑤ **@ 优化多维表格**（`73e981b`：任务 19 列/项目 12 列/新增里程碑·风险与问题·周报 3 表/5 新视图；修复旧意图误判与编造负责人/截止；原 Base 未动）；⑥ **@ 完成任务**（`complete_task`；T-0001 已由用户完成 done/retained，实际完成日期回填 Bitable）；⑦ 对话存储 + `/conversations` + 只读 API；⑧ 调度器（提醒/周报/归档）+ 手动运行（`POST /api/admin/automation/run`）；⑨ 长连接状态/礼貌回复/兜底/审计（`task.create`/`task.complete`/`automation.run`/`bot.reply` 等）。**未做**：后台直接修改负责人/截止、删除任务、管理员确认/审批、bot 入群/退群自动登记、读全群/历史、会议纪要、Webhook、多实例；**Bitable→EADAF 回写/轮询同步已于 2026-12-24 上线**；仪表盘/条件格式/甘特分组等更深定制未做；**旧本地归档/下载能力已废弃**（download/localBackup/file* 仅向后兼容，新流程不产生文件）；**未验证真实 30 天到期自动删除与删除失败重试**。
13. **任务完成（已上线）**：`@来报 完成任务 T-…` 等 → `planIntent` 的 `complete_task`（taskNo/taskQuery）→ `completeChatTask` 归一化匹配（多候选要求编号；done 幂等；cancelled 拒绝）→ status=done、completedAt、progress=100、archiveStatus=retained、lastModifiedAt + `task.complete` 审计 → `updateBitableTaskRecord`（状态/进度/更新时间/实际完成日期）→ 回复 + 30 天保留期说明。**T-0001 已由用户完成（done/retained），实际完成日期已回填 Bitable**；**当前不校验操作者是否负责人/管理员**（缺口）；修改/删除任务、审批流未实现。
14. **EADAF SSO 登录**：OAuth2 授权码 + PKCE（S256）；`GET /auth/login` → `{EADAF_FRONTEND}/oauth/authorize` → `GET /auth/callback`（换票/`auth/check` 资料）→ BFF `fspm_session`（12h 内存 Session）；`POST /api/auth/logout` 返回 EADAF 单点登出 URL（dev 会话直接回 `/login?logged_out=1`）；首次登录须先在 EADAF 改初始密码；可选 `SSO_ALLOWED_ROLE_CODES` 白名单。**本地密码登录 `/api/auth/login` 已删除（404）；`ADMIN_PASSWORD` 已移除**。本地回环 `ALLOW_DEV_LOGIN=1` 可用 `/auth/dev-login` 或 `POST /api/auth/dev-login`；**生产公网 404**。FSPM 已配置 `sso_enabled=true`；`pnpm setup:sso`。详见 02、06、07。

## 常见入口

- 健康检查：`GET /healthz`（别名 `/api/health`）→ `{ok, service, version, time, eadaf:{configured, reachable, error?}}`
- 登录：`GET /auth/login?redirect=<站内路径>` → EADAF OAuth2+PKCE 授权 → `GET /auth/callback` → 设置 `fspm_session` Cookie（旧 `POST /api/auth/login` 已删除=404）；`GET /api/auth/me`；`POST /api/auth/logout`（返回 `logoutUrl` 引导 EADAF 单点登出）。本地回环调试：`ALLOW_DEV_LOGIN=1` 时 `GET /auth/dev-login?redirect=/` 或 `POST /api/auth/dev-login`（生产公网 404）
- 后台 API：`/api/admin/dashboard`、`/api/admin/config`（+ `/test-model`、`/test-feishu`）、`/api/admin/groups`（+ `/:id`、`/:id/ping`）、`/api/admin/tasks`（+ `/:id`）、`/api/admin/archives`（+ `/:id`、`/:id/download`、`/export`）、`/api/admin/archive-batches`、`/api/admin/runs`、`/api/admin/audit-logs`、`/api/admin/automation`、**`POST /api/admin/automation/run`**（`jobType=reminders / weekly_brief / archive`；admin+CSRF；`force=true`；写 `automation.run`）、`/api/admin/conversations`、`/api/admin/conversations/:id/messages`（只读）
- 契约摘要与字段以 [`docs/06-Web管理后台设计.md`](docs/06-Web管理后台设计.md)、[`shared/types.ts`](shared/types.ts)、[`server/app.ts`](server/app.ts) 为准。

## 已知限制（当前阶段）

- **已上线并实测**：EADAF SSO；长连接 + @ 问答/@ 建任务/@ 初始化多维表格/@ 优化多维表格/@ 完成任务 + 历史对话；**调度器：到期/逾期提醒、每周简报、30 天归档 + 手动运行**；**多维表格已升级（5 表/19·12·10·10·8 字段/5+2 视图）**；**任务可分享 URL/复制链接/打开多维表格**；**归档：EADAF 长期保留全部任务、多维表格 30 天后直接删记录（无本地文件/SHA/下载）**；当前 `T-20261222-0001` todo、`T-20261221-0001` done retained。**仍未实现**：后台直接修改负责人/截止时间、删除任务、管理员确认/审批流、bot 入群自动登记、读全群/历史消息、会议纪要、Webhook；**Bitable→EADAF 轮询同步已于 2026-12-24 上线（`bitable_sync` active，每轮提醒前先同步）**；仪表盘/条件格式/甘特分组等更深定制未做。**未验证**：真实群重发“优化多维表格”经长连接；真实周六 11:00/逾期跨越/03:00 自动触发；真实群 @ 完成；无到期任务归档；完成操作越权校验；完整 E2E。
- **真实 @ 与 SSO 已由用户在线验证（2026-12-21）**：SSO 登录、@ 问答、@ 建任务（`T-20261221-0001`）、@ 初始化多维表格均实测；T-0001 已 done/retained；多维表格实跑优化升级；提醒/周报真实发群；**22 日**：侧栏 `.side-status` 删除、显示名更正（admin 姓名即 admin）、任务分享 URL/复制链接/打开多维表格、**归档改为直接删 Bitable**（临时任务实测）；`pnpm test` **46/46**（7 文件）、typecheck 0、build 成功；**未重跑完整 E2E**；真实 30 天到期自动删除/删除失败重试/真实群重发优化/真实群 @ 完成未验证。
- 单实例、单进程：Session/调度在内存；**长连接与调度器都只允许单实例**——本机 `.env` 设 `FEISHU_WS_ENABLED=false`、`SCHEDULER_ENABLED=false`，测试机保持 true；重启后需重新登录；调度器启动 4s 补做一次、之后 60s tick；`JobRun` 现已用于提醒/周报/归档/任务完成；多实例/分布式锁未实现。
- 登录由 **EADAF SSO** 完成：不再有本地管理员密码/`ADMIN_PASSWORD`、无独立账号管理；无网页改密（首次登录须在 EADAF 改初始密码）；无细粒度 RBAC（登录后统一 `admin` 角色，可选 `SSO_ALLOWED_ROLE_CODES` 角色白名单）；`auth.login`/`auth.logout` 写审计；本地 dev-login 仅回环且生产公网 404。
- **@ 建任务无管理员确认流程**：直接由提问人请求 + 服务端校验创建（负责人默认提问人；未匹配成员时 ownerOpenId 留空保留姓名）；**现支持 @ 标记完成（`status=done` 后进入 30 天保留期；Bitable 状态/进度同步）**；**不能修改负责人/截止、删除任务、确认审批**；**完成任务未校验操作者是否负责人/管理员**（任何群成员可标记，当前缺口）；原 Base 无编辑权限时自动新建应用自有 Base，原表不动。
- 后台任务只读、无任务编辑/删除；无公开注册/多租户/移动端原生 App。
- EADAF 数据 API 仅等值过滤、`limit≤100`：后台列表由 BFF 全量拉取后内存筛选/分页；数据量大时需优化。
- 当前飞书/数据：凭据已配置、测试消息成功、长连接 connected；**任务表直链/历史链接已部署（`679fdce`）；真实群 @ 新格式消息与飞书客户端点击链接待用户验证**；真实 @ 问答/建任务/初始化多维表格已验；**当前任务 `T-20261222-0001` todo、`T-20261221-0001` done retained；无 archive batches；误建 T-0002 已删**；**Base 已升级**（5 表/19·12·10·10·8 字段/5+2 视图；原 Base 未动）；提醒/周报已真实发群；历史保留误判+纠错消息；**截图 48/49 仍为清理前合成；自动化/归档/任务抽屉新截图 `.state/p4-*`/`.state/p7-*`/`.state/p8-login-1440.png`/`.state/p9-*` 未入 docs/assets**；**真实 30 天到期自动删除/删除失败重试/真实群重发优化/真实群 @ 完成/真实定时触发/越权校验/完整 E2E 未验证**；仪表盘/条件格式/甘特分组未做；`EADAF_DEV_SECRET` 仍在本机 `.env`，**上线前禁用并移除**；QA 报告为阶段一旧登录版快照。
- 更多风险与关闭条件见 [`docs/09-决策记录.md`](docs/09-决策记录.md) §2。

---

*内部项目。文档与代码不一致处，以最终代码/环境为准并在评审中回改；所有“待核对/待验证”项见对应文档清单。*
