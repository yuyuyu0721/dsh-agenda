// dsh-agenda 客户端渲染冒烟：用最小 React/DOM 桩驱动真实的 client.js，
// 后面接的是真实的 index.js 路由（不启动 DSH、不联网）。
// 用法：node scripts/ui.mjs        全部通过时退出码为 0。
//
// 这个文件存在的理由：主机侧 smoke.mjs 覆盖不到 client.js，而 client.js 里
// 出过「把 handled 当布尔」这类只有真正渲染才暴露的 bug。
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
let passed = 0
function check(label, fn) {
  try {
    fn()
    passed += 1
    console.log(`  ok   ${label}`)
  } catch (error) {
    console.error(`  FAIL ${label}\n       ${error.message}`)
    process.exitCode = 1
    throw error
  }
}

// ================= 最小 React =================
const HOOK = { slots: null, index: 0, instance: null, pending: [] }
let rerenderRequested = false

const React = {
  Fragment: Symbol('Fragment'),
  createElement(type, props, ...children) {
    const flat = []
    for (const child of children) {
      if (Array.isArray(child)) flat.push(...child.flat(Infinity))
      else if (child !== null && child !== undefined) flat.push(child)
    }
    return { type, props: props || {}, children: flat, key: (props && props.key) || undefined }
  },
  useState(initial) {
    const slot = HOOK.slots[HOOK.index] || (HOOK.slots[HOOK.index] = {})
    HOOK.index += 1
    if (!('value' in slot)) slot.value = typeof initial === 'function' ? initial() : initial
    const set = (next) => {
      const value = typeof next === 'function' ? next(slot.value) : next
      if (Object.is(value, slot.value)) return
      slot.value = value
      rerenderRequested = true
    }
    return [slot.value, set]
  },
  useRef(initial) {
    const slot = HOOK.slots[HOOK.index] || (HOOK.slots[HOOK.index] = { ref: { current: initial } })
    HOOK.index += 1
    if (!('ref' in slot)) slot.ref = { current: initial }
    return slot.ref
  },
  useMemo(fn, deps) {
    const slot = HOOK.slots[HOOK.index] || (HOOK.slots[HOOK.index] = { deps: undefined, value: undefined })
    HOOK.index += 1
    if (!slot.deps || !deps || deps.length !== slot.deps.length || deps.some((d, i) => !Object.is(d, slot.deps[i]))) {
      slot.value = fn()
      slot.deps = deps
    }
    return slot.value
  },
  useCallback(fn, deps) {
    return React.useMemo(() => fn, deps)
  },
  useEffect(fn, deps) {
    const slot = HOOK.slots[HOOK.index] || (HOOK.slots[HOOK.index] = { deps: undefined, cleanup: undefined, ran: false })
    HOOK.index += 1
    const changed = !slot.ran || !deps || !slot.deps || deps.length !== slot.deps.length || deps.some((d, i) => !Object.is(d, slot.deps[i]))
    if (changed) {
      slot.deps = deps
      slot.ran = true
      HOOK.pending.push(() => {
        if (typeof slot.cleanup === 'function') slot.cleanup()
        slot.cleanup = fn() || undefined
      })
    }
  },
  useLayoutEffect(fn, deps) {
    return React.useEffect(fn, deps)
  },
}

// ================= 最小 DOM =================
class FakeNode {
  constructor(tag) {
    this.tag = tag
    this.children = []
    this.style = {}
    this.dataset = {}
    this.attributes = {}
    this.parentNode = null
  }
  get id() {
    return this.attributes.id || ''
  }
  set id(value) {
    this.attributes.id = String(value)
  }
  appendChild(child) {
    child.parentNode = this
    this.children.push(child)
    return child
  }
  removeChild(child) {
    this.children = this.children.filter((c) => c !== child)
    return child
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value)
  }
  getAttribute(name) {
    return this.attributes[name]
  }
}

const listeners = new Map()
const fakeWindow = {
  __dshAgendaCount: undefined,
  addEventListener(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set())
    listeners.get(type).add(fn)
  },
  removeEventListener(type, fn) {
    const set = listeners.get(type)
    if (set) set.delete(fn)
  },
  dispatchEvent(event) {
    const set = listeners.get(event.type)
    if (set) for (const fn of [...set]) fn(event)
    return true
  },
}

