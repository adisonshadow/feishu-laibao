# 06 · Web 管理后台设计

> 产品：**来报 · 飞书 AI 虚拟项目经理**（代号 FSPM） · 文档版本：**v1.10（人格设定 botPersona + 线上会议验证；2026-12-23 17:00，`faaac87` 等）** · 编写日期：2026-12-23
> 事实来源（**2026-12-22 14:52 核对 `ee71a18`**；`web/src/utils/user.ts`、TasksPage/TaskDrawer/ArchivesPage/ArchiveDrawer 已更新）：`web/src/App.tsx`、`web/src/components/AppShell.tsx`、`web/src/auth.tsx`、`web/src/api.ts`、`web/src/theme.ts`、`web/src/pages/*`（Login/Dashboard/Groups/GroupDetail/Tasks/Archives/Conversations/Automation/Config/NotFound）、`web/src/components/*`；接口与校验以 `server/app.ts`、`server/sso.ts`、`server/bitable.ts`、`server/intent.ts`、`server/store.ts`、`shared/types.ts` 为准。
> 说明：`web/src/styles/`（`tokens.css`、`shell.css`、`components.css`、`pages.css`）已落盘；前端文案为「**来报**」。**阶段一公网 QA（旧本地登录版）**：e2e-main 171/171、响应式/a11y 45/45、官方 E2E 2/2、api-boundary 172/172。**最新（2026-12-21 21:00）**：登录页改为 **EADAF 单点登录**（无密码表单；`/auth/login` 跳 EADAF 授权）；**用户已实测 SSO 登录**；`/conversations` 已含真实 @ 对话；历史对话页合成数据 1440/390 实测通过；**官方 E2E 已改 SSO 版但本轮未重跑**；SSO 登录页/真实历史对话页截图尚未重拍（48/49 为清理前合成数据）；`docs/10` 为阶段一旧登录版快照。详见 08、09 与 [10-QA验收报告.md](./10-QA验收报告.md)。

> **2026-12-24 更新：多维表格 → EADAF 轮询同步已上线并部署**。`server/bitable-sync.ts` + `server/scheduler.ts`：每 60s tick 先 `runBitableSync` 再 `runReminderScan`（启动 4s 补做）；按 `bitableRecordId`（缺失时按任务编号）回读已绑定群的任务表，把人工修改的状态（待开始/进行中/阻塞/已完成/已取消）、负责人、优先级、进度、开始/截止、实际完成日期、标题/备注、标签写回 EADAF；已完成自动补 `progress=100` + `completedAt`（有实际完成日期用之，否则同步时刻）+ `archiveStatus=retained`；已取消/重开清 `completedAt`/归档标记；`lastModifiedAt > lastSyncedAt` 时 EADAF 为准并回写表格（防旧表格覆盖机器人写入）；已归档任务忽略人工修改。同步失败的群在提醒扫描中跳过候选（宁可不发不误催）；手动运行新增 `jobType=bitable_sync`（「立即同步多维表格变更」），`bitable_sync` 策略 planned→active（每 1 分钟，有变更/失败/手动时写 JobRun，并写 `task.bitable_sync` 审计）。单测 **55/55（11 文件）**、typecheck 0、build+部署。实测：用户反馈的 `T-20261222-0002`、`T-20261223-0001` 及同样已手工关闭的 `T-20261222-0001`、`T-20261223-0008` 由 todo→done（进度 100/完成时间/retained），`T-20261221-0001` 补开始时间；同步后 `runReminderScan` sent=0；临时任务在表格改「已完成」→下一次调度 tick 自动写回 EADAF（schedule JobRun）→已清理；当前 12 条任务 5 done / 7 todo，EADAF 与 Bitable 无差异。**本文此前“Bitable→EADAF 回写/轮询同步未实现”“bitable_sync planned/单向写入”等表述均为历史；后台直接编辑/删除任务、管理员确认审批、入群自动登记、读全群、Webhook、多实例等仍未实现（其中负责人/截止时间可在多维表格中修改后由同步回写）。**

> **2026-12-24 08:40 追加：任务缺时间确认口径修正**：派发人（群消息/会议抽取）已给出**开始或截止任一明确时间**时直接创建任务，另一项可为空，开始时间不是必填；仅当开始、截止**都未给出**时才私信负责人确认（`missingDispatchDateFields`）。修复「已说“截至到明天中午”仍因缺开始日期私信负责人」的问题；已直接创建 `T-20261224-0001`「创建名为 naili-official-website 的空仓库」（负责人马骏，截止 2026-12-25 12:00，开始未设置；已同步多维表格）并清理对应待确认记录；单测 **56/56（11 文件）**、typecheck 0、build+部署。

> **2026-12-28 初次实现（已废弃，见下方 2026-12-29 修订）：任务授权设置 + 授权删除任务**。EADAF `AppConfig` 新增 `taskDeleteAuthorizedUsers`（`json`，label「任务删除授权用户」，存 `{items:[...]}`）→ config **41 字段** / 10 实体 **193 字段** / 43 服务；配置中心新增第 04 段「任务授权设置」（`/config?section=authorization`），支持多用户标签输入（EADAF 登录用户名或显示名，忽略大小写，最多 20 人）并可「加入当前账号」；**名单为空时默认任何人都不能删除**。任务详情抽屉底部新增「删除任务」：已授权账号可用；未授权账号按钮置灰并提示；后端 `DELETE /api/admin/tasks/:id` 实时校验授权名单，未授权返回 403 `TASK_DELETE_FORBIDDEN` 并写 `task.delete_denied` 审计；`GET /api/admin/tasks/:id` 增加 `permissions.canDelete`。授权删除流程：先删多维表格对应记录（1254043 视为已删；失败则中止且 EADAF 任务不删、可重试）→ 再 `eadaf.delete('taskDelete')` 删 EADAF Task → 写 `task.delete` 审计（保留任务快照）；无多维表格记录/绑定时仅删 EADAF。实测：临时任务+多维表格记录，未授权详情 `canDelete=false` / DELETE 403 且任务仍在，授权后详情 true / DELETE 200、EADAF 与 Bitable 记录均消失，随后清理并恢复授权名单 `[]`；单测 **58/58（12 文件）**（新增 task-admin 2 项）、typecheck 0、build+部署。**此前“后台不提供任务删除”“删除任务未实现”“后台只读”等表述均为该功能上线前的历史；任务删除现为授权用户的受控操作。**

> **2026-12-29 修订：任务授权改用飞书账号 + 多维表格删除守卫**。按用户确认，撤回上一版「后台删除按钮 + EADAF 登录用户名授权」；任务授权现在控制**飞书多维表格里的任务记录删除**：配置中心第 04 段改为从已接入项目群的飞书成员多选（`AppConfig.taskDeleteAuthorizedUsers` 存 `{openId,name}[]`，最多 20 人；`GET /api/admin/feishu-users` 读群成员候选），任务详情不再提供后台删除按钮/`DELETE /api/admin/tasks/:id` 已撤回。新增 `server/task-deletion-guard.ts`：长连接注册 `drive.file.bitable_record_changed_v1`，只看 `record_deleted`，按 `operator_id.open_id` 判断——授权飞书用户删除 → 删除 EADAF 任务 + `task.delete` 审计；非授权/未知操作者删除 → 按 EADAF 最新快照重建记录（回填新 `record_id`）+ `task.bitable_restore` 审计；归档等预期删除用内存标记跳过；恢复失败入内存重试队列由调度器 tick 重试；`runBitableSync` 自动调用订阅云文档事件接口。已验证：用模拟事件跑通两分支（非授权删除自动恢复、授权删除后 EADAF 任务消失并审计）、单测 **59/59（12 文件）**、typecheck 0、build+部署。**上线前置（2026-12-29 11:19 已完成并真实验收）**：用户已在飞书开发者后台添加事件 `drive.file.bitable_record_changed_v1` 并发布；实测调用 API 删除临时任务记录后约 6 秒收到真实事件，未授权操作者被自动恢复为新 `record_id` 的记录（写 `task.bitable_restore` 审计），临时数据随后已清理；当前授权名单由用户保存为陆世平、方言。

> **2026-12-29 11:27 更新：配置中心按现有 4 个分类拆成独立页面**。路由：`/config/model`（模型服务）、`/config/feishu`（飞书应用与事件）、`/config/rules`（运行规则）、`/config/authorization`（任务授权设置）；`/config` 与旧 `/config?section=…` 书签自动重定向到对应页面，当时非法分类回 `/config/model`、上线前检查附在模型服务页末尾（当日 11:31 已调整：新增 `/config/guide` 为第 00 页并设为默认，非法分类回 guide，侧栏 5 项）（`aria-current="page"`），一次只渲染当前分类；切换时按 section 重挂载并重新读取配置，有未保存修改时仍弹确认，确认离开后丢弃修改。顶部面包屑及文档标题显示「配置中心 · 分类名」。各页面入口链接、后端 `status.steps[].href` 同步更新为新路径。单测 **59/59（12 文件）**、typecheck 0、build+部署；Playwright 本地验收 19 项通过（四页只渲染各自 section、旧书签重定向、分类高亮、未保存确认与丢弃、非法路由、无 console error）。

> **2026-12-29 11:31 更新：上线前检查独立为第 00 页并设为配置中心默认页**。新增 `/config/guide`；侧栏顺序为 00 上线前检查 → 01 模型服务 → 02 飞书应用与事件 → 03 运行规则 → 04 任务授权，首项显示就绪度 `4/4`。`/config`、旧 `?section=` 无分类书签及非法分类都回 `/config/guide`；模型服务页不再包含上线前检查。该页把「就绪度分数卡」和「就绪提示 Notice」改为等宽左右两列（`.config-guide__summary`：`grid-template-columns: repeat(2,minmax(0,1fr))`，≤760px 自动单列）。单测 **59/59（12 文件）**、typecheck 0、build+部署；Playwright 验证默认页、5 个链接首项、两列并排等 **22 项**通过。

> **2026-12-29 11:38 更新：飞书权限指引改为批量导入 JSON**。飞书页「批量导入权限 · 一次配齐权限与事件订阅」不再列 4 个手工权限：提供可复制的 `scopes` JSON（应用身份 15 项、用户身份 2 项，与 2026-12-29 用户从飞书开放平台导出的当前权限一致：tenant 含 `bitable:app`、`docs:permission.member:create`、`docx:document`、`docx:document.block:convert`、`drive:drive`、`im:chat:readonly`、`im:message.group_at_msg.include_bot:readonly`、`im:message.group_at_msg:readonly`、`im:message.group_msg.include_bot:read`、`im:message.p2p_msg:readonly`、`im:message:send_as_bot`、`minutes:minutes.artifacts:read`、`minutes:minutes.basic:read`、`minutes:minutes.transcript:export`、`wiki:wiki`；user 为 `bitable:app`、`drive:drive`），引导到飞书开放平台「权限管理 → 批量导入/导出权限 → 批量导入」，一次导入后发布版本。事件订阅指引补上 `drive.file.bitable_record_changed_v1`（与 `im.message.receive_v1` 并列）；下方「凭据简短提示」同步更新，旧手工必需/建议权限清单已移除。浏览器验证：JSON 可解析且与当前配置一致、15+2 项、复制按钮写入完整 JSON、两事件存在、旧清单不再出现、无横向溢出/控制台错误（11 项）。typecheck、build 并部署上线。

## 1. 信息架构与路由

路由定义见 `web/src/App.tsx`；导航见 `AppShell.tsx` 的 `MAIN_NAV`/`SYSTEM_NAV`。

