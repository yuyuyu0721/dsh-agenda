# Changelog

本文件记录 `dsh-agenda` 的可见变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Fixed

- **纯跳过的提交会被静默吞掉**：`POST /dsh-agenda/v3/answer` 的 `handled` 原先只统计「答过」的条目，客户端也把它当布尔用，于是「全部跳过」返回 `handled: 0`，前端回退成「没有可提交的内容」并保留旧列表——但服务端已经把条目标成 `dismissed`，重拉后它们就无声消失了。现在 `answer()` 返回 `{ answered, dismissed }`，接口如实返回 `handled = answered + dismissed`，客户端按数字判断并区分「✓ 已跳过」「✓ 已送达」「✓ 已保存」。
- 切换会话时的竞态：上一会话的 `list` 响应晚到会把它的清单渲染到当前会话的 dock 上。现在每次请求带序号与会话 id，回来时不匹配就丢弃。
- 两个不存在的 CSS 令牌：`--dsw-alias-state-warning-primary`、`--dsh-font-family-content`，实际应为 `--dsw-alias-state-warn-primary`、`--dsh-font-family-text-default`；用错时颜色/字体静默回退，琥珀提示和侧栏高亮都不生效。
- 语言探测读了不存在的字段：`LocaleSnapshot` 只有 `active`，没有 `tag`，所以只要 `locale.bind()` 拿不到词条就恒定回退到中文。现在读 `active`，并按 `zh-Hans` 这类子标签归并；仍取不到时按浏览器语言猜。
- 提交失败只显示一个 `!`：现在把真实原因（`HTTP 500` / 请求超时）显示出来并自动展开面板。
- 双击「提交并唤醒」可能在同一个 tick 内发两次请求（`busy` 状态要等下一次渲染才生效）：改用 `busyRef` 闸门。
- 决定项把选项切回预设项时，本地「其他」草稿不会清空，输入框残留上次的字。
- 收起的面板仍留在 tab 顺序与无障碍树里（`grid-template-rows:0fr` 只是视觉折叠）：改为 `visibility:hidden` + 过渡延迟。
- 提交成功后侧栏徽章要等下一次轮询才更新：现在就地同步。
- 侧栏折叠成 56px 轨道时，页脚入口仍按宽栏排版，文字被挤成一团：现在按宿主传的 `wide` 收起文字只留图标，`aria-label` 保留完整名称。
- **提交在途时切会话会清掉新会话的草稿**：成功分支无条件 `setDraft({}) / setOpen(false)`，而 `alive` 只标记整个组件是否还挂着，跨会话根本不成立。现在提交前记下 `forSession`，回包后按 `sessionRef` 校验，走了就只清 `busy` 不动状态。
- **提交成功的一瞬间清单会「复活」**：`POST` 之前发出的 `list` 请求带着旧清单回来，把刚清空的列表又填回去。新增 `submitEpoch`，提交成功即自增，任何早于它的在途响应直接丢弃。
- 读清单失败完全静默：403/500/超时下界面永远显示「暂无待议」，用户没有任何线索。现在把失败原因（含服务端 `error` 原文）显示在状态行，连续失败只提示一次，成功后复位。
- `requestJson` 不再丢掉错误响应体：原先非 2xx 直接抛 `HTTP 403`，把服务端写好的原因句丢了。
- **状态文字被 `aria-label` 吞掉**：`✓ 已送达` / `读取失败` 原本画在待议条 `<button>` 内部，而该按钮带 `aria-label`，读屏用户永远听不到唯一的那条反馈。现在移出按钮，独立成 `role="status" aria-live="polite"` 的区域，并按成功/失败着色（新增 `--dsw-alias-state-error-primary` 令牌）。
- 收起面板后焦点掉回 `body`：提交成功会 `setOpen(false)`，把提交按钮藏进 `visibility:hidden`，键盘用户失去位置。现在收起前把焦点还给待议条。
- 样式注入写在渲染函数体里（React 禁止渲染期产生副作用，被丢弃的重渲染会重复插 `<style>`）：改到 `useEffect`。
- 词条注册丢弃了 `locale.register()` 的 disposer：热重载后宿主抛 `locale namespace "dsh-agenda" already has locale "zh"`。改按官方插件的写法包 `ctx.effect(() => …, 'dsh-agenda: locales')`。
- 标签页在后台时仍在每 4s 轮询：降为 60s 一次的低频探活，切回来由 `visibilitychange` 立刻补一次全速刷新。
- 空态待议条原本是可聚焦按钮，按了没反应：现在 `tabIndex=-1` 移出 Tab 顺序。
- 轮询返回的新清单每次都会换掉 `draft` 对象，导致每 4s 无谓重渲染一遍；同时「其他」里被清空的输入框会被自动关掉。现在内容不变就返回原对象，且只在用户从未碰过该条时才预填默认项。

### Added