class FakeEvent {
  constructor(type, init) {
    this.type = type
    this.detail = (init && init.detail) || undefined
  }
}

const head = new FakeNode('head')
const documentStub = {
  hidden: false,
  head,
  getElementById(id) {
    return head.children.find((node) => node.attributes.id === id) || null
  },
  createElement(tag) {
    return new FakeNode(tag)
  },
  addEventListener() {},
  removeEventListener() {},
}

globalThis.window = fakeWindow
globalThis.document = documentStub
globalThis.CustomEvent = FakeEvent
// Node 自带一个只读的 navigator，得用 defineProperty 覆盖。
Object.defineProperty(globalThis, 'navigator', {
  value: { language: 'zh-CN' },
  configurable: true,
  writable: true,
})

// 样式注入用：<style> 的 textContent 赋值要落进 attributes，方便断言 CSS 真的注入了。
Object.defineProperty(FakeNode.prototype, 'textContent', {
  get() {
    return this.attributes.textContent || ''
  },
  set(value) {
    this.attributes.textContent = String(value)
  },
  configurable: true,
})

// ================= 渲染器 =================
const created = []
function render(element, instanceKey = 'root') {
  let instance = created.find((i) => i.key === instanceKey)
  if (!instance) {
    instance = { key: instanceKey, slots: [], tree: null }
    created.push(instance)
  }
  for (let guard = 0; guard < 200; guard += 1) {
    rerenderRequested = false
    HOOK.slots = instance.slots
    HOOK.index = 0
    HOOK.instance = instance
    HOOK.pending = []
    // 根组件必须沿用 instance.slots，否则每次渲染都是全新的 hook 槽位，
    // useState 永远读到初始值——这正是「渲染了但列表永远是空」的原因。
    instance.tree = expandWithSlots(element, instance.slots)
    for (const run of HOOK.pending) run()
    if (!rerenderRequested) return instance.tree
  }
  throw new Error('render did not settle after 200 passes')
}

/** 用指定的 hook 槽位渲染一个函数组件（根组件专用）。 */
function expandWithSlots(node, slots) {
  const saved = { slots: HOOK.slots, index: HOOK.index }
  HOOK.slots = slots
  HOOK.index = 0
  const out = node.type({ ...node.props, children: node.children })
  const resolved = expand(out)
  HOOK.slots = saved.slots
  HOOK.index = saved.index
  return resolved
}

function expand(node) {
  if (node === null || node === undefined || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') {
    const saved = { slots: HOOK.slots, index: HOOK.index }
    const child = { key: null, slots: [], tree: null }
    HOOK.slots = child.slots
    HOOK.index = 0
    const out = node.type({ ...node.props, children: node.children })
    const resolved = expand(out)
    HOOK.slots = saved.slots
    HOOK.index = saved.index
    return resolved
  }
  return {
    type: node.type,
    props: node.props,
    children: node.children.map(expand),
  }
}

// 在渲染树里按谓词找节点（先序遍历）。
function findAll(tree, predicate, out = []) {
  if (!tree || typeof tree !== 'object') return out
  if (Array.isArray(tree)) {
    for (const child of tree) findAll(child, predicate, out)
    return out
  }
  if (tree.type && predicate(tree)) out.push(tree)
  for (const child of tree.children || []) findAll(child, predicate, out)
  return out
}

function text(tree) {
  if (tree === null || tree === undefined) return ''
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
  if (Array.isArray(tree)) return tree.map(text).join('')
  return (tree.children || []).map(text).join('')
}