| 路由 | 页面组件 | 导航名称 | 面包屑 | 访问控制 | 说明 |
|---|---|---|---|---|---|
| `/login` | `LoginPage`（**EADAF SSO**） | —（独立全屏布局） | — | 公开；已登录访问会 `Navigate` 到 `redirect`（默认 `/`） | **无本地账号密码**：点击「使用 EADAF 账号登录」→ `/auth/login?redirect=…` → EADAF 授权；`?redirect=` 登录后回跳（`sanitizeRedirect` 防开放重定向）；`?logged_out=1` 已退出提示；`?auth_error=<code>` 可读错误；已移除用户名/密码表单 |
| `/` | `DashboardPage` | **总览**（工作台） | 工作台 / 总览 | 需登录（`RequireAuth` → `AppShell`） | “项目作战室”：配置就绪度、KPI、任务脉搏、即将到期、最近归档、最近动态、群速览、自动化策略 |
| `/groups` | `GroupsPage` | **项目群组** | 工作台 / 项目群组 | 需登录 | 群组列表/状态 Tab/搜索/接入/编辑/状态切换；`?new=1` 自动打开接入弹窗 |
| `/groups/:id` | `GroupDetailPage` | 项目群组 → 详情 | 项目群组 / 群组详情 | 需登录 | 项目头图、Chat ID/管理员/多维表格、统计、任务/归档/运行/周报、编辑、测试消息、状态切换 |
| `/tasks` | `TasksPage` | **项目任务** | 工作台 / 项目任务 | 需登录 | 跨群只读任务列表：状态 Tab、搜索、群组、排序、分页、详情抽屉 |
| `/archives` | `ArchivesPage` | **历史存档** | 工作台 / 历史任务存档 | 需登录 | 保留期/已归档/归档失败/归档批次视图、筛选、详情抽屉、下载 JSONL、CSV 导出 |
| `/conversations` | `ConversationsPage` | **历史对话**（工作台） | 工作台 / 历史对话记录 | 需登录 | **阶段二首版新页面**：会话列表 + 气泡时间线 + 长连接状态 + 统计 + 空态；只读（无写 API） |
| `/automation` | `AutomationPage` | **自动化**（系统） | 系统 / 自动化 | 需登录 | 4 项运行策略 + 运行记录 + 归档批次 + 周报记录 + 审计日志（最近 8 条） |
| `/config` | `ConfigPage` | **配置中心**（系统） | 系统 / 配置中心 | 需登录 | 三段：模型服务 / 飞书应用与事件接入 / 运行规则；`?section=` 支持 `model` / `feishu` / `rules` 定位 |
| `*`（未匹配，登录后壳内） | `NotFoundPage` | — | 工作台 / 页面未找到 | 需登录 | “这个页面走丢了”；返回总览 |
| `/404` | — | — | — | — | `Navigate` 到 `/not-found`（该路径会落到 `*` → NotFoundPage） |

**导航结构（侧栏）**

- 工作台：总览（`/`，end）、项目群组（`/groups`）、项目任务（`/tasks`）、历史存档（`/archives`）、**历史对话（`/conversations`）**
- 系统：自动化（`/automation`）、配置中心（`/config`；未就绪时显示“待配置”徽标）
- 侧栏底部：**仅管理员头像 + 显示名 + 退出登录图标**；**`.side-status` 整块已删除**（无 dot/状态文字/aria-label；`HEALTH_LABEL` 从 sidebar 移除）；**顶部 topbar 仍保留「系统运行正常 + 日期 + Asia/Shanghai」**。**显示名（`ee71a18` 更正）**：`web/src/utils/user.ts:userDisplayName` **直接显示 EADAF 姓名 name/displayName**，仅当为空时回退「管理员」；**不做 username 相等比较、不做角色回退**——EADAF admin 的姓名就是 `admin` → 显示 `admin`（不是“超级管理员”）；fang/name=方 → 「方」；dev-login → 「平台管理员」；Dashboard 问候语同。`sidebar__workspace`、`side-status__label`/`meta`、`side-admin__role`、`sidebar__footnote` 已从 JSX 删除，`hostOf` 不用于侧栏。
- **品牌/版本与页脚（`b307c78`）**：`BrandWordmark` 新增 `version`；侧栏 `<BrandWordmark size={40} version={meta?.version ?? '0.1.0'}>` 在「来报」右上角显示小徽标 `v0.1.0`（title=`FSPM v0.1.0`）；**登录页左侧顶部 `.login-brand__top`（原 `<BrandWordmark inverse subtitle="飞书 AI 虚拟项目经理 · FSPM" />` 整块）已在 `573e7eb` 移除**（`BrandWordmark` import 与 `shell.css` 的 `.login-brand__top,` 选择器行一并删除）；登录页左侧只剩价值文案/底部两项，右侧卡片仍保留 `BrandMark` + 「来报 / 飞书 AI 虚拟项目经理 · 管理后台」。**`app-foot` 页脚仅「来报 · 管理后台」**（原“来报 · 飞书 AI 虚拟项目经理”“数据由 EADAF 提供”及分隔点已删）。
- **侧栏工作台/数据引擎文案已删**：原 `来报工作台 · WORKSPACE`、`EADAF 数据引擎`、`eadaf.jiayuanzhizao.com · FSPM v0.1.0` 等不再渲染；`hostOf` 不再用于侧栏。
- 顶栏/面包屑：按路由生成“工作台 / 群组详情”等；移动端汉堡按钮打开 `Drawer` 导航（`mobile-nav-drawer`）；有 `skip-link` 直达 `#main-content`。
- 全屏兜底：`AppErrorBoundary`（渲染错误时显示友好错误与重载）；`AuthSplash`（启动校验登录态时）；`AuthProvider` 监听 `fspm:unauthorized` 事件（任意管理接口 401 → 匿名态 → `RequireAuth` 带 `redirect` 回登录）。

**当前阶段没有独立 `audit` 页面**：审计日志以“最近动态”出现在总览、完整列表出现在自动化页（`getAuditLogs({page:1,pageSize:8})`）；接口 `/api/admin/audit-logs` 支持分页。后续如需独立审计页再加路由。

## 2. 设计语言与组件

### 2.1 视觉方向

“**AI 项目经理控制台**”：深海军蓝侧栏 + 冷调浅色画布 + 靛蓝主色 + 琥珀/珊瑚预警；关键数据大字号 + 清晰层级；状态用“图标/文字 + 颜色”双编码；用留白、卡片与细分隔线，不用重边框堆叠；空态给“下一步做什么”的操作指引，**不伪造业务数据**。

### 2.2 设计 Token（`web/src/theme.ts`，Ant Design `ThemeConfig`）

| 类别 | Token / 值 |
|---|---|
| 主色/信息 | `colorPrimary` / `colorInfo`: `#335CFF`；选中背景 `#EEF2FF`；选中文字 `#2449E6`；hover 边框 `#7D96FF` |
| 成功/警告/错误 | `colorSuccess: #12B76A`；`colorWarning: #F59E0B`；`colorError: #F26B5B` |
| 文字 | 主 `#0E1A32`；次 `#5B6B85`；三级 `#8794A9`；四级 `#A7B2C4` |
| 边框/填充 | `colorBorder: #D8DFEC`；`colorBorderSecondary: #E9EDF5`；`colorFillAlter: #F7F9FC`；`colorFillSecondary: #F1F4F9`；`colorFillTertiary: #F6F8FB` |
| 背景 | 布局 `#F4F6FA`；容器 `#FFFFFF`；浮层 `#FFFFFF` |
| 圆角 | 基础 12；大 18（Modal 22）；小 9；按钮/输入 9–12 |
| 尺寸 | `controlHeight: 40`；`controlHeightLG: 46`；`controlHeightSM: 32` |
| 字体 | `PingFang SC` → `HarmonyOS Sans SC` → `Microsoft YaHei UI` → `Microsoft YaHei` → `Noto Sans SC` → `Segoe UI` → `system-ui`；14px / 行高 1.6；数字建议 `tabular-nums` |
| 阴影 | `0 10px 32px -16px rgba(15,27,51,.22)`；浮层 `0 18px 44px -18px …` |
| 动效 | `motionDurationMid: 0.18s`；页面进入/卡片错峰出现（页面 class `page-enter`、`animationDelay`）；应尊重 `prefers-reduced-motion` |
| 主题 | AntD `cssVar.prefix: 'fspm'`、`locale=zh_CN`、`wireframe: false`；组件级覆盖：Button 加粗/主按钮投影，Input/Select focus 光环，Table 无表头分割/行 hover `#F7F9FF`，Segmented 白色滑块等 |

> 侧栏深色、卡片/空态插画、具体背景渐变等由 `web/src/styles/*.css` 实现；**最终色值/间距以 CSS 为准**。本表是 `theme.ts` 的已落盘 token。

### 2.3 通用组件（`web/src/components/`）

| 组件 | 用途/要点 |
|---|---|
| `AppShell` | 侧栏+顶栏+内容区；健康状态轮询（`fetchHealth`）；待配置徽标（`getConfig`）；移动端 Drawer；退出确认；面包屑；搜索/通知类入口按实际实现 |
| `PageHeader` | 页面 eyebrow/标题/描述/右侧操作/额外 meta（统一样式） |
| `ui.tsx` | `StatCard`、`Badge`、`Notice`、`EmptyState`、`ErrorState`、`PageTabs`、`ConfirmModal`、`CopyButton`、`ProgressBar`、`Sk`（骨架）、`Avatar` 等基础件 |
| `TaskDrawer` | 任务只读详情抽屉：标题/编号/项目/负责人/状态/优先级/进度/起止/截止/完成、描述、来源摘录、标签、完成说明、归档信息（状态/批次/归档时间；**无 localBackup 卡、无文件路径/下载文案**）、多维表格链接等；**hero 右上「复制任务链接」**（onDark CopyButton，`${origin}/tasks?task=<id>`；从 Dashboard 等打开也复制同一链接） |
| `ArchiveDrawer` | 归档详情抽屉（**新口径 `ee71a18`**）：任务摘要、归档批次（`batchKey`、任务数、删除成功/失败、错误、时间、触发方式）、manifest 摘要、时间线（保留期内 → 到期直接删表格 → 归档完成（EADAF 长期保留） / 删除失败待重试）；**已删除本地备份整节、下载按钮、文件/SHA 字段与 LocalBackupInfo 展示** |
| `GroupFormModal` | 新增/编辑群组表单（字段/校验见 §5） |
| `PingModal` | 发送测试消息：可选自定义文案（≤1000 字）、发送结果/失败原因提示 |
| `BriefCard` | 周报记录卡片（周区间、状态、摘要/模型、发送时间等） |
| `BrandMark`/`illustrations.tsx` | 品牌字标/图形；空态插画（不伪造数据） |
| `AppErrorBoundary` | 前端渲染异常兜底 |

### 2.4 全局状态与反馈模式

| 模式 | 行为 |
|---|---|
| 加载 | 页面级骨架（`role="status"` + aria-label，如“正在加载总览数据”）；按钮 `loading`；提交防重复 |
| 空态 | `EmptyState`：说明为什么为空 + 下一步行动（链接/按钮）+ 生命周期/步骤示意；**不展示假数据** |
| 错误 | `ErrorState`（标题+可读原因+重试）；保留上一次成功数据时可显示“刷新失败，当前展示上一次加载的数据”的 Notice（不白屏）；网络错误有统一 `describeError` 文案 |
| 保存/操作结果 | AntD `message` toast（成功/失败）；表单内联错误（字段标红 + 文案）；`aria-live` 区域广播（计数/测试结果等） |
| 危险/状态操作 | `ConfirmModal`（如归档群恢复、登出、放弃未保存配置、重新加载配置）；按钮 loading/禁用 |
| 复制 | `CopyButton`（chat_id、管理员 Open ID、归档批次、Bot Open ID、回调路径等），成功有反馈；写 `aria-label` |
| 外链 | 仅允许 `http(s)`（`safeExternalUrl`），`target="_blank"` + `rel="noopener noreferrer"`；无链接时展示“未绑定多维表格” |
| 未保存改动 | 配置页：顶部保存条（有未保存修改/所有修改已保存/上次保存时间+人）；浏览器刷新/关闭前 `beforeunload` 提示；站内切换路由确认（`ConfirmModal`）；“还原”回上次保存值；`?section=` 定位不丢。“上次保存”时间来自 `Config.updatedAt`，读取层优先 `AppConfig.lastSavedAt`（真实保存写），旧行回退平台 `updated_at`（EADAF PATCH 不刷新 `updated_at`） |
| 时间展示 | 全部按 Asia/Shanghai 格式化（`utils/time.ts`：`formatDateTime`/`formatRelative`/`formatCompactDateTime` 等）；接口返回 ISO；页面提供相对时间/title 完整时间。“最近更新/上次保存”的 `updatedAt`：配置优先 `lastSavedAt`、群组/任务优先 `lastModifiedAt`，旧行回退平台 `updated_at`（任务再回退 `created_at`） |
| 登录过期 | 任意管理接口 401 → `fspm:unauthorized` → 清用户态 → 带 `redirect` 回 `/login`；重新登录后回到原站内路径（`sanitizeRedirect`） |

## 3. 页面逐页设计

### 3.1 登录 `/login`（`LoginPage`，**EADAF 单点登录**）

