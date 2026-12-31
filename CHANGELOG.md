# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.20.0] - 2026-12-31

### Added

- **设置页新增「单张跨会话卡可直接回复」开关（`crossSessionBareReply`，默认关闭）。** 打开后，微信里只剩一张待处理卡且它来自其他会话时，权限卡可直接回 `1`/`2`（也认 `once`/`reject`），提问卡可直接作答，`/rq` 关闭本卡；当前会话的卡始终直接回复，不需要 `P` 编号。一旦当前会话或别的会话又来了卡，之前那张跨会话卡立即改为需要 `P{n}=`，并推送一条提醒；其他卡处理掉、它又变成唯一一张时，恢复按卡片原文直接回复。关闭时跨会话卡一律 `P{n}=`，行为与之前一致。

### Changed

- **跨会话任务完成/报错提醒改用简写命令提示。** 完成提醒末尾改为 `👉 发送 /s list 查询编号，再发送 /s switch <编号> 切换查看。`；报错提醒改为 `发送 /s list 查询编号，再发送 /s switch <编号> 查看。`，与 `/s` 是 `/session` 简写的用法保持一致。

### Fixed

- **跨会话权限卡/提问卡的正文提示与实际回复规则一致（[#32](https://github.com/pan17/dsh-wechat/issues/32)）。** 默认关闭「单张跨会话卡可直接回复」时，跨会话权限卡的回复提示行直接写 `❗来自其他会话 — 回复 P{n}=1 允许 / P{n}=2 拒绝；关闭 P{n}=/rq`，不再出现会被发给当前会话的裸回写法，也不再在底部重复追加同一句；跨会话提问卡正文同样改用 `P{n}=…` 提示并去掉底部重复的跨会话说明尾注（提示行保留「本卡来自其他会话」来源说明）。权限卡底部通用的「与 DSH 界面同款卡片，不会自动过期；任一端处理即可」说明已去掉。打开开关后，唯一一张跨会话卡按「可直接回复」渲染（权限卡 `回复：1 或 2；关闭：/rq`，提问卡直接作答），当前会话卡始终直接回复；出现第二张卡时旧卡立即失效并提醒，`/history` 重发也按同一判定。权限卡的 `P{n}=`、提问卡的 `P{n}=Q1=…`、`P{n}=1, 3`、`P{n}=1 --- 2` 等卡片上印出的示例均可直接发送生效。同时给权限卡的「详情」长度留出余量，超长详情不再把末尾的回复提示截掉。
- **配置保存后不会被残留实例的旧值卡住。** `ConfigStore` 在 `config.json` 的修改时间或大小变化时重新读取；跨会话决策推送和「单张跨会话卡可直接回复」两个开关直接取最新持久化值，避免插件重载后旧桥接实例继续按启动时的开关值渲染卡片。
- **裸回卡片时回执不再显示 P 编号。** 只有用 `P{n}=` 明确指定卡片（如 `P1=1`、`P2=2`、`P1=/rq`）时，回执才带 `P{n}`；当前会话卡直接回复以及唯一跨会话卡的裸回、裸 `/rq` 关闭，回执分别是不带编号的 `✅ 已允许（工具名）。` / `⛔ 已拒绝（工具名）。` / `✅ 已回复提问卡。` / `✅ 已关闭权限卡（工具名）。` / `✅ 已关闭提问卡。`。

## [0.19.0] - 2026-12-27

### Changed

- **兼容 DeepSeek Harness 0.4.0-rc.1。** `engines.dsh` 与 `@deepseek-ai/dsh` peer 都扩到 0.2 / 0.3 / 0.4 三条线：`>=0.2.1-0 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`。
- **工作区目录改读默认环境（0.4 移除了 `Workspace.path`）。** `/workspace` 的列表、当前标记与切换、跨会话通知的收件人、`send_wechat` 的发送根目录，都改从工作区的 `defaultEnvironmentId` 读 `workspaceRegistry.environments.mainDirectory(id)` 和 `environments.get(id).resources`（全部 `dir` 资源）；0.2 / 0.3 宿主仍回退到 `path`。0.4 的会话归属按 `sessionIds` / `resolveBySession()` 判定：同一目录下的多个工作区切换时恢复各自名下的会话，已归属的会话也不再重复 `attachSession`。
- **`/team` 同时保存新会话的默认值。** DSH 0.4 的 GUI 团队开关会写 `agent-team.defaultEnabled`，现在 `/team on|off|toggle` 在 `agentTeams.setEnabled` 成功后用 `settings.update` 写同一个设置，并在回复里说明已保存。写入失败不回滚当前会话已落盘的 `team/mode`，只提示「无法确认新会话的默认值是否已保存」；0.3 宿主没有这个可写设置时不写也不提示。

### Fixed

- **冷读中断轮次的 `/fork switch` 不再被 0.3.0-rc.2+ 的 stored-only 截点拒绝。** 改用 `sessionQuery.observeSession()` 的 `persistedEventCount` 区分已存储事件和冷读在内存补出的 `interrupted` 结束事件：对中断轮次取最后一个已存储事件的 seq 作为分叉边界（子会话由宿主以 `forked` 结束该轮），列表/详情标注「已中断」并照常给出 `/fork switch` 提示。没有 `observeSession` 的旧宿主退回 `readSession` 的原行为。
- 补充 0.4 兼容性测试：0.4 形工作区（无 `path`）的目录读取与切换、环境多目录的发送根目录、团队默认值写入 / 失败 / 不适用分支，以及中断轮次的 stored 截点。

## [0.18.0] - 2026-12-23

### Added

- **新增 `/team` 指令开关智能体团队协作（Agent Teams）。** DSH 自 0.2.1-rc.3 移除原生 `/team on|off` 后，微信端无法再用命令切换模型菜单里的「智能体团队协作」。现在 `/team on` / `off` / `toggle` / `status`（裸 `/team` 同 `status`）直接调用宿主的 `ctx.agentTeams.setEnabled` 写入持久 `team/mode` 并保存，与 GUI 模型菜单开关实时同步、重启后保持；只作用于当前根会话及其子智能体树，关闭不会停止已有子智能体或删除已有任务。`/status` 的 `[模式]` 段同时显示 `agentTeam` 开关与共享任务计数。

## [0.17.3] - 2026-12-23

### Fixed

- **DSH 0.3 的旧会话不再因残留的推理强度覆盖而整轮报错（[#28](https://github.com/pan17/dsh-wechat/issues/28)）。** 0.3 的部署可能没有 `sessionController`，但 loop 仍会在步骤准备时按 `agent.model.select` 的记录固定 provider/model/推理强度；此时 `agent/request` 里再改任何一项都会被拒绝。现在“宿主是否固定本步选择”统一按 `agent.model.select` 是否存在判断（不再看 `sessionController.selectModel`）：残留的内存覆盖会被丢弃并原样放行请求；`/reasoning`、`/model switch` 在拿不到 `sessionController` 时直接调 `agent.model.select()` 记录 durable `model/selection`；恢复/复用 Agent 及 session 销毁时也会清掉对应的旧覆盖。

## [0.17.2] - 2026-12-14

### Changed

- **兼容 DeepSeek Harness 0.3.0-rc.1。** `engines.dsh` 与 `@deepseek-ai/dsh` peer 都扩到 0.2/0.3 双线：`>=0.2.1-0 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`。0.3 的 `evaluatePluginCompatibility` 优先读 `engines.dsh`，旧范围会把整个插件判为不兼容。
- **会话列表的零 I/O 提示改走 0.3 的 `sessionProjections.getProjectionsFromCache`。** `sessionProjectionCache.cachedSnapshot` 在 0.3 已移除；新路径保留标题、preset、最近活动提示，0.2.x 继续走旧缓存服务。
- **`/preset switch` 的“已开始”判定改读 `agentPresetSelectable`。** 0.3 允许没有 preset 记录的历史会话继续切换 preset；旧 `turnBoundary.lastTurn > 0` 会误报“会话已开始”。没有该投影的 0.2.x 仍回退旧判定。

### Fixed

- 补充 0.3 兼容性测试：新投影缓存路径、`agentPresetSelectable` 的 `unrecorded` / `recorded` / `started` 三种状态，以及 host-line 的 0.2/0.3 准入矩阵。

## [0.17.1] - 2026-11-25

### Fixed

- **挂在子路径下的设置页不再整页失灵（[#24](https://github.com/pan17/dsh-wechat/issues/24)）。** 飞牛（fnOS）这类 NAS 的应用网关会把整个应用挂在 `/app/Harness/dsh/` 这种前缀下，而设置页以前用根路径 `/wechat/api/...` 请求自己的接口，浏览器按域名根解析，于是每个请求都 404，页面却还渲染成「未登录」的空壳。
  - 前缀现在从插件自己的脚本地址（`<前缀>/plugins/dsh-wechat/client.js`）自动识别，正常部署零配置；扫码页 `/wechat/qr` 同样按自己的地址推导，不再写死根路径。
  - 设置页「连接与默认行为」新增「接口前缀」：识别不出来、或网关改写了地址时可以手填（直接粘贴完整网址也行），改完立刻重试。这个值只存本浏览器（localStorage），因为它描述的是「这台浏览器怎么走到宿主」，不是宿主自己的配置。
  - 接口返回的不是本插件的 JSON（网关回落到 HTML 等）时，面板显示「接口不通」和实际请求地址。这种情况下所有设置分组都渲染不出来（根本没有配置可填），所以状态卡片会顶上同一份「接口前缀」控件并自动展开——坏掉时唯一能自救的地方，不能藏在坏掉的东西里面。

## [0.17.0] - 2026-11-22

### Changed

- **卡片不再自动撤回，微信与 GUI 行为一致。** 以前提问卡/权限卡在 `cardTimeoutMs`（默认 30 分钟）后会被自动撤回，只留一句「可在 DSH 界面继续处理」；GUI 里的同款卡片却一直等你处理。现在微信卡也不再过期：只有某一端真正结算（微信回复、GUI 点击、`/rp`、`/rq`）或该轮被中止时才收起，人不在手机边也不会错过决策。
  - 权限卡底部「30 分钟未回复自动移除」的提示改成「与 DSH 界面同款卡片，不会自动过期；任一端处理即可」。

### Removed

- 设置页「连接与默认行为」里的「卡片超时」输入框，以及 `cardTimeoutMs` 配置键：收起摘要不再显示卡片时长；旧的 `config.json` 与插件行 `config:` 里残留的该键不再生效（前者在加载时被丢弃）。

## [0.16.3] - 2026-11-20

### Fixed

- **被 GUI 归档的会话不再吞掉微信消息（[#21](https://github.com/pan17/dsh-wechat/issues/21)）。** 归档只写 `workspaceRegistry.archivedSessionIds`，而 `AgentStore.ensure` 只看内存 Agent 与 resume 结果：内存里还活着的归档会话照常复用，重启后也能照常恢复。DSH 0.2.2 起宿主还多了 `ArchivedSessionGate`——这类会话每一轮都在 `step/start` 之前被判 `turn/end { reason: { kind: "blocked" } }`，消息被消费、零模型请求、零回复，用户只看到「对方正在输入」然后什么都没有。
  - `ensure` 现在在复用/恢复之前先查归档集合：命中就清空绑定、新建会话，并回一条「原会话 X 已在 GUI 归档；已新建会话 Y」。结果里新增 `replacedReason`（`archived` / `cwd-mismatch` / `unreadable`），三种原因回三句不同的话——对归档会话说「已损坏」是不诚实的。
  - `/s new` 的「已在空白会话」分支同样先查归档：归档 + 从没用过（blank）的会话以前会原地返回「已在空白会话」，把用户永久留在一个每轮都被 blocked 的会话上，微信侧再无出口。
  - `turn/end` 的 `reason.kind === "blocked"` 现在有处理分支：回一条明确提示（归档时说明「发 /s new 或直接发消息会自动新建，也可去 GUI 取消归档」），并记一条 warn 与 `turn-blocked` 审计。此前这一轮的三个可观测面（微信、`audit.jsonl`、journal）全是静默。

- **绑定工作区与会话真实 cwd 矛盾时换新会话，不再静默吞消息（同上 #21）。** `attachToWorkspace` 以前把 `attachSession` 的所有失败当非致命吞掉；实测这种矛盾绑定下宿主拒绝 attach，agent loop 随后不消费 inbox。现在 resume 分支识别宿主的 `cwd resolves to …` 拒绝，视同「会话不可用」：清空绑定、新建会话并告知用户；其它 attach 失败仍然只意味着「未分组」，不动绑定。

- **`/new` 现在是 `/s new`（[#23](https://github.com/pan17/dsh-wechat/issues/23)）。** 以前 `/new` 被判「未知命令」后还被当作普通文本转发进当前会话——用户最自然的自救动作反而给那个正想离开的会话添了一轮噪音（会话已归档时再吃一次 blocked）。现在 `/new` 精确解析为新建会话（`/new x`、`/news` 不变：前者回用法、后者仍当文本），`/help` 的 `/session` 行与 `/help s` 都提到了这个写法，`LOCAL_COMMAND_NAMES` 也加了 `new`，避免被同名原生命令抢走。

## [0.16.2] - 2026-11-09

### Fixed

- **修复 0.16.1 在 DSH 0.2.1 上的回归：微信新建会话第一句话报 `has no provider/model ... supply both via the agent/request waterfall`（issue #19）。** 0.2.1 有 `sessionController` 但没有 `agent.model`，新会话既没有 `AgentOptions` 也没有 `request/header`，路由只能由 `agent/request` 瀑布提供；0.16.1 按「宿主自持选择」一刀切删掉了该监听器，于是每条新建会话都空路由。
  - 判别依据改成 `Agent.model.select` 是否存在，而不是 `sessionController`：存在（0.2.2+）继续走「补写 `model/selection`、不碰请求」；不存在（0.2.1）保留瀑布补路由，取值来自实时 `modelSelection` 投影 → 请求头 → 部署默认，并把该值快照到提示词，保证同一步里 `{{model}}` 和请求不打架。
  - 两条路径都有用例覆盖：有 `agent.model` 时不得注册 `agent/request`；只有 `sessionController` 时必须注册并由它补出路由。

## [0.16.1] - 2026-11-05

### Fixed

- **兼容 DSH 0.2.2-rc.1：不再在 `agent/request` 里改模型路由。** 0.2.2 在调用该瀑布之前就固定了本步的 `provider`/`model`/`reasoningEffort`，监听器返回任何不同的值都会直接抛错、整轮请求失败（报错文案明确要求改用 `agent.model.select()`）。
  - `agentSetup` 在宿主自持模型选择（`sessionController.selectModel` 存在，0.2.1 起）时只保留 `system-prompt/assemble` 里的 `{{model}}` 变量注入，删掉 `agent/request` 监听器：路由和提示词都读同一份 `modelSelection` 投影，本来就不会分叉，多一层改写只会在投影与宿主 step selection 短暂不一致时把整轮打挂。
  - `applyModelOverride` / `setModelOverride` 在宿主自持选择时变成空操作，并丢弃历史遗留的内存覆盖——`/model switch` 主路径本来就走 `sessionController.selectModel`，遗留覆盖在 0.2.2 上只会触发上面那个抛错。没有 `sessionController` 的老宿主行为不变，仍走原来的内存覆盖。
- **修复 0.2.2 上新建会话第一句话就报 `agent "..." has no provider/model`。** 0.2.2 在 `preStep` 里、任何瀑布之前就要求 Agent 已有路由，而 `agent.model.current()` 只认已记录的 `model/selection` 或 `AgentOptions`（不回看日志里的请求头）。微信新建会话两样都没有，旧代码靠 `agent/request` 临时补路由，那条路正是上一条堵掉的。
  - `agentSetup` 现在会在会话完全没有路由时补写一条 `model/selection`：优先用会话最后一次请求头（恢复老会话时保住历史模型），否则回落到部署默认（与 GUI 新建会话一致）；已经有路由的会话不动。写的是宿主自己的 durable 记录，GUI 模型选择器同样看得到。
  - 恢复路径一并覆盖：重启后重新 resume 就会补上，之前建坏的空会话不必重开。

## [0.16.0] - 2026-11-04

### Changed

- **「静默」和「结论模式」合并成「工作步骤展示」三档。** 设置页「消息推送」里原来的两个勾选框换成一个下拉菜单：
  - **极简**（原「结论模式」）：跨轮次暂存，整条任务停下后只发一条最终结论；权限卡、提问卡、报错仍立即推送，`/flush` 立即取回。
  - **简洁**（原「静默」）：每轮只发最后一段回复，不推送「执行过程」。
  - **标准**（原两个都关闭）：思考与工具调用合并为「执行过程」，正文独立发送。

  配置从 `silent` / `finalOnly` 两个布尔合并为 `workSteps: "minimal" | "concise" | "standard"`，默认 `"standard"`。旧 `config.json`、插件行 `config:` 和旧 `state.json` 的 per-user `silent` 会在加载时一次性迁移，老用户不丢设置；旧键不再写回。`/status` 从「静默模式」「结论模式」两行变成一行「工作步骤」。

- **命令统一为 `/steps`，旧命令移除。** `/steps`（不带参数或 `status` 看状态）与 `/steps 极简|简洁|标准`（也接受 `minimal|concise|standard`）是唯一入口；旧 `/silent`、`/sl`、`/final`、`/fo` 不再解析，也不再出现在 `/help`、设置页和文档中，按未注册 `/xxx` 处理。`/flush`（`/f`）保持不变。

- 设置页「指令帮助」从 24 条命令减到 23 条；`/help` 一览的行数与字数随命令合并下降。

### Fixed

- **退出 App 不再卡 10 秒，DSH 桌面端的「立即重启安装」可以正常完成。** 根因是**插件的 dispose 根本没被调用**：`apply()` 返回的 `() => bridge.stop()` 在这个宿主的 cordis 里不会当成 disposer（它只认 `ctx.effect` 注册的清理函数），所以宿主那边「teardown 完成」了，微信长轮询却还在跑——一个活着的 socket 加上它背后的定时器，事件循环永远排不空，10 秒宽限期一到宿主被 SIGTERM，更新器据此判定「非干净退出」而拒绝安装（[#18](https://github.com/pan17/dsh-wechat/issues/18)）。现在清理函数同时挂到 `ctx.effect`（`stop()` 幂等，两种宿主都只会拆一次）。用真实桌面宿主实测：dispose 从「永不执行」变成 35 ms 完成，进程在 shutdown 请求后 216 ms 消失。

  顺着这条线还修掉了三处「就算 dispose 跑了也还会残留」的问题：

  - **打字指示器的 2 分钟兜底定时器没被清掉。** 每次 keepalive 心跳都会换一个新定时器，但 `typingActive` 存的是**第一个**句柄的快照，`endTyping` 清的是早已失效的那个，于是每轮超过 10 秒的对话都会留下一个被引用的 2 分钟定时器。现在改存可变盒子，`endTyping` 清的就是当前那个；打字相关的定时器同时 `unref`。
  - **扫码登录轮询不可取消。** `login()` 最长轮询 5 分钟，`stop()` 只中止长轮询。未登录时退出 App，插件会在 dispose 之后继续每 1.5 秒问一次网关。现在 `login()` 接受 `AbortSignal`，dispose / 登出 / 重新扫码都会中止上一次流程；被取消按「空闲」处理，不再在设置页闪一条「登录失败」。
  - **其余后台定时器统一 `unref`。** 跨会话提醒的 30 秒去重、`apiPost` 的请求超时，都不再能单独把进程钉住。dispose 时还会给「正在输入」的 CANCEL 一个 1 秒的有界等待，然后把仍挂着的打字请求 abort 掉。

  长轮询那条路径本来就是干净的（abort 会立刻销毁 socket），所以这次没有改它的行为；只是把 `sleep()` 在正常返回时漏掉的 abort 监听解绑了，长时间重连不会越积越多。

  排查用的一手材料：设 `DSH_WECHAT_TEARDOWN_DEBUG=1` 后，插件的启动 / dispose 会往 `<storageDir>/teardown.log` 写当时的 libuv 句柄快照（`Timeout` 带毫秒数），下次再遇到「进程不退出」可以直接照单抓药。

## [0.15.0] - 2026-11-02

### Added

- **`/fork`：按轮次分叉当前会话。** 这是 GUI 聊天页「轮次尾巴 → 分叉」按钮的微信入口：

  ```
  /fork                      # 每轮一行：提问简写 → 该轮最终回复简写，显示「共 37 轮」
  /fork list                 # 同上
  /fork list 50              # 最近 50 轮
  /fork list all             # 全部轮次
  /fork show 3               # 第 3 轮的完整提问与完整回复
  /fork switch 3             # 从第 3 轮末尾分叉，并把微信绑定切到新会话
  ```

  **和 GUI 走的是同一条链路，不是仿制品**：`switch` 直调宿主 `ctx.sessionController.fork({ sessionId, atSeq })`——就是 GUI 的 `forkAt()` 最终调到的那个方法；`atSeq` 传的是该轮 **`turn/end` 事件的 seq**，也正是 GUI 分叉按钮传的值。所以切出来的子会话是**一等会话**（自己的 Agent、`parentSession` header、同一工作区成员资格），`/s list` 和 GUI 侧边栏都看得到。

  轮次折叠逐字对齐宿主的 `turnOutline` 投影：`turn/start` 锚定一轮，该轮**第一条**人类提示词是提问（同轮后续 steering 不覆盖），每条助手消息覆盖草稿、`turn/end` 提交为该轮回复，注入类系统消息不进轮次。区别只在于这里保留**全文**并额外记下 `turn/end` 的 seq——投影只给 50/120 字预览，既满足不了 `show` 的「完整」，也拿不到 GUI 的切点。

  编号是列表行号（与 `/s list` 一致），窗口只影响显示不影响解析：`/fork show 25` 在只显示 20 行时照样能到第 25 轮。`list` 的窗口语法直接复用 `/s list` 的 `parseListLimit()`，所以 `all` / 数字 / `all 5` 行为逐字相同；详情因此单独占 `show`——`list 5` 永远是「看 5 行」，不会和「看第 5 轮」混淆。

  两个边界：**只允许从已结束的轮次分叉**（进行中的轮次标 `（进行中）` 并拒绝 `switch`）；**比 GUI 宽一点**——GUI 的分叉按钮在「该轮没有助手文字」时是灰的（按钮挂在助手气泡上的 UI 约束），微信照常允许，因为「从一轮被打断的地方重来」正是这个功能最有用的场景。分叉成功后自动切到新会话（等价于 GUI 自动打开它），原会话仍在 `/s list` 里；失败一律**不改绑定**，按宿主错误码（`session/not-found` / `session/fork-unavailable` / `session/migration-required` / 宿主无 `fork`）回中文原因。标题按宿主 `increasedForkTitle()` 递增一次（`标题` → `标题 (1)`），否则父子会话会同名。

  新增 `tests/fork-command.test.ts`（38 条）：解析与窗口语法、五种非法形式、`isBypassSlashCommand` 与 `LOCAL_COMMAND_NAMES` 接线、别名碰撞守卫、折叠的八种形状、冷会话回退、两种渲染，以及「传的 `atSeq` 恰好等于该轮 `turn/end`」「失败不改绑定」「打错只回用法、零转发」。`/help` 一览因此多两行（实测 1954 字 / 56 行），行数上限随之从 55 抬到 56；`/history` 那条只有一个 `all` 开关的子命令行顺手删掉（`usage` 与示例里都写着，`/skill list` 一直是同样处理）。

### Changed

- **`/history` 改成按轮次回看，与 `/fork` 共用同一套折叠。**

  ```
  /history                      # 最近 5 轮：提问 → 该轮最终回复，末轮全文
  /history list 10              # 最近 10 轮
  /history list all             # 全部轮次
  /history show 3               # 第 3 轮的完整提问与完整回复
  ```

  每轮只留「该轮第一条人类提示词 + 该轮最终回复」，**过程中间的助手消息不再出现**——旧版一条助手消息一行，一有工具调用就被撑成十几行，读起来像日志而不像对话。窗口永远以最新一轮结尾，所以最后一轮整块打印完整提问与完整回复（旧版只保证「最近一条助手回复不截断」），前面的行按 30/50 字加 `…`；`show` 同样不截断，超长输出走 `splitText` + `/next`。轮次来自 `ops.readSessionTurns()`，与 `/fork` 逐字同源，所以两个命令的编号永远一致，`/history show 3` 和 `/fork show 3` 是同一轮。

  **两处破坏性变化**：`/history all` 不再是「含系统消息」（现在是「全部轮次」，与 `/fork list all` 同义）；裸数量 `/history 10` 不再接受，改写 `/history list 10`。两者都按「打错的本地命令」回用法提示，**不转发给 agent**。20 条上限一并取消——窗口由 `list <数量>` / `list all` 显式指定，与 `/s list`、`/fork list` 同一个 `parseListLimit()`。

  压缩检查点 / 插件上下文 / goal 续跑这类注入消息**不再有任何展示入口**（`all` 现在是窗口关键字）。这与 GUI 侧边栏一致：`turnOutline` 只列 `source.kind === "user"`，它们不是你说过的话。内部随之删掉 `DshOps.getSessionHistory()` 与扁平的 `HistoryEntry`——`/history` 是它们唯一的消费者。

  三份测试（`tests/history-command.test.ts` 解析、`tests/history-truncation.test.ts` 渲染与桥接、`tests/history-provenance.test.ts` 注入消息不进提问 + 冷会话读 `readSession` 而非压缩后的 surface）钉住以上行为；`/help` 一览仍是实测 1954 字 / 56 行（`/history` 不印子命令行，否则会顶过 2000 字上限）。

- **`/history` 与 `/fork` 的每一行都带两个时间。** 提问取人类 `user/message` 的事件时间（`promptTime`），回复取 `turn/end`（`replyTime`）；以前只有一个时间、而且被 `turn/end` 覆盖，所以「👤 你 · 50 分钟前」印的其实是**回复**的时刻——一轮跑了 19 分钟，用户那句话就被写成 19 分钟之后。现在简写行两边都带（`👤 50 分钟前 · 提问… → 🤖 31 分钟前 · 回复…`），详情与末轮整块同样是 `👤 你 · 时间` / `🤖 助手 · 时间` 各一行。时间放在文字**前面**：预览以 `…` 结尾，后面再挂时间会读成句子的一部分。进行中的轮次没有回复时间，那一侧直接省略，不打印「未知时间」。

- **「已知限制」补上第三条：出站语音气泡不可渲染。** 设置页底部的告警盒（摘要随之变成「3 条微信平台限制」）与 README 新增的「已知限制」一节都写明：bot 发的语音条会被微信客户端整条丢弃——服务端返回成功、审计也记成已发送，手机端却连占位都没有，所以音频一律当普通文件发；入站语音不受影响，微信会自动转成文字，DSH 端无需再配语音处理。issue #17 的 8 组实验结论一并记进 `docs/DEVELOPMENT.md` 的「已知边界」，并注明**不要**把 `.silk` 或音频扩展名加进 `mediaTypeForFile()` 的 VOICE 分支：那不会报错，只会静默丢消息。README 开头「收发语音」的措辞也相应改为「语音自动转文字」，不再暗示能发出语音条。

### Fixed

- **`/history` 与 `/fork` 的输出在桌面微信里不再黏成一段。** 微信一旦把这条消息当 markdown 渲染（回复里出现一个 `**加粗**`、一个表格或一个行内代码就够），单个换行就是**软换行**、渲染成**空格**：`🤖 助手` 黏在回复上、`看全文: /history show 2` 黏在回复最后一行。现在块与块之间统一用空行（段落分隔在「纯文本」和「markdown」两种渲染下都成立），`/history list`、`/history show`、`/fork list`、`/fork show` 一起改；代价是每块多一行。

- **启动日志里的扫码页地址不再写死 `3080`。** 插件的路由挂在 DSH 自己的 web 服务上，端口在 listen 时才确定（3080 只是「该端口空闲」时的默认值），而日志印的是固定字符串——端口一变，那行地址就打不开。现在调宿主 `webServer.getOrigin()` 取实际绑定的 origin，取不到（尚未 listen）时退回打印 `<DSH 地址>/wechat/qr`；README 里同样写死的地址一并删掉，只留「设置 → WeChat」这条主路径。

- **扫码登录失败时不再只显示一句 `fetch failed`。** 拿二维码或轮询扫码状态时，只要请求没走到微信服务器（DNS 失败、连接被拒绝、超时、连接中断），报错统一为「网络异常，无法连接微信服务器，请检查网络后重试」，原始错误仍挂在 `cause` 上供排查。服务器有明确答复的 HTTP 错误照旧显示 `HTTP <状态码>: <响应内容>`。

## [0.14.0] - 2026-10-26

### Added

- **「完整显示任务完成回复」：跨会话任务完成提醒可以带全文。** 以往一个别的会话做完，微信只收到一句 `✅ 任务已完成` 加该会话最后 80 字的引用摘要——够知道「做完了」，但想知道**做成了什么**还得 `/session switch` 切过去。设置页「消息推送」新增一个勾选框（默认**不勾**），勾上之后完成提醒里带上该会话这一轮回答的**整段正文**，不截断；不勾就还是现在这样的一眼摘要。
  - **默认关**：升级后行为与之前完全一致（`defaultConfig()` 里 `notifyTaskFullReply: false`，且 `tests/cross-session-notify.test.ts` 直接断言了这一条），因为长回答会占掉微信一个窗口里 10 条消息的额度，那是所有普通回复共用的。
  - **只决定展示多少，不决定发不发**：`notifyTaskEvents` 关闭时这个开关不产生任何提醒（勾选框在设置页也置灰，值仍随保存提交，重新打开不丢选择），`/status` 的 `• 完成提醒内容` 一行同样只在提醒开启时出现——不展示一个当前不起作用的设置。
  - **脱敏口径按内容量分开**：摘要仍走 `maskSecrets`（含通用 hex/base64 规则，摘一段话时够安全）；全文改走新增的 `maskCredentials`，只掩 API key、JWT、云访问键、`Bearer <token>` 这些**确定是凭证**的形状。原因是 `maskSecrets` 的通用规则会把回答里每个 commit SHA、文件摘要都换成 `***`——那正是它自己文件头警告过的误伤。全文也不再逐行加 `> ` 引用（出站 markdown 过滤把行首 `>` 当标记吃掉），改为空行分隔，正文按原样呈现。
  - `/status` 在提醒开启时多一行 `• 完成提醒内容: ⚪ 全文｜摘要`；`/notify status` 也会标出 `full（完成提醒带全文）`／`summary（完成提醒带摘要）`。新增 9 条行为测试（`tests/cross-session-notify.test.ts`）：默认仍是摘要、勾上后头/中/尾全在、2000 字不截断、SHA 不被误掩、真凭证照样掩、提醒关闭时全文开关不复活提醒、`/status` 与 `/notify status` 两种状态、以及经设置页那条 `ConfigStore` 通道的持久化与垃圾值拒绝；另加 4 条 `maskCredentials` 单测（`tests/redact.test.ts`）与 1 条设置页接线守卫（`tests/client-panel-wiring.test.ts`）。

- **`/skill`：查看当前会话的技能。** 微信没有 GUI 的 `/` 补全面板，所以给一个只读的入口：

  ```
  /skill          # 列出技能：编号 + 一句话说明
  /skill 2        # 看第 2 个的详细说明
  /skill office   # 按名字看详细说明
  ```

  **它不执行技能**——执行本来就有通道：直接把 `/技能名` 发出去（例如 `/office 把这份报告转成 PDF`），宿主 `dsh-tool-skill` 会在 `agent/pre-step` 扫到手势并自己注入技能说明，与 GUI 里在输入框打 `/技能名` 完全同一条链路。所以 `/skill` 不做标签拼装、不做暂存、没有一次性状态、不需要 `/skill off`；列表和详情里都会直接写「要执行就发 `/技能名`」，避免用户以为 `/skill 1` 会替他跑起来。

  技能目录优先读 `ctx.sessionSkillCatalog`（GUI 的 `/` 补全同源，按会话的 cwd 与 preset 决定可见层，且不会为列技能而唤醒冷会话），缺失时退回 `ctx.skills.list`；**不跨轮缓存**，因为技能是文件，缓存一份过期编号表正是 `/skill 3` 指错技能的原因。编号按上一次列表的行号解析，越界直接报范围；名称先精确匹配（`/skill office` 选中的是 `office`，不是 `office-docx`），前缀命中多个时列出候选而**不猜**。带任务的行（`/skill 1 帮我做这个事`）只回用法、不转发——静默丢掉后半句是最坏的选择。

  一个真实边界写在列表里：**技能名与命令重名时**（比如某技能叫 `help`），直接打 `/help` 会被当成命令执行而不是手势，这时先发 `/raw once` 强制透传再发 `/技能名`（用 `once` 而不是 `on`：只放行下一条就自动回到「命令优先」，不会为一个偶尔撞名的技能留下一个不再响应命令的模式）。详情页只给描述、适用场景、来源路径，**不拼**「发 /<技能名> 你的任务」那种执行提示——技能名在别的技能里常是子技能名，拼出来的命令未必是用户想执行的那条。新增 `tests/skill-list.test.ts`（29 条）覆盖解析、编号/名称解析、越界与歧义、列表渲染、两种 invocation 形状，以及「`/skill` 之后零转发、零暂存」。

- **`/raw`：强制透传，网关完全不拦截。** 开启后每条消息——包括 `/xxx` 斜杠命令和紧跟在后面的文本——都原样转给 agent，bridge 不再接管：原生命令注册中心、本地命令表、`/help`、用法提示、未知命令提示、待处理卡片全部让开。用于「这一行 `/whatever` 我就是要让模型自己看」的场景（粘贴提示词、agent preset 自己的指令语法、bridge 不拥有的命令文法）。

  ```
  /raw on      # 之后每条消息都原样转发，斜杠前缀保留
  /raw once    # 只透传下一条，然后自动关闭
  /raw off     # 关闭
  /raw         # 查看当前是否在透传（同 /raw status）
  ```

  三个刻意的边界：**①透传期间 `/raw` 本身仍然有效**——开关如果在聊天里关不掉就是陷阱；**②不写入 `config.json`、重启必然关闭**——运维重启插件时无法知道机器人当前是不是聋的；**③`/raw once` 用完自动回位**——常见需求是「就这一行」，留着一个「机器人不再响应命令」的模式是隐患。`/status` 在开启时多一行 `• 强制透传: on（命令不再拦截）`（warning 色），armed 的一次性透传显示 `once（下一条）`。新增 `tests/passthrough.test.ts`（21 条）逐条钉住「十种原本会被拦截的行，透传后都是零回复 + 一次原样转发」，以及 once 自动回位、卡片不被吞、重启后关闭。

- **`/status` 末尾新增 `[后台任务]` 段：当前会话的后台任务。** 数据来自宿主 `ctx.jobs`（就是 `job_list` / `job_output` / `job_kill` 那一套），输出总数与正在运行的具体任务：

  ```
  [后台任务]
    • 🟢 共 3 个 · 运行中 2 个
      ▶ bash · npm run build（已运行 2m）
      ▶ bash · vitest --watch（已运行 30s） · 编译中
  ```

  **口径只算当前会话**：`jobs.list(sessionId)` 本身按 owner 围栏（宿主只返回调用方自己的 + 无主的），bridge 再按 `owner === sessionId` 过滤一遍——别的会话的任务、以及不属于任何会话的无主任务，都不计数也不展示。`running` 与 `stopping` 都算运行中（还在收尾，用户需要看见）；按开始时间升序（跑得最久的排最前）；最多列 5 条，其余合成「… 另有 N 个运行中」。**一个任务都没有时整段不出现**——`共 0 个` 只是占位噪音，`[后台任务]` 这个标题下没有任何任务就不该占一行。有任务但都不在跑时才出一行 `⚪ 共 N 个`（「攒了几个没在跑」是有用的信息）。没有 `jobs` 服务、未绑定会话、或 `jobs.list` 抛错时同样整段省略（不会显示成 0 个，也不会出现「未挂载」），`/status` 永不因此失败。

### Changed

- **`/preset switch` 改成切「当前会话」的 Preset，新增 `/preset default` 改新会话默认。** 以前这两个动作是同一个命令，而且是同一个**后果**：`/preset switch cordis` 不管用户想干什么，都把 `agent-preset-registry.selectedDefault` 写掉——也就是这台 DSH 之后**每一个**新会话的默认预设，因为一条微信消息改了全局设置。现在按作用域拆开：

  ```
  /preset switch 2         # 切当前会话（第一条消息之前才行）
  /preset switch cordis    # 按名称切当前会话
  /preset default cordis   # 改新会话默认，写入 DSH 设置，与 GUI 同步
  /preset default          # 只读：新会话用哪个预设
  ```

  `switch` 走宿主自己的 `agentPresets.select`（GUI 预设选择器同一条调用），既重绑当前 Agent 的组成、也追加持久化 `agent-preset/selected` 事件，所以重启恢复后仍是新预设，`/s list` 与 `/status` 立刻显示新值；**不再碰设置文档**。DSH 的约束（预设只在会话第一条消息之前可改）现在被如实报出来，而不是含糊地记成「下个新会话生效」：已开始的会话回「当前会话已经开始，Preset 不能再改…先发 /s new 新建会话」，判定用宿主自己的谓词 `sessionProjections.stateOf(session, "turnBoundary")`（`openTurnStartSeq !== null || lastTurn > 0`），旧宿主没有该投影时回落到事件日志。`default` 反过来只管设置文档，与当前会话无关——会话已经在跑也照样允许，回复里会补一句「当前会话仍是 X，/s new 后生效」。`/preset status` 相应分两行报「新会话默认」与「当前会话」，`/preset list` 分别标 `◀ 新会话默认` / `◀ 当前会话`。`tests/preset-switch.test.ts` 重写（26 条）钉住两侧的边界：`switch` 零设置写入、`default` 零会话切换、已开始的会话被拒绝、宿主仍抛 `agent-preset/locked` 时如实报锁。

- **打错的命令不再转发给 agent，只回用法。** 以前 `/s lsit`、`/workspace swich 2`、`/model foo` 这类行会先回一句用法，**然后照样转发给模型**——agent 对一句用户根本没打算说的话作答，错误命令进了 transcript，后面每一轮都得绕开它。现在只要能认出这是 bridge 自己的命令（`/s`、`/workspace`、`/model`、`/perm`、`/p`、`/reasoning`、`/enter`、`/notify`、`/silent`、`/status`、`/history`、`/at` …）而这一行没解析成功，就只回提示并停下：

  ```
  ⚠️ 没看懂「/s lsit」——这条消息没有转发给 agent。
  用法: /session list [current] [all|数量] | switch [current] <n> | new | status | pin [编号] | unpin [编号]
  例: /s list、/s switch 2
  发 /help s 看全部例子。
  ```

  覆盖四种以前漏掉的情况：**子命令写错**（`/s lsit`）、**参数不对**（`/model foo`、`/reasoning high` 少了 `switch`）、**少打空格**（`/workspacelist` 回「是 /ws list 少了空格吗？」）、**名字本身打错**（`/stauts` → 「没有 /stauts 这条命令，你是想发 /status 吗？」；`/sessoin list`、`/modle foo`、`/models` 同理）。名字纠错守得很紧：输入 ≥5 字符、候选 ≥4 字符、编辑距离 ≤2、且最近候选唯一——所以 `/plan`、`/goal`、`/foo` 这类短名一动不动，照旧转发。`/help` 不印的长拼写（`/permission bogus`、`/busy bogus`、`/watch bogus`、`/wxprompt bogus`）按最短拼写 `/perm`、`/enter`、`/notify`、`/surface` 回用法。真没人认领的名字（`/nope`）行为不变：提示 + 转发，因为未注册的原生命令可能是一句想让模型读懂的话。新增 `tests/mistyped-command.test.ts` 钉住「只回用法、零转发」，并逐条断言每个 parser 认得的写法不会被误判。
- **打错的命令还会绕过待处理卡片。** `/s lsit` 落在提问/权限卡等待期间时，以前会被当成卡片的自由文本答案提交（一个笔误，两处损失）。现在打错的命令也走 `isBypassSlashCommand`，卡片原样保留、用户拿到用法提示。
- **`/history abc`、`/at nope` 的用法回复补上「这条消息没有转发给 agent」**，与其它命令同一措辞，用户不用猜这句话到底发没发出去。
- **`/help` 结尾那句改为「已列出的命令写错子命令时只回用法，不转给 agent。」** 原文「其他 /xxx 会作为文本转给 agent」在新行为下已不准确。

- **`/status` 的「会话级状态」可以选简洁或详细，默认简洁。** 新增配置项 `statusMode`（`brief` / `full`）：

  - **简洁（默认）**：只显示 `[模式]`（plan / goal / subagent / todos）与新增的 `[后台任务]`。
  - **详细**：0.13 那四段（`[模式]` / `[用量与统计]` / `[会话]` / `[其它]`）全部照旧，再加 `[后台任务]`。

  **只影响这一段**：上面的工作区、会话、Agent、待处理、Preset、模型、上下文、权限、静默、结论、打字合并等行两种模式完全一致，随时都能读到 bridge 自己的状态。切换方式与 `/silent` / `/final` 一致——微信发 `/status brief` / `/status full` 立即生效并写入 `config.json`（重新扫码仍保留），设置页「消息推送」组里的「状态详细程度」单选与它同一个值；`/help` 与设置页「指令帮助」同步补上这两个写法。手改 `config.json` 写非法值（`"verbose"`）在加载时丢弃，回落 `brief`。

### Removed

- **`/status` 里两句每看一次都要读一遍的括注去掉了。** 白名单关闭时原来写 `🔴 关（首位给你发消息的人会成为绑定对端）`，现在只留 `🔴 关`——🔴 已经说明「这是个需要留意的状态」，而「首位发消息的人会绑定」是安装时的规则，写在 `DEVELOPMENT.md` 里比印在每次 `/status` 上合适。审计日志那行同理：`（按 1 MiB 轮转为 .1）` 删掉，只留路径，轮转策略文档里有。两行都保留原本该有的信息（状态标记、可定位的文件路径），只是不再夹带说明文。

- **切换会话 / 新建会话后的提醒补上「预设 · 模型 · 思考等级」。** 这几条回复原来只说切到了哪个会话、Agent 什么状态，而切换真正改变的是运行配置——用户想确认落在哪套配置上，还得再发 `/status`（或 `/preset status` + `/model status` + `/reasoning status`）三趟。现在固定多一行：

  ```
  ✅ 已切换到会话 目标会话（session-target） — C:\work，Agent idle。
  • 预设: 创造模式 · 模型: deepseek/deepseek-reasoner · 思考等级: 高
  ```

  覆盖 `/s switch`、`/s new`（复用空白 / 已在空白 / 新建 / 原会话损坏四种分支）、`/workspace switch|add`（切工作区会连带换会话）。预设优先取该会话的 live 值（与 `/status`「当前会话 Preset」同源），无记录回落部署默认；模型走 `/status` 同一条优先级链；思考等级取适配器自己的中文名，未设置写「默认」而非留空。三段各自独立降级，任何一段查不到都不影响其余两段和回复本身；没有绑定会话时（工作区下无可见会话）整行省略，不猜默认值。

## [0.13.3] - 2026-10-22

### Fixed

- **设置页每个字段的 `?` 悬浮时不再出现两遍提示。** `HelpTip` 同时设了 `title` 和 portal 到 `body` 的 `wx_help_float` 气泡，鼠标一放上去，浏览器自带的原生提示（贴着光标）和自定义气泡（贴在下方）一起弹出、互相压住，同一句话读两遍还看不清。现在去掉 `title`，只留自定义气泡；可访问名仍由 `aria-label` 提供，读屏行为不变。`tests/help-catalog.test.ts` 新增一条断言钉住 `?` 上不再出现 `title`。

### Changed

- **`重新扫码` / `退出登录` 旁的说明改成安装提示**：原「重新扫码会清除本地 token；退出后需重新扫码」→「新安装或者更新本插件后，建议重启DSH再使用」。前者在按钮已经写明动作之后又复述一遍，后者回答的是用户真正会问的问题——更新完要不要重启。

## [0.13.2] - 2026-10-21

### Fixed

- **裸 `/model`、`/s`、`/ws`、`/p`、`/perm` 不再回「⚠️ 未知命令 /model，已作为文本转发给 agent」。** 这些名字就印在 `/help` 一览里，回「未知命令」等于当场否认自己刚说的话，而且还会把命令当聊天发给模型。根因是五个 parser 只匹配「子命令 + 参数」的形状，裸形式返回 `null`，于是掉进未知命令分支。现在它们与 `/reasoning` `/enter` `/notify` `/surface` 对齐，裸形式一律报状态。
- **已文档化命令的参数写错，回该条的 `usage` 行而不是「未知命令」。** `/model foo` 里的 `/model` 不是未知命令，只是参数不对——新增 `commandUsageHint()`，按 catalog 的 `usage` 回答。真未知的名字（`/nope`）仍然走原来的未知命令提示与转发，行为不变。
- **`/help` 后面的一切都当命令名，解析不到也不转发。** 之前 `/help fuck` 回「⚠️ 未知命令 /help」，`/help me write a test` 甚至被当成聊天发给模型——用户明摆着在求助，这两种都是答错。现在 `/help fuck`、`/help nope`、`/help me`、乃至整句 `/help me write a test` 一律回 `⚠️ 没有 /xxx 这条命令，下面是全部命令：` + 完整一览，**不转发给 agent**。理由：`/help` 是「查帮助」这个动词，以它开头的行不是聊天；`man` 对不存在的页也是报错 + 自己的用法，不是把词忽略掉。`detectUnknownSlashCommand` 同步跳过所有本地命令名，所以任何已文档化的名字都不会再被叫「未知命令」。
- 新增 17 条测试（`tests/help-topic.test.ts` 的「a documented command never answers 未知命令」一组）：15 个裸命令逐一断言不回「未知命令」且不转发给 agent、`/model foo` 回用法、`/nope` 仍然报未知；外加 `/help nope` / `/help fuck` / `/help me write a test` 都回「没有这条命令」+ 一览且不转发。
- 设置页「指令帮助」里的 `/help` 条目同步补上 `/help <命令>`：说明改成「查看指令清单与示例」，示例加了 `/help s`（该命令的全部例子）与 `/help merge`（写全名也一样），不再只是三个等价的裸别名。

### Changed

- **微信 `/help` 改成两级：一览 + 按需看例子，等宽表格排版。** 之前 `/help` 是一张 26 行 1523 字的语法表（`list | switch <路径|编号>`），全是占位符，不认识 workspace / preset 的人读不下去。现在：
  - **`/help` 只出一览**（44 行 / 1514 字）：代码块里每条命令一行 `/命令 (简写)  说明`，多子命令的命令下一行列出**全部**子命令（`/s list`、`/s list current`、`/s switch`、`/s switch current`、`/s pin`…）。扫一眼就知道有哪些命令、各自能干什么。`list current` / `switch current` 是 `/session` 的独立形式（只看当前项目的会话），过去在 `subcommands` 里被 `list` / `switch` 吞掉，一览里根本没有它们——现在单独列出。
  - **`/help <命令名或简写>` 出该条的例子块**：`/help s` 与 `/help session` 输出完全相同，内容是 `/session` 的 11 条示例，每条一行 `/s list  最近 20 个会话（📌 为置顶）`。95 条示例一条不少，命令集合与设置页「指令帮助」同源（同一个 `src/help-catalog.ts` 渲染）。
  - **一套措辞，简单但不口语**：`summary` / `note` 是面板与微信共用的唯一文案。原来的写法偏口语（「别憋了，现在就把暂存的结论发给我」「换脑子、调想多深、定它能动你哪些文件」），在面板里显得随意、在等宽表格里更读不下去。全部改写成说清「做什么」的中性短句（「立即发送暂存的结论」「选择模型、设置推理等级、设定可读写的文件范围」），`summary` ≤ 40 字、`note` ≤ 30 字。历史上曾为微信单独加过 `terse` 字段，随后合并回一套——维护两份同义文案只会漂移。
  - **表格放进代码块**：微信气泡不会横向滚动，长行只能折行，而折行会落在反引号中间，把一条可复制的命令劈成两半（`…（编号看 /` + `s list）`）。代码块是客户端那个**可横向滑动**的等宽框，所以表格整体包在 ``` 里，并按显示宽度对齐（中文算 2 列）。
  - **文案不再手写**：`formatHelp()` / 新增的 `helpTopicBlock()` 都从 `helpCatalog()` 生成，微信端与设置页改一处两边同时变。
  - **别名只留简写**：`s` / `ws` / `p` / `sl` / `fo` / `f` / `mg` / `md` / `h` / `?` 保留；`permission` / `busy` / `watch` / `notice` / `wxprompt` 从帮助里去掉（parser 照常接受，只是不再显示——`/notify (watch, notice)` 会被读成三条命令）。子命令行也统一用简写。
  - **`/help <命令>` 只认已文档化的命令**，但解析不到时仍然是帮助请求：`/help nope`、`/help fuck`、乃至整句 `/help me write a test` 都回「没有 /xxx 这条命令」+ 完整一览，不转发（详见 `### Fixed`）。bare 命令（`/s`、`/silent`、`/merge`…）语义**完全不变**，展开例子只有 `/help <命令>` 一个入口。
  - `tests/help-catalog.test.ts`（36 条）、`tests/help-topic.test.ts`（27 条）守住：一览含全部子命令（含 `list current` / `switch current`）、别名必须比命令名短且不是另一条命令的全名、每条示例与其说明都出现在对应例子块里、代码围栏成对（折行问题不会悄悄回来）、`summary` ≤40 字 / `note` ≤30 字、已文档化的名字永远不回「未知命令」、`/s list` 与 `/silent` 不被劫持、一览 ≤2000 字 / 块 ≤550 字、Markdown 过过滤器不变形。

- **设置页「指令帮助」改成独立的说明书，不再是 `formatHelp()` 原文。** 此前点开它渲染的是微信 `/help` 那份语法表（`list | switch <路径|编号>`），21 条命令挤在一块等宽文本里，不认识 workspace / preset 的人读不下去。现在：
  - 新增 `src/help-catalog.ts` 作为**用户向文案的单一来源**：21 条指令各一句简短说明 + **95 条能直接照抄的示例**（每个子命令至少一条——`/session` 从 3 条补到 11 条，`/at` 7 条，`/workspace` 6 条），按 6 个用途分组。经 `/wechat/api/help` 的 `catalog` 字段下发；同一响应的 `text` 现在也是这份文案渲染的一览（见上一条），微信端与设置页同源。
  - 面板：顶部一句说明 → 搜索框（按指令名 / 别名 / 说明 / 示例内容过滤）+ 全部展开/收起 → 分组列表 → 页脚。每条命令一行，行尾 **?** 悬浮出前 2 条示例并提示「共 N 条示例，展开查看全部」；点整行或直接点 ? 展开**全部**示例（手机上没有 hover，点必须也能用）；每条示例点击即复制，显示「已复制」。展开状态记在 `dsh-wechat/help-open`，重开页面还在。
  - 老宿主（响应里没有 `catalog`）自动退回原来的纯文本面板；请求失败显示原因 + **重试**，不再是一片空白。
  - 顺手把设置页 21 条字段 **?** 与 6 段分组说明也改写（先说会发生什么，再说默认值），技术标识符仍留在右侧 `code` 里。
  - 修掉一个被新测试挖出来的旧 bug：`/h` 一直是 `/help` 的文档化别名，却不在 `LOCAL_COMMAND_NAMES` 里——`tryNativeCommand` 先于本地分支执行，宿主若注册了同名 `h` 命令会把它悄悄抢走。
  - `tests/help-catalog.test.ts`（现在 36 条）守住四件事：与 `/help` 的命令集合完全一致（漏写一边就红）、每个子命令都有示例、每条 `command` 示例都能被 bridge 真正识别、文案不含术语与 `<…>` 占位符。

## [0.13.1] - 2026-10-20

### Changed

- **附件交付默认改成纯路径，「以 @引用 方式交给 AI」改为默认关闭。** 0.13.0 把这个开关默认打开了，理由是 chip 更好看；但 `@路径` 只有在宿主挂载了 `dsh-file-reference` 时才被解析成可点开的引用，没挂载时气泡里就是一行裸 `@C:/…`——比路径难读，还容易让人以为坏了。路径写法在任何宿主上都能正常阅读，所以默认回到路径，chip 变成显式选择（`/media at` 或设置页「图片与文件 → 以 @引用 方式交给 AI」）。两种措辞交给模型的都只是指针，文件内容仍然永不内联。已经保存过该键的 `config.json` 不会被改动：显式存着 `true` 的继续用 `@引用`。

## [0.13.0] - 2026-10-20

### Added

- **`/at` —— 微信端的 `@会话` / `@文件` 引用。** GUI 输入框里打 `@` 会弹补全、选中后插入一个原子引用 chip；微信没有输入框，这个能力此前**完全缺失**：想在微信里让 agent 看看「另一个会话聊了什么」或「某个文件写了什么」，只能手工把会话 id 或路径贴进正文，而会话 id 贴进正文对模型毫无意义（模型看到的是 `session-xxxx`，不是那段对话）。现在 `/at` 补上这条链路，走的仍是宿主自己的引用管线：
  - `/at s <编号|关键词>` —— 引用**其它会话**。编号与 `/s list` / `/s switch` 完全同源（优先复用最近一次列表快照，否则全量列表）；关键词优先交给宿主自己的 `listCandidates`（按工作目录亲缘排序、标题只读投影，不折日志），没有 live agent 时退回按 title / cwd / id 扫 `/s list` 行，两条路径的匹配字段集刻意一致。多命中时列出候选让人指定而不是猜。登记后下一条消息带宿主规范的 `@[标题](dsh-session:<base64url>)`，`@deepseek-ai/dsh-session-reference` 在 `agent/pre-step` 把它改写成可读的 `@标题` 并紧随一条 `## Referenced sessions` 快照——与 GUI 的 `@会话` 是**同一条链路**，不是复制品。
  - `/at f <路径>` —— 引用**文件或目录**。相对路径从当前工作区解析，也接受绝对路径（工作区之外同样可用：`@文件` 是给模型的指针，不是 bridge 自己去读，宿主 `FILE_REFERENCE_PROMPT` 明确写了「绝对路径指代宿主机上的文件或目录」）；目录自动带尾斜杠，含空格的路径自动写成 `@"a b.txt"`（也可直接 `/at f "a b.txt"`）。模型看到的是 `@路径` 文本，`dsh-file-reference-local` 的提示词负责让它调用 `read` 而不是假装读过。路径两端的不可见格式字符会被剥掉（从资源管理器复制常带 U+202A，而 `trim()` 不处理它们，一个前导 U+202A 就足以让 `path.isAbsolute()` 返回 false，把 `C:\…` 当成相对路径解析）；中文输入法的弯引号 `“…”` 与 ASCII `"…"` 同样接受。
  - `/at` 查看暂存（编号列表 + 上限）、`/at rm <编号>` 移除、`/at clear` 清空；`/status` 在**有暂存时**多一行「引用暂存」，没有则一行不加。
  - **暂存式而非立即发送**：命令只登记，引用落在**下一条**投递给 agent 的消息上（打字合并开启时落在合并后的那一批），投递成功即清空。这样路径里的空格、正文从哪开始都不需要额外分隔符，也不会出现「引用发出去、正文还没想好」。引用块**跟在正文之后**：宿主 `dsh-session-title` 用首条用户消息的**开头**生成会话标题（确定性 fallback 取前几个词），前置的 `@[标题](dsh-session:InNlc3N…)` 会把新会话标题写成 base64；而宿主的 mention 解析与位置无关，放后面不影响展开。引用块还**以换行开头**（`MENTION_BLOCK_BREAK`）——不是排版偏好，是 GUI 拼接块的方式决定的硬需求，见 `### Fixed` 的「`@文件` 在 GUI 里点不开」条目。
  - **可预见的失败全部挡在 `/at` 阶段**，因为宿主的引用失败是**整轮终止**：引用自己（`SESSION_REFERENCE_SELF_REFERENCE`）、第 4 个会话（`SESSION_REFERENCE_TOO_MANY`，上限与宿主 `MAX_REFERENCES = 3` 对齐）、宿主未挂载 `dsh-session-reference`（mention 会被当普通文本转发，模型只看到 base64 串）——三种情况都在登记时拒绝并说明原因，代价是一条回复而不是用户整段 prompt。路径含引号/控制字符的路径同样当场拒绝；找不到路径时给出相近候选（优先用 `ctx.fileReferences`，没有 live agent 时退回目录列举）。
  - 暂存只在内存里，**不写 `state.json`**：一条引用是「这一次」的意图，重启后大概率已不是同一件事；另有 10 分钟 TTL，登出 / 重新扫码 / 换绑整表清空（引用属于上一个对端）。agent 创建/恢复失败时**不清空**，重发正文即可，不必重新 `/at`。
  - 接线与既有本地命令一致：`parseAtCommand` / `isAtCommandAttempt`、卡片 bypass（有待处理卡时 `/at` 照常执行，且参数写错也是回用法而不是被当成卡片答案）、`LOCAL_COMMAND_NAMES` 去重（同名原生命令抢不走）、`/help` 与设置页「指令帮助」同源。
- **`src/bridge/at-refs.ts`** —— mention 渲染层（纯函数，零依赖）：`encodeSessionReferenceUri` / `formatSessionMention` / `formatFileMention` / `buildMentionBlock` / `normalizeAtTarget` / `hasInvisibleMarks`。与宿主 `dsh-session-reference` 的 URI 编解码、`dsh-file-reference` 的 grammar 逐字对齐；唯一有意的差异是目录**闭合引号**（宿主在补全过程中输出未闭合的 `@"dir/` 以保持菜单下钻，微信没有菜单，发出去的是成品文本）。

- **图片/文件与文字合并发送（`mediaMergeEnabled`，默认关闭）；附件交付措辞可选 `@文件` 引用 / 纯路径，但两者都只给指针，不再内联内容。** 此前微信端的图片/文件**永远是自己一轮**：它到达时会先把打字合并缓冲里的文字冲刷成一轮，再自己作为一轮进 agent，于是「截图 + 这个问题怎么看」要烧掉两轮，而 agent 在那一轮里只看得到图、看不到问题——回答的往往是它自己猜的意图。设置页新增第 6 组「图片与文件」：
  - **合并（`mediaMergeEnabled` / `mediaHoldMs`）** —— 开启后，**不带文字说明**的图片/文件/视频先暂存，用户随后发来的**那一条文字**到达时，两者合成**一条 prompt、一轮对话**交给 agent（文字在前、附件在后）。设计要点：
    - **文字必须在首块**。宿主 `dsh-session-title` 用首条用户消息里**所有** text 块拼标题（确定性 fallback 取开头几个词），若把 `[收到图片] @C:/…`（或 path 模式的 `[收到图片] 文件已保存到: C:/…`）放在前面，新会话标题就变成那个路径——与 `/at` 把 mention 追加在正文之后是同一个理由。
    - **下载推迟到真正投递时**。暂存只记 `WeixinMessage`，flush 时才解密落盘：登出 / 重新扫码 / 换绑（`dropMergedText`）丢弃暂存时，既不产生临时文件，也不为没人接收的附件花一次 CDN 请求。
    - **等待一定结束**。`mediaHoldMs`（默认 3 分钟，与 `mergeForcedReleaseMs` 同长）到点就把已暂存的附件单独发出（一张没人提问的图也值得回答），且**实际等待取它与 `mergeForcedReleaseMs` 中更短者**——合并窗口的活性上限永远罩住它；另有 `mergeMaxMsgs` 条数上限与 `inFlight` 保序（上限同为强制放行）。
    - **只暂存「没有话」的媒体**：同一条消息自带文字说明时立即发送（它已经说明意图，再等只是加延迟）；语音（无转写）不参与；没有可下载引用的媒体不参与（暂存它只可能产出「下载失败」）。
    - **关闭时逐字回退**：`mediaMergeEnabled=false` 仍是原来的「先冲刷文字、媒体单独一轮」，与 0.12 完全一致——所以默认关闭。
    - 关闭路径不吞东西：`/media off` 与设置页关闭该开关都会**先发出**已暂存的附件再关闭（那是用户自己发的图）。
  - **交付措辞（`mediaAtRefEnabled`，默认关闭 = 纯路径）** —— 附件存到本机后只把**指针**交给模型，措辞有两种：`path`（默认）是「文件已保存到: 路径」的单行纯文本（不再附加「你可以使用这个路径来读取或处理文件」——那是 `FILE_REFERENCE_PROMPT` 已经在说的事，放在微信气泡里只是噪音）；`@引用` 需显式开启，复用 `at-refs.ts` 的 `formatFileMention`（与 `dsh-file-reference` grammar 逐字对齐；Windows 反斜杠转 `/`，含空格写成 `@"…"`），由 `dsh-file-reference-local` 的 `FILE_REFERENCE_PROMPT` 要求模型自己调 `read`，在 GUI 里就是一个可点开的 chip。默认关闭是因为 chip 依赖宿主挂载文件引用插件，没挂载时气泡里只剩一行裸 `@C:/…`，而路径在任何宿主上都能正常阅读。这是**措辞**开关，不是内容开关——两者交给模型的字节数都是 0。

    0.12 给文本文件（`.txt/.md/.csv/.log/…`，按扩展名白名单）额外附上整段内容，理由是「省一次 tool call」。这个理由站不住：`@文件` 是指针，不是内容搬运——同一次对话里内容会**出现两遍**（气泡里一遍、`read` 结果一遍），GUI 里就是一个几百行的气泡；而那段内联**没有任何大小上限**（`buffer.toString("utf-8")` 直接吃整个 buffer），一个 4 MB 的日志会被整段塞进 prompt，要么超出上下文窗口直接失败，要么把预算全烧在模型未必需要的字节上。0.13.0 因此**删掉这条路径**：`convertMediaItem` 的文件分支只剩 `[收到文件: name] <指针>`，`isTextFile` / 内联代码 / 那个 32 KB 预算一起移除，**任何配置都无法把文件内容请回来**。图片与视频同样只给指针（`[收到图片] @<path>`、`[收到视频] @<path>`），路径含引号/控制字符时退回普通路径写法，绝不产出会被截断成散文的 mention。
  - **接线**：`/media on|off|at|path`（别名 `/md`），与 `/merge` 同款——parser、dispatcher、卡片 bypass、`LOCAL_COMMAND_NAMES` 去重、`/help`、`config.json` 持久化、`/status` 新增「图片/文件合并」行（含暂存个数与当前交付措辞）、设置页同一份值。
  - **内部**：`MergeState.entries` 从 `string[]` 改为有序 `MergeEntry[]`（`text` / `media`），flush 不再构造合成的 `WeixinMessage`；`forwardToAgent` 拆成 `promptBlocksFor`（单消息 → blocks）+ `forwardBlocksToAgent`（agent ensure / `/at` mention / 来源标记 / 繁忙投递），批次与单消息共用同一条投递路径。`isHoldableMediaItem` 定义「可暂存媒体」，`findMediaItem` 改为导出。

### Changed

- **微信收到的文本文件不再把内容内联进消息（与 0.12 不兼容；内容内联不可恢复，措辞开关保留）。** 0.12 的措辞是「路径 + 全文」，0.13.0 只给指针：`@文件` 是交给模型的引用，宿主 `FILE_REFERENCE_PROMPT` 会让它自己 `read`，因此内容不需要、也不应该出现在 user message 里。删掉的是**内联那条路径**（`isTextFile`、`buffer.toString("utf-8")`、无上限的整段拼接），不是「以什么形式发送」的开关：`mediaAtRefEnabled` 仍然在（默认关闭 = 纯路径），`/media at|path` 与设置页复选框照旧可用，只是取值从「要不要给内容」变成了「给 `@引用` 还是给纯路径」——两个取值交给模型的都只是指针。升级后行为变化：GUI 气泡里不再出现文件正文，只留一行路径（开了 `@引用` 则是一个可点开的 chip）；模型需要内容时会自己读。另一个顺带修好的坑：`ConfigStore.load()` 现在会丢掉本版本不认识的键，删掉的开关不会永远躺在 `config.json` 里冒充有效配置（那个文件是用户唯一能读到生效配置的地方）。
- **README 精简，维护者内容迁移到 `docs/DEVELOPMENT.md`（并新增 `AGENTS.md`）。** 原来的 README 有 340 行、5 万字符，架构图、24 行配置表、命令实现细节、20 条已知边界、宿主版本兼容全挤在里面，想装插件的人得先翻过一张配置表和十几条设计取舍。现在 README 只保留七节——介绍 / 功能 / 安装 / 微信命令 / 开发 / 许可 / 免责声明——功能压成一段话、命令表一行一句，共 74 行；架构、设置页实现、配置参考（每个键的默认值与边界）、命令接入方式（`ctx.commands` 原生同步、各命令实现要点、`/at` 的实现约束）、已知边界与宿主版本兼容全部搬到 `docs/DEVELOPMENT.md`。`PUBLISH.md` 的发布前检查拆成两份清单（README 管用户可见变化，DEVELOPMENT 管配置键与实现细节），并新增 `AGENTS.md` 记下这条约定：README 保持简洁通俗易懂。

### Fixed

- **`/at f` 的 `@文件` 在 GUI 里不是 chip、点不开（「看起来没正常@文件，像是发了个 @ + 纯文本」）。** 症状只在 GUI 渲染层：微信侧 `/at f` 登记成功、模型也拿到了可解析的 `@路径`，但气泡里是纯文本 `…而已@"C:/…"`，没有 `@文件` chip、没有链接；同一会话里**微信上传附件**的 `@路径` 却一直是正常 chip。根因是**块边界被拼接抹掉**，不是 token 拼写：GUI 把一条用户消息的**所有** text 块用**空串**连起来再交给 mention 语法（`dsh-client-ui-chat` 的 `contentParts` → `texts.join("")`），而 `@文件` 规则要求 `@` 前面是空白（`dsh-client-ui-reference` 的 `(?<!\S)`，宿主 `@deepseek-ai/dsh-file-reference` 同为 `(?:^|\s)`）。`/at` 的 mention 块**以 token 开头**，边界于是取决于正文最后一个字符——2026-10-20 14:08 的会话日志 `session-f184ce0c` 里，`没事，我测试@功能而已` + `@"C:/Users/83976/Desktop/test - 副本.txt"` 被拼成 `…而已@"C:/…"`，`@` 前是「已」，规则不匹配 → 纯文本；两分钟后那条上传消息 `[收到文件: test - 副本.txt] @C:/…` 之所以正常，是因为空白在**它自己的块里**。会话引用没有这个约束（`session` 规则用 `text.indexOf("@")`，不看空白），所以「`@会话` 一直好的、`@文件` 时灵时不灵」这个只在文件上出现的偏斜，正好是这个 bug 的指纹。
  - 修复：`buildMentionBlock` 返回的文本**以换行开头**（`MENTION_BLOCK_BREAK`），让空白边界成为 token 自身的属性，不再依赖相邻块的末字符；换行比空格更可读（引用自成一行），且 `trimWhitespaceRule` / `collapseWhitespaceRule`（order 1000/1010）都排在 file 规则（order 30）之后，按原串扫描时左邻空白仍在，两条规则吃不掉它。
  - 回归测试不只是断言字符串：`tests/at-command.test.ts` 里新增两例——一例把 `buildMentionBlock` 的输出与「以非空白结尾的正文」按 GUI 的方式 `join("")` 后用 **GUI 自己那份语法**（`/(?<!\S)(@"[^"\n]+"|@[^\s]+)/gu`，从 `dsh-client-ui-reference` 逐字取出）匹配，断言恰好命中两个 token，并对**修复前**的拼法断言命中 0 个；另一例从 `handleMessage` 走完整条链路（`/at f "my dir/a.txt"` → 正文），对 `received[0].content` 做同样的拼接与匹配。
  - 只影响新消息：已落盘的坏气泡是历史文本，无法回改（重发一条即可）。上游值得单独报一次：mention 解析默默依赖「块间有空白」，而 GUI 的拼接分隔符是空串——任何以 `@` 开头的块都会踩到，不只 `/at`。
- **模型切换与 GUI 不同步（DSH 0.2.1 的 per-session 模型选择）。** 旧实现把 `/model switch` 存成 bridge 内存里的 `modelOverrides`、在 `agent/request` 里覆盖最终请求，并在 `agentSetup` 里冻结会话开始时的模型快照。DSH 0.2.1 把选择改成 Host 所有：GUI 的 `session.selectModel` 追加 `model/selection`、投影为 `modelSelection.next`，`sessionController` 据此安装下一步的 selection。两套状态因此各写各的——2026-10-20 的会话日志就是证据：03:26 GUI 已切到 `opencode-zen/deepseek-v4.1-flash-free`（两条 `model/selection`），03:28 的微信请求头仍是旧的 `auto/deepseek-v4.1-flash`（冻结快照赢）；03:31 微信 `/model switch workbuddy-ai/...` 只改了内存覆盖与默认，03:32 请求头生效但日志里**没有**对应的 `model/selection`，GUI 模型选择器自然看不到。
  - `/model switch`、`/reasoning switch`、`/reasoning default` 现在优先调用 `ctx.sessionController.selectModel({sessionId, provider, model, reasoningEffort?})`——与 GUI 模型选择器完全同一条 Remote：校验路由、写入 durable `model/selection`、安装下一步 selection、后台保存默认。成功后清掉该会话遗留的 `modelOverrides`；只有未挂载 `sessionController` 的旧宿主才回退到原来的内存覆盖 + `saveDefaultModel`。Host 拒绝（如 `session/model-unavailable`）时直接回复失败原因，不再静默 fallback 成「微信能用、GUI 看不到」的第二套状态。
  - `agentSetup` 在 `sessionController` 存在时改为**实时读取** `modelSelection` 投影（`next ?? lastUsed` → request header → 默认），并在 `system-prompt/assemble` 处快照、同一 step 的 `agent/request` 复用该快照——与宿主 `installModelSelection` 的 mid-step 语义一致，避免「提示词写 A、请求发 B」。没有 controller 的旧宿主保留冻结路径，全局覆盖仍然生效。
  - `resolveEffectiveModel`（`/status`、`/model status`、`/reasoning status`）同样优先读 `modelSelection` 投影；GUI 一切换，微信 `/status` 立即显示新模型，不必等下一轮请求头更新。

### Tests

- 新增 `tests/model-sync.test.ts`（6 例）：`modelSelection` 投影解析（`next` 优先 / `lastUsed` 回退 / 坏值忽略）、`agentSetup` 在投影变化后下一 step 使用新模型、mid-step 切换不拆分提示词与请求路由、投影缺失时回退 request header、`{{model}}` 变量跟随实时选择。
- `tests/model-reasoning.test.ts` 新增 4 例：`/model switch` 与 `/reasoning switch` 走 `sessionController.selectModel` 且不写 `modelOverrides`、Host 拒绝时明确报错且不落默认、`resolveEffectiveModel` 在请求头过期时优先采用 `modelSelection.next`（现共 17 例）。

- 新增 `tests/at-command.test.ts`（57 例）：解析矩阵（`list`/`clear`/`rm`/`s`/`f`、缺参数、非法子命令）、与 18 个既有 parser 的别名冲突守卫、mention 语法往返（中文 / `[]` / 反斜杠 label、`@path` / `@"a b.txt"` / 目录尾斜杠 / 控制字符拒绝）、登记与一次性注入（含「第二条消息不再带 mention」、正文保持在首块以免污染会话标题）、打字合并批次只带一次 mention、关键词解析的两条路径（宿主 `listCandidates` 与无 live agent 时的本地行扫描）与歧义提示、全部拒绝路径（引用自己 / 第 4 个会话 / 第 9 个文件 / 服务缺失 / 找不到路径的候选提示）、工作区**之外**的绝对路径引用（含带 U+202A 的粘贴路径回归）、`/at rm` 与 `/at clear`、TTL 过期与「过期后重新登记是全新一组」、登出清空、`/status` 有/无暂存两态、以及有待处理权限卡时 `/at` 不被吞；另有两例专盯 **GUI 块拼接后的空白边界**（正文以非空白结尾时 `@文件` 仍成 chip，含单元级与走完整 `handleMessage` 链路各一例，匹配用的是 `dsh-client-ui-reference` 的原样语法）。
- 新增 `tests/media-merge.test.ts`（30 例）：图 → 文合成**一轮**且文字在首块、下载只发生在 flush 时、两图 + 一文（两个附件块）、文件同样合并、自带文字说明的图立即发送、语音不暂存、关闭时逐字回退为两轮、等待窗口到点单独发出（fake timers）、`mergeMaxMsgs` 上限、`mediaHoldMs` 被 `mergeForcedReleaseMs` 夹住、下载失败退化为「下载失败」文字且不丢批次、dispose 冲刷暂存、logout 丢弃且**不下载、不留临时文件**、附件交付的五条硬断言（`@` 模式默认且图片只出 `@`、`path` 模式是「文件已保存到:」且无 `@`、文本文件内容在**两种措辞下**都不出现、1 MiB 的 `.log` 两种模式下都不进 prompt、二进制同样只给指针——都同时断言**旧措辞与「文件内容」字样不再出现**）、`/media` 解析矩阵（`on` / `off` / `at` / `path` / `status`）与 19 个既有 parser 的别名冲突守卫、卡片 bypass / `LOCAL_COMMAND_NAMES` / `/help`、`/media on|off|at|path` 落盘并生效、`/media off` 与设置页关闭都先冲刷、`/status` 两态（含当前交付措辞）、以及与打字合并共存的两种组合（开：`文 → 图 → 文` 一轮；关：图仍先冲刷文字）。
- `tests/client-panel-wiring.test.ts`：`RENDERED_TOGGLES` 加 `mediaMergeEnabled` 与 `mediaAtRefEnabled`、数值字段加 `mediaHoldMs`、`GROUPS` 加 `media`、merge 切片终点改到 `id: "media"`，并新增「图片与文件的两组开关与参数同组、且不泄漏到前一组」「只有附件等待被置灰，交付措辞始终可点」两条守卫（现共 69 例）。
- `tests/config-store.test.ts` 新增 3 例：`mediaAtRefEnabled` 默认 `false`（纯路径）且与两个合并键同款做类型守卫、手写 `config.json` 里的坏值被丢弃后回落默认、本版本不认识的键在加载时被丢掉且下一次写入后不复现。
- `tests/config-store.test.ts`：三键默认值、round-trip、字符串/负数/真值串被拒、手改 `config.json` 的坏值被丢弃回落默认（现共 26 例）。
- `tests/merge-window.test.ts`：两处「在途批次」用例的 spy 从 `forwardToAgent(user, msg)` 改为 `forwardBlocksToAgent(user, blocks)`，断言的行为不变。

## [0.12.0] - 2026-10-19

### Compatibility

- **DSH 0.2.1-rc.2 adaptation.** The enforced host range is now `>=0.2.1-0 <0.3.0` in both `engines.dsh` and the `@deepseek-ai/dsh` peer; 0.2.1-rc.2 is explicitly in the admission matrix. The 0.2.0 line is no longer claimed. No runtime API change was required: `dsh-wechat@0.11.0` passes a real rc.2 host smoke (HTTP 200 + boot marker).

### Changed

- **设置页改为分组折叠，默认全部收起。** 此前是**一张卡片平铺 15 个控件**：8 个裸键名输入框（`cwd` / `cardTimeoutMs` / `sendWechatRateLimitPerMinute` / `allowedUsers` / `mergeSilenceMs` / `mergeMaxMsgs` / `mergeForcedReleaseMs` / `maxOutgoingFileBytes`）、8 个复选框、提示词正文和两个登录按钮挤在同一列，608px 宽的内容区要滚 995px，而**同一个功能的控件被拆散在不同块里**——「打字合并」开关在复选框区，「静默窗口 / 条数上限 / 强制放行」却在上面几行的网格中，中间还隔着 `maxOutgoingFileBytes`。
  - 现按用途分为 5 组：**连接与默认行为**（`cwd` / `cardTimeoutMs` / `sendWechatRateLimitPerMinute` / `allowedUsers`）、**消息推送**（决策推送 / 任务提醒 / 静默 / 结论模式）、**打字合并**（总开关 + 三个窗口参数 + 后缀开关）、**微信渠道提示词**（开关 + 正文）、**安全边界**（两个放宽开关 + 外发文件上限）。「已知限制」告警盒同样可折叠。
  - 收起时标题行右侧显示**由当前配置实时算出**的摘要（如「已关闭 · 每条消息各自一轮」「静默 开 · 结论 关 · 决策推送 开 · 任务提醒 开」），而不是静态文案——折叠不能以看不见配置为代价。
  - 字段标签从裸键名改为中文名 + 键名小字（`工作目录 cwd`），帮助气泡文案原样保留。
  - **打字合并总开关关闭时，其三个窗口参数与后缀开关置灰**（`disabled`）并提示「开启后这些参数才生效」；值仍随保存提交，因此关掉再开不会丢调好的窗口。
  - `重新扫码` / `退出登录` 移到状态区（登录动作属于状态），底部行只留 `保存配置`，并新增 `● 有未保存的修改` 标记——它比对的是 `payloadOf(form)` 与上次保存成功的快照，因此只改空格或改回原值不会被误报。
  - 展开状态记在浏览器 `localStorage`（键 `dsh-wechat/settings-open`），不进 `config.json`；`localStorage` 不可用（隐私模式 / 配额）时退化为「能展开但不记忆」，不抛错。
  - 无新配置键、无 API 变更、无保存语义变更：仍然一次 POST 全量 payload。

### Added

- **`scripts/ci-local.sh` + README 开发须知：Windows 上"全绿"不等于 CI 绿。** CI 是 `ubuntu-latest`，而 PR #11 里一条断言把 Windows 形状的字面量 `C:\home\.dsh` 同时当输入和期望前缀——实现会先对该根目录做 `path.resolve`，在 POSIX 上它是**相对路径**、会解析到 cwd 之下，于是 `startsWith("C:\home\.dsh/sessions")` 恒为 false：本地必绿、CI 必红（该 PR 恰好从未跑过 CI，直到下一次推送才暴露，并因此让 `ci-green` 门禁拦住了 0.11.0 的发布）。脚本在与 CI 完全一致的环境里（复制到本机临时目录后 `npm ci && tsc --noEmit && vitest run`）复现整个流程，且不会用 Linux 版 esbuild/rollup 覆盖工作副本的 `node_modules`。

- **测试临时目录回收（`tests/temp-cleanup.setup.ts`，vitest `globalSetup`）** —— `mkdtempSync` **只创建、从不删除**，而 33 个使用它的测试文件里只有 10 个记得 `rmSync`，其余 23 个（`session-mgmt` 9 处、`cross-session-notify` 8 处，`corrupt-session` / `final-only` / `frames` / `history-truncation` / `preset-display` 各 2 处，另 16 个文件各 1 处）每次运行都往外漏——单次 `npm test` 实测产生 **364 个**孤儿目录。长期反复跑测试的后果是可量化的：截至本次修复，本机 OS 临时目录里已堆积 **21294 个**此类残留（`dsh-wx-sess` 2304、`dsh-wx-cross` 2266、`dsh-wx-frame` 2143、`dsh-wx-type` 1415 居前），其中 10-12 / 10-13 两天占 82.6%，正对应 0.10.0 / 0.11.0 的密集开发。
  - 清理放在 `globalSetup` 而非逐个测试文件补 `finally`：后者改动面大，且**以后新增的测试仍会漏**；前者一次性收口，对现有与将来的用例都生效。
  - 两条安全约束，缺一不可：**① 只删「本次新增」的条目**——`setup` 先对临时目录做快照，`teardown` 只删除快照之外的，因此并发运行的另一个测试进程正在用的目录不会被误删；**② 只删前缀白名单内的条目**（`dsh-wx-` / `dsh-home-` / `dsh-wechat-` / `wx-process-` / `send-wechat-`）——宿主自身的 `dsh-spill-*`、`dsh-subprocess-*`、`dsh-workspace-changes-*`、`dsh-acl-*`、`dsh-mcp-probe-cwd` 不匹配任何前缀，**永不被触碰**，所以「一边跑测试、一边有 DSH 会话在跑」不会互相破坏。`setup` 未执行时 `teardown` 直接返回（`preexisting` 为 `null`），避免任何「快照缺失 ⇒ 全删」的退化路径。
  - 该残留**不涉及凭据泄漏**：抽查 `dsh-wx-relogin-*/auth/token.json` 内容为 `{"token":"t","baseUrl":"https://gw","accountId":"b1","userId":"u"}`，是测试夹具而非真实微信凭据。占用亦极小（21294 个目录合计仅 6.47 MB，多数为空目录或数百字节的 `state.json`）——**真正的问题是条目数量**，而非体积。

- **打字合并 / inbound merge window（`mergeEnabled`，默认关闭 = 需显式开启）** —— 此前每条微信消息都是一次独立 turn，一句话分五段发就要烧掉五轮。开启后同一聊天的裸文本进入缓冲区，静默窗口（`mergeSilenceMs`，默认 3000ms）到点或条数上限（`mergeMaxMsgs`，默认 10）到达时**合并成一条 prompt** 投递。**默认关闭**：合并改变「一轮」的含义（一轮里可能有多条用户消息），且每条消息要多等一个静默窗口，对「把 x 改成 y」这类短指令是净损失，因此按 opt-in 处理——升级后行为与旧版完全一致，需要时用 `/merge on` 或设置页开启。安全规则是这次实现的重点，因为它们决定了这个功能是「省轮次」还是「卡住通道」：
  - **乱序的旧消息不延长计时器**——消息自带的 `create_time_ms` 早于已缓冲的最新时间戳时只追加、不重置静默窗口，否则一条迟到重放就能把批次一直挂住；更新的消息才会顺延。
  - **条数硬上限**（默认 10）作为防御性边界，缓冲区永远不会超过它。
  - **强制放行**（`mergeForcedReleaseMs`，默认 180000 = 3 分钟）：无论静默窗口、`..` 暂挂、还是上一批仍在投递，到点一定发出并记日志——「宁可两句话一轮，也不让通道卡死」。
  - **在途批次不吞消息**：上一批还没投递完时到达的消息进入**新**批次，只为保序等待上一批，且等待上限同样是强制放行时间；超过就记日志后照发。
  - **非文本不合并**：图片/文件/视频/语音（无转写）到达时先把已输入的文字作为**一轮**发出去，再把自己作为**一轮**交给 agent，顺序与用户输入一致。
  - 后缀开关 `mergeSuffixTokens`（默认开）：正文末尾 `..` = 还要接着说（暂不发出），`!!` = 立刻提交；两者会从正文里去掉，且「整条消息只有后缀、又没有待合并内容」时按普通文本处理（不会让消息消失）。裸 `!!` 在有待合并内容时是纯控制符，不会污染正文。
  - 开关：微信 `/merge on|off|status`（别名 `/mg`，与 `/silent` 同款接线：parser、dispatcher、卡片 bypass、`LOCAL_COMMAND_NAMES`、`/help`、`config.json` 持久化），设置页「打字合并」同一个值；`/merge off` 会先把暂存的消息发出去再关闭（那是用户自己说的话）。`/status` 显示窗口/上限/暂存条数。
- **权限提权闸门（S1）** —— 微信 `/perm default <预设>` 此前直接 `settings.update("permission", {defaultPreset})`：这是**全局且持久**的写入，对所有新会话生效（与微信无关），一条聊天消息就能把整机默认权限放宽到 `danger-full-access`。现在默认拒绝**提权**写入：解析出的 `permissionPresets.resolve(name)` 沙箱为 `danger-full-access` **或**审批策略为 `never`（含只降审批的自定义预设）即视为提权，回复里明确要求在 DSH 界面「设置 → 权限」操作。不放宽的写入照旧；**会话级 `/perm switch` 不受影响**（不持久）。新开关 `allowRemotePermissionEscalation`（默认 `false`）可显式恢复旧行为。无法解析的预设按提权处理。
- **`send_wechat` 文件边界（S2）** —— 此前 `file_path` 是任意绝对路径：这个工具因此是一个**任意文件读取原语**（任何 agent、以及任何能说服 agent 的东西都能把 `~/.ssh/id_rsa` 发到微信）。现在只允许**调用会话**工作目录或已注册工作区内的文件（两侧都按 `fs.realpath` 归一后比较，`..` 与符号链接都逃不出去），并有字节上限 `maxOutgoingFileBytes`（默认 20 MiB，`stat` 阶段即拒绝，不会读进内存）。边界按**实际发起调用的会话**求值，而不是按「未绑定会话回退到首个微信用户」解析出的收件人——否则任意会话都能借回退读取别人的工作区。新开关 `allowAnyFilePath`（默认 `false`）恢复旧行为；工具描述同步写明边界。缓存队列里的文件在冲刷时也会重新校验大小。
- **入站白名单升级播种（S3）** —— `allowedUsers` 默认 `[]` 意味着「首个入站者成为绑定对端」，于是**老部署升级后第一个给 bot 发消息的陌生人就能接管它**。现在：`config.json` 里从未写过该键、且 `state.json` 已有绑定用户时，启动把该绑定用户写进 `allowedUsers` 并持久化，同时在微信里**提示一次**、并在 `/status` 增加「入站白名单」行（**显示你自己的 user id**，不必再去别处找）。全新安装（没有绑定用户）**不播种**，保持 first-contact 行为，绝不会把新用户锁在门外；显式存过 `[]`（= 决定开放）也永不覆盖。
- **文件系统与日志卫生 + 审计（S4）** ——
  - `~/.dsh-wechat` 与其下所有文件（`auth/token.json`、`state.json`、`config.json`、`sync-buf.json`、`audit.jsonl`）显式以 `0700` / `0600` 创建（创建时给 mode **并且** `chmod` 一次，否则已存在的文件会保留旧权限）。⚠️ Windows 忽略 mode 参数，实际依赖 `%USERPROFILE%` 继承的 ACL —— 这一点写进了 README。
  - 入站日志行此前打印**完整**发送者 id 与明文正文预览；现在 id 走 `maskUserId`（保留头 2 + 尾 2 便于关联），预览过一次 `maskSecrets`。允许名单拒绝日志同样只记脱敏 id。
  - 新增追加式审计 `~/.dsh-wechat/audit.jsonl`（JSONL，`0600`）：入站（脱敏 id + 字符数，**不含正文**）、slash 命令名、审批/提问决定、`send_wechat` 文件路径、每次出站发送的 kind/结果/窗口计数。按 1 MiB 上限轮转为 `audit.jsonl.1`（只留一份历史）并记日志；写失败**绝不影响**消息路径。

### Fixed

- **卡片被标记为「已推送」但从未发出（S5）** —— 六处 `markCardPushed` 都在 `sendReply` **之前**调用，而机器人登出/`-14` 放弃时 `sendReply` 是**丢弃**（不排队）的：卡片因此被标记成已推送、`isCardPushed` 又挡住重推，直到 30 分钟卡片超时才解封——用户根本看不到卡。现在先确认可达（`botReady()` 且未 give-up）再占用一次性标记，投递抛错时**回滚标记**（与 `notifyCachePendingLocked` 同款），并把「未标记、稍后可重推」记进日志。
- **出站串行槽既不会报错也不会超时（R1）** —— `serializeOutbound` 没有重入断言、也没有上界：锁内再调用公共入口会把该操作排到**自己**后面，永久卡死整条出站链路（这一类缺陷已经真实发生过一次，且是致命的）。现在：① 用 `AsyncLocalStorage` **精确**识别「同一条调用链内重入」（只是恰好同时到达的并发调用仍属正常排队，不会被误判），命中即**立刻抛错并记日志**，修复方式唯一——改调 `*Locked` 版本；② 等待上一个操作**有上界**（30s），超时记日志后照常发出，牺牲极端情况下的严格顺序换取活性。空闲路径仍然零定时器、零额外跳转。
- **四个只涨不降的内存表（R2）** —— `lastAssistantTextBySession`（存整条助手正文，上限 64 会话）、`lastActivityBySession`（上限 512 会话）、`wechatMessageIds`（一次性标记，10 分钟 TTL **加** 512 条硬上限；此前只有 echo 到达才会删，echo 永不到达就永久驻留）、`modelOverrides`（上限 128 会话）现在都有确定性淘汰（插入序 FIFO，淘汰即记日志）。它们都是**缓存**：淘汰只会让显示退回默认值，不会丢队列里的任何消息。
- **重启静默丢弃排队出站（R3）** —— 运行时队列硬上限是 400 条，而 `state.json` 重新加载只保留最后 100 条：一次重启就会**静默丢掉第 101–400 条**（正好是通知、结论、工具推送这些最不该丢的内容）。加载上限现与运行时硬上限对齐（400），重启完整恢复持久化的有界集合。

### Tests

- 新增 `tests/merge-window.test.ts`（24 例）：窗口内五条消息合成**一条** prompt 且顺序不乱、批次投递后缓冲区确实排空（不留只写不读的状态）、`..` / `!!` 后缀语义与「整条消息只有后缀」的退化情形、强制放行在 `..` 暂挂期间仍会发出、非文本项不参与合并、`/merge` 与 `/silent` 同款接线（解析矩阵、`/help`、bypass、持久化、`LOCAL_COMMAND_NAMES` 去重）。
- 新增 `tests/security-hardening.test.ts`（27 例）：S1 提权闸门的放行/拒绝矩阵（含自定义只降审批的预设）、S2 `send_wechat` 的 `..` 与符号链接逃逸、按**调用会话**而非收件人求值、`stat` 阶段拒超大文件、S3 播种三条分支（升级播种 / 全新安装不播种 / 显式 `[]` 永不覆盖）、S4 目录与文件的 `0700`/`0600`、入站日志无原始 id 无正文、审计 sink 的轮转与「写失败不影响消息路径」。
- 新增 `tests/delivery-hardening.test.ts`（12 例）：S5 卡片先确认可达再占用一次性标记、投递抛错时回滚、R1 串行槽的重入立即抛错与 30s 等待上界、R2 四张缓存表的淘汰、R3 重启恢复 150 条而不是截到 100 条。
- `tests/client-panel-wiring.test.ts` 增加「settings panel grouping」分组（现共 57 例）：五个分组的 id 必须同时出现在 `Group({id})` 与 CSS 里、**打字合并的开关与其全部参数必须落在同一个分组切片内**（断言参数控件不出现在 `id: "merge"` 之前）、总开关关闭时四个输入确实 `disabled`、`localStorage` 键与降级路径、未保存标记比对的是 `payloadOf(form)`、以及「面板渲染的每个 `wx_*` 类名都在样式表里有规则」。
- `tests/host-line.test.ts` 扩到 29 例：准入矩阵改为 `0.2.1-0` 起（`0.2.0` 线不再被声称）、rc.2 目标必须被接受，并新增三条 `PUBLISH.md` 文档回归——正文引用的区间必须与 `package.json` 逐字相同、必须继续提醒 peer 要标 `optional`、必须继续写明上界要带 `-0`。

## [0.11.0] - 2026-10-13

> 本版并入上游 v0.9.7 → v0.9.11（流式帧处理、执行过程分组、官方 Markdown 语义、FIFO 发送顺序、入站重放去重、可取消长轮询、`describe()` 设置读取），在其之上加入结论模式、0.2.x 适配修复与投递可信度改进。

### Added

- **结论模式 / final-only（设置页新开关，配置键 `finalOnly`，默认关）**——只回最终结论，中间过程一律不推。此前**没有任何开关能解决**这一场景：一次需求会创建一个 goal，其 round-driver 在 `agent/status → idle` 时自动续跑，**每一轮都是一次独立的 DSH turn**；`silent` 的单位是「轮」，所以 8 轮仍然发 8 条。结论模式把推送触发点从 *turn/end* 改成 ***整条续跑链彻底停下之后***：助手正文与跨会话完成卡都写进按会话的暂存表，静默期内只保留最后一条，到期后作为**一条**结论交付。
  - 交付格式：只有一轮时原文直发；多轮时前缀一行 `✅ 已完成（共 N 轮）`，正文只取最后一段（不逐轮罗列，不拼接）。
  - 静默期 `finalOnlyIdleMs`（默认 45 秒）：助手正文、`turn/end`、`agent/status` 空闲都会把它重新推后；`agent/status` 运行中（下一轮已经开始）会取消倒计时。
  - 硬顶 `finalOnlyCeilingMs`（默认 10 分钟）：从**第一次**暂存起算，且是独立定时器，不被 re-arm 清掉，保证长任务不会永久沉默。
  - **期间安全**：权限卡、提问卡、超时提示、报错一律**立即**推送，不受压制；报错还会丢弃暂存，避免错误之后再补一条过期结论。
  - 逃生口：微信 `/flush`（别名 `/f`）立即取回暂存结论；也可以直接发下一条需求——新人消息到达时会先交付上一件事的结论。
  - 覆盖两条洪水路径：绑定会话的逐轮正文（`assistant/message` / `turn/end` flush）与跨会话的 `✅ 任务已完成` 卡片。
  - 生命周期清理：登出 / 重新扫码 / `resetPeerBinding()` 换绑会**丢弃**暂存（身份变了，结论不该发给下一个绑定者）；**插件 dispose / 宿主关闭则会冲刷交付**——暂存里是 agent 已经产出的结论，对端还是同一个微信用户，丢掉就是白干。
  - 优先级：`finalOnly` 开启时压过 `silent`；枚举式开关会与 `silent` 语义重复，因此保留现有 `silent` 不动、只加一个布尔开关（向后兼容，零迁移）。
- **`/final on|off|status`（别名 `/fo`）——结论模式终于能在微信里开关。** 此前该模式只有三个入口（设置页勾选、`~/.dsh-wechat/config.json`、插件行 `config:`），**微信端一个都没有**：`/status` 能显示「结论模式: on/off」，但没有任何命令能改它，`/final` 会被当成普通文本转发给 agent。现与 `/silent` 对齐补齐（持久化、bypass 卡片、`/help`、`LOCAL_COMMAND_NAMES` 去重）。两个刻意的语义决定：**① `/f` 不当别名**——它已经是 `/flush`，而「把暂存的取回来」和「开始暂存」正好相反，别名会制造一个静默的破坏性歧义（最短无歧义前缀是 `/fo`）；**② `/final off` 先交付再关闭**——暂存里是 agent 已经产出的结论，用户说「别憋着了」时把它丢掉就是白干（与 dispose 同款语义；只有登出/换绑才丢弃）。`status` 额外显示暂存条数。
- `/status` 增加「结论模式」行，开启时显示当前暂存条数。
- `/flush`（`/f`）加入帮助表与 bypass 命令表（有待处理卡时也绕过卡片直接执行，与 `/next` 同款语义）。
- **秘密脱敏 `src/utils/redact.ts`**：JWT / `sk-`·`rk-` / `gh[pousr]_` / `xox[baprs]-` / `AKIA` / `Bearer` / 32+ hex / 40+ base64 → `***`，纯函数、幂等。接在 agent 报错（绑定与跨会话）、原生命令失败、`/history` 读取失败、权限切换失败、跨会话预览这些**错误与摘录**出口上；**绝不作用于正常回复正文**（hex/base64 规则会误伤 commit SHA）。此前 `String(error)` 原样进第三方聊天记录。
- **完成卡预览改取尾部 80 个码点**（并过脱敏）：此前取前 80 字，而结论永远在最后——正好显示开场白。
- **`（i/n）` 有序分段 + Markdown 感知切分**：代码围栏与 GFM 表格**原子不可切**（超长的重复自身围栏 / 表头分隔行），断点优先空行 → 换行 → 空格 → 硬切且必须落在 ≥55% 处，预算按**码点**计且把前缀长度算进去。此前 4000 码元硬切且无序号：3 段回复看起来像 3 条无关消息，被截断还像说完了。
- **出站队列溢出不再静默丢弃**：到达上限时**立即强制发出最旧一条**（限一条、带重入保护）再入队。通知恰恰是绝不能消失的东西，此前只写一行日志就丢掉。
- **`send_wechat` 每分钟限流**（`sendWechatRateLimitPerMinute`，默认 10，`0` = 不限）：滑动 60 秒窗口，超限时**明确拒绝**并告知模型，而不是静默继续刷用户。
- **入站白名单 `allowedUsers`**（默认 `[]`）：空 = 现有行为（首个入站者成为绑定对端）；非空 = 只有名单内的 id 会被处理，其余在**去重 / 预算 / 建会话 / 命令分发之前**就被拦下并记日志，绝不回复。此前任何能给 bot 发消息的联系人都能驱动它。

### Fixed

- **`/stop` 在 DSH 0.2.x 上会让宿主抛错，并写坏会话日志（桌面端历史永久空白）**：`agent.cancel("user-stop")` 传的是字符串，而 0.2.x 的 `AgentCancelCause` 是对象联合（`{kind:'user'|'parent'|'hook'|'disposed'}`），`packages/core/agent-loop/src/agent.ts` 的 `abortedCancelCause` 以 `assertNever` 收尾 ⇒ `unreachable variant: "user-stop"`。该异常抛在 `turn()` 的 `catch` 里、而写日志在 `finally` 里，于是 `turnEnds` 尚未赋值仍为初值 `null`，`finally` 照常把 `{"turn":N,"reason":null}` **落盘**——这是 `reason: null` 的唯一产生路径。桌面端折叠对话时间线时无保护地读 `end.data.reason.kind`，遇 `null` 抛 `TypeError`，整个历史渲染为空；而 agent 与会话状态完好，新消息仍能正常收发，因此极易误判为前端故障，且重启不自愈。现改为 `agent.cancel({ kind: "user" })`，并把 `AgentHandle.cancel` 的结构化类型收窄为真实联合（此前垫片写成 `cause: string`，正是它让这个错误通过了类型检查）。
- **`/preset` 设置默认 Preset 自 0.1.7 起是静默空操作**：设置命名空间是按 profile 配置行 id 解析的，宿主在 0.1.7 把该行由 `agent-presets` 改名为 `agent-preset-registry`，字段由 `default` 改为 `selectedDefault`。写入旧组合会被 `settings.update` 拒绝（`No configurable plugin entry`）并被 catch 吞掉，只留一句「无法写入 DSH 设置」。现按「新组合优先、旧组合兜底」两次尝试，0.1.5 与 0.1.7+ 都能真正写入。
- **`sessionProjectionCache.cachedSnapshot(header, 0)` 在 0.1.7+ 必抛**：第二个参数已由 `inheritedEventCount: number` 改为可选的投影键数组（直接喂 `new Set(keys)`），传 `0` 得到 `TypeError: number 0 is not iterable`，被 try/catch 吞掉后 `/s list`、`/s new` 静默失去零 I/O 列表提示、回落到读原始日志。现改为不传第二个参数，并同步修正结构化类型。
- **`engines.dsh` 缺上界，把 `0.3.0` 与 `1.0.0` 判为兼容**：实际前值是 `>=0.2.0-rc.2`——下限正确，但**没有任何上界**，于是 `0.3.0`、`0.3.0-rc.1`、`1.0.0` 全部落在范围内。现收为单段 `>=0.2.0-rc.2 <0.3.0-0`，两端都精确：下界保持 v0.9.7 起的 `0.2.0-rc.2`（0.1.x 线不再声称支持），上界挡在 0.3.0 线之前。
  - 上界必须带 `-0`：写成 `<0.3.0` 时，`0.3.0-rc.1` 在 `includePrerelease` 语义下仍被放行（已实测）。
  - 不再使用前发布元组枚举（曾一度写成五段 arm）。**唯一**读该字段的消费者是插件市场 `dshmarket`，它固定以 `{ includePrerelease: true }` 求值，在此语义下单段 arm 已放行全部 0.2.x 前发布版；而枚举**永远补不全**——每出现一个新的 0.2.x 元组都要再加一段（旧写法就漏掉了 `0.2.3-rc.1`）。单段写法与枚举式在真实消费者下判定逐项相同，且没有维护债。
  - 事实澄清：该字段在 0.2.x 宿主上是**声明性**的——`evaluatePluginCompatibility` 只校验 `peerDependencies`，宿主代码中**没有任何一处读 `engines`**（已核对 `app.asar`：`engines?.dsh` / `manifest.engines` 等形态命中数为 0）。此前记入本 CHANGELOG 的「前值 `>=0.1.5-rc.1 || >=0.1.7-0 <0.2.0`」**有误**：该值从未出现在本仓任何一个 `package.json` 中（已遍历全部 ref 与全部 blob 核实），真实前值是 `>=0.2.0-rc.2`，故那条基于幽灵前值的说明一并订正。
- **新增 `@deepseek-ai/dsh` peer，让宿主真正校验宿主版本**：此前宿主版本要求仅由 `engines.dsh` 声明，而宿主不读该字段，等于**没有任何强制**。现声明 `peerDependencies["@deepseek-ai/dsh"]`，值与 `engines.dsh` **逐字相同**（`>=0.2.0-rc.2 <0.3.0-0`），宿主 `evaluatePluginCompatibility` 便会以 `{ includePrerelease: true }` 校验运行版本。
  - **同时标 `optional`**，这不是可有可无的修饰。以 `pnpm pack` 后的 tarball 安装（最接近 registry 路径）实测，两个变量都要说清：
    - **不加 `optional`，安装直接失败**（`exit=1`）：peer 被当成需要解析的真实依赖，`@deepseek-ai/dsh` 元包带 82 条 dependencies，会拉进 530 个包，最终撞上 `@deepseek-ai/dsh-type-meta` 的 npm **404**（该包未发布）。
    - 即使解析成功，`optional` 也决定 profile 体积：lockfile 从 28 行膨胀到 **8199 行**（3769 处 `@deepseek-ai/dsh*`）。
    - 加上 `peerDependenciesMeta["@deepseek-ai/dsh"].optional = true` 后 `exit=0`，lockfile 稳定在 28 行、仅 2 处提及（即声明本身）。
    - 宿主门禁**不读** `peerDependenciesMeta`（用真实 `@deepseek-ai/dsh-app-boot@0.2.0-rc.2` 的 `evaluatePluginCompatibility` 实测：标了 optional、范围写错仍判 REJECTED），因此强制力不受影响。
  - 风险与代价必须写明：peer 不匹配时宿主**跳过整个 `dsh-wechat` bundle**（`profile.ts` 把抛错收进 `skippedBundles`）。**不是完全无声**——`reportSkippedBundles` 每次启动会向 stderr 写一行 `dsh: skipping profile bundle "dsh-wechat": …`，但桌面端 GUI 看不到，表现就是插件消失；救回需在 profile 的 `compatibility.json` 里按 `包名@版本` → 运行时版本登记精确豁免。

- **宿主契约硬化（按 `dsh-v0.2.0-rc.2` 源码逐项核对，无其余签名/形状断裂）**：
  - `session-log.cjs` 的 `encodeSegment` 改为宿主同款 `~XXXX` 转义（每个 `[A-Za-z0-9._-]` 之外的码元，`~` → `~007E`，`.`/`..` 特判）。原来的 `encodeURIComponent` 对本仓自铸的 `session-<uuid>` 恰好一致，但 id 含 `~ ! * ' ( )` 或非 ASCII 时会静默指向不存在的目录。
  - 会话根目录改为 `path.resolve` + `~` 展开（此前把 `$DSH_HOME` / 配置值原样拼接）。
  - vendored `createUserMessage` 补 `structuredClone`：此前 `deepFreeze` 会冻结并**共享**调用方的嵌套 `content`/`source`。
  - `tools.register` 与客户端 `slots.inject` 的 disposer 不再丢弃，随插件卸载释放（此前重载后工具/设置面板会残留）。

- **出站队列在封顶强制发送时自死锁（致命，本版新引入）**：`parkOutbound` 只经由 `deliverOutboundLocked` 到达，而后者已持有 `serializeOutbound` 的串行槽；封顶逻辑却调用**会再次抢同一把锁**的 `flushPending`，于是该操作被排到**自己**后面，永不 resolve。后果是第 101 条入队时永久挂起，且此后**整条出站链路全部卡死**（无关的后续发送也一并 HUNG），只能重启进程。现改调锁内版本 `flushPendingLocked`。原先的 `tests/cold-start.test.ts` 直接调 `parkOutbound`、绕过了锁，因此观察不到；新增的 `tests/pr11-regressions.test.ts` 改为经由真实入口 `deliverOutbound` 驱动并加超时断言，确保这类重入不会再溜过。
- **硬上限不再约束内存**：强制发送若**发不出去**（token 失效 / 网关拒收 / 消息窗口关闭），则没有任何条目离开队列，而 `parkOutbound` 照常追加——上限的原始目的（约束内存，连同 `state.json` 快照）被静默取消，实测 300 条入队后队列长度即为 300。现补 `MAX_OUTBOUND_QUEUE_HARD`（软上限的 4 倍）作为真正的内存边界：到达该线时**明确记录日志**并丢弃最旧一条，使「绝不静默丢弃」的承诺退化为「绝不**静默**丢弃」，而不是退化为无界进程。
- **机器人离线期间，跨会话完成通知会被永久压制**：两处完成通知路径把 `if (!this.botReady()) continue;` 放在 `set.add(sessionId)` **之后**，于是不可达时该会话已被标记为「本回合已通知」，且**清理定时器也没挂上**；token 恢复后同一会话再结束，通知再也发不出去。现改为「立即发送路径先确认可达再占用去重位；结论模式暂存路径照常标记（其投递本就要经 `sendReply` 排队，离线暂存正是它能活下来的原因）」，并且**凡标记必挂 30 秒清理定时器**，杜绝无定时器的悬挂标记。
- 移除只写不读的死代码 `currentGoalRound`（全仓无任何读取，投递决策实际由内联的 `source.kind` 判断完成）。

- **`tests/session-log.test.ts` 的 `sessionLogPath` 断言只在 Windows 成立，导致 CI 在 Linux 上失败**：该用例把 Windows 形状的字面量 `C:\home\.dsh` 同时当作输入与期望前缀，但 `sessionLogPath` 会先把根目录过一遍 `resolveDshHome`（内含 `path.resolve`）。在 POSIX 上 `C:\home\.dsh` 是**相对**路径，会被解析到当前工作目录之下，于是字面量不再是结果的合法前缀，断言必然为假——这是**测试自身的缺陷，不是 `session-log.cjs` 的缺陷**（该文件的实现未改动）。现改为与 `resolveDshHome(root)` 的实际返回值比较，并另加一例用 `mkdtemp` 生成平台原生绝对根目录，使该断言在三种 OS 上都有意义。
  - 该缺陷来自 PR #11 的 `02c9791`（`git blame` 可查），而 **PR #11 从未跑过 CI**（其 `statusCheckRollup` 为空，直接合并），因此直到本次推送才第一次暴露。这也说明发布流程的 `ci-green` 门禁是有效的：它拦住了 GitHub Release 与 npm 发布，`0.11.0` 未被发出。

### Tests

- 新增 `tests/final-only.test.ts`（23 例）：8 轮 goal 续跑 → **恰好 1 条**且含第 8 轮正文；同样的 8 轮在 `silent` 下仍为 8 条（钉住这次修复的正是这个缺口）；关闭时逐条直发；只交付最后一段而不拼接；权限卡/报错不被压住；报错丢弃暂存；新人消息先交付上一件事的结论；goal 续跑**不**触发交付；硬顶在永不空闲时仍交付一次；`agent/status` 运行取消 / 空闲重新计时；`/flush` 立即交付且是 bypass 命令；跨会话 8 轮折叠为 1 条；**dispose 冲刷交付**、换绑丢弃暂存；`/final on` 写入 `config.json`、`/final off` 先交付再关闭、`/final` 显示暂存条数、`/f` 不被 `/final` 抢走；外加两条文档回归（README / CHANGELOG 必须描述真实存在的开关——这两处的上一版正好都腐烂过）。
- `tests/native-command.test.ts` 增加一例：即使 profile 恰好注册了同名 `final` 原生命令，`LOCAL_COMMAND_NAMES` 也必须让本地 `/final` 处理器胜出（该用例在移除这两个名字后必然失败）；`tests/bridge-core.test.ts` 补齐 `parseFinalCommand` 的解析矩阵与 `/help`、bypass 断言。
- 新增 `tests/host-line.test.ts`（27 例）：用真实 `semver` 在两种语义下钉住 `engines.dsh` 的准入/拒绝矩阵，断言 `peerDependencies["@deepseek-ai/dsh"]` 与 `engines.dsh` **逐字相同**、被标为 `optional`（否则安装时会把整个 harness 拖进 profile），并钉住「`<0.3.0` 会放行 `0.3.0-rc.1`、必须写 `<0.3.0-0`」这一上界细节。
- 新增 `tests/client-panel-wiring.test.ts`（25 例）：`src/client.js` 没有测试覆盖，而新增开关有三种「静默失效」写法（form 初始化、保存 payload、JSX 各缺一处都会返回 `{ok:true}` 但什么都不落盘）。该文件把设置页渲染的每个开关与 `EDITABLE_KEYS` 两侧钉在一起，并断言结论模式的说明里指向微信端 `/final on|off`（只在设置页读文档的用户否则永远不知道有这个开关）。
- 新增 `tests/pr11-regressions.test.ts`（5 例）：本版三处缺陷的回归网——封顶强制发送不再自死锁（经真实入口 `deliverOutbound` 驱动 + 超时断言，覆盖原 `cold-start` 测试因直调 `parkOutbound` 而看不到的重入）、强制发送失败时队列仍受硬上限约束、机器人离线期间的完成通知不会被永久压制（两条路径各一例）。每个用例都验证过「在未修复代码上必然失败」。
- `tests/session-log.test.ts` 增加一例平台原生绝对根目录的 `sessionLogPath` 断言（25 例），并修正原断言对 `resolveDshHome` 返回值的比较——原写法只在 Windows 成立。
- 新增 `tests/redact.test.ts`、`tests/push-governance.test.ts`、`tests/plugin-dispose.test.ts`：脱敏规则（含误伤边界的两条显式断言）、限流与白名单、dispose 与换绑的相反语义。
- `tests/config-store.test.ts` 增加新配置键的持久化、非法值拒绝与默认值断言；`tests/split-text.test.ts` 按新分段契约重写（含唯一允许的超长例外：最小合法形式本身就超过预算的表格/围栏）；`tests/cold-start.test.ts` 改为断言溢出时**不丢**任何一条。

## [0.10.0] - 2026-10-13

### Added

- `/s list [current] [all|<数量>]` 与 `/workspace list [all|<数量>]` 支持窗口参数：默认各显示 20 行，显式数字看更多，`all` 显示全部；被截断时末尾追加「显示 20/N，看更多: … all（或 … <数量>）」提示（`/s list current` 提示同范围的 `current` 形式）。`all` 不设上限。
- 会话置顶：`/s pin [编号]` / `/s unpin [编号]`（省略编号时作用于当前会话，带编号时按 `/s list` 的行号解析）。读写宿主注册表的持久置顶集合（`workspaceRegistry.pinnedSessionIds` / `pinSession` / `unpinSession`），与 GUI 侧边栏共享同一份事实源，任一端操作另一端立即一致。`/s list` 把置顶会话排在最前并标 `📌`，列表标题注明「📌 置顶优先」。置顶区内部仍按最近活动时间降序（对应 GUI 的「最近更新」视图，置顶时间不参与排序），无置顶时行序与改动前完全一致。归档与置顶互斥：已置顶会话幂等提示、已归档会话拒绝置顶；宿主未提供该服务时提示并降级，不报错。
- 在微信里回答权限/提问卡后给出回执：`✅ 已允许权限卡 P{n}（工具名）。` / `⛔ 已拒绝权限卡 P{n}（工具名）。` / `✅ 已回复提问卡 P{n}。`。覆盖裸回复、`P{n}=…` 指定、一次 `P1=1 P2=2` 批量四条路径。结算会把卡片从待处理表里摘除，因此 `P{n}` 在整批处理开始时一次性快照——否则 `P1=1 P2=2` 的每条回执都取不到编号，只能降级成不带编号的文案。已被其他端抢先处理的卡仍只回「已在其他端处理」，不会误报成功。回执是用户自己动作的确认，不受 `/notify` 两个开关与静默模式影响。

### Changed

- 跨会话卡片正文的提示由「来自其他会话」改为「**❗来自其他会话**」，与当前会话的卡一眼可分。
- `/s list` 的行序改为「置顶优先，其余按最近活动降序」：置顶会话（`📌`）排在最前，`/s switch <编号>` 与 `/s pin <编号>` 的编号都按这个顺序解析。无置顶时顺序不变。
- `/workspace list` 标题由「按最近使用排序」改为「按添加顺序，共 N 个」：注册表顺序本就是添加顺序（新建的排最前，之后只有 GUI 拖拽会改），旧文案与实现不符。
- `/workspace list` 默认由不限条数改为 20 行，避免工作区很多时一次生成上百条分段消息、把微信发送额度全部吃满。

### Fixed

- `/s list current` 的当前目录匹配改用宿主的 canonical path 规则（`fs.promises.realpath`，与 `@deepseek-ai/dsh-workspace` 的 `realpathNormalize` 同源）：`C:\work` 与 `C:\work\`、含 `.`/`..` 段或混用分隔符的写法现在能匹配到同一批会话，不再误报「当前工作目录下暂无会话」。Windows 上大小写也一并折叠，与 GUI 工作区分组保持一致；目录不可解析时退化为 `path.resolve` 归一。
- `/workspace list` 的「◀ 当前」标记使用同一套规范化比较。
- `/s new` 复用空白会话时同样改用 canonical path 比较：此前若设置页 `cwd` 改过写法（尾斜杠、大小写）或 `/workspace switch` 传入的路径写法与会话 header 里记录的不同，`/s new` 会找不到可复用的空白会话而**不断新建**，同一目录下堆积多个空会话；现在与 GUI「新建会话」的复用行为一致。
- 跨会话任务完成/报错提醒的收件人解析（`watchedSessions` 未命中时的 workspace/cwd 回退路径）改用同一套规范化比较，避免 cwd 写法不同导致提醒发给错误的用户或落到「首个已知用户」兜底。
- 删除无调用方的死代码 `DshOps.workspaceOfSession`（此前只有 `dist/` 里的编译产物引用它）。

### 说明

- `/s switch <编号>` 的编号仍按**完整**列表校验（保持原行为）：默认列表只显示 20 行，但 `/s switch 25` 依旧能切到未显示的第 25 条。

## [0.9.11] - 2026-10-07

### Fixed

- 修复微信 `/preset switch` 无法写入 DSH 0.2 设置的问题：根据设置服务公布的命名空间写入 `agent-preset-registry.selectedDefault`，与 GUI 的默认 Preset 选择同步；保留旧版 `agent-presets.default` 接口兼容。
- 设置写入失败时明确提示「默认 Preset 切换失败，默认 Preset 未更改」，不再误报「已切换」或「仅本次进程内生效」，也不会继续修改空白会话的 Preset。
- 新增 Preset 切换回归测试，覆盖新版与旧版设置接口、新会话默认值、空白与已有内容会话，以及设置服务缺失和拒绝写入的情况。

## [0.9.10] - 2026-10-07

> 0.9.8、0.9.9 未发布到 npm，本次一并发布，变更合并记录于此。

### Added

- 非静默模式将思考与工具合并为过程分组消息，内容采用桌面端收起条目的规则：中文工具标题、思考首行、路径/描述、任务清单完成计数与变更；成功结果正文隐藏，失败仅显示一行错误。分组标题按类别汇总（如 `已读取文件并执行了命令`），并带 emoji（`⚙️ 🧠 📄 🔍 💻 🌐 📝 ✏️ 📋 ❓ 🤝`，失败为 `❌`）。

### Changed

- `engines.dsh` 由精确匹配 `0.2.0-rc.2` 改为 `>=0.2.0-rc.2`，允许在更高版本的 DSH 上安装；低于该版本的 DSH 仍会被拒绝安装。
- 出站文本改为官方微信渠道（[Tencent/openclaw-weixin](https://github.com/Tencent/openclaw-weixin)）的 `StreamingMarkdownFilter` 语义，不再一律剥掉 Markdown 标记：微信能渲染的语法（`**粗体**`、链接、H1–H4 标题、代码块、行内代码、`>` 引用、`---` 分隔线、表格）原样发送，只移除图片（整段）与 H5/H6 标记，并去掉包裹中文的 `*`/`_`/`***`/`___` 强调标记（内容保留）。
- 微信渠道提示词默认值去掉「纯文本」要求，改为「支持简单的 Markdown」；设置页已保存过旧正文的用户仍使用自己的值，可在设置页改回默认文案。
- 「任务完成提醒」改名为「跨会话任务完成提醒」（设置页、`/status`、`/notify` 输出、`/help` 同步），并去掉 `/notify` 帮助与设置页提示里多余的后台任务说明。
- 「跨会话决策推送」设置页提示去掉「后台任务完成 / 报错请用旁边的…」一句。

### Fixed

- 修复过程推送实际仍在正文结束后才发送的问题。DSH 为**每一帧**（start、每个 chunk、end）分配新的 `revision`，而旧代码要求 chunk 的 `revision` 与 start 帧相等，导致真实运行时所有流式 chunk 被丢弃，只能等 `assistant/message` 提交后才发送过程。现改为「`revision` 必须严格大于上一次处理过的值」，收到下一段正文的首个有效片段即发送待发过程，正文提交后单独发送。
- 补齐过程分组标题、思考及各类工具条目的 emoji。
- 流式思考与提交消息去重，不再重复推送同一段思考。
- 保持过程、正文及长消息分段的发送顺序：失败或限流时后续消息追加到 FIFO 缓存而不越过未发送的过程分组；退出登录、切换会话、静默开关与插件停止都会清理未发送的过程和流状态。
- 测试改用真实递增 revision 序列，并新增回归用例（此前用例统一传 `revision: 0`，掩盖了流式帧被丢弃的缺陷）。

## [0.9.7] - 2026-10-06

### Changed

- `engines.dsh` 改为精确匹配 `0.2.0-rc.2`，安装兼容性限定为当前桌面版 DSH 版本。

### Fixed

- 修复同一条微信入站消息重复投递、并发创建多个 DSH 会话的问题（#9）。按用户与有效服务端 `message_id` / `seq` 去重，同一用户的会话检查与创建串行执行；相同文本但不同消息身份及无有效身份的消息仍正常处理。
- 停止/重连将取消进行中的长轮询，丢弃旧轮询迟到的消息；重连等待旧轮询结束后只启动一个新轮询。插件停止后，尚在等待会话创建或媒体转换的消息不再启动推理。
- 修复 DSH 0.2 设置服务不再提供 `get()` 时，微信 `/status` 和实际繁忙投递错误回落到排队的问题。改为从 `describe()` 读取 `ui-conversation` 的当前生效值，桌面版插话/排队设置与微信同步。

## [0.9.6] - 2026-09-10

### Changed

- `/history` 默认只列真人轮次和助手回复；压缩检查点、插件注入、goal 续跑等合成 user 消息标成「系统」，用 `/history all` 一起查看。冷路径仍读完整原始日志，不改成模型当前面。
- `/history` 每条改成独立一块：`👤 你` / `🤖 助手` / `⚙️ 系统` 单独一行，正文保留原来的换行，不再压成一行摘要。

## [0.9.5] - 2026-09-10

### Fixed

- `/status` 的「权限」行和 `/perm list` 的「当前会话」标记在 DSH 0.1.5 上不再静默消失。`permissionPresets.current()` 改为传入活 Session（宿主自 0.1.2-alpha.2 起走 `sessionProjections.stateOf(session, "permissions")`），不再传事件数组。

## [0.9.4] - 2026-09-10

### Fixed

- `/s list current` 现在会提示并支持 `/s switch current <编号>`；紧接着使用普通 `/s switch <编号>` 也会复用最近一次列表的编号快照，切换时不再把当前目录列表的编号误映射到全量 `/s list`。

## [0.9.3] - 2026-09-10

### Changed

- 适配 DSH **0.1.5-rc.1**：`setup(agentCtx, agent)` 使用显式 Agent（`ctx.agent` 已移除）；仍兼容旧 host 把 Agent 挂在 context 上的单参数调用。
- 会话 raw-log 读取按代选择最高 `session.vN.jsonl[.zstd]`（当前为 v3）。迁移后 v0 源文件会留在目录里，不再误读旧代。
- 热路径日志优先 `session.snapshotEvents()`（0.1.5 公开 API），没有时再回落到旧的 `session.events` 数组。`/history`、`/s list`、`/preset switch` 空白判断、权限 `current()` 共用这一层。
- `engines.dsh` 提高到 `>=0.1.5-rc.1`。低于此版本的 DSH 安装时会被 `dsh plugin add` 拒绝。

## [0.9.2] - 2026-09-09

### Fixed

- `/model switch` 按已知提供商前缀切分，不再用第一个 `/` 截断模型 id。OpenRouter 这类 `openrouter/inclusionai/ling-3.0-flash-fin:free` 可以切到正确模型；漏写 `/` 时提示用法，不再当未知命令转发给 agent。

### Changed

- `/s list` 冷启动不再对每个会话走 `sessionQuery.listEvents()`（会完整 inspect 整本日志）。排序改为 live 会话内存日志 → 投影缓存 `sessionListMetadata.lastPromptAt` → 原始日志**从尾部**找最近一次 `user/message`；只有实际展示的 20 条才折叠 title + live preset。同一条日志的二次 `/s list` 仍是 stat 命中缓存。
- `/s new` 找可复用空白会话时，对明显已经聊过的会话（live 日志 / 投影缓存 / 日志大于空白 header）不再 `listEvents()` 整本 inspect；只有小文件且无法判定时才回落到完整读取。
- `/status`、`/s switch`、`/workspace switch`、`/preset status` 以及卡片来源标签不再走 host `readTitle()`（整本 inspect）；标题和 live preset 与 `/s list` 共用 raw-log fold。`/s switch` 编号与 `/s list` 使用同一套廉价 recency。

## [0.9.1] - 2026-09-07

### Changed

- 设置页连接表单只保留 `cwd` 与 `cardTimeoutMs`；`baseUrl` / `cdnBaseUrl` / `botType` / `textChunkLimit` 仍可写 `config.json` 或插件 `config:`，保存配置不会清空它们。
- 设置页 WeChat 卡标题行新增醒目的 **指令帮助** 按钮，展开与微信 `/help` 同源的本地命令列表（`GET /wechat/api/help`）。DSH 原生命令仍只在微信 `/help` 末尾按当前 profile 列出。

### Fixed

- 设置页字段 `?` 说明气泡改为挂到页面上并避开视口边缘，不再被设置对话框裁切。

## [0.9.0] - 2026-09-06

### Added

- 跨会话决策推送：`/notify on` 后，任意会话的权限/提问卡整卡推到微信（带来源标签与 `P{n}` 编号），可直接回复拍板，不必先 `/session switch`。
- 后台任务完成/报错提醒拆成独立开关 `notifyTaskEvents`（默认关）；微信 `/notify tasks on|off`，设置页「任务完成提醒」。

### Changed

- `/notify` 只控制决策卡，不再兼管任务完成/报错。关闸时入站拦截、`/rq` `/history` 都只覆盖当前会话，避免没推过的后台卡吞掉当前会话消息。
- `/status` 待处理拆成「当前」和「跨会话」两行。
- `/rq` 只关闭当前会话的卡（提问+权限）；其它会话用 `P1=/rq`。去掉「全部拒绝」；不再单独用 `/rp`。
- 设置页「跨会话通知」改名为「跨会话决策推送」，帮助文案与 `/status` 同步。

### Fixed

- 登出/换号时清掉 `pushedCardRpcIds`，避免推送去重标记残留。
- 只有一张跨会话提问/权限卡时，裸回复（文字或 `1`/`2`）发给当前会话，不再误答那张后台卡；后台卡必须 `P{n}=…`。
- `P1=/rq` 关闭对应编号的卡，不再当普通文本转发。
- 微信 `/rq` 关闭 plan 模式的 `exit_plan_mode` 卡片时，与 Web 点「Keep planning」一致，不再 abort。
- 普通提问卡 `/rq` 改为 Web 打 x 同源的 `ASK_CANCELLED`（`the user cancelled ask_user_question`），不再误报 `ASK_ABORTED`。
- `P{n}` 在提问卡和权限卡之间统一编号（先提问后权限）。跨会话 plan 卡回 `P1=文字` 不再被当前会话权限卡当成审批回复。

## [0.8.0] - 2026-09-04

### Added

- 设置页 WeChat 卡下方新增「已知限制」说明，告知用户微信 iLink 的 10 条/窗口上限（需在微信端主动发消息解锁 /next）和 24 小时互动窗口（超时后必须用户先发消息才能继续接收 bot 回复）。
- 微信渠道提示词可配置：设置页开关 + 可折叠正文编辑（默认收起）；微信 `/surface on|off|status`（别名 `/wxprompt`）切换开关。默认关闭。配置写入 `~/.dsh-wechat/config.json` 的 `surfacePromptEnabled` / `surfacePrompt`。
- 静默模式改为全局配置 `config.json` 的 `silent`（设置页 / `/silent` 共用），重新扫码后仍保留。

### Changed

- 适配 DSH **0.1.2-alpha.3**：审批/提问卡从已删除的 `apiProxy.events.mux` + `respond()` 改为 Host `approval/request` / `user-questions/request` waterfall 竞速（微信与 GUI 谁先答谁生效）。不再兼容 0.1.1-rc.2。
- Client 半部 `dsh.client.inject` 去掉已下架的 `@deepseek-ai/dsh-client-runtime`，改为 `dsh-client-ui-settings` + `dsh-client-ui-slots`。
- 用户消息 id 改由 `createUserMessage` 自行铸造（0.1.2 禁止调用方传入 `id`）；微信溯源改为记录铸造后的 id。
- 冷会话 `/history` 优先走 `sessionQuery.readSession()`（0.1.2 的 `listEvents` 不再带 `data`）。

### Fixed

- DSH 0.1.2：微信回答提问/权限卡后，Web UI 卡片一直不消失。瀑布竞速微信先返回时没有 abort 传给 GUI 的 `request.signal`，0.1.2 的 composer 卡只在该 signal abort 时才收起。现在给 `next()` 分叉一份 GUI signal，微信答完或取消后再 abort 这份（不碰 turn 的 `exec.signal`），Web 卡会随 Gateway `cancel` 帧收起。
- flush 剩余摘要（`✅ 已发送 N 条…`）和 `/status` 正文发送失败时不再写入 outbound 缓存。原先真实缓存发不出去时，这些控制回执会把自己再塞进队列，表现为「已发送 0 条」后缓存条数随 `/status` / `/next` 递增。管理命令仍会先自动 flush。
- `/status` 会话级投影截断不再切开 emoji 代理对；发送前会清洗孤立 surrogate。这类正文会让 iLink 返回 `ret=-1 invalid request`，flush 卡在队头「已发送 0 条」。flush 遇到无法投递的缓存会丢掉该条并继续发后面的。
- 微信渠道提示词在 DSH 0.1.2 后失效：`createUserMessage` 禁止调用方传入 id 后，`markWechatMessage` 写在 `followup` 返回之后，而 `agent.followup` 会同步发出 `agent/inbox/spliced`，splice 处理器把刚设的 `"wechat"` 覆盖成 `"gui"`，assemble 时永远读到空上下文。改为在 followup/steer **之前**记录铸造 id；`user/message` echo 命中微信 id 时重新标 wechat。
- 设置页「静默」在重新扫码后被取消勾选、保存也不生效：静默原先只写在会被 `relogin` 清空的 per-user `state.json` 上，无绑定用户时 Web 保存直接跳过。现改为写入 `config.json` 的全局 `silent`，无用户也可保存；重新扫码后的新用户继承该开关。
- 设置页在 0.1.2 上因缺失 `dsh-client-runtime` 无法挂载的问题。

## [0.7.2] - 2026-08-27

### Changed

- 设置页去掉「重连」按钮，并移除 `/wechat/api/reconnect`。重新扫码已经覆盖换号/重新登录；保存网关配置后仍会在内部重启长轮询。

### Fixed

- 退出登录 / 重新扫码不再继续锁定上一个微信用户：会清空内存里的 single-user peer、`state.json` 用户表和旧 bot 的 `sync-buf.json`。换微信扫码后，新号的入站不再被记成 `ignore inbound … (single-user peer is <旧号>)`。无 token 启动时同样释放旧绑定；保存网关配置触发的内部重连仍保留当前用户。

## [0.7.1] - 2026-08-27

### Fixed

- 修复微信真实连续发送上限响应被误判成功：`sendmessage` 返回 HTTP 200 + `{"ret":-2,"errmsg":"prepare failed"}` 时，现在会将窗口校准为 10 并把未投递消息写入唯一单用户 FIFO，不再静默丢失。其他非零 `ret` / `errcode` 也不再被当作发送成功。
- 单用户出站计数与待发队列持久化到 `state.json`：普通 DSH 更新、重启和重连后恢复，不再从 0 重新计数；下一条微信入站仍重置窗口并自动补发，登出、重新扫码或 `-14` 恢复彻底失败时清空。
- assistant 回复与 `send_wechat` 发送串行共享同一份 10 条预算；窗口已满时不再额外发送必然失败的缓存提示。

## [0.7.0] - 2026-08-27

### Changed

- 单用户：只服务第一个微信 peer，后续不同 `from_user_id` 入站记录日志并忽略。
- 取消应用层 context token 门闩：不再持久化 / 回灌 `lastContextToken`，也不再因「没有 context token」把出站 park 进 outbound cache。iLink 请求体里若入站带过 `context_token` 仍会附上，但发送只看 bot token。
- bot token **没有**（未登录 / 退出 / 重新扫码中）：出站丢弃并打 `drop outbound (bot token missing)`，不进缓存。
- bot token **`-14` 恢复中**：消息和审批/提问卡写入 outbound cache（`park outbound (-14 recovering)`）；`getUpdates` 恢复成功后自动静默补发（`flushing N parked item(s)`）。连续 notifyStart 失败达到重扫阈值则丢弃缓存（`re-scan required — discarding parked outbound`）。
- 退出登录 / 重新扫码：仍清空 outbound 队列，不把 GUI 窗口里的回复补发到微信。

### Added

- `/status` 在当前会话有未回答的提问卡 / 权限卡时增加 `• 待处理:` 行。
- `/history` 在聊天摘要之后完整重发当前会话仍 pending 的提问卡 / 权限卡（可直接回复）；无历史但有卡时也会重发。
- `/history` 单条摘要截断从 300 字提到 800 字，超出仍加 `…`，完整原文（≤ 800）原样输出。
- `/history` 最近的助手消息不再截断，完整原文原样输出（即使超过 800 字）；其它条目仍按 800 字 + `…` 截断。长助手消息会被 `splitText`（`textChunkLimit=4000`）自动拆到下一条微信。
- `/status` 加 emoji 颜色标记（iLink 文本消息不支持 `<font color>`，靠 emoji glyph 在微信端彩显）——
  - 静默模式 `on` (停止转发到微信) → 🔴，`off` → 🟢
  - 跨会话通知 `on` → 🟢，`off` → ⚪
  - Agent `running` → 🟢，`idle` → ⚪，`（未加载）` → 🔴
  - 繁忙投递 `steer` → 🟢，`queue` → ⚪
  - 权限 `danger-*` 行加 🔴
  - `• 待处理:` 行整行加 🔴（需要立即回复）

### Fixed

- HTTP 200 + `errcode: -14` 的 `sendmessage` 不再被当成发送成功。
- `logout` / `relogin` 清空 outbound 队列和静默缓冲，避免退出后在 GUI 聊的回复在重新扫码后被下一条微信 flush 出去。
- 重启 / 点「重连」后 `session/event` 与 mux 整条 feed 静默：`reconnect`/`logout`/`relogin` 只停 iLink 长轮询，不再 `stopMux`；`attachMux` 做成单例循环（HMR 不再双开）；`session/event` 兼容 `session.id` / `header.id`；inject 10s 未回调、mux 开流/断流都打日志。

## [0.6.5] - 2026-08-26

### Fixed

- iLink `getUpdates` / `sendMessage` 在 `errcode: -14 "session timeout"` 时陷入 60 分钟死循环。原先 monitor 命中 -14 就 pauseSession 60 分钟，60 分钟后重试 `getUpdates` 但**从不重建服务端会话**，立刻再次拿到 -14，再 pause 60 分钟——无限循环。改动沿用 Tencent/openclaw-weixin [PR #161](https://github.com/Tencent/openclaw-weixin/pull/161) 的恢复合约：`src/weixin/monitor.ts` 命中 -14（包括解析得到的 `resp.errcode === -14` **和** undici `InvalidArgumentError: invalid content-length header`——后者的根因是 iLink 对 -14 返回 HTTP 200 + 畸形 Content-Length，body 还没读就抛了）时先调 `ilink/bot/msg/notifystart`（10s timeout）重建服务端会话；成功 → 重置状态 + 5s 后重试；失败 → 指数退避（5s → 10s → 20s → … 封顶 5 min），连续 6 次失败才提示「请重新扫码」；任何成功的 poll 会重置恢复状态，避免单次 -14 拖出的大 backoff 污染未来。`src/weixin/api.ts` 顺手修了上游 [PR #118/#120](https://github.com/Tencent/openclaw-weixin/pull/120) 的手动 `Content-Length` 头（Node 24+ 的 undici 严格校验 body 字节数会抛 `RequestContentLengthMismatchError`，让 fetch 自己算就好）。参考 issue #1
- 新增 `tests/api-session-timeout.test.ts`（8 个用例：谓词匹配 / cause 链 / 环状 cause 不死循环 / 不误报普通 fetch 错 / `getUpdates` 不重试不包装地传播）+ `tests/monitor-session-timeout.test.ts`（7 个用例：parseable -14 与 content-length 错误共走恢复路径、notifyStart 成功后状态重置、失败 backoff 远低于 60 min、正常流量不调 notifyStart、连续两次 -14 都能恢复、6 次持续失败后 re-scan 提示出现）

## [0.6.4] - 2026-08-25

### Changed

- `/s list` 现在显示每条会话实际运行的 Preset（事件感知），而非会话创建时的 header 值；当一条会话在创建后用 `/preset switch cordis` 切到过 cordis 但 header 仍是 standard，会列成「Preset:创造模式」。新增 `src/dsh/session-log.cjs`（多 frame Zstandard，按 `(path, size, mtime)` 缓存，追加只扫尾巴）直接读 `session.jsonl.zstd`，避免走 `sessionQuery.listEvents`（该接口不带 `data.agentPreset`）；`resolveSessionPreset` 接受可选 `cwd`，`/s list` 直接传 header 里的 cwd，每行不再单独查表
- `/status` 把一行 `Preset:` 拆成两行：「当前会话 Preset」跟在 Agent 后，「默认 Preset」放在权限之后；默认与当前会话一致时默认行始终存在，未绑定会话时为「（未绑定）」
- `/preset status` 改为显示全局默认 Preset（与 `/preset list` 同源），不再误读当前会话 live preset；当前会话与全局默认不一致时另起一行「当前会话」

### Added

- 新增 `tests/preset-display.test.ts`（6 个用例）覆盖 `/s list`、`/status`、`/preset status` 的展示合约
- 新增 `tests/session-log.test.ts`（4 个用例）覆盖 `session-log.cjs` 的缓存命中、追加只扫、新切换覆盖旧值
- `scripts/copy-client.mjs` 同步把 `src/dsh/session-log.cjs` 拷到 `dist/dsh/`，避免 tsc 不复制 `.cjs` 造成运行时缺文件

## [0.6.3] - 2026-08-24

### Changed

- `/workspace switch` / `/workspace add` 成功回复补一行「已恢复会话: 名字（完整 id）」；工作区没有可见会话时改说「该工作区暂无会话，发送消息将创建」。恢复时跳过已归档会话
- `/session switch` 成功回复同时带会话名字和完整 id（不再只回 id 前 12 位）
- 去掉桥接日志里的 `typing ended for …`（输入态收起逻辑不变）
- 提问卡 / 权限卡的桥接套壳文案改为中文（回复提示、`/rq` 说明、权限卡标题与选项说明）；DSH 插件给出的题干/选项原文不翻译

## [0.6.2] - 2026-08-24

### Fixed

- 设置页 WeChat 卡点击「重新扫码」后二维码不刷新、扫码成功状态不变：原来只在 mount 和 save/relogin/reconnect/logout 之后单次调 `refresh()`，但 host 的 `/relogin` 同步把 phase 设为 `idle`、再异步 (`void startLoginFlow()`) 启动 QR 生成，客户端那一次 refresh 看到的还是 `idle`；扫码成功阶段 (`waiting-qr → scaned → logged-in`) 也是纯 host 端异步转换，客户端无任何 in-flight action 可等。修法：客户端 `WechatSection` 在 phase 不是 `logged-in` 时每 2 秒轮询一次 `/status`，进入 `logged-in` 后自动停止（和独立 `/wechat/qr` 页面 `setTimeout(poll, 2000)` 一致）。`refresh()` 的 `setForm((prev) => prev ?? ...)` 仍然只在首次填充，轮询不会覆盖用户正在编辑的表单
- DSH 原生命令(`/plan`、`/goal`、`/compact` 等)在微信端全部抛 `⚠️ 命令执行异常：Cannot read properties of undefined (reading 'aborted')`：桥接把 `abort.signal` 当作 `ctx.commands.execute` 的第 3 个参数传入，但 host 实际签名是 `(agent, line, images, signal)` 4 个参数——`signal` 被错误地放到 `images` 槽位里，host 内的 `signal` 形参实际为 `undefined`，于是 `if (signal.aborted)` 那一行立刻炸。修复：调用改为 `execute(agent, line, [], abort.signal)`；同时把 `NativeCommandsSurface` 与 `DshOps.CommandsService` 的 `execute` 签名改为 `(agent, line, images, signal)`，并在 `tests/native-command.test.ts` 增加 1 个回归用例 + 在已有 rawInput 用例里增加 `images`/`signal` 形状断言，防止再次退回到 3-arg 形态
- `/model switch` 把之前 `/reasoning switch` 设过的推理等级 (`reasoningEffort`) 擦掉，导致 `/status`（和 `/reasoning status`）的 `• 模型: X/Y（推理: <name>）` 附注在切模型后消失、`默认` 一行也丢失、`/next` 之后的新会话继承不到 effort：写覆盖项与持久化默认时本就不该覆盖 user 已经选过的 effort（`applyModelOverride` 注释也承诺「`/model switch` does not clear a set effort」），实际实现却没做到。修复分两层：
  - **写时保留**：`handleModelCommand` 的 `switch` 分支先读「覆盖项 → 持久化默认」里的 effort，若新模型 `resolveModelInfo` 仍支持同一个 effort id，则把 `reasoningEffort` 一起写进新的 `selection` / `saveSelection`；不支持则清空（避免 LLM 拿到非法值）。命令回复追加「（推理等级 <name> 保留，用 /reasoning 调整）」一行提示
  - **读时回退**：`resolveEffectiveModel` 在覆盖项缺 effort 但持久化默认对同模型有 effort 时把默认 effort 合并进来——升级前已处于损坏状态的用户无需重新 `/reasoning switch` 也能在 `/status` 立刻看到原本的 effort；仅当 provider/model 一致才回退，避免默认的 effort 串到不同模型上
- 新增 `tests/model-reasoning.test.ts`（11 个用例）覆盖：覆盖项 / 默认优先级排序、新模型支持/不支持 effort、不支持推理能力的模型、`applyModelOverride` 合并契约（无 effort 保留 caller 的、有 effort 覆盖 caller 的）；README `/model` 命令行同步注明「当前推理等级若新模型支持则一并保留，否则清空」
- 设置页 README 描述中的登录阶段标签与代码 `PHASE_LABEL` 对齐（`已扫码，待确认` / `登录失败`，原简写为 `已扫码` / `失败`）

## [0.6.1] - 2026-08-22

### Fixed

- 重启 DSH 后、未先在微信发消息时，Web UI（GUI）触发的 AI 回复静默丢失：外发所需的 iLink `context_token` 此前仅存于内存（只在收到微信入站消息时填充），重启后映射为空 → `sendReply` 顶部守卫直接丢弃绑定会话的每条回复（`send_wechat` 工具同理返回 "user has not messaged yet"），直到用户下一次微信 ping 才恢复。修复分两层：
  - **持久化 + 恢复**：每用户最新 `context_token` 写入 `state.json`（`UserState.lastContextToken`），`start()` / `reconnect()` 时回灌内存映射——重启后无需先发微信即可直接送达；若服务端拒绝已过期的旧 token，发送失败自动转入 `/next` 缓存队列，下一条微信消息到达时补发
  - **不再静默丢弃**：彻底无 token（未登录 / 从未有微信交互）时，`sendReply` 改为把格式化分段后的回复暂存 outboundCache（下一条入站消息自动 flush），并新增 `MAX_OUTBOUND_CACHE=100` 上限防止离线期间无限增长（超出丢最旧）；新增 `tests/cold-start.test.ts` 覆盖持久化、重启恢复、暂存补发、队列上限四个场景

## [0.6.0] - 2026-08-22

### Changed

- `send_wechat` 工具接入微信限流管线：工具推送与 assistant 回复共用同一份每用户 10 条窗口预算（`wechatMsgCount`），超限不再直发（避免撞网关频控），而是进入 `/next` 缓存队列——与回复路径同一套「缓存 + 💾 提示 + `/next` 或下一条消息自动 flush」恢复流程；被限流/发送失败的推送返回 `ok: true` + 排队说明（桥接层接管投递，模型不会因收到错误而重试、避免 flush 后重复送达）；正常路径返回文案逐字不变
- 出站发送收敛为单一入口 `deliverOutbound()`：预算判定、⚠️ 第 8-10 条提示后缀（仅作用于发送 payload，缓存原文保持干净）、失败入队、💾 暂存通知去重全部内聚，`sendReply` 与工具路径共用

### Fixed

- 缓存的图片/视频在 `/next` 取回时退化为文件附件：`flushPending` 改用 `mediaTypeForFile` 保留原生媒体类型，与直发行为一致（图片内联显示）
- 无法读取的缓存文件（临时文件已被清理等）在每次 flush 时无限重试：现在读取失败即丢弃该条并在完成摘要中提示（`N 条文件缓存因无法读取被丢弃`）
- 发送失败的回复静默入缓存、用户无感知：现在同样触发一次 💾 暂存提示（文案泛化为「微信限流或发送失败」）
- `send_wechat` 传入不存在的 `file_path`：立即返回 `ok: false`（`file not found`）且不污染缓存队列

## [0.5.5] - 2026-08-21

### Added

- 繁忙时投递行为（与 DSH 同源）：agent 运行中收到微信消息时，按 DSH 设置 `ui-conversation.busyEnter`（GUI 通用设置的「繁忙时 Enter 键行为」）决定投递方式——`queue`（默认）走 `agent.followup` 排队下一轮，`steer` 走 `agent.steer` 立即插入运行中轮次的最近 step 边界（窗口已关闭时由 AgentLoop 自动降级为下一次唤醒的排队轮，消息不丢）；空闲会话始终新开一轮，与 GUI「空闲 Enter=Queue」语义一致。媒体消息同路径覆盖
- 新增 `/enter queue|steer|status` 微信命令（别名 `/busy`，支持 `排队`/`插话` 中文参数）：直接读写 DSH 设置文档 `ui-conversation` 命名空间（`$DSH_HOME/settings.yaml`），与 GUI 设置页双端共用同一事实源、实时互见；设置服务缺失/命名空间未注册时读回落 `queue`（等同旧行为）、写提示降级；卡片等待时可 bypass 执行
- `/status` 新增 `• 繁忙投递: queue（排队）/ steer（插话）` 一行；帮助与 README 命令表同步
- `DshOps.busyEnter()/saveBusyEnter()`：结构化读取/写入 host settings（`get(ns)` resolved 值 + `update(ns, patch)`），异常隔离回落

## [0.5.4] - 2026-08-20

### Fixed

- 设置页 `WeChat` 卡片的 `跨会话通知` 与 `静默` 开关勾选后 1-2 秒回弹、来不及保存：`src/client.js` 移除 3 秒轮询对表单的强制覆写（`setInterval(refresh, 3000)` + 每次 `refresh` 无条件 `setForm({crossSessionNotify/silent: server值})`），改为仅在进入页面时初始化一次（`prev ??`），后续仅在 `保存配置` / `重新扫码` / `重连` / `退出登录` 成功后显式 `refresh()`，本地编辑直到保存前不再被覆盖

## [0.5.3] - 2026-08-20

### Added

- 新增 `/history [数量]` 微信命令：查看当前会话最近历史消息，默认 5 条、最多 20 条（`/history`→5、`/history 10`→10、`/history 30`→20，`0`/`abc` 等非法参数回 `用法: /history [数量]（1-20，默认 5）`）；按时间升序渲染为 `序号 [时间] 角色: 摘要`（`你`/`助手`），单条超 300 字截断为 `…`，自动走 `sendReply` 的 `splitText`/`10条限流`与 `/next` 缓存；无会话/空历史友好提示；帮助与 `isBypassSlashCommand` 同步、去重 `history`，卡片等待时仍可执行
- `DshOps.getSessionHistory(sessionId, limit)`：优先读内存 `agents.get(sessionId).session.events`，回落 `sessionQuery.listEvents` 持久化日志，兼容 `data.message.content[]` / `data.content` / `data.text` 等多形态抽取，异常隔离回空

## [0.5.2] - 2026-08-20

### Changed

- `/reasoning` 命令语法统一为 `list | default | switch <等级>`，与 `/workspace`、`/session`、`/preset`、`/model`、`/perm` 一致；裸等级名（如 `/reasoning high`）不再被识别为切换，需显式 `/reasoning switch high`；帮助与 `/reasoning list` 提示同步更新
- 设置页 `WeChat` 卡片的 `cwd`、`textChunkLimit`、`cardTimeoutMs`、`跨会话通知`、`静默` 字段标签后新增 `?` 图标，hover/键盘聚焦弹出黑色气泡说明字段语义（纯 CSS 实现，无新依赖）

## [0.5.1] - 2026-08-19

### Added

- 跨会话通知（单用户单闸，默认关闭）：后台会话的已完成（`turn/end`）、报错（`agent/error`）、审批/提问卡通过微信提醒，卡片与完成/报错共用同一开关；新增微信命令 `/notify on|off|status`（别名 `/watch`），与网页设置同源
- `/status` 新增 `• 跨会话通知: on/off` 一行（单用户单闸）
- 设置页 `设置 → WeChat` 合并为单卡：连接表单（`baseUrl / cdnBaseUrl / botType / cwd / textChunkLimit / cardTimeoutMs`）+ `跨会话通知`（全局）与 `静默` 开关同卡，按 **保存配置** 统一落盘；状态与用户数同卡显示

### Changed

- 跨会话通知收敛为单用户单闸：`shouldNotifyCrossSession` 仅看全局 `config.crossSessionNotify`，`inherit/on/off` 的每用户分流已移除；`/notify` 直接读写全局并落 `config.json`
- 设置页由 3 卡收敛为 1 大卡，文案精简，单用户场景不再展示多用户列表

### Fixed

- 关闭跨会话后，网页回答提问仍向微信推送 `✅ 提问已回答` / `🔒 权限结果` 的回声：`approval/resolved` 与 `question/resolved` 现同样受 `crossSessionNotify` 总闸门控
- 网页 `静默` 勾选即时 `已更新` 的不一致：改为与 `跨会话通知` 同为保存才生效（`POST /wechat/api/config` + `POST /wechat/api/user {silent}` 一次保存）
- 网页 `POST /wechat/api/user/:id` 的 `405`：移除对 `req.method` 的硬校验，新增 `POST /wechat/api/user` 直达路由（`{userId, silent}`），`prefix` 与 `exact` 双注册兜底

## [0.5.0] - 2026-08-19

### Added

- 原生 slash 命令接入：微信消息先查询 DSH 的 `ctx.commands` 注册中心
  （`@deepseek-ai/dsh-commands`），命中的命令（`/plan`、`/goal`、
  `/compact` 等）走原生 handler，与 GUI 同款命令管线、回执、日志生命周期；
  DSH 加新命令 bundle 微信端零改动自动可用
- `/status` 末尾的"会话级状态"段：通过 `ctx.sessionProjections.snapshot()`
  通用读取 DSH 全部 session-level projection（plan mode、goal、
  tokenUsage、contextPressure、sessionStats、imageLimits、permissions
  等），按 `[模式]` / `[用量与统计]` / `[会话]` / `[其它]` 四段显示，
  每个已知 key 走专有 smart renderer（`on` / `active · ship · 3/64 轮`
  / `192.0k / 1.0M（18%）` 等），未知 key 走 JSON fallback
- `parseCommandName(text)` —— DSH 命令注册中心 `parseCommand()` 的
  最小 wire 镜像；用于"未知 shape 命令"探测

### Changed

- `/status` 输出末尾的"会话级状态"段重写：从平铺的
  `• key: {...json}` 改为分组 + smart formatter 形态：`plan` 行显示
  `on`/`off` 而不是 `{active:true,pending:false}` JSON；`contextPressure`
  显示 `192k / 1M (18%)` 而不是 raw token 数字；`sessionStats` 拆多行
  显示 turns/steps/timing；`null` 显示为 `（无）`、空 title 显示为
  `（未设标题）`、`subagentTiming.settledMs=0` 显示为 `未结算` —— 视觉
  层次清晰、单位换算
- `/help` 输出末尾加 `── DSH 原生命令（当前 profile 已注册）──` 段：
  动态列出当前 profile 注册的 `/xxx` 命令，本地白名单里已有的名字不
  重复出现
- README "与 DSH 原生命令同步" 段折叠到 `<details>` 下，README 顶部一眼
  只剩命令表

### Fixed

- 修复原生命令 dispatch 的 shape bug：`ctx.commands.execute()` 返回
  `{commandId, result: CommandResult}` 嵌套结构，第一版代码读
  `result.kind` 顶层（undefined）→ 错误地走 error 分支 → 显示
  `⚠️ 命令出错：Enter or leave plan mode`（plan-mode description），
  而用户输入 `/plan` 实际已进入 plan mode。修后读
  `execution.result.kind` / `execution.result.text`，并把 success 无 text
  的 fallback 从 description 改为 `✅ <name>`，避免 description 误入
  success 路径

### Removed

- `/compact` 本地特殊路径：`handleCompactCommand` 方法、
  `parseCompactCommand` 函数、`CompactCommand` 类型、`/compact` 在本地
  命令表的行——由 `tryNativeCommand` generic 路径统一处理

## [0.4.3] - 2026-08-19

### Fixed

- 提问/审批卡待处理时输入 slash 命令会被吞为卡片回复：
  `handleMessage` 在收到 `question/requested` 或 `approval/requested` 帧后
  把下一条文本当成卡片答案（`handleQuestionReply` /
  `handleApprovalReply`）。之前只有 `/help`/`/rp`/`/rq`/`/stop`（仅
  question）有"提前命令"分支，其它已识别的管理命令会被强解释为卡片
  答案——`/next` 在提问卡上被当成 custom-text 答案提交给 agent，
  `/next` 在审批卡上变成"unrecognized reply"警告。修复：新增
  `isBypassSlashCommand(text)` 把所有管理命令（`/next`、`/silent`、
  `/status`、`/workspace`、`/session`、`/preset`、`/model`、`/perm`、
  `/reasoning`、`/compact`、`/help`）纳入 bypass 集合；在
  `handleMessage` 顶部统一算 `bypassCard`，两个卡分支前置条件追加
  `&& !bypassCard` 让命令走原有 slash 命令解析路径。`/rp`、`/rq`、
  `/stop` 仍是卡专属语义，留在卡片处理器里保持原行为。

## [0.4.2] - 2026-08-18

### Fixed

- 微信/GUI 提示词自动注入失效：`agent/inbox/spliced` 事件在每条消息的
  生命周期内会发两次——enqueue（`inserted=[wx-msg-...]`）和
  `inbox.claim`（`inserted=[]`，纯删除）；旧逻辑在第二次 splice 里把
  刚设的 `"wechat"` 标记用 `markSessionSource("gui")` 覆盖掉，导致
  `dsh-wechat-surface` 的 `text` 回调在 prompt assembly 时永远读到
  `"gui"` → 微信消息也返回空上下文 → 两端都看不到提示词。修复：只有
  `inserted.length > 0`（真正有新消息入队）时才更新 source 标记，
  `inbox.claim` 的纯删除 splice 不再触碰 marker

- 动态上下文 `text` 回调改为三路取 sessionId（`agent.session.header.id
  ?? agent.session.id ?? agent.id`），兼容 DSH Agent 形状漂移；
  `surface-prompt.test.ts` 新增 enqueue+claim 的 regression test
  验证 `wechat → claim → 仍然 wechat` 不会翻成 `gui`

## [0.4.1] - 2026-08-18

### Added

- iLink `sendtyping` 原生「正在输入」提示：agent 处理一轮时微信端显示
  native typing indicator，与 `/status` 的 `agent.status` 同步——开启于
  `agent/inbox/spliced`（next-turn，无论消息来源是微信还是 GUI，对绑定的
  微信用户来说都在等回复），关闭于 `turn/end` / `agent/error` /
  `bridge.stop()`。长轮次每 10 秒自动续期 typing 防止微信客户端自动隐藏；
  2 分钟 TTL safety net 兜底。`getconfig` 拿 `typing_ticket`，缓存 5 分钟；
  所有失败 best-effort 吞掉，不影响主流程

### Changed

- `send_wechat` 工具解除会话绑定要求：任何会话的 agent 都能调用；
  未绑定会话的消息回退到首个已知微信用户（保持单用户部署默认行为，
  与既有 `recipientForSession` 一致）；无任何微信用户时返回明确错误

### Fixed

- 非当前会话的卡提醒永久吞掉的 bug：之前
  `notifiedCardSessions` 只在 `/session switch` 进该会话时清掉，
  在 GUI 端 / 微信回复 / 超时 / `/rp` `/rq` 解决卡时不会清，导致
  后续同一会话的提问/权限卡永远不再发微信提醒。改为：每次
  `removeApprovalCard` / `removeQuestionCard` 后，若该会话已无
  pending 卡则清掉标记——同一批次仍然只提醒一次，跨批次会再提醒
- 设置页 → WeChat 的「保存配置」按钮显示为纯黑（无文字可见）：
  原样式用 `--dsw-alias-button-primary-fill` / `--dsw-alias-brand-primary-invert`
  主题变量，部分主题下两者都解析为黑色，导致文字与底色同色。改为
  直接用 `#1976d2` / `#fff` 高对比度配色，不再依赖主题变量

## [0.4.0] - 2026-08-17

### Added

- `/compact` 微信 slash 命令：手动触发当前会话历史压缩，
  与 GUI `/compact` 走同一注册 handler（dsh-command-compact），
  共享 `command/run` ↔ `command/done` 日志生命周期，复用其
  `ManualCompactionError` 全部分类（busy/cancelled/changed/summary/
  commit/persistence）的本地化提示，微信不重复实现错误翻译

## [0.3.2] - 2026-08-17

### Fixed

- `/reasoning` 命令误用 `llm.resolveModel(...)` 拿到旧版 llm 服务接口；
  `dsh-llm@0.1.0-rc.6` 的 `LlmRuntime` 只暴露 `resolveModelInfo`，旧名调用
  抛 TypeError 被 try/catch 吞掉，永远显示"当前模型不支持推理等级"
  （Web GUI 同款命令正常），改为 `resolveModelInfo` 后与 GUI 数据同源

## [0.3.1] - 2026-08-15

### Fixed

- 微信图片保存为真实格式扩展名：iLink 协议不声明图片格式，此前统一保存
  为 `image.jpg`，PNG/WebP/GIF 原图会出现"扩展名 .jpg 但实际是 PNG"的
  误标；现在按文件头（magic bytes）检测真实格式（png/jpg/gif/webp）保存

## [0.3.0] - 2026-08-15

### Added

- `/session new` 复用当前工作区空白会话（与 GUI「新建会话」同款
  "reuse-or-create its blank session"）：当前会话空白则保持，否则复用该
  工作区最新空白会话，无空白才新建

### Changed

- 微信创建的会话 id 与 GUI 统一为 `session-<uuid>`（不再用 `wx-` 前缀），
  新旧会话在列表/工作区/日志导出中完全一致；存量 `wx-` 会话不受影响
- `/workspace list` 会话数不再统计已归档会话

### Fixed

- `/s list`（及 `/s list current`、`/s switch` 编号）不再显示 GUI 已归档
  的会话（与 GUI 侧边栏同规则，dsh-workspace `archivedSessionIds`）

## [0.2.0] - 2026-08-15

### Added

- 微信渠道提示词动态注入：agent 系统提示（runtime context）在微信消息
  驱动会话时注入"你正在通过微信(WeChat)与用户聊天"，GUI 消息驱动时自动
  消失——按消息来源（`agent/inbox/spliced` 入队时判定）动态切换，任何
  会话（GUI/微信创建、新旧）一视同仁

### Fixed

- 微信渠道提示词不再受 preset `complete` section 替换影响（改用
  `systemPrompt.context()` 注册，sections 的 complete 替换不会波及）
- GUI 消息后微信提示词残留一轮的问题（来源标记从 `user/message` echo
  提前到 `agent/inbox/spliced` 入队时，早于 agent 组装系统提示）

## [0.1.2] - 2026-08-15

### Added

- `/s list` 按最近活动排序并显示相对时间（刚刚/X 分钟前/X 小时前，与 GUI
  侧边栏同源）；重启后从会话日志恢复活动时间（冷启动恢复）

### Fixed

- 非当前会话的卡不再劫持微信消息：`/s list` 等 slash 命令在卡属于其他
  会话时正常工作（卡回复只对当前会话的卡生效）
- 卡片提醒去重时序：context token 缺失（重启后）时不标记已提醒，避免
  后续同一会话的提醒被去重吞掉

## [0.1.1] - 2026-08-15

### Added

- `/reasoning` 命令：查看/设置模型推理等级（当前会话实时生效 + 写入 DSH
  默认，与 GUI 模型选择器同步）；`/reasoning list` 列出当前模型支持的
  等级，`/reasoning default` 恢复模型默认
- 审批/提问卡显示会话归属：卡片头部标注 `📂 工作区 · 💬 会话`
- 卡片按当前会话路由：非当前会话的卡只提醒一次（去重），`/session
  switch` 切换到该会话后自动补发；回复（`1`/`2`、`P1=…`、`/rp`、`/rq`）
  只作用于当前会话的卡

### Changed

- `/status` 模型行附当前推理等级
- 微信发送图片/视频使用原生媒体类型（IMedia），聊天内直接显示而非文件
  附件
- 微信视频消息自动下载保存到临时目录并注入路径
- `/status` 显示上下文用量（token-meter `contextPressure` 投影，与 GUI
  同源）

### Fixed

- 微信会话缺少模型选择瀑布导致 `{{model}}` 提示词变量报错
- 微信新建会话未 attach 工作区导致 GUI 侧边栏"未分组"
- 微信会话未挂载 agent preset 导致工具缺失（pwsh 等）
- `/s list` 在微信端换行错乱（改为一行制）

## [0.1.0] - 2026-08-15

### Added

- 微信（iLink bot 协议）↔ DSH 双向桥接：文本/图片/文件/语音消息收发，
  媒体自动下载解密并作为本地路径附件注入
- 微信 slash 命令：`/workspace`、`/session`（含 `list current`）、
  `/preset`、`/model`、`/perm`、`/silent`、`/next`、`/status`、`/stop`、
  `/rp`、`/rq`
- 审批/提问卡双端同卡：订阅原生 `apiProxy.events.mux` 帧流，微信与 GUI
  弹一致卡片，`apiProxy.respond()` 注入决策，谁先回复谁生效
- `send_wechat` 工具：agent 主动推送文本/图片/视频/文件到微信
- DSH 设置页 → WeChat：扫码登录、状态、重连、连接配置
- 二维码登录页 `/wechat/qr`（SVG 二维码，iLink URL 渲染）
- 断点续传：`sync-buf` 与会话映射持久化，重启后自动恢复
- Preset/权限/模型默认值与 GUI 设置页同源同步（DSH 设置文档）
- 微信 10 条/轮发送限制：自动缓存 + `/next` 继续，第 8 条起提醒