function byClass(tree, className) {
  return findAll(tree, (n) => typeof n.props.className === 'string' && n.props.className.split(/\s+/).includes(className))
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 卸载：把每个 slot 的 effect cleanup 都跑一遍，停掉插件的轮询定时器。 */
function unmount(instanceKey) {
  const instance = created.find((i) => i.key === instanceKey)
  if (!instance) return
  for (const slot of instance.slots) {
    if (slot && typeof slot.cleanup === 'function') {
      try {
        slot.cleanup()
      } catch {}
      slot.cleanup = undefined
    }
  }
  created.splice(created.indexOf(instance), 1)
}

/**
 * 让组件「跑一会儿」再取树：插件里有异步 fetch 和 effect，
 * 单次 render 只能看到初始状态。这里反复渲染直到两次之间没有新的 setState。
 */
async function settle(element, instanceKey = 'dock', rounds = 20) {
  let tree = render(element, instanceKey)
  for (let i = 0; i < rounds; i += 1) {
    await sleep(15)
    const before = rerenderRequested
    tree = render(element, instanceKey)
    if (!rerenderRequested && !before) break
  }
  return tree
}

// ================= 主机侧：真实的 index.js =================
const mod = await import(new URL('../index.js', import.meta.url))

function mountHost() {
  const tools = []
  const routes = []
  const events = []
  const effects = []
  const messages = []
  const agent = {
    id: 's-ui',
    followup: async (msg) => messages.push({ mode: 'followup', msg }),
    inject: async (msg) => messages.push({ mode: 'inject', msg }),
  }
  const ctx = {
    get(key) {
      if (key === 'systemPrompt') return { section() {} }
      if (key === 'connection') return { requestRejection: () => null }
      if (key === 'agents') return { get: (id) => (id === 's-ui' ? agent : undefined) }
      return undefined
    },
    tools: { register: (tool) => tools.push(tool) },
    // 与真 webServer.register 一致：返还卸载函数（插件用 ctx.effect 归还路由），
    // 少这个返回值并不会让 UI 断言出错，但会让桩与宿主契约越走越远。
    webServer: {
      register: (route) => {
        routes.push(route)
        return () => {
          const at = routes.indexOf(route)
          if (at >= 0) routes.splice(at, 1)
        }
      },
    },
    on: (event, fn) => events.push([event, fn]),
    // cordis 的 effect：立即执行 body，清理函数留给卸载时调用。
    effect: (body, label) => {
      effects.push({ label, cleanup: body() })
      return () => {}
    },
  }
  mod.apply(ctx, { dataDir: mkdtempSync(join(tmpdir(), 'agenda-ui-')) })
  return {
    tools,
    routes,
    messages,
    agent,
    turnStart: () => {
      for (const [name, fn] of events) if (name === 'session/event') fn({ id: 's-ui' }, { type: 'turn/start' })
    },
  }
}

// 把 fetch 直接接到宿主路由上，走真实的 HTTP 处理器。
// index.js 的 sendJson 写的是 res.statusCode，这里两种都认。
async function invoke(route, req) {
  let resolveEnd
  const ended = new Promise((resolve) => {
    resolveEnd = resolve
  })
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    writeHead(code, headers) {
      this.statusCode = code
      if (headers) for (const [k, v] of Object.entries(headers)) this.headers[k.toLowerCase()] = v
    },
    end(chunk) {
      this.body = chunk === undefined ? '' : String(chunk)
      resolveEnd()
    },
  }
  try {
    await route.handler(req, res)
  } catch (error) {
    res.statusCode = 500
    res.body = JSON.stringify({ ok: false, error: String((error && error.message) || error) })
    resolveEnd()
  }
  await ended
  return res
}

const host = mountHost()

globalThis.fetch = async (url, init = {}) => {
  const parsed = new URL(url, 'http://127.0.0.1')
  const route = host.routes.find((r) => r.path === parsed.pathname)
  if (!route) return { ok: false, status: 404, async json() { return {} } }
  const method = (init.method || 'GET').toUpperCase()
  const bodyText = init.body ? String(init.body) : ''
  const req = Object.assign(Readable.from(bodyText ? [Buffer.from(bodyText)] : []), {
    method,
    url,
    headers: Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v])),
  })
  const res = await invoke(route, req)
  const payload = res.body ? JSON.parse(res.body) : {}
  return {
    ok: res.statusCode >= 200 && res.statusCode < 300,
    status: res.statusCode,
    async json() {
      return payload
    },
  }
}

// ================= 加载 client.js =================
let pluginModule
globalThis.window.__ModuleLoader__ = {
  load(entry) {
    pluginModule = entry.factory((name) => {
      if (name === 'react') return React
      throw new Error(`unexpected require(${name})`)
    })
  },
}