- **访问地址**：本地 `http://127.0.0.1:6099`；测试机公网 **`https://laibao.jiayuanzhizao.com/`**。`document.title` 为“登录 · 来报”。
- **布局**：左右分栏——左侧**价值展示（无左上品牌字标：`.login-brand__top` / `.brand-wordmark` 已移除）**；右侧 **EADAF 单点登录卡片**（保留 `BrandMark` + 「来报 / 飞书 AI 虚拟项目经理 · 管理后台」）：eyebrow `EADAF SINGLE SIGN-ON`、**`h2` 现为「登录」**（原“使用 EADAF 账号登录”改为按钮文案）；`login-card__intro` 为 **SafetyCertificateOutlined 图标在左 + 说明“来报管理后台已接入 EADAF 单点登录，不再使用独立账号与密码。点击下方按钮将跳转到 EADAF 完成统一身份认证。”在右**；主按钮仍 **「使用 EADAF 账号登录」**；窄屏单列。**原 `login-security` 整块（“登录由 EADAF 统一身份认证完成…首次登录改密…”）已删除**，安全图标移至 heading intro。
- **登录页脚与左侧底部（`b307c78`）**：`login-panel__foot` 仅保留 **`© 2026 来报 · 飞书 AI 虚拟项目经理`**（删除 `Asia/Shanghai`、`来报 · 管理后台` 及分隔点；同步移除移动端隐藏 `span:last-child` 的旧规则，版权不再被藏）；左侧底部改为 **`EADAF 统一身份认证 · 加密存储`**（原“EADAF 数据引擎 · 加密存储”），旁边仍 `来报 · FSPM v0.1.0`；web 源码无「数据引擎」。**`573e7eb` 后公网 Playwright 验证：`.login-brand__top`=0、左侧 `.brand-wordmark`=0、`h2`=登录；1440 截图 `.state/p8-login-1440.png`（未入 docs/assets）**。
- **登录入口**：主按钮/链接 **「使用 EADAF 账号登录」** → 站内 `/auth/login?redirect=<站内路径>` → 302 到 EADAF 授权页（OAuth2 授权码 + PKCE S256、state/nonce）；EADAF 回调 `/auth/callback` 由 BFF 换票并建立 `fspm_session`；**页面无用户名/密码输入框（E2E 断言 `input[type=password]`=0、`#login-username`=0）**。
- **错误/状态**：`?auth_error=` 映射可读文案：`sso_not_configured`（未完成 SSO 配置）、`state_invalid`（请求过期，重新点击登录）、`state_mismatch`（校验失败）、`missing_code`、`access_denied`（已取消授权）、`exchange_failed`、`profile_failed`、`password_change_required`（先到 EADAF 修改初始密码）、`forbidden`（当前 EADAF 账号无来报访问权限）；`?logged_out=1` 显示“你已安全退出。请重新使用 EADAF 账号单点登录进入来报工作台。”。
- **已登录访问 `/login`**：`Navigate` 到 `redirect`（仅站内）；`redirect` 清洗由 `sanitizeRedirect` 负责（拒 `//`、`/login`、`/auth`、协议、换行等）。
- **登出**：`POST /api/auth/logout`（带 CSRF 头）→ 清 BFF 会话 Cookie；非 dev 会话返回 `logoutUrl`，前端 `window.location.assign` 到 EADAF 单点登出（`/auth/logout?app=…&post_logout_redirect_uri=…/login?logged_out=1`）；dev-login 会话直接回 `/login?logged_out=1`。
- **本地开发**：仅回环/非生产公网 + `ALLOW_DEV_LOGIN=1` 时可用 `/auth/dev-login?redirect=/` 或 `POST /api/auth/dev-login`（smoke/qa:group/E2E 第二条）；**生产公网 404**。页面不展示默认密码/演示账号；无注册/找回密码（由 EADAF 负责身份；首次改密在 EADAF）。
- **安全**：不保存/不接触 EADAF 用户密码；登录页不展示提示词/密钥；`auth_error` 仅展示固定映射文案，不回显任意 query 文本。

### 3.2 总览 `/`（`DashboardPage`，36 KB）

- **页头**：eyebrow `OVERVIEW · 项目作战室`；动态问候/摘要（`{greeting}，{userDisplayName(user)}`——与侧栏同一 helper；**直接显示 EADAF 姓名**：admin 姓名即 admin → 「admin」、fang/name=方 → 「方」、dev-login → 「平台管理员」；仅姓名为空才回退「管理员」；**不做角色回退/不显示“超级管理员”**）；右侧刷新。
- **配置就绪区**：
  - 未就绪：`SetupGuide`——完成度环（`配置完成度 x/4`）+ 4 个步骤（DeepSeek 模型 / 飞书应用凭据 / 事件接入 / 接入项目群）的 `done`、说明、`actionLabel` 链接到 `/config?section=model|feishu` 或 `/groups`；引导“下一步”。
  - 已就绪：`SetupReadyStrip`——四个就绪 chip（含 `detail` tooltip）与跳转链接。
- **KPI（`StatCard`）**：已接入群组（运行中/其他）、进行中任务、待关注（到期/逾期）、已归档任务、本周完成（口径见 03/05）。可点击跳转筛选。
- **项目脉搏**：任务状态分布环形图（`role="img"` + aria-label“任务状态分布：共 N 个任务”）+ 图例（待开始/进行中/已阻塞/已完成/已取消，点击查看对应任务；全部任务链接）。
- **即将到期**：按截止时间排序的进行中任务（逾期/即将到期高亮）；查看全部；空态。
- **最近归档**：最近完成进入保留/归档的任务（点击打开归档抽屉）；空态。
- **最近动态**：自动化运行记录（`JobRun`）与管理操作审计（`AuditLog`）合并时间线（最多 6 条审计 + 5 条运行）；空态。
- **项目群速览**：最多 6 个群卡片（状态、任务统计、管理员等）→ 群组详情；空态“还没有接入项目群”。
- **自动化策略**：4 项策略摘要；每周简报/到期提醒/30 天归档已 `active`（调度器已启用），bitable_sync 仍 `planned`（单向写入）。
- **状态**：骨架；`总览数据加载失败` + 重试；刷新失败保留旧数据提示；部分区块空态；不伪造统计。
- **数据源**：`GET /api/admin/dashboard`（`DashboardData`：`config/stats/distribution/upcoming/recentArchives/groups/recentRuns/recentAudit/automation`）。

### 3.3 项目群组 `/groups`（`GroupsPage`，23 KB）

- **页头**：标题“项目群组”；说明“用飞书会话 ID（oc_…）唯一识别项目群。接入后可维护项目资料、管理员与多维表格链接，并发送测试消息验证连通性”；meta“已归档 N 个”；主按钮“接入群组”（打开 `GroupFormModal`）。`?new=1` 自动打开并清理 query。
- **筛选**：`PageTabs` 按状态：全部 / 运行中 / 已暂停 / 已归档（带计数）；搜索框（项目名、群名、chatId）；空/无匹配区分（搜索无结果给出清除提示）。
- **群卡片**（`article.group-card`）：项目名/群名、状态 Badge、告警（如到期/逾期）、说明、chatId + 复制、管理员 Open ID 列表 + 复制、接入时间、任务/到期/归档等指标、多维表格外链或“未绑定多维表格”、操作：查看详情、编辑、状态切换、发送测试消息（按实现入口）。
- **交互**：新增/编辑用 `GroupFormModal`：`chatId`（必填，`oc_` 格式；编辑时不改 chatId）、项目名/群名、说明、`adminOpenIds`（多值，`ou_` 校验，最多 30）、群主 Open ID/姓名、多维表格 URL/App Token/任务表/周报表 ID、状态（active/paused/archived）；前端校验 + 服务端 `VALIDATION_ERROR` 映射；重复 `chatId` 显示 `CHAT_ID_EXISTS` 文案；成功后刷新列表/toast。
- **状态切换**：`ConfirmModal` 确认（如已归档群恢复为运行中；暂停/归档会停止提醒与周报但保留数据）；调用 `PATCH`；失败保留原状态并提示。
- **空态**：无群时 `EmptyState`“还没有接入项目群”+ 三步引导（填写资料/发送测试消息/阶段二 @机器人）；搜索/筛选无结果文案区分。
- **错误/加载**：列表加载骨架；`项目群组加载失败` + 重试；刷新失败保留旧列表提示。
- **数据源**：`GET /api/admin/groups`（`items` + `summary`）；`POST /api/admin/groups`（201）；`PATCH /api/admin/groups/:id`；`POST .../ping`。

### 3.4 群组详情 `/groups/:id`（`GroupDetailPage`，31 KB）

- **项目头图（深色 hero）**：返回群组列表、项目名（`h1`）、状态 Badge、项目说明/默认占位“还没有项目说明…”、chatId + 复制、群主（ownerOpenId/姓名）、管理员 Open ID chips + “复制全部管理员 Open ID”、接入时间、编辑、发送测试消息、状态切换、多维表格外链（`打开多维表格`）。
- **统计（`StatCard`）**：全部任务、进行中、即将到期、已逾期、保留期中、已归档（与 `GroupStats` 一致）。
- **使用提示**：`usage-tip`“在飞书群里 @机器人，让项目自己运转起来”（阶段二说明/示例）。
- **内容区**：近期任务（按最近更新排序，展示前 N 个；点击打开 `TaskDrawer`；空态“这个项目还没有任务”+ 阶段二说明）、最近归档（点击 `ArchiveDrawer`；空态）、最近运行记录、最近周报（`BriefCard`；空态）；可跳转“查看全部任务/历史存档/自动化”。
- **错误/加载**：加载骨架；不存在 → “没有找到这个项目群”（返回列表）；`群组详情加载失败` + 重试；刷新失败保留旧数据提示；状态切换/测试消息失败内联提示。
- **数据源**：`GET /api/admin/groups/:id` → `{group, tasks, recentArchives, recentRuns, recentBriefs}`；失败/非法 UUID → 404 `GROUP_NOT_FOUND`。

### 3.5 项目任务 `/tasks`（`TasksPage`，约 20 KB；**任务可分享 URL + 打开多维表格**）

- **页头**：标题“项目任务”；说明“跨项目群查看任务状态、负责人、进度与到期风险。任务由机器人、AI 与多维表格同步写入，管理后台只读查看”；actions：**「打开多维表格」在「刷新」前**——`TableOutlined`、`href=bitableUrl`、`target=_blank`、`rel=noopener noreferrer`；href 取当前 groupId 筛选群或首个有 `bitableUrl` 的群（当前=`https://icnokjhvovww.feishu.cn/base/SX7Ub7bxXaoYOtsgvfLcz5ZfnFw`）；实测 DOM 顺序：打开多维表格 → 刷新。
- **筛选栏**：状态 `PageTabs`（全部/待开始/进行中/已阻塞/已完成/已取消）；搜索；项目群下拉；排序（`updated_desc`/`created_desc`/`due_asc`/`priority_desc`）；结果计数（`aria-live`）。
- **任务可分享 URL（`ee71a18`）**：点击任务标题或行 → `updateParams({task: task.id})`，URL 变为 **`/tasks?task=<taskId>`**（**保留现有 status/group/search/sort/page 参数**）；刷新/直接打开该 URL 自动打开右侧 `TaskDrawer`（列表里找不到时由 `getTaskDetail(taskId)` 拉取）；关闭抽屉用 **replace** 移除 `task` 回到 `/tasks`（`closeTask = updateParams({task:null},{replace:true})`）；实测点击后 URL、reload 后 drawer 正常、关闭回 `/tasks`。
- **表格**：任务（标题/taskNo/项目/标签）、负责人（头像+姓名）、状态、优先级、进度条、截止/到期状态、最近更新等；行/标题可点击（键盘可达）打开 `TaskDrawer`（只读）。
- **`TaskDrawer`**：任务编号/标题/状态/优先级/负责人/项目/进度/起止/完成/保留到期/归档状态/归档批次/来源/标签/描述/来源摘录/完成说明/创建者/时间等；**hero 右上「复制任务链接」**（`CopyButton` onDark；绝对地址 `${origin}/tasks?task=<encodeURIComponent(id)>`；从 Dashboard 等入口打开也复制同一链接）；**不再有 localBackup 卡与归档文件路径/下载文案**；无编辑/删除按钮。
- **状态/数据源**：加载骨架；`任务列表加载失败`+重试；刷新失败保留旧数据；两种空态；`GET /api/admin/tasks?...`、`GET /api/admin/tasks/:id`；非法 UUID → 404；`pageSize` 1–100（默认 10）。

### 3.6 历史任务存档 `/archives`（`ArchivesPage`，约 36 KB；**新语义：EADAF 长期保留，到期直接删 Bitable**）