- **逐项跳过**：每张卡片右上角一个「跳过 / 取消跳过」开关，跳过项变灰划线、输入框禁用；与「全部跳过」共用同一套 `skipped` 状态。
- 「确认全部跳过」加 6 秒超时，过期自动复原，误点不会被挂在那里。
- 词条补 `skip`、`skipped`、`skipItem`、`undoSkip`、`failed`、`timedOut`（`client.js` 的 fallback 与 `locale/{zh,en}.json` 同步补齐）；`aria-label` / `aria-expanded` / `role="group"` 补齐，读屏能念出每张卡片问的是什么。
- 冒烟脚本补 7 项回归断言：4 项「只跳过」（`handled=1 && delivered=false`、不投递消息、清空列表）＋ 3 项词条一致性（`zh`/`en` 键集相同、`tr()` 用到的键两份 JSON 都有、client.js 的 fallback 词典也覆盖全部键）。
- `scripts/ui.mjs`：用假 DOM 跑 `client.js` 的渲染与提交，30 项断言覆盖待议条显隐、默认项徽标、逐项跳过、全部跳过的二次确认与超时、提交失败文案、侧栏徽章、侧栏轨道模式、英文词条、词条注册的 `ctx.effect` 归还、状态文字的 `role="status"` 与焦点回收，不需要浏览器。

### Fixed（宿主契约）

- **投递给 agent 的消息缺 `id` 与 `role`**：`deliver()` 手搓的 `{ role, content }` 能塞进 inbox（inbox 不校验），但会话事件流会收到一条不合 `UserMessage` 契约的消息。现在补上 `id: randomUUID()` 与 `source: { kind: 'user' }`，与宿主 `createUserMessage()` 同形。
- **热重载后残留旧路由**：归还路由挂在 `ctx.on('dispose', …)` 上，而 cordis 的 `Events` 里根本没有 `dispose` 事件，那段清理永远不会跑，重载后注册同一路径会撞 `duplicate exact route`。改用 `ctx.effect(() => () => { … })` 的清理函数。
- 冒烟脚本的假 `webServer.register` 原先不返回卸载函数，导致「归还路由」这条路径永远走不到；现在照真宿主返回卸载函数，并新增「卸载后两条路由都消失」「投递消息带 id/role」两项断言（当时总数 38 项，现为 40 项）。
- **存档损坏会被静默覆盖**：`AgendaStore.load()` 用空 `catch {}` 吞掉解析错误，随后任何一次 `persist()` 都会用空表覆盖那份文件，用户攒的清单永久消失。现在非 `ENOENT` 的错误先把文件挪成 `agenda.json.corrupt` 留证，再当空存档继续（冒烟 P30a）。
- **宿主投递接口的拒绝会带崩宿主进程**：`agent.inject()` / `agent.followup()` 返回 Promise，原先直接调用不管返回值，一旦 reject 就是一条未处理拒绝，Node 会以非零码退出。现在统一 `result.catch(() => {})` 接住，投不出去的答复保持未送达、由 `turn/start` 补投（冒烟 P30b）。
- **写盘失败无声无息**：`persist()` 的 `catch {}` 让「盘满 / 目录只读 / 文件被占」变成静默失败，内存里条目已是 `answered`，重启后会原样回来。现在把失败原因记进 `lastError`，不再假装已存住。

## [0.1.2]

### Added

- `parkPerTurn` 配置项（默认 `2`，范围 1–6）：限制单个会话每一轮最多暂存的条数，避免模型把整篇笔记都倒进清单。新一轮 `turn/start` 时配额自动归零。
- 插件管理页的 `meta.title` / `meta.description`（中文与英文），未激活时也能正确显示名称与简介。
- `LICENSE`、`CHANGELOG.md`、`.gitignore`、`README.en.md`。

### Changed

- `park` 工具：重复暂存同一条文本现在是幂等的——直接返回已有条目，且不消耗本轮配额，模型重试不会再被配额挡成失败。
- 系统提示里的段落改为只说明「清单是什么、为什么要把话题写完整」，工具调用规则（何时用、每轮几条）只留在 `park` 的 description 里，不再重复两遍。
- `icon.svg` 改为插件行图标规格：`36×36`、`viewBox="0 0 36 36"`、无底板、单色描边，与内置插件图标对齐。
- 界面文案补齐 `confirmSkip`、`unanswered`、`noop` 三条，fallback 词典不再回退成键名。

### Fixed

- 冒烟脚本从「打印结果」改为断言：任一项不符即非零退出，并补上每轮配额、离线补投只投一次、持久化状态、参数校验等 30 项检查。

## [0.1.1]

### Added

- `wakeMode: store`：提交后只把答复 inject 进会话，不唤醒空闲会话。
- 会话不在运行时先落盘，等下一次 `turn/start` 自动补投。

### Fixed

- 插件热重载时把注册过的 HTTP 路由还回去，宿主不再报 `duplicate exact route`。

## [0.1.0]

### Added

- 首个版本：`park` 工具、输入框下方的待议条、侧栏页脚入口、批量回答、按会话落盘。