const source = await import('node:fs').then((fs) =>
  fs.readFileSync(join(here, '..', 'client.js'), 'utf8'),
)
// client.js 是 __ModuleLoader__ 打包格式，不是 ESM 模块；直接在当前作用域里求值。
new Function('window', 'document', 'navigator', 'CustomEvent', source)(fakeWindow, documentStub, globalThis.navigator, FakeEvent)

const slots = []
const locale = {
  // 真 register 会返还 disposer；插件用 ctx.effect 归还它，这里必须返还一个真函数，
  // 否则「热重载清理」这条路径在桩里根本没被执行过。
  register() {
    return () => {}
  },
  bind() {
    return undefined
  },
  subscribe() {
    return () => {}
  },
  getSnapshot() {
    return { active: 'zh-CN' }
  },
}
const clientEffects = []
const clientCtx = {
  // cordis 的 effect：立即执行 body，把返回的清理函数记下来供断言检查。
  effect(body, label) {
    clientEffects.push({ label, cleanup: body() })
    return () => {}
  },
  slots: {
    // 真实 DSH 里 inject(name, fn) 会在槽位可用时回调 fn；这里立即回调，
    // 让注册走的是插件真正写的那条路径。
    inject(name, fn) {
      slots.push({ name, stage: 'inject' })
      fn()
    },
    register(options, component) {
      slots.push({ name: options.name, component, options })
      return () => {}
    },
  },
  locale,
}
pluginModule.apply(clientCtx)

const dockEntry = slots.find((s) => s.component && s.options && s.options.name === 'conversation.composer.dock')
const sideEntry = slots.find((s) => s.component && s.options && s.options.name === 'sidebar.footer.action')

console.log('plugin wiring')
check('P1 the client registers the composer dock', () => assert.ok(dockEntry, 'no composer.dock registration'))
check('P2 the client registers the sidebar action', () => assert.ok(sideEntry, 'no sidebar.footer.action registration'))

// ================= 渲染空态 =================
console.log('empty state')
const SessionProps = { sessionId: 's-ui', session: { id: 's-ui' } }
let tree = render(React.createElement(dockEntry.component, SessionProps), 'dock')
check('P3 with nothing parked the dock renders nothing', () => assert.equal(tree, null))
check('P4 styles are injected exactly once', () => {
  assert.equal(head.children.filter((n) => n.id === 'dsh-agenda-css').length, 1)
})
check('P5 injected CSS has no nonexistent design tokens', () => {
  const css = head.children[0].textContent
  assert.ok(!css.includes('--dsw-alias-state-warning-primary'), 'still uses --dsw-alias-state-warning-primary')
  assert.ok(!css.includes('--dsh-font-family-content'), 'still uses --dsh-font-family-content')
  assert.ok(css.includes('--dsw-alias-state-warn-primary'), 'missing --dsw-alias-state-warn-primary')
  assert.ok(css.includes('--dsh-font-family-text-default'), 'missing --dsh-font-family-text-default')
})
check('P6 no dead .dsh-agenda-skip rule is left behind', () => {
  const css = head.children[0].textContent
  // 只匹配独立的 .dsh-agenda-skip（后面不能接 - 或字母），否则会误伤 .dsh-agenda-skipbtn。
  assert.ok(!/\.dsh-agenda-skip(?![-a-zA-Z0-9_])/.test(css), 'still has the retired .dsh-agenda-skip rule')
})
render(React.createElement(sideEntry.component, {}), 'side')
check('P7 a second mount does not inject the stylesheet again', () => {
  assert.equal(head.children.filter((n) => n.id === 'dsh-agenda-css').length, 1)
})

// ================= 暂存两条后渲染 =================
console.log('rendered list')
const dock = () => React.createElement(dockEntry.component, SessionProps)
host.turnStart()
await host.tools[0].execute({ kind: 'decision', text: '端口用哪个？', options: ['3000', '5173'] }, { agent: host.agent })
await host.tools[0].execute({ kind: 'question', text: 'README 要不要一起改？' }, { agent: host.agent })

// 侧栏入口派发的 open 事件就是真实的展开路径。
fakeWindow.dispatchEvent(new FakeEvent('dsh-agenda:open'))
tree = await settle(dock(), 'dock')

