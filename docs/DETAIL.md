# 待议清单 · 详情

## 1. 这是什么

DSH 里 agent 与用户之间只有两种互动：**停下来问**（`ask_user_question`，阻塞）和**直接说**（正常回复，用户只能等它说完再回）。
`dsh-agenda` 补上第三种：**先记下、不打扰、稍后批量处理**。

Agent 通过 `park` 工具把两类内容写进当前会话的"待议清单"：

- `question`：它现在不需要答案就能继续的问题；
- `decision`：它替你做了一个合理默认、但你可能会想改的决定（默认项排第一）。

用户随时在输入框下方展开清单、一次答完、一键唤醒 agent。答案是普通用户消息，会进入对话历史，agent 下一轮按答复修正。

## 2. 功能清单

- `park` 工具：参数校验（decision 必须 2–4 个选项）、同会话去重（幂等，不占配额）、单会话上限（默认 6）、每轮配额（默认 2）、短文本约束。
- 输入框下方的待议条（`conversation.composer.dock`）：
  - 折叠态：实底卡片（`bg-layer-1` + 细边框），图标 + 总数 + 决定/问题拆分；无待议时完全不渲染，不留空条；不会再和对话文字叠在一起看不清。
  - 展开态：决定项选项 chips（默认项带「默认」徽标）、"其他"自由输入；问题项单行输入。
  - 全部跳过 / 逐项跳过；「全部跳过」需二次确认（按钮变成“确认全部跳过”，6 秒内不点就自动取消），避免误清空；逐项跳过是每条卡片右上角的开关，跳过项变灰划线且不可编辑，可再点「取消跳过」恢复；提交中禁用并显示 spinner，用 ref 闸门挡住同一 tick 的双击；成功后就地闪现结果（「✓ 已送达」/「✓ 已保存…」/「✓ 已跳过」），失败时把真实原因（HTTP 状态或超时）显示出来，不再只是一个 `!`。
- 侧栏页脚入口（`sidebar.footer.action`）：同款托盘图标 + 条数徽标；点击通过 `dsh-agenda:open` 窗口事件展开输入框下方的面板并刷新，两个入口共享同一份清单。侧栏折叠成 56px 轨道时宿主传 `wide: false`，此时只留图标与计数，文字收起、`aria-label` 保留完整名称。
- 批量答复投递：默认 `wakeMode: wake`，把答复合成一条结构化消息，通过 `agent.followup()` 唤醒会话；`wakeMode: store` 改用 `agent.inject()`，只排队不唤醒，等下一个自然轮次读到；会话不在运行时先落盘，等它下次 `turn/start` 补投；接口如实返回 `delivered`。
- 按会话隔离与持久化：`~/.dsh/storages/dsh-agenda/agenda.json`，原子写；回答历史保留最近 30 条，30 天无待议活动的会话自动回收。
- 主题自适应：只用宿主别名令牌（`--dsw-alias-*`），每个令牌带 fallback 颜色，明暗主题与壁纸类插件共存。
- 中英双语：`ctx.locale.register()` 注册 zh/en 词条，并订阅 locale 存储，切换语言即时生效。

## 3. 交互动线

1. Agent 正在实现功能，顺手 `park` 了一个决定（"端口用 3000"）和一个问题（"README 要不要一起改"），然后继续写代码。
2. 输入框下方出现 `待议 2 · 决定 1 · 问题 1`。
3. 用户继续追问别的；工作几轮后想起来，点开待议条：
   - 把端口 chip 从 `3000` 点到 `5173`；
   - 在问题里输入"要，README 一起改"；
   - 点「提交并唤醒」。
4. 面板收起、闪现「✓ 已送达」，agent 收到一条汇总消息并在下一轮把端口改掉、补改 README。

## 4. 状态与边界

| 状态 | 含义 | 界面表现 |
| --- | --- | --- |
| `open` | 等待用户处理 | 出现在待议条与面板 |
| `answered` | 用户已回答并投递 | 从列表消失；接口返回 `delivered:false` 时提示"已保存，空闲时送达" |
| `dismissed` | 用户跳过 | 从列表消失，不投递 |

`POST /dsh-agenda/v3/answer` 的返回：`handled` 是 `answered.length + dismissed.length` 的**数字**（不是布尔），`delivered` 只反映是否真的给 agent 投了消息。所以「全部跳过」得到 `handled > 0 && delivered === false`——客户端必须按数字判断，并把这种情况显示成「✓ 已跳过」，否则一次纯跳过会被当成失败、条目被静默丢掉。

边界：

- 会话没有活动 agent 时，答案先保存，等该会话下一次 `turn/start` 自动补投。
- 达到上限（默认 6）后 `park` 返回失败，提示模型先处理或改用普通回复，避免清单变成垃圾场。
- 仅本机同源页面可读写；HTTP 写操作需要自定义请求头。

## 5. 视觉

