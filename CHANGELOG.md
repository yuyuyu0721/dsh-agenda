# Changelog

本文件记录 `dsh-agenda` 的可见变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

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