check('P8 the list arrives and the band shows 2', () => {
  const band = byClass(tree, 'dsh-agenda-band')[0]
  assert.ok(band, 'no band rendered')
  assert.match(text(band), /2/)
})
check('P9 both items render as cards', () => {
  assert.equal(byClass(tree, 'dsh-agenda-item').length, 2)
})
check('P10 the panel is open after the sidebar open event', () => {
  const body = byClass(tree, 'dsh-agenda-body')[0]
  assert.equal(body.props['data-open'], 'true')
})
check('P11 each card has a per-item skip toggle', () => {
  const toggles = byClass(tree, 'dsh-agenda-skipbtn')
  assert.equal(toggles.length, 2)
  assert.equal(toggles[0].props['aria-pressed'], 'false')
})
check('P12 the decision card offers 2 options plus 其他', () => {
  const chips = byClass(tree, 'dsh-agenda-chip')
  assert.equal(chips.length, 3)
  assert.equal(chips[0].props['aria-pressed'], 'true', 'the default option should start selected')
})

// ================= 逐项跳过 =================
console.log('per-item skip')
byClass(tree, 'dsh-agenda-skipbtn')[1].props.onClick()
tree = await settle(dock(), 'dock')
check('P13 clicking skip marks the card skipped', () => {
  const skipped = byClass(tree, 'dsh-agenda-item').filter((c) => c.props['data-skipped'] === 'true')
  assert.equal(skipped.length, 1)
})
check('P14 a skipped question hides its answer box', () => {
  const skipped = byClass(tree, 'dsh-agenda-item').find((c) => c.props['data-skipped'] === 'true')
  assert.equal(findAll(skipped, (n) => n.type === 'textarea').length, 0)
})
check('P15 the toggle flips to 取消跳过', () => {
  const on = byClass(tree, 'dsh-agenda-skipbtn').find((t) => t.props['data-on'] === 'true')
  assert.ok(on, 'no toggle in the on state')
  assert.match(text(on), /取消跳过/)
})

// ================= 纯跳过提交（原 bug 的现场） =================
console.log('skip-only submit')
byClass(tree, 'dsh-agenda-link')[0].props.onClick() // 第一次只进入确认态
tree = await settle(dock(), 'dock')
check('P16 the first click only asks for confirmation', () => {
  assert.match(text(byClass(tree, 'dsh-agenda-link')[0]), /确认全部跳过/)
})
const messagesBefore = host.messages.length
byClass(tree, 'dsh-agenda-link')[0].props.onClick() // 第二次才真的提交
tree = await settle(dock(), 'dock')
check('P17 a skip-only submit sends nothing to the agent', () => {
  assert.equal(host.messages.length, messagesBefore)
})
check('P18 a skip-only submit flashes 已跳过, not an error', () => {
  const flash = byClass(tree, 'dsh-agenda-flash')[0]
  assert.ok(flash, 'no flash rendered')
  assert.match(text(flash), /已跳过/)
  assert.ok(!text(flash).includes('失败'), `flash reads as a failure: ${text(flash)}`)
})
check('P19 the list is empty locally after the submit', () => {
  assert.equal(byClass(tree, 'dsh-agenda-item').length, 0)
})

// ================= 真答复仍然投递 =================
console.log('answering still delivers')
host.turnStart()
await host.tools[0].execute({ kind: 'question', text: '要不要加测试？' }, { agent: host.agent })
fakeWindow.dispatchEvent(new FakeEvent('dsh-agenda:open'))
tree = await settle(dock(), 'dock')

const textarea = findAll(tree, (n) => n.type === 'textarea')[0]
check('P20 the question exposes an answer box', () => assert.ok(textarea, 'no textarea'))
textarea.props.onChange({ target: { value: '要，加冒烟测试' } })
tree = await settle(dock(), 'dock')
findAll(tree, (n) => n.type === 'button' && typeof n.props.className === 'string' && n.props.className.includes('dsh-agenda-submit'))[0]
  .props.onClick()
tree = await settle(dock(), 'dock')
check('P21 a real answer is delivered to the agent', () => {
  assert.equal(host.messages.length, 1)
  assert.equal(host.messages[0].mode, 'followup')
  assert.match(host.messages[0].msg.content[0].text, /加冒烟测试/)
})
check('P22 a delivered answer flashes 已送达', () => {
  const flash = byClass(tree, 'dsh-agenda-flash')[0]
  assert.ok(flash, 'no flash')
  assert.match(text(flash), /已送达/)
})
check('P23 the sidebar badge tracks the emptied list', () => {
  assert.equal(fakeWindow.__dshAgendaCount, 0)
})