- **页头**：标题“历史任务存档”；说明“来报（EADAF）长期保存全部任务；已完成任务只在多维表格中保留 30 天，到期后由调度器直接删除多维表格里的任务记录。这里可按状态、项目群、完成日期检索并导出 CSV。”
- **策略条（`archive-policy`）**：`ARCHIVE PLAYBOOK · 30 天归档策略`；**完成 → 多维表格保留 N 天 → 到期直接删除**；说明“来报（EADAF）长期保存所有任务；已完成任务只会在多维表格中保留 N 天（默认 30，可配置）；到期后调度器直接从多维表格删除该任务记录，**不做本地备份文件、不做 SHA-256 校验**；EADAF 中的任务记录不受影响，可长期检索。”
- **生命周期示意/空态**：任务完成·EADAF 长期保留 → 多维表格保留 N 天 → 到期直接删表格记录·EADAF 长期保留；空态“还没有完成的任务存档”/无完成记录；**不再有本地备份/下载步骤**。
- **统计**：全部完成 / 保留期中 / 已归档 / 归档失败 / 到期未归档（`dueForArchive`）；tab=`保留期中/已归档/归档失败`；「已归档」提示“已从多维表格删除记录 · EADAF 任务保留”；归档失败提示“多维表格记录删除失败 · 下次扫描重试”；Notice 说明失败记录下次自动重试、EADAF 任务完整保留。
- **筛选/表格/分页**：`status=all|retained|archived|failed`；搜索、项目群、完成日期、排序；导出 CSV（当前筛选、忽略分页、最多 5000 条、BOM，写审计；18 列，**无本地备份文件/归档 SHA256 列**）；表格列有任务（编号/标题/项目/负责人/来源）、完成时间、保留期进度、归档状态、归档批次（可复制）、操作（查看详情；**无下载按钮**）；分页脚注“EADAF 长期保留全部任务，归档只删除多维表格中的已完成记录”。
- **`ArchiveDrawer`**：任务摘要；归档批次（`batchKey`、status、scope、taskCount、deletedBitableCount、deleteFailedCount、错误、时间、触发方式、manifestJson 摘要）；时间线/提示：“保留期内→到期直接删表格→归档完成（EADAF 长期保留）”“删除失败待重试”；**已删除本地备份整节、文件/SHA 字段、LocalBackupInfo、下载按钮**。
- **数据源**：`GET /api/admin/archives?...` → `{items, pagination, summary}`；`GET /api/admin/archives/:id` → `{task, group, localBackup, archiveBatch}`（`localBackup` 仅为向后兼容保留，新流程恒为 null/无文件）；`GET /api/admin/archives/export`（CSV）；**`GET /api/admin/archives/:id/download` 已废弃/不再产生文件**（保留兼容，未归档或无文件返回既有错误）。
- **错误/加载**：骨架；`历史存档加载失败`+重试；刷新失败保留旧数据；导出失败可读提示；筛选无结果/无失败记录区分。
- **验证**：本地 Playwright（归档页新 copy、ArchiveDrawer 无本地备份/SHA/下载）；公网 bundle 校验含「到期直接删除」等新文案、无“先备份本地并校验/本地已归档”；截图 `.state/p9-archives-1440.png`、`.state/p9-archive-drawer-1440.png`。

### 3.6A 会议纪要与缺时间确认（2026-12-23，`d60ee74`；**无新增 Web 页面**；**17:00 线上部分验证**）

> **实测（16:30–16:40）**：真实 docx 读取成功（1988 字）→ AI 1265 字纪要+7 任务 → 真实创建并共享文档 `https://icnokjhvovww.feishu.cn/docx/UVg7d5mI5oDUAixaPYwc3HU7nNe` → 群内已发文档链接+待确认列表；私信方言 3 条、陆世平 3 条成功，薛昭 1 条失败 230013（应用可用范围）；remote pending 7 条（6 已发+1 薛昭）；**尚无任务创建（等负责人回复）**；真实 P2P 回复→建任务闭环尚未发生。**配置中心**：运行规则区新增「人格设定 · botPersona」文本域（1000 字，位于补充指令上方；`#cfg-bot-persona` / `#cfg-prompt-guidance`）；仅影响 AI 群回复与周报语气，不改事实/流程/权限/安全；留空=默认专业项目经理；promptGuidance 改为管理风格/汇报偏好/边界（≤1200），不再承载性格；原生产 promptGuidance 性格值已迁移 botPersona 并清空。


- **会议纪要→文档+任务**：群内 @小董 发飞书会议/云文档链接（`/minutes/`、`/docx/`、`/wiki/`）或说“把会议纪要整理成文档和任务” → `intent=meeting` → 机器人读取并 AI 整理 → 创建飞书 docx + 文档链接 + 任务；**Web 无会议页面**；任务出现在任务列表；文档链接在群回复与历史对话（`.conv-bubble__link` 自动可点）。权限失败返回权限指引（需在 04 §4.2B 开通 scope、配置妙记数据范围、给文档加「小董」并发布版本）。**真实读取/建文档/共享未验证**。
- **缺时间先私信负责人确认**（2026-12-24 08:40 修订）：群 @ 建任务/会议抽取若已给 `startAt` 或 `dueAt` 任一明确时间 → 直接创建（另一项可为空）；仅开始、截止都缺 → 不立即建任务；机器人 P2P 私信负责人（同人合并一条）；负责人私聊回复后 → 全部就绪创建 EADAF Task（`sourceType=meeting/chat`）+ Bitable → 私信确认 + 群 @提问人/@负责人 通知（写历史/审计）；未就绪私信追问；“不设开始/截止”→ skip 后可创建；缺时间且负责人非群成员→群内报错不创建。待确认存 `data/pending-task-requests.json`（**本地文件、非 EADAF、TTL 7 天**；Web 无待确认列表/页面，可在“自动化→审计/历史对话”看到确认后通知）；**真实私信/P2P 回复未实测**。
- **验证**：typecheck 0、单测 46/46（10 文件）；`planIntent`/合成 p2p/真 DeepSeek 时间解析已测；**真实妙记/docx 读取、docx 创建/共享、真实私信/P2P 回复未验证**；docs/10 未改。

### 3.7 自动化 `/automation`（`AutomationPage`，约 28 KB；**调度器已启用 + 手动运行**）

- **页头**：eyebrow `AUTOMATION · 运行策略与记录`；标题“自动化与运行记录”；说明“每周简报、到期提醒、30 天归档由调度器按计划自动执行；运行结果、归档批次与周报记录实时回看。多维表格同步当前为来报 → 表格单向写入（回写同步为后续能力）。”；meta：`{N} 项运行策略`、已发送周报 N、已归档任务 N、运行记录 N 条；右上按钮：**「手动运行」下拉** + 刷新 + 调整运行规则。
- **手动运行（2026-12-21 21:20 新增）**：`Dropdown` 3 项——「立即执行到期提醒扫描」「立即生成并发送本周周报」「立即执行 30 天归档扫描」；执行中按钮 loading/禁用；完成 toast：`到期提醒扫描完成：发送 N 条提醒` / `每周简报执行完成：发送 N 份周报` / `归档扫描完成：归档 N 条任务`；随后 `reload()` 刷新策略/记录/批次/周报/统计；失败 `message.error(describeError)`。调用 `POST /api/admin/automation/run`（`{jobType}`；服务端 force=true、共用幂等键；重复点击提醒可返回“发送 0 条提醒”）。
- **启用 Notice**：`schedules` 中任一 `stage=active` → 绿色 Notice「**调度器已启用**」+“到期提醒、每周简报与 30 天归档已进入运行阶段；运行结果、归档批次与周报记录会持续更新在下方列表。需要立即验证时可用右上角「手动运行」。”；无 active 时才显示旧 `stage-banner`“定时调度尚未启用…”（当前三项 active，故旧文案不出现）。
- **运行策略卡片（4 个，`schedule-card`）**：每周简报（`每周六 11:00`；**active**）、到期提醒（`每 30 分钟扫描`；**active**）、30 天归档（`每日 03:00 扫描`；**active**；描述“已完成任务在多维表格保留 30 天；到期后直接从多维表格删除记录（EADAF 长期保留任务，不写本地备份、不做 SHA-256 校验）”；删除文件/SHA 列）、多维表格同步（`每 5 分钟`；**planned**，描述“来报 → 多维表格单向写入；回写同步为后续”）。每卡：序号、图标、标题、cadence、描述、启用 Badge、下次计划运行、`StageBadge`；active 显示运行中提示；未启用显示“已停用，不安排下次运行”。（**UI cadence/nextRunAt 仍为半点展示，实际 tick 60s，以 05 §2.3 为准**。）
- **运行记录**：`JobRun` 类型（`weekly_brief`/`expiry_reminder`/`archive_completed`/`bitable_sync` 等）中文标签、状态 Badge、群组、耗时、摘要、时间、错误/明细展开；空态“暂无运行记录”（当前已有提醒/周报/归档真实记录）。
- **归档批次**：`batchKey`、群组、文件、任务数/删除计数、时间、错误；`fileExists`；空态“尚无归档批次”（归档临时测试批次已清理，当前无归档批次）。
- **周报记录**：`BriefCard`（周区间、标题、状态、模型、发送时间/消息 ID、错误）；当前 1 份 `sent`（2026-12-21~2026-12-27，含 T-0001）。
- **审计日志**：最近 8 条；动作中文标签映射（`auth.login`/`auth.logout`、`config.*`、`group.*`、`archive.download/export`、`task.create`、`task.complete`、**`automation.run`**、`bot.reply`/`bot.reply_failed` 等）；不展示密钥。
- **状态/数据源**：加载骨架；`自动化数据加载失败`+重试；刷新失败保留旧数据；`GET /api/admin/automation` → `{schedules,runs(20),runsTotal,batches(10),briefs(10),stats}`；`GET /api/admin/audit-logs?page=1&pageSize=8`；`POST /api/admin/automation/run`。
- **验证**：本地 Playwright：active Notice 显示、旧“定时调度尚未启用”不再出现、手动菜单 3 项、点击到期提醒返回「发送 0 条提醒」（幂等）；截图 `.state/p4-automation-1440.png`（未入 docs/assets）；**完整 E2E 本轮未重跑**；真实定时触发（周六 11:00/03:00/逾期跨越）未验证；无到期任务手动归档 0 未专项记录。

### 3.8 配置中心 `/config`（`ConfigPage`，92 KB）

**布局**：页头（标题“配置中心”、说明“在这里管理 DeepSeek 模型、飞书应用与事件接入、虚拟项目经理的运行规则。密钥只写不读，服务端加密存储，界面仅展示掩码”、就绪度 `{doneCount}/{totalSteps}`、全部就绪提示）；左侧锚点导航（`01 模型服务` / `02 飞书应用与事件接入` / `03 运行规则`，带就绪/待配置状态点；移动端折叠/横向）；右侧三段表单；顶部（滚动时 sticky）保存条：未保存/已保存状态、上次保存时间与修改人、“重新加载”“还原”“保存配置”；支持 `?section=model|feishu|rules` 打开并滚动定位；未保存离开/刷新确认。

#### 01 模型服务（`#section-model`）

| 字段/模块 | 控件 | 说明（界面实际文案/校验） |
|---|---|---|
| 模型提供方 `modelProvider` | 只读卡片 | 固定显示 DeepSeek（只读）；写入仍保留 `modelProvider` 默认 `deepseek` |
| 模型名称 `modelName` | `AutoComplete` | 建议项来自 `MODEL_SUGGESTIONS`，**仅两款且顺序**：`deepseek-flash`（快速 · 低延迟，**推荐/默认**）、`deepseek-v4-pro`（更强推理 · 成本更高）；可自由输入兼容 OpenAI 协议的自定义模型 ID；1–80 字符；**不列旧 `deepseek-chat`/`deepseek-reasoner`**；aside/hint 已同步 |
| API Base URL `modelBaseUrl` | 输入框 | 默认 `https://api.deepseek.com`；须 `http(s)://`；空串被拒 |
| 模型 API Key `modelApiKey` | 密码输入 + 显示/隐藏 | 已配置：`{mask}（留空保持不变）`；未配置：提示填写；**留空不提交**（`updateConfig` 只带本次新输入的非空值）；≤512；服务端加密；只写不读 |
| Temperature `modelTemperature` | Slider + InputNumber | 0–2，默认 0.2；数值 aria-label |
| 最大输出 Token `modelMaxTokens` | InputNumber + 常用预设 chips | 128–32768 整数，默认 2048；预设一键设置 |
| 模型连接测试 | 测试按钮 + 结果卡 | 用**当前输入**直接 `POST /api/admin/config/test-model`（**不保存**）；结果展示 `message`、延迟、模型、测试时间、`ok` 徽标；表单在测试后又改 → 提示“测试后表单又有改动，结果可能不对应当前输入，建议重新测试”；错误请求有可读提示；展示“最近一次模型测试记录”快照（来自已保存配置，修改相关字段后可能失效）；**不显示 Key** |

#### 02 飞书应用与事件接入（`#section-feishu`）