- 位置：输入框正下方的"环境条"区域，尺寸克制（12px 字号，折叠态单行高约 26px），不与发送区抢注意力；卡片用实底（`--dsw-alias-bg-layer-1`）保证任何滚动位置下文字都清晰，不会与对话内容互相透叠。
- 层级：用琥珀色（`--dsw-alias-state-warn-primary`）提示"有东西等你"，蓝色（`--dsw-alias-state-business-primary`）标记问题，绿色（`--dsw-alias-state-success-primary`）表示送达。字体用 `--dsh-font-family-text-default`。这几个令牌名都在宿主 bundle 里逐一核对过存在（`warning-primary` / `--dsh-font-family-content` 是不存在的拼法，用了会静默回退到 fallback 颜色）。
- 动效：chevron 180° 旋转、面板 `grid-template-rows` 展开、提交按钮 1px 下压、spinner 圆环；`prefers-reduced-motion` 下全部关闭。
- 无浮层、无 portal：展开面板内联在 composer dock 里，不会遮住对话或输入框，也不会被宿主裁切。

## 6. 技术结构

```
dsh-agenda/
├─ package.json        # bundle 清单：dsh.bundle.patch + dsh.client(platform:web)
├─ cordis.patch.yml    # insert 本插件（maxOpen / wakeMode / parkPerTurn 可配）
├─ index.js            # Host：park 工具、系统提示段落、/dsh-agenda/v3/list|answer 路由、持久化、补投
├─ client.js           # Client：composer.dock 待议条、侧栏入口与批量答复面板
├─ locale/{zh,en}.json # 文案（meta.title/description + 界面词条，Client 启动时同时注册进 locale 服务）
├─ icon.svg            # 插件行图标：36×36、单色描边、无底板
├─ scripts/smoke.mjs   # 主机侧冒烟：38 项断言（store/tool/route/补投/词条一致性，不启动 DSH）
├─ scripts/ui.mjs      # 客户端冒烟：27 项断言（用假 DOM 跑 client.js 的渲染与提交，不启动浏览器）
└─ docs/DETAIL.md      # 本文
```

- HTTP 路由带版本段（`/dsh-agenda/v3/*`）：宿主热重载不会回收旧路由，版本段是升级时最稳的隔离手段；同时用 `ctx.effect(() => () => { … })` 的清理函数归还路由，热重载不再残留。（不能用 `ctx.on('dispose')`——cordis 的 `Events` 里没有 `dispose` 事件，那种监听器永远不会被触发。）
- Host 依赖注入：`inject = ['tools', 'webServer']`；`agents`、`systemPrompt` 用 `ctx.get()` 软获取，缺任何一个都降级而不是崩溃。
- Client 依赖注入：`inject = ['slots', 'locale']`；注册到 `conversation.composer.dock`（order 6）和 `sidebar.footer.action`（order 12），两个入口共享同一份清单。
- 轮询：页面可见时每 4s 拉一次清单；连续失败按 4s→8s→…→30s 退避；`document.hidden` 时跳过，恢复可见立即刷新。每个响应回来时会比对请求序号和当前会话 id，切换会话时迟到的旧响应直接丢弃，不会把上一个会话的清单渲染到当前会话的 dock 上。

## 7. 已知限制

- 待议条是**会话级**的；切换会话时会重新拉取，草稿不跨会话保留。
- 不做"撤销已提交"：提交后答复已进入对话历史，需要修改请直接对 agent 说。
- 同一会话的第二个窗口会看到同一份清单（服务端共享），但提交是后写覆盖语义，不冲突合并。
- 不支持富文本/图片答复，仅纯文本与选项 chips。

## 8. 验收清单

- [ ] 安装后输入框下方默认不显示任何东西（无待议）。
- [ ] 让 agent 用 `park` 暂存一条，4 秒内出现待议条。
- [ ] 点开能看到条目、决定项默认项带「默认」徽标、已选项有高亮与 `aria-pressed`。
- [ ] 侧栏页脚的「待议」入口带条数徽标，点击后输入框下方的面板展开并刷新。
- [ ] 把 `wakeMode` 改成 `store` 后提交，会话不被唤醒，答复在下一个自然轮次被读到。
- [ ] 改选项 / 填"其他" / 填问题答案，提交后条数清零并闪现"✓ 已送达"。
- [ ] agent 下一轮明确复述并采用修改后的选择。
- [ ] 「全部跳过」第一次点击只变成“确认全部跳过”，6 秒内不点会自动复原；第二次点击才清空且不投递任何消息，界面闪现「✓ 已跳过」而不是报错。
- [ ] 逐项跳过：点某条右上角的「跳过」，该条变灰划线、输入框禁用；点「取消跳过」可以恢复编辑。
- [ ] 提交失败时（例如后端 500）待议条上显示「提交失败: HTTP 500」这样的具体原因，而不是只有一个感叹号。
- [ ] 达到上限后第 7 条被拒绝并给出提示。
- [ ] 明暗主题切换、中英文切换下样式与文案都正常。

## 9. FAQ

**为什么不做成 action card？** 它是"批量的、稍后的"交互，不是"这一轮的、必须的"决定；action card 的语义是阻塞式选择，放在消息流里会打断阅读，也容易被误当成必须立刻处理。

**为什么用轮询而不是推送？** Client 侧没有面向第三方插件的通用会话推送口，4s 轮询成本可忽略；清单变更频率本身极低。

**换模型/重开会话会丢吗？** 清单按会话落盘，重开会话仍在；草稿（未提交的输入）只在当前页面内存里，刷新会丢。
