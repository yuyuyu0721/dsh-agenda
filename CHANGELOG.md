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

### Added

- **逐项跳过**：每张卡片右上角一个「跳过 / 取消跳过」开关，跳过项变灰划线、输入框禁用；与「全部跳过」共用同一套 `skipped` 状态。
- 「确认全部跳过」加 6 秒超时，过期自动复原，误点不会被挂在那里。
- 词条补 `skip`、`skipped`、`skipItem`、`undoSkip`、`failed`、`timedOut`（`client.js` 的 fallback 与 `locale/{zh,en}.json` 同步补齐）；`aria-label` / `aria-expanded` / `role="group"` 补齐，读屏能念出每张卡片问的是什么。
- 冒烟脚本补 7 项回归断言：4 项「只跳过」（`handled=1 && delivered=false`、不投递消息、清空列表）＋ 3 项词条一致性（`zh`/`en` 键集相同、`tr()` 用到的键两份 JSON 都有、client.js 的 fallback 词典也覆盖全部键）。
- `scripts/ui.mjs`：用假 DOM 跑 `client.js` 的渲染与提交，27 项断言覆盖待议条显隐、默认项徽标、逐项跳过、全部跳过的二次确认与超时、提交失败文案、侧栏徽章、侧栏轨道模式、英文词条，不需要浏览器。

### Fixed（宿主契约）

- **投递给 agent 的消息缺 `id` 与 `role`**：`deliver()` 手搓的 `{ role, content }` 能塞进 inbox（inbox 不校验），但会话事件流会收到一条不合 `UserMessage` 契约的消息。现在补上 `id: randomUUID()` 与 `source: { kind: 'user' }`，与宿主 `createUserMessage()` 同形。
- **热重载后残留旧路由**：归还路由挂在 `ctx.on('dispose', …)` 上，而 cordis 的 `Events` 里根本没有 `dispose` 事件，那段清理永远不会跑，重载后注册同一路径会撞 `duplicate exact route`。改用 `ctx.effect(() => () => { … })` 的清理函数。
- 冒烟脚本的假 `webServer.register` 原先不返回卸载函数，导致「归还路由」这条路径永远走不到；现在照真宿主返回卸载函数，并新增「卸载后两条路由都消失」「投递消息带 id/role」两项断言（总数 38 项）。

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