| 字段/模块 | 控件 | 说明 |
|---|---|---|
| App ID `feishuAppId` | 输入框 | `placeholder="cli_xxxxxxxxxxxxxxxx"`；非密钥可回显；≤100 |
| App Secret `feishuAppSecret` | 密码输入 + 显示/隐藏 | 已配置显示掩码“（留空保持不变）”；必填（首次/未配置时校验）；≤512；只写不读 |
| 事件接入 · 长连接模式（默认） | 信息卡 | 文案要点：“默认通过飞书官方 SDK **长连接**接收群消息与 @ 事件，无需公网域名、无需回调地址；只要 App ID 与 App Secret 配置完成，事件接入即视为就绪”；状态 `事件接入已就绪` / `填写 App ID 与 App Secret 后…`；`Webhook 兼容参数已填写（可选）` / `未填写（可选，不影响就绪）` |
| Verification Token `feishuVerificationToken` | 密码输入 + 显示/隐藏 | 可选 · Webhook 兼容（`aside` 标签）；未配置时提示“未填写（使用默认长连接时无需）”；留空不覆盖；≤512 |
| Encrypt Key `feishuEncryptKey` | 密码输入 + 显示/隐藏 | 同上；可选 · Webhook 兼容；留空不覆盖 |
| Webhook 兼容参数说明 | 说明块 | “使用默认长连接时无需填写；仅当后续改用 Webhook 事件回调时，才需要补齐 Verification Token 与 Encrypt Key。留空不会影响配置就绪，也不会覆盖已保存的值” |
| Webhook 备用地址（可选；长连接模式无需） | 只读 + 复制 | 显示“仅 Webhook 模式使用”；有 `eventCallbackUrl` 时显示；可复制 `eventCallbackPath`（`/api/feishu/events`） |
| 机器人 Open ID `feishuBotOpenId` | 只读 + 复制 | 测试成功后回填；未配置提示；用于判断 @ 自己 |
| 飞书开放平台地址 `feishuDomain` | 输入框 | 默认 `https://open.feishu.cn`；`http(s)`；≤255 |
| 飞书凭据测试 | 测试按钮 + 结果卡 | 用当前输入 `POST /api/admin/config/test-feishu`（不保存）；展示 ok/失败消息、延迟、`botName`/`botOpenId`（可复制）、测试时间；表单变更后提示重测；错误请求提示；展示最近一次飞书测试快照；不显示 Secret |

#### 03 运行规则（`#section-rules`）

| 字段/模块 | 控件 | 说明 |
|---|---|---|
| 虚拟项目经理名称 `botName` | 输入框 | 1–60 字符；默认 `DEFAULT_BOT_NAME`；placeholder 示例“AI 项目经理” |
| 时区 `timezone` | Select | 选项含 Asia/Shanghai（默认，UTC+8）、Asia/Hong_Kong、Asia/Singapore、Asia/Tokyo 等（合法 IANA）；说明：周报/提醒/归档业务口径默认 Asia/Shanghai，改动需评估 |
| 补充指令 `promptGuidance` | 多行文本 | 0–4000 字符；placeholder 示例“汇报先给结论，再列风险与待决事项；…不虚构进展”；阶段二生效；不得覆盖安全规则 |
| 每周简报 | 固定节奏 Badge + Switch | “固定节奏：每周六 11:00 · {timezone}（不可修改）”；开关 `weeklyBriefEnabled`；已启用“每周六定时生成并发送周报” / 停用说明 |
| 到期提醒 | Switch + 小时数 InputNumber + 预设 chips | `reminderEnabled`；`reminderLeadHours` 1–168，默认 24；文案“对即将到期及已逾期且未完成的任务，在群内 @ 责任人催办；同一提醒阶段只提醒一次，避免重复打扰”；“到达截止前 N 小时开始提醒（1–168）；已逾期任务也会被提醒”；停用时说明提前小时数暂不生效 |
| 30 天归档 | Switch + 天数 InputNumber + 预设 chips + “恢复 30 天” | `archiveEnabled`；`archiveRetentionDays` 1–365（`MAX_ARCHIVE_RETENTION_DAYS`），默认 30（需求基线 Badge）；说明“已完成任务在多维表格中保留 N 天（保留期从完成时间起算）；到期后调度器直接从多维表格删除该任务记录。EADAF 长期保留全部任务，不写本地备份、不做 SHA-256 校验”；到期后先备份到本地并校验 SHA-256，确认无误再删除多维表格记录”；调整仅影响之后新完成的任务；停用时说明不自动备份与删除 |

**配置页通用行为**：
- 表单初值来自 `GET /api/admin/config`；保存 `PUT /api/admin/config` 只提交非密钥字段与**本次新输入的非空密钥**（留空不发送，避免覆盖）；成功 toast“配置已保存并生效”，用响应更新表单与就绪度/快照；失败显示顶部错误条/字段错误（`parseFieldErrors` 映射 zod `details`）。
- 客户端校验与服务端 `configUpdateSchema` 一致（见 §6）；提交前拦截并聚焦首个错误字段；服务端 `VALIDATION_ERROR` 仍会回显字段级信息。
- “还原”回上次保存值；“重新加载”需确认（丢弃未保存修改）；刷新/关闭前 `beforeunload`；站内离开有确认。
- 测试按钮使用当前输入，不保存；保存后测试快照才更新；`save` 后模型/飞书相关字段一变更，上次快照会被服务端标记为 `ok=false`（“配置已变更，请重新测试连接”），页面同时提示重测。
- 就绪度：`01 模型服务` = `modelReady`；`02 飞书与事件` = `feishuReady && webhookReady`（`webhookReady` 语义=事件接入就绪=`feishuReady`）；`03 运行规则` 不影响就绪；顶部 `{doneCount}/{totalSteps}` 来自 `status.steps`（4 步：模型、飞书应用凭据、事件接入、接入项目群；群组步骤跳 `/groups`）。**Webhook 参数（Verification Token/Encrypt Key）未填不影响就绪**。
- 加载骨架；`配置加载失败` + 重试；刷新失败保留上次数据；“配置保存失败”顶部提示；`?section=` 无效时默认模型段。
- 阶段二相关内容（补充指令生效、规则驱动调度）以 05 为准；当前规则仅保存，调度器未实现。

### 3.9 404 / 未找到（`NotFoundPage`）

- 登录态壳内（`AppShell` + `*` 路由）：标题“这个页面走丢了”，说明与“返回总览”按钮；保留侧栏导航。
- 未登录访问未知路径：`RequireAuth` 先带 `redirect` 回 `/login`（登录后回原路径；若为非法/站外路径则回 `/`）。
- 页面组件单独的错误态（如群组/任务/存档不存在、非法 UUID 404）在各自页面内展示，不跳 404 页。

### 3.10 历史对话记录 `/conversations`（`ConversationsPage`，**阶段二首版**）

> 入口：侧栏「工作台 → 历史对话」；页面标题 **历史对话记录**；说明“群成员 @来报 的提问与来报的回复都会记录在这里。可按会话、项目群、方向与关键词回看，并实时查看飞书长连接状态。”；`document.title`/面包屑 `工作台 / 历史对话记录`。页面只读——**没有新建/编辑/删除对话的入口或写 API**。

**页面结构（2026-12-21 合成数据公网实测，1440 与 390 截图 48/49）**

1. **页头**：`PageHeader`（title、description、刷新状态按钮；显示“共 N 个会话 · M 条消息”）。下方**长连接状态条**（`role="status"`）：读取 conversations 接口的 `connection`（`BotConnectionInfo`）：
   - `connected` 且 `ok=true`（无缺失必需 scope）→ 绿色“飞书长连接已连接”；可显示“最近事件 {相对时间}”或“等待首条群事件”、lastErrorAt 等；`botName`/`botOpenId` 摘要。
   - `connected` 但 `ok=false` → 琥珀色“**已连接 · 待补权限**”，提示补权限/事件/发版（“长连接已建立，但尚未完成权限或事件订阅配置，当前可能无法接收或回复群内消息”），并引导去「配置中心 → 飞书应用与事件」。
   - `connecting`（“正在连接飞书长连接”）、`reconnecting`（“重连中”）、`failed`（“连接失败”）、`idle`（“尚未启动”）、`disabled`（“未启用”，`FEISHU_WS_ENABLED=false` 时）各有对应文案/颜色与“刷新状态”按钮；`connection.message` 会原样列出缺失 scope/错误摘要（不泄露密钥）。
   - 当前真实环境（20:00–20:15）：connected 但缺 `im:message.group_at_msg:readonly` → 应显示琥珀“已连接·待补权限”；补权限+配置事件+发版后对账（约 60s）或刷新状态会转为绿色。
2. **统计卡（4）**：会话数（`summary.conversations`）、消息数（`summary.messages`）、@来报（`summary.incoming`）、来报回复（`summary.outgoing`）；随会话筛选（群/搜索）按接口 `summary` 重算（会话数/消息数/@/回复对应筛选后的会话集合）。
3. **左侧「会话列表」**（卡片）：标题+数量（“共 N 个”或“筛选到 X / 全部 Y 个”）；搜索（placeholder “搜索会话标题、群名或消息内容…”；`q`，≤120 字）；项目群下拉（“全部项目群”+ groups，`groupId`）；清除搜索与群组筛选；列表项（`aria-label="查看会话：…，N 条消息"`）：会话标题（`{项目名} · 群内对话`）、项目群/最近消息摘要、最近时间（相对/日期）、消息数、参与者头像/姓名（最多 2 人+“等 N 人”）；分页（`aria-label="会话列表分页"`，上一页/下一页；服务端 `page/pageSize=50`）。默认按 `lastMessageAt` 倒序（无则按标题）；进入页面/筛选变化自动选中第一条，选中项不在列表时回退第一条。
4. **右侧「会话时间线」**：
   - 会话头部：标题、`{N} 条消息`、最近时间、参与者（`participants`：群成员 user + 来报 bot）、“查看项目群”（有 `groupId` 时跳 `/groups/:id`）、移动端“返回会话列表”。
   - 工具条：`PageTabs` 方向筛选（**全部 / @来报 / 来报回复** → `direction=all|incoming|outgoing`）；搜索消息（“搜索消息内容…”；`q`）；清除筛选；`aria-live` 计数（“共 N 条 / 已筛选”）；刷新。
   - 气泡时间线：按 `sentAt` **升序**（接口默认）分页（页面 `pageSize=100`）；日期分隔（今天/昨天/`M月D日 · 周X`）；入站 **@来报** 靠左（头像/发送者名/时间 + 气泡，`@来报` 标签；`direction=incoming`、`isAtBot=true`），出站 **来报回复** 靠右（“来报回复”标签；`direction=outgoing`、`senderType=bot`）；内容按文本渲染（不解析 Markdown/HTML，防 XSS）；空消息显示“（空消息）”。消息含 `messageKey`、`conversationKey`、`chatId`、`senderOpenId/senderName/senderType`、`content`、`messageType`、`isAtBot`、`sentAt`、`direction`（派生：`senderType==='bot' → outgoing`，否则 `incoming`）。
   - 分页：“第 x / y 页 · 共 N 条消息 · 每页 100 条”；多于 1 页提示“翻页从最早一条开始阅读”；上一页/下一页（`aria-label="上一页消息"/"下一页消息"`）。
5. **空态与引导**：
   - 全局无会话且无筛选：空态卡（`connected` 时标题“还没有历史对话”，否则“群里 @来报 提问后，对话会出现在这里”）+ **3 步引导**：① 配置中心填写飞书凭据（App ID/Secret）、保存并测试；② 飞书开放平台申请必需权限 `im:message:send_as_bot`/`im:message.group_at_msg:readonly`、事件与回调选择「使用长连接接收事件」并添加 `im.message.receive_v1`、创建并发布版本；③ 把机器人拉进已接入且 `active` 的群，在群里 `@来报` 提问；附“刷新状态”/“去配置中心”按钮；当前真实 @ 已由用户实测通过（2026-12-21），页面只做引导不伪造数据。
   - 筛选无匹配：“没有找到匹配的会话”+ 清除搜索与群组筛选/刷新；当前项目群无会话的说明。
   - 会话无消息/筛选无消息：“这个会话还没有消息 / 没有符合条件的消息”；右侧未选会话提示“选择会话后即可查看群内 @来报 的提问、来报的回复与完整时间线”。
   - 错误态：首屏“历史对话加载失败”+重试；消息“消息加载失败”/`CONVERSATION_NOT_FOUND` →“会话不存在或已被删除”+刷新会话列表；列表刷新失败显示 Notice“会话列表刷新失败，当前展示上一次加载的数据”；骨架（`正在加载历史对话/消息`，`role=status`）；空态引导不遮挡已加载的旧数据。