// ================= 未答的问题不许提交 =================
console.log('unanswered guard')
host.turnStart()
await host.tools[0].execute({ kind: 'question', text: '发版说明谁来写？' }, { agent: host.agent })
fakeWindow.dispatchEvent(new FakeEvent('dsh-agenda:open'))
tree = await settle(dock(), 'dock')
check('P24 a fresh question renders with an empty answer box', () => {
  const box = findAll(tree, (n) => n.type === 'textarea')[0]
  assert.ok(box, 'no textarea')
  assert.equal(box.props.value, '')
})
const beforeGuard = host.messages.length
findAll(tree, (n) => n.type === 'button' && typeof n.props.className === 'string' && n.props.className.includes('dsh-agenda-submit'))[0]
  .props.onClick()
tree = await settle(dock(), 'dock')
check('P25 submitting an empty answer is refused locally', () => {
  assert.equal(host.messages.length, beforeGuard, 'an empty answer was delivered')
  assert.match(text(byClass(tree, 'dsh-agenda-flash')[0]), /还有问题没回答/)
  assert.equal(byClass(tree, 'dsh-agenda-item').length, 1, 'the item must stay on the list')
})

// ================= 词条：英文环境 =================
console.log('english locale')
locale.getSnapshot = () => ({ active: 'en-US' })
tree = await settle(React.createElement(sideEntry.component, {}), 'side')
check('P26 the sidebar entry reads in English when the locale is en-US', () => {
  assert.match(text(tree), /Agenda/)
})

// ================= 侧栏折叠成 56px 轨道 =================
console.log('sidebar rail')
// 宿主在轨道模式下给 sidebar.footer.action 传 wide:false；此时文字必须让位给图标。
tree = await settle(React.createElement(sideEntry.component, { wide: false }), 'side-rail')
check('P27 the sidebar action drops its label in rail mode', () => {
  const button = byClass(tree, 'dsh-agenda-side')[0]
  assert.ok(button, 'no sidebar button')
  assert.equal(button.props['data-wide'], 'false')
  assert.equal(button.props['aria-label'] !== undefined, true, 'aria-label must survive the label being hidden')
  assert.ok(!text(tree).includes('Agenda'), `rail mode still renders the label: ${text(tree)}`)
})

// ================= 清理与可访问性 =================
console.log('teardown and a11y')
check('P28 the locale dictionaries are registered inside a ctx.effect with a disposer', () => {
  const entry = clientEffects.find((e) => e.label === 'dsh-agenda: locales')
  assert.ok(entry, 'locale registration is not wrapped in ctx.effect')
  assert.equal(typeof entry.cleanup, 'function', 'the effect must return a disposer for hot reload')
})

host.turnStart()
await host.tools[0].execute({ kind: 'question', text: '收尾检查过了吗？' }, { agent: host.agent })
fakeWindow.dispatchEvent(new FakeEvent('dsh-agenda:open'))
tree = await settle(dock(), 'dock')

check('P29 the status text sits outside the band button and is announced', () => {
  const band = byClass(tree, 'dsh-agenda-band')[0]
  assert.ok(band, 'no band')
  // 塞进按钮里会被 aria-label 盖掉，读屏用户就听不到唯一的那条反馈。
  assert.equal(byClass(band, 'dsh-agenda-flash').length, 0, 'the flash is still inside the band button')
  const flash = byClass(tree, 'dsh-agenda-flash')[0]
  assert.ok(flash, 'no flash slot rendered')
  assert.equal(flash.props.role, 'status')
  assert.equal(flash.props['aria-live'], 'polite')
})
check('P30 the band carries a focus target for after the panel collapses', () => {
  const band = byClass(tree, 'dsh-agenda-band')[0]
  assert.ok(band.props.ref, 'the band has no ref, focus would fall back to body')
})

console.log(`\nALL PASS (${passed} checks)`)

// 插件里有 4s 一次的轮询，不卸载的话 node 会一直挂着不退出。
unmount('dock')
unmount('side')
unmount('side-rail')
process.exit(process.exitCode || 0)