6. **历史消息链接自动识别（`679fdce`）**：`.conv-bubble` 内 `http(s)` URL 自动渲染为 `<a target=_blank class="conv-bubble__link">`（出站蓝底用浅色链接）；本地 Playwright 验证旧「纠错消息」里的 Base 链接可点击（2 个链接）。**群内回复带任务表直链**：建任务成功「已同步到多维表格任务表：\n<直链>」、完成同步成功「…任务表直达：<直链>」、初始化/优化在 Base 链接后加「任务表直达：<直链>」（`buildBitableTaskTableUrl`，当前 `?table=tblkyvF19tkO2lVv`）；真实群 @ 新格式消息/飞书客户端点击待验证。
7. **数据来源与语义**：左列表 = `GET /api/admin/conversations`；右消息 = `GET /api/admin/conversations/:id/messages`；**每群一条 Conversation**（`threadKey=chat:{chatId}`、`type=group_chat`、`title={项目名} · 群内对话`、`status=active`）；`Message` 入站/出站见 03/05。**当前已含真实 @ 对话/提醒/周报/补发确认消息**；**历史保留“优化多维表格”误判消息 + 群内纠错说明**（`om_x100b7da68b765ca0dda093e9c48c786`）；当前任务仅 T-0001（已由用户完成 done/retained）；截图 48/49 为清理前合成数据；真实数据下未重测 390 响应式。
7. **响应式/可访问性**：1440 两栏（列表 + 时间线）；1280 保持可读；390 移动端单栏——会话列表与时间线互斥切换（可选会话后进入时间线、顶部“返回会话列表”）；无页面级横向溢出；`aria-label`（搜索会话/消息、按项目群筛选、分页、会话列表、dialog 等）、`role=status`/`aria-live`；时间线/按钮键盘可达；气泡与状态不只靠颜色（文字+图标）。**合成数据实测：1440 与 390 无横向溢出、0 console error；未做真实 @ 数据验收。**

**API 契约（新增，2026-12-21；只读）**

| 方法与路径 | 鉴权 | 请求 | 成功响应（`data`） | 主要错误 |
|---|---|---|---|---|
| `GET /api/admin/conversations` | 需登录 | `page`（默认 1，1–100000）、`pageSize`（默认 30，1–100；页面用 50）、`groupId`（可选，≤64）、`q`（≤120；匹配会话标题/群名/摘要/最近消息/参与者名） | `{items: ConversationItem[], pagination, summary:{conversations,messages,incoming,outgoing}, connection: BotConnectionInfo, groups:[{id,projectName}], now}` | 401；`VALIDATION_ERROR`（超限等）；502/503 |
| `GET /api/admin/conversations/:id/messages` | 需登录 | `page`（默认 1）、`pageSize`（默认 100，1–200）、`direction`（`all / incoming / outgoing / at`，默认 all；非法回退 all）、`q`（≤120；匹配 content/senderName）；`sentAt` 升序 | `{conversation: ConversationItem, items: ConversationMessageItem[], pagination}` | 401；404 `CONVERSATION_NOT_FOUND`（不存在/非法 UUID）；`VALIDATION_ERROR` |

- `ConversationItem`：`id`、`threadKey`、`chatId`、`groupId`、`groupName`、`title`、`type`、`status`、`summary`、`messageCount`、`participants[]`（`{openId,name,role:'user'|'bot'}`）、`lastMessageAt`、`createdAt`、`lastMessage`（`{content,senderName,senderType,isAtBot,sentAt}`）。
- `ConversationMessageItem`：`id`、`messageKey`、`conversationKey`、`chatId`、`senderOpenId`、`senderName`、`senderType`、`content`、`messageType`、`isAtBot`、`sentAt`、`direction`（`incoming|outgoing`）。
- 无新增写 API；`CONVERSATION_NOT_FOUND` 纳入错误码约定；对话接口鉴权/CSRF/Cookie 与现有管理接口一致（GET 无需 CSRF 头）。
- 统计口径：`summary` 随 `groupId`/`q` 筛选后的会话集合计算；`messages/incoming/outgoing` 为该集合全部消息（不分页）；`direction=at` 仅入站且 `isAtBot=true`。`groups` 返回全部项目群供筛选；`connection` 实时来自 `server/bot.ts` 进程状态。

## 4. 配置项与校验规则汇总（以 `server/schemas.ts` 为准）

| 字段（`ConfigUpdateInput`） | 校验 | 默认/说明 |
|---|---|---|
| `botName` | trim 后 1–60 | `DEFAULT_BOT_NAME`（`AI 项目经理`） |
| `timezone` | 1–64；合法 IANA 时区 | `Asia/Shanghai` |
| `promptGuidance` | ≤4000 字符 | 空 |
| `modelProvider` | 1–40 | `deepseek` |
| `modelName` | 1–80 | `deepseek-flash`（`DEFAULT_MODEL_NAME`） |
| `modelBaseUrl` | 空或 http(s) URL，≤255；保存时服务端拒绝空串 | `https://api.deepseek.com`（`DEFAULT_MODEL_BASE_URL`） |
| `modelApiKey` | ≤512；空/不传=不变；非空=覆盖加密 | 首次可由 `DEEPSEEK_API_KEY` 引导 |
| `modelTemperature` | number 0–2 | 0.2 |
| `modelMaxTokens` | int 128–32768 | 2048 |
| `feishuAppId` | trim ≤100 | 空 |
| `feishuAppSecret` | ≤512；空=不变；非空=覆盖 | — |
| `feishuVerificationToken` / `feishuEncryptKey` | ≤512；空=不变；非空=覆盖 | **可选 · Webhook 兼容**；不阻塞就绪 |
| `feishuDomain` | 空或 http(s) URL，≤255；保存时空 → `https://open.feishu.cn` | `https://open.feishu.cn` |
| `weeklyBriefEnabled` | boolean | true |
| `reminderEnabled` | boolean | true |
| `reminderLeadHours` | int 1–168 | 24 |
| `archiveEnabled` | boolean | true |
| `archiveRetentionDays` | int 1–365 | 30 |

**群组校验**（`groupCreateSchema`/`groupUpdateSchema`）：`chatId` 匹配 `^oc_[A-Za-z0-9]{8,64}$` 且唯一（重复 409 `CHAT_ID_EXISTS`）；`adminOpenIds` 每项匹配 `^ou_[A-Za-z0-9]{8,64}$`，≤30；`ownerOpenId` 空或 `ou_` 正则；名称/说明/多维表格 URL 长度限制；`bitableUrl` 必须 http(s)；`status ∈ {active,paused,archived}`；`ping.text` ≤1000。
**任务查询**：`status`（单/逗号多值/`active`/`all`）、`groupId`、`search` ≤120、`page≥1`、`pageSize 1–100`（默认 10）、`sort ∈ {updated_desc,created_desc,due_asc,priority_desc}`。
**存档查询**：`status ∈ {all,retained,archived,failed}`（默认 all）、`groupId`、`search`、`from/to` `YYYY-MM-DD`（非法 400）、`page/pageSize`、`sort ∈ {completed_desc,completed_asc,title_asc}`。
**请求体**：`express.json({limit:'1mb'})`；>1MB → **413 `PAYLOAD_TOO_LARGE`**（已实测不崩溃）；非法 JSON → 400 `INVALID_JSON`。

## 5. 后台 API 契约摘要

> 同源 BFF；**成功 `{data: ...}`**；**失败 `{error:{code,message,details?}}`**；除 `GET /healthz`（别名 `/api/health`）、`GET /api/auth/me`、`GET /auth/login`、`GET /auth/callback`、本地 `dev-login` 等登录入口外，`/api/admin/*` 均需有效会话 Cookie；所有写方法（含登出）须带 **`X-Requested-With: fetch`**（否则 403 `CSRF_REQUIRED`）。Cookie `fspm_session`：HttpOnly、SameSite=Lax、Path=/、12h；HTTPS 下 Secure。**旧 `POST /api/auth/login` 已删除（404）；登录改为 EADAF SSO（2026-12-21 21:00）。**

| 方法与路径 | 鉴权 | 请求 | 成功响应（`data`） | 主要错误 |
|---|---|---|---|---|
| `GET /healthz`、`GET /api/health` | 公开 | — | `{ok, service:"fspm-admin", version, time, eadaf:{configured, reachable, error?}}`（200/503） | — |
| ~~`POST /api/auth/login`~~ | **已删除** | — | 404（旧本地账号密码登录） | — |
| `GET /auth/login` | 公开 | `?redirect=<站内路径>` | 302 到 `{EADAF_FRONTEND}/oauth/authorize`（`client_id`、`redirect_uri`、`response_type=code`、`scope=openid profile`、`state`、`nonce`、`code_challenge`、`S256`）；设 `fspm_login_state` Cookie（10 分钟） | 未配置 SSO → 302 `/login?auth_error=sso_not_configured` |
| `GET /auth/callback` | 公开（校验 state+Cookie） | `?code&state`（飞书/ EADAF 回调） | 换票/读资料/建 `fspm_session` 后 302 站内 `redirect`；写 `auth.login` 审计 | 302 `/login?auth_error=state_invalid / state_mismatch / missing_code / access_denied / exchange_failed / profile_failed / password_change_required / forbidden` |
| `POST /api/auth/logout` | 可选会话（需 CSRF 头） | — | `{ok:true, logoutUrl?}`；清 `fspm_session`；EADAF 会话返回单点登出 URL；dev 会话无 URL | 403 `CSRF_REQUIRED` |
| `GET /api/auth/me` | 公开 | — | `{authenticated, user?, meta}`（user 含 `eadafUserId?`、`roleCodes?`、`authSource?`） | — |
| `GET /auth/dev-login`、`POST /api/auth/dev-login` | **仅本地**：`ALLOW_DEV_LOGIN=1` 且回环/非生产公网 | `?redirect` / `{username?, displayName?}` | 写 dev Session（`authSource='dev'`）并 302/返回 `{user,meta}` | 生产公网或未开启 → **404** |
| `GET /api/admin/dashboard` | 需登录 | — | `DashboardData` | 401/502/503 |
| `GET /api/admin/config` | 需登录 | — | `ConfigResponse{config,status,runtime}` | 401/500 `SECRET_DECRYPT_FAILED` |
| `PUT /api/admin/config` | 需登录（CSRF） | `ConfigUpdateInput`（密钥空/不传=不变） | `ConfigResponse` | 400 `VALIDATION_ERROR`；500 解密失败 |
| `POST /api/admin/config/test-model` | 需登录（CSRF） | `{model?,baseUrl?,apiKey?}` | `TestResult{ok,message,latencyMs,checkedAt,model?}` | 400；返回 200 但 `ok:false` 的失败结果 |
| `POST /api/admin/config/test-feishu` | 需登录（CSRF） | `{appId?,appSecret?}` | `TestResult{ok,message,latencyMs,checkedAt,botName?,botOpenId?,botReady?,scopes?,missingScopes?}`（**校验机器人能力+必需 scope**） | 同上；缺必需 scope 返回 `ok:false` 并列出 `missingScopes` |
| `GET /api/admin/groups` | 需登录 | — | `{items: GroupItem[], summary:{total,active,paused,archived}}` | 401/502/503 |
| `POST /api/admin/groups` | 需登录（CSRF） | `GroupCreateInput` | **201** `GroupItem` | 400；409 `CHAT_ID_EXISTS` |
| `GET /api/admin/groups/:id` | 需登录 | — | `GroupDetailResponse{group,tasks,recentArchives,recentRuns,recentBriefs}` | 404 `GROUP_NOT_FOUND`（含非法 UUID） |
| `PATCH /api/admin/groups/:id` | 需登录（CSRF） | `GroupUpdateInput` | `GroupItem` | 400；404 |
| `POST /api/admin/groups/:id/ping` | 需登录（CSRF） | `{text?}`（≤1000；**先预检机器人能力与 `im:message:send_as_bot`**） | `{messageId,text,sentAt}` | 404；409 `GROUP_ARCHIVED` / `FEISHU_NOT_CONFIGURED`；422/502 `FEISHU_SEND_FAILED` |
| `GET /api/admin/tasks` | 需登录 | `status,groupId,search,page,pageSize,sort` | `{items: TaskItem[], pagination, counts}` | 400（非法 status）；502/503 |
| `GET /api/admin/tasks/:id` | 需登录 | — | `TaskDetailResponse{task,group,localBackup,archiveBatch}` | 404 `TASK_NOT_FOUND` |
| `GET /api/admin/archives` | 需登录 | `status,groupId,search,from,to,page,pageSize,sort` | `{items, pagination, summary}` | 400（非法 from/to 等） |
| `GET /api/admin/archives/:id` | 需登录 | — | `ArchiveDetailResponse{task,group,localBackup,archiveBatch}` | 404 `ARCHIVE_NOT_FOUND` / 非 done 404 |
| `GET /api/admin/archives/:id/download` | 需登录 | — | JSONL 附件（`Content-Disposition`；写审计 `archive.download`） | 404 `BACKUP_FILE_MISSING`；409 `NOT_ARCHIVED`；404（非法 UUID） |
| `GET /api/admin/archives/export` | 需登录 | 同存档筛选（不含分页） | CSV（`text/csv; charset=utf-8`，BOM，20 列，≤5000 行；写审计 `archive.export`） | 400 日期非法 |
| `GET /api/admin/archive-batches` | 需登录 | `limit`（1–100，默认 20） | `{items: ArchiveBatchItem[]}` | — |
| `GET /api/admin/runs` | 需登录 | `jobType,status,page,pageSize`（默认 20） | `{items: JobRunItem[], pagination}` | — |
| `GET /api/admin/audit-logs` | 需登录 | `page,pageSize`（默认 30） | `{items: AuditLogItem[], pagination}` | — |
| `GET /api/admin/automation` | 需登录 | — | `AutomationResponse{schedules,runs,runsTotal,batches,briefs,stats}`（schedules: weekly_brief/expiry_reminder/archive_completed=active，bitable_sync=planned） | — |
| **`POST /api/admin/automation/run`** | 需登录（CSRF） | `jobType=reminders / weekly_brief / archive`（**仅此字段**；无 force 入参） | `{kind, summary}`（reminders: checked/sent/skipped/failed/items；weekly: weekStart/weekEnd/groups/sent/skipped/failed/items；archive: scanned/groups/batches/archivedTasks/deleteFailed/items）；服务端 `force=true`、`triggeredBy=manual`、共用幂等键；写审计 `automation.run` | 400 `VALIDATION_ERROR`；401；403 CSRF；505 等（失败详情）；手动重复提醒返回 sent=0（幂等） |
| **`GET /api/admin/conversations`** | 需登录 | `page,pageSize,groupId,q`（**阶段二首版**；默认 pageSize 30，页面 50） | `{items:ConversationItem[], pagination, summary:{conversations,messages,incoming,outgoing}, connection:BotConnectionInfo, groups, now}` | 401；400；502/503 |
| **`GET /api/admin/conversations/:id/messages`** | 需登录 | `page,pageSize,direction=all / incoming / outgoing / at,q`（默认 pageSize 100，上限 200；`sentAt` 升序） | `{conversation:ConversationItem, items:ConversationMessageItem[], pagination}` | 401；404 `CONVERSATION_NOT_FOUND`（含非法 UUID）；400 |

**错误码约定**：`VALIDATION_ERROR`(400)、`INVALID_JSON`(400)、`UNAUTHENTICATED`(401)、`INVALID_CREDENTIALS`(401)、`CSRF_REQUIRED`(403)、`API_NOT_FOUND`/`NOT_FOUND`(404)、`CONVERSATION_NOT_FOUND`(404)、`CHAT_ID_EXISTS`/`GROUP_ARCHIVED`/`FEISHU_NOT_CONFIGURED`/`NOT_ARCHIVED`(409)、`TOO_MANY_ATTEMPTS`(429)、`SECRET_DECRYPT_FAILED`(500)、`INTERNAL_ERROR`(500)、`FEISHU_SEND_FAILED`(422/502)、`EADAF_NOT_CONFIGURED`/`EADAF_UNREACHABLE`/`EADAF_UPSTREAM`/`EADAF_PARTIAL`(503)、`EADAF_AUTH_FAILED`/`EADAF_TOKEN_FAILED`/`EADAF_FORBIDDEN`/`EADAF_BAD_REQUEST`/`EADAF_BAD_RESPONSE`(502) 等。成功/失败响应结构与 DTO 字段以 `shared/types.ts` 为准；后端实现以 `server/app.ts`/`server/store.ts` 为准。

**分页响应**：`{page,pageSize,total,totalPages}`；`page` 超过末页由服务端钳制到末页；`pageSize` 上限 100（对话消息接口上限 200；对话列表默认 30/页面 50）。**阶段二首版新增**：`GET /api/admin/conversations`、`GET /api/admin/conversations/:id/messages`（只读；鉴权同现有；无写 API；`CONVERSATION_NOT_FOUND` 404）。**CSV 安全**：以 `= + - @` 开头的单元格加前缀 `'`；20 列不变（`server/store.ts#csvCell`；QA T-10 已验证）。**下载**：仅 `archiveStatus=archived` 且文件存在可下载整批 JSONL；`retained` → 409；`archiveFilePath` 越界拒绝。

## 6. 登录与安全设计

| 层面 | 设计/实现 |
|---|---|
| 会话引导 | `AuthProvider` 启动 `GET /api/auth/me`；加载中显示 `AuthSplash`；匿名则 `RequireAuth` 重定向 `/login?redirect=<原站内路径>`；已登录访问 `/login` 直接回 `redirect` |
| 开放重定向防护 | `sanitizeRedirect`（BFF，`/auth/login` 与 callback 使用）与前端 `buildLoginRedirect` 只接受站内路径（拒绝 `//`、`/login`、`/auth/`、协议、换行、站外域名等）；默认 `/` |
| 401 全局处理 | `api.ts` 在 401 时派发 `fspm:unauthorized`（登录请求 `skipAuthRedirect` 除外）；`AuthProvider` 清空用户态；受保护路由跳登录并保留回跳路径 |
| CSRF | 前端所有请求带 `X-Requested-With: fetch`（`apiRequest` 与下载/导出 `fetch` 均带）；写请求（含 `POST /api/auth/logout`）由 BFF 校验；`credentials:'include'` 同源 Cookie；SSO 登录入口为 GET 跳转，不用 CSRF |
| Cookie/存储 | `fspm_session`（12h）与登录 state Cookie 仅 HttpOnly；**不把 Token/密码/密钥写入 localStorage/sessionStorage/URL**；页面状态仅内存；OAuth `code` 仅在回调 query 中，由 BFF 换票 |
| 密码输入 | **已随本地登录移除**：登录页无 `input[type=password]`、无用户名输入；用户密码只在 EADAF 授权页输入，来报不接触；首次登录/重置后须先在 EADAF 改初始密码（`password_change_required` 阻断） |
| SSO 会话安全 | OAuth2 授权码 + PKCE S256；state 随机 + `fspm_login_state` Cookie（10 分钟）+ 内存一次性 handshake；state 不匹配/过期即失败；同浏览器重新登录清旧会话；`SSO_ALLOWED_ROLE_CODES` 可选白名单（空=不限制）；登出返回 EADAF 单点登出 URL；`auth.login`/`auth.logout` 写审计 |
| 本地 dev-login 边界 | `ALLOW_DEV_LOGIN` 默认 `0`；仅回环/非生产公网启用 `/auth/dev-login`、`POST /api/auth/dev-login`（`authSource='dev'`）；生产公网 404；页面不展示入口；仅供本机 smoke/qa:group/E2E 第二条 |
| 密钥不回显 | 配置页仅展示掩码与“留空保持不变”；`updateConfig` 只提交新输入的非空密钥；页面从不渲染密文/明文；测试结果不返回密钥；错误不拼接密钥 |
| XSS/内容安全 | React 默认转义；不使用 `dangerouslySetInnerHTML` 渲染用户/模型内容；外链仅 http(s) 且 `rel="noopener noreferrer"`；生产 CSP（`script-src 'self'` 等；`style-src 'unsafe-inline'` 兼容 AntD）由 BFF 下发；`X-Frame-Options: DENY` 等安全头 |
| 对话内容（阶段二首版） | 历史对话正文（用户消息/来报回复）按**纯文本**渲染，不解析 Markdown/HTML；无 `dangerouslySetInnerHTML`；对话/消息接口均需管理员会话，无写 API；AI 提示词只含**本群**任务与最近对话，不含密钥/其他群数据；`bot.reply` 审计不含正文（仅 messageId/model/latency/replyChars 等）；消息原文仅存 EADAF `Message`（≤4000 字）用于本群上下文与回看 |
| 路由安全 | 未知路由 `NotFoundPage`；非法 UUID 详情/下载 → 404（不泄露堆栈）；所有管理接口需会话；下载/导出用 `fetch` + Blob 保留可读错误，避免直接跳转绕过 401 处理 |
| 危险操作 | 登出、状态切换、放弃未保存配置、重新加载配置均 `ConfirmModal`；按钮 loading 防重复；成功/失败有反馈 |
| 审计与隐私 | 登录/登出、配置保存、群组变更、测试消息、下载/导出、`task.create`、`task.complete`、`automation.run`、`bot.reply`/`bot.reply_failed` 留审计；前端不展示密钥；`/automation` 审计最近 8 条；不展示 `.env`；不提供密钥明文查看/下载 |

## 7. 响应式与可访问性

**响应式**（按页面结构/类名 + CSS 实现；阶段一 QA 公网 1440×1000 / 1280×800 / 390×844 实测，响应式/a11y 45/45 通过；**阶段二首版「历史对话」1440 与 390 合成数据实测无横向溢出、0 console error**；仅 Chrome headless）

| 断点/场景 | 设计 |
|---|---|
| 桌面 ≥ 1200px | 固定深色侧栏 + 顶栏 + 内容区（主内容宽屏布局；统计卡 4–6 列；筛选/表格完整展示） |
| 中屏 768–1199px | 侧栏折叠/隐藏（汉堡按钮打开 `Drawer`）；卡片列数减少；筛选控件换行；表格可横向滚动（`TasksPage` `scroll={{x:1000}}`） |
| 移动 < 768px | 单列堆叠；Drawer 全宽/近全宽；表格横向滚动或卡片化；按钮/输入 ≥44px 触控；弹窗/抽屉全屏化；地图/环形图缩小；日期/筛选可换行 |
| 超宽 ≥ 1600px | 内容区居中/最大宽度，避免无限拉伸（以 CSS 为准） |
| 特殊 | 长项目名/chatId/哈希用换行/省略 + title/复制；表格固定布局 + 横向滚动；不产生页面级横向滚动条 |

**可访问性（WCAG 2.1 AA 取向）**

- 语义：`nav`/`main`（`#main-content`）/`header`/`section`/`h1`/`h2`；`skip-link` 跳到主内容；`aria-current`/NavLink 高亮。
- 可操作：所有按钮/链接/输入可键盘聚焦；`CopyButton`、显示/隐藏密码、状态切换均有 `aria-label`/`title`；表格行点击同时提供可聚焦操作（按实现）；Modal/Drawer 支持 Esc/焦点管理（AntD）。
- 表单：每个字段有可见 `label`（或 `aria-label`）与关联错误；错误用文字+颜色；必填/可选/“留空保持不变”明确；`aria-describedby`/提示文字；`aria-live` 播报测试/保存结果与计数。
- 非颜色编码：状态 Badge 带文字（运行中/已暂停/归档失败…）；到期状态用文字+图标；进度条有 `aria-label`；图表有 `role="img"` + 文本摘要与图例。
- 动效/对比：支持 `prefers-reduced-motion`；焦点可见（CSS `:focus-visible`）；正文对比度按 token 设计；禁用态不只靠变淡。
- 文案：中文简体；时间统一 Asia/Shanghai；错误提供“发生了什么 + 下一步”；空态引导行动；不暴露技术堆栈/密钥。

## 8. 实现范围与后续扩展（阶段一 + 阶段二首版）

**阶段一已实现（本文件描述）**
- 路由/页面：`/login`、`/`、`/groups`、`/groups/:id`、`/tasks`、`/archives`、**`/conversations`**、`/automation`、`/config`、`*`（404）；侧栏/面包屑/移动端导航/健康状态/待配置徽标。
- 只读任务与存档；归档下载/CSV 导出；群组新增/编辑/状态/测试消息；配置三段保存/测试/就绪度/未保存保护；自动化策略与运行/批次/周报/审计回看；空态/错误态/骨架/刷新保留旧数据。
- 安全：登录/登出/401 回跳、CSRF 头、密钥不回显、外链安全、错误边界、确认弹窗。

**阶段一明确没有**
- 任务/存档/群组/审计的编辑或删除（无入口；后端无对应管理路由）；独立用户/角色管理；SSO；找回密码/修改密码页面；独立审计页；手动触发提醒/周报/归档/同步；多维表格内嵌编辑；移动端原生 App；暗色主题切换；i18n（仅中文）。

**阶段二已上线（2026-12-21）**
- **EADAF SSO 登录页**（无密码输入；`/auth/login` → EADAF 授权；`auth_error`/`logged_out` 状态；用户已实测登录；登出经 EADAF 单点登出）；登录页与 SSO 错误态见 §3.1。
- 新页面 **历史对话记录**（`/conversations`，工作台 → 历史对话）：会话列表（搜索/项目群/分页）+ 气泡时间线（全部/@来报/来报回复 + 关键词 + 分页）+ 长连接状态条 + 统计 + 空态 3 步引导 + 错误/骨架/stale 提示；只读；**当前已含真实 @ 对话/确认消息**。
- **@ 建任务 / @ 初始化多维表格 / @ 完成任务** 的可见结果：任务列表/群详情出现新任务（`T-YYYYMMDD-XXXX`）、完成后状态=已完成/进度 100%/完成时间；`bitableUrl`；历史对话显示回复/链接/提醒/周报/确认消息；群组详情“多维表格”链接可跳转。Web 不新增编辑/删除任务入口（完成后只能由归档流程处理；无改回/删除 UI）。
- **自动化页（21:20）**：调度器启用 Notice、三项 active、手动运行下拉（提醒/周报/归档）、toast/reload、`automation.run` 审计；见 §3.7。
- **多维表格优化（21:40，`73e981b`）**：群内 @ 可升级 Base（5 表/19·12·10·10·8 字段/5+2 视图）；Web 无新增页面/按钮；任务页可见 T-0001 已完成（状态=已完成、进度 100%、完成时间）、实际完成日期已写回 Bitable；历史保留误判+纠错。**真实群重发优化待验证；仪表盘/条件格式/甘特分组未做**。
- 新 API：`GET /api/admin/conversations`、`GET /api/admin/conversations/:id/messages`（只读；`CONVERSATION_NOT_FOUND` 404）；无写 API；侧栏 `工作台 → 历史对话`，面包屑“工作台 / 历史对话记录”。
- 数据来自阶段二长连接/@问答/@动作（见 02/05）：每群一条 Conversation（`chat:{chatId}`）+ 入/出站 Message；合成数据 1440/390 实测通过（无横向溢出、0 console error；截图 48/49 清理前），**当前已含真实 @ 对话/确认消息**；未重测真实数据下响应式。

**阶段二/后续扩展点（规划）**
- 自动化页：`stage` 由 `planned` 转 `active`、真实 `JobRun`/`WeeklyBrief`/`ArchiveBatch` 展示；可加“手动重试/补发/触发归档”受控操作（需权限与审计）、失败明细展开、按群筛选。
- 群组详情：接入自动登记（`source=bot_added`）、成员/管理员同步、自动创建/绑定多维表格的状态与失败重试入口、`adminOpenIds` 成员选择器（从群成员列表选）、群级规则覆盖（`settingsJson`）。
- 任务：只读保持；如确需受控编辑/重新打开/改派，单独评审并加审计（阶段二暂不做）；显示多维表格同步状态/冲突提示。
- 配置中心：模型/飞书连通性“测试并保存”可选流程、`promptGuidance` 模板、更多规则（群级）、Webhook 参数校验与回调测试入口（仅切 Webhook 时）。
- 审计：独立页面与筛选（动作/操作人/时间/对象）；导出。
- 生产化：EADAF SSO/OIDC、多管理员/RBAC、移动端适配打磨、暗色主题、PWA。
- 历史对话后续：真实 @ 数据验证后可加参与者筛选/跳转任务/引用消息/导出等；**ApprovalRequest（确认记录）查看与重试入口尚未实现**；当前 Conversation 只读页已上线（首版）。

## 9. 前端实现文件与核对状态

| 文件 | 角色 |
|---|---|
| `web/src/App.tsx` | 路由表（**10 个路由 + `*`**，含 `/conversations`） |
| `web/src/main.tsx` | `BrowserRouter` + `AuthProvider` + AntD `ConfigProvider(zhCN, themeConfig)` + `App`；引入 `styles/{tokens,shell,components,pages}.css` |
| `web/src/auth.tsx` | `AuthProvider`、`RequireAuth`、`AuthSplash`、401 处理 |
| `web/src/api.ts` | API 封装（`ApiError`、`describeError`、`apiRequest`、各资源函数、下载/导出 Blob、`fetchHealth`） |
| `web/src/theme.ts` | AntD 主题 token 与组件覆盖（§2.2） |
| `web/src/pages/*` | Login / Dashboard / Groups / GroupDetail / Tasks / Archives / **Conversations** / Automation / Config / NotFound |
| `web/src/components/*` | AppShell、PageHeader、ui、TaskDrawer、ArchiveDrawer、GroupFormModal、PingModal、BriefCard、BrandMark、illustrations、AppErrorBoundary |
| `web/src/hooks/useApi.ts` | 数据加载/刷新/重试辅助（保留上次成功数据、stale 标记等） |
| `web/src/utils/time.ts` / `misc.ts` | 时间格式化/相对时间/时区、`sanitizeRedirect`、`safeExternalUrl`、`parseFieldErrors`、`errorMessage`、`cn` 等 |

**核对状态（2026-12-21）**
- [x] 路由/导航/页面名称与 `App.tsx`、`AppShell.tsx` 一致（**10 个页面 + 404**；新增 `ConversationsPage`、侧栏「工作台 → 历史对话」）。
- [x] 配置中心三段字段/文案（长连接默认、Webhook 可选、留空不变、掩码、测试不保存）与 `ConfigPage.tsx` 一致。
- [x] API 路径/方法/错误码/查询参数与 `server/app.ts`、`server/schemas.ts` 一致；DTO 以 `shared/types.ts` 为准。
- [x] 安全行为（CSRF 头、401 回跳、外链 `noopener`、密钥不回显、下载用 fetch）与 `api.ts`/`auth.tsx`/`AppShell` 一致。
- [x] 品牌文案已同步为「来报」（全称「来报 · 飞书 AI 虚拟项目经理」）：`web/src` 的标题/登录页/侧栏/404/`index.html` 元信息均已更新；E2E 断言以全称子串兼容。
- [x] `web/src/styles/*.css` 已落盘（`tokens.css`/`shell.css`/`components.css`/`pages.css`）；QA 公网实测通过（e2e-main 171/171、响应式/a11y 45/45）。
- [x] `pnpm typecheck` 0 error、`pnpm build` exit 0（QA 复核）；官方 E2E `tests/e2e/admin.spec.ts` + `playwright.config.ts` 公网 **2/2** 通过（**阶段二首版已补历史对话页并复跑 2/2**；默认 `http://127.0.0.1:6099`，支持 `E2E_BASE_URL` 指向 `https://laibao.jiayuanzhizao.com`）。
- [x] QA E2E 最终结果（含公网）：e2e-main **171/171**（时间戳修复后新增 8 项断言；修复前 163/163）、响应式/a11y 45/45、官方 E2E 2/2；ghost 按钮、登出提示等 P2 修复后复测通过；**无 P0 / 无 P1 / 未关闭 P2**；P3 建议保留（图标可访问名、Temperature 自动夹取无显式提示）。
- [x] 交互细节（卡片“发送测试消息”入口、表格列、自动化页筛选等）已由 QA 公网 E2E 覆盖；QA 完整报告见 [10-QA验收报告.md](./10-QA验收报告.md)（约 420 行）。
- [x] **阶段二「历史对话」**：按 `ConversationsPage.tsx` 核对页面文案/筛选/状态/空态/错误态/API（2 个只读接口；`CONVERSATION_NOT_FOUND`）；合成数据 1440/390 实测无横向溢出、0 console error（截图 48/49）；**当前已显示真实 @ 对话/确认消息**；真实数据下响应式未重测。
- [x] **自动化页/手动运行（21:20，`35fc39b`）**：按 `AutomationPage.tsx`、`scheduler.ts` 核对：active Notice、手动 3 项、toast/loading/reload、schedules active/planned、旧文案条件显示、`.state/p4-automation-1440.png` 本地截图；**本地 Playwright 通过**；完整 E2E 未重跑；真实定时触发未验证。
- [x] **UI 文案/布局精简（2026-12-22，`b307c78`）**：侧栏删 `sidebar__workspace`/`side-status__label`/`side-status__meta`/`side-admin__role`/`sidebar__footnote`，状态胶囊仅 dot+状态文字（degraded=服务异常）；版本徽标 `v0.1.0` 在「来报」右上（title `FSPM v0.1.0`）；显示名 helper（admin→admin（旧口径“超级管理员”已撤销，见 `ee71a18`）、fang/name=方→方、dev→平台管理员）；登录 h2=「登录」、删除 `login-security`、图标进 `login-card__intro`、foot 仅版权、左侧底部“EADAF 统一身份认证 · 加密存储”；`app-foot` 仅「来报 · 管理后台」。**本地 Playwright 1440/390 已检（h2、图标位置、无 login-security、foot 仅版权、侧栏无旧文案、drawer/无溢出、版本徽标/页脚）；公网部署后登录页复核通过**；截图 `.state/p7-login-1440.png`、`.state/p7-sidebar-1440.png`、`.state/p7-login-mobile-390.png`、`.state/p7-sidebar-mobile-390.png`（未入 docs/assets）；`pnpm test` 46/46 未变。**追加 `573e7eb`**：登录页左侧顶部 `.login-brand__top`（inverse `BrandWordmark` 副标题）整块移除、`BrandWordmark` import 与 `shell.css` `.login-brand__top,` 选择器行删除；公网 Playwright 验证 `.login-brand__top`=0、左侧 `.brand-wordmark`=0、h2=登录，1440 截图 `.state/p8-login-1440.png`。
- [x] **EADAF SSO 登录（21:00）**：按 `server/sso.ts`、`LoginPage.tsx`、`auth.tsx` 核对：无密码/用户名输入、「使用 EADAF 账号登录」→ `/auth/login`、错误码/已退出提示、登出 `logoutUrl` 跳转、本地 dev-login 仅回环；**用户已实测 SSO 登录**；E2E/smoke/qa:group 已改但未重跑；真实登出/无权限角色/首次改密未实测；docs/10 为旧登录版快照。

- [x] **第四轮 UI/语义（2026-12-22，`ee71a18`）**：侧栏 `.side-status` 整块删除（JSX/CSS/aria；HEALTH_LABEL 不再用于 sidebar；topbar 保留「系统运行正常+日期+Asia/Shanghai」）；`userDisplayName` 改直接显示 EADAF 姓名（admin 姓名即 admin→admin、fang/name=方→方、dev→平台管理员；仅空回退管理员；**撤销“超级管理员”角色回退**）；TasksPage 任务分享 URL `/tasks?task=<id>`（保留筛选参数、刷新/直达自动开 Drawer、列表找不到用 getTaskDetail、关闭 replace 移除 task）+ hero「复制任务链接」；PageHeader「打开多维表格」在「刷新」前（当前群/首个有 Base 的群→SX7…）；**归档新语义**：ArchivesPage/ArchiveDrawer/TaskDrawer/Automation/Config/GroupDetail/Dashboard/Login 卖点 03 全改“EADAF 长期保留，到期直接删 Bitable”，删除本地备份/SHA/下载/文件字段；CSV 18 列去本地备份文件/归档SHA256；`data/archives` 不再使用；旧 download/localBackup/file* 仅兼容保留（已废弃）。**验证**：本地 Playwright（无 side-status、打开多维表格/刷新顺序、task URL/reload/关闭、归档页 copy、ArchiveDrawer 无本地备份/SHA/下载）；公网 bundle 校验（has 打开多维表格/复制任务链接/到期直接删除；无 先备份本地并校验/本地已归档/side-status__label）；截图 `.state/p9-task-drawer-1440.png`、`.state/p9-archives-1440.png`、`.state/p9-archive-drawer-1440.png`；typecheck 0、单测 46/46；**未重跑完整 E2E；真实 30 天到期自动删除/删除失败重试未验证**；docs/10 未改。

- [x] **群消息任务表直链/历史链接（2026-12-22，`679fdce`）**：`buildBitableTaskTableUrl`（保留 Base、去旧 query/hash、仅 `?table=<taskTableId>`；当前 `tblkyvF19tkO2lVv`）→ 建任务成功/完成同步成功/初始化/优化四类群回复附独立成行直链；历史对话 `.conv-bubble` 内 http(s) 自动链接化（`.conv-bubble__link`，出站浅色）；新增 bitable-url 2 项 → 单测 46/46（10 文件）；typecheck 0、build+部署；本地 Playwright 验证旧纠错消息 Base 链接可点（2 个）；**真实群 @ 新格式消息/飞书客户端链接点击待用户验证**；docs/10 未改。

- [x] **会议纪要→文档+任务 & 缺时间私信确认（2026-12-23，`d60ee74`）**：无新增 Web 页面；群内会议链接/@触发机器人读取→AI 整理→创建 docx+任务；缺时间→P2P 私信负责人→回复后建任务→群 @通知；待确认本地 `data/pending-task-requests.json` TTL 7 天；权限失败指引含缺失 scope；单测 46/46（10 文件）；**真实读取/建文档/共享/私信/P2P 回复未验证**；docs/10 未改。

- [x] **人格设定 botPersona + 线上会议验证（2026-12-23 17:00，`faaac87` 等）**：配置中心→运行规则→「人格设定 · botPersona」（1000 字，补充指令上方；`#cfg-bot-persona` 17/1000、`#cfg-prompt-guidance` 空；原值已迁移）；提示只影响 AI 群回复/周报语气，不改事实/流程/权限/安全；无人格默认；确定性模板不受影响；截图 `.state/config-persona.png`（不提交）；真实 docx 读取→1265 字纪要+7 任务→创建共享文档→群内链接+待确认列表；私信方言3/陆世平3成功、薛昭1失败230013（保留 pending 并群内提醒）；remote pending 7 条、尚无任务创建、真实 P2P 回复闭环未发生；单测 46/46（10 文件）；typecheck 0；build+部署；docs/10 未改。
