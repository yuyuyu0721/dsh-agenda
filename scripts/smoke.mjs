// dsh-agenda 主机侧冒烟：不启动 DSH，只验证 store / park 工具 / HTTP 路由 / 事件补投 / 两种唤醒模式的确定行为。
// 用法：node scripts/smoke.mjs        全部通过时退出码为 0。
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'

const mod = await import(new URL('../index.js', import.meta.url))

let passed = 0
function check(label, condition, detail) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${label}`)
    return
  }
  console.error(`  FAIL ${label}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`)
  throw new Error(`assertion failed: ${label}`)
}

function mount({ maxOpen = 6, parkPerTurn, wakeMode = 'wake', dataDir } = {}) {
  const tools = []
  const routes = []
  const events = []
  const effects = []
  const messages = []
  const agent = {
    id: 's-probe',
    followup: async (msg) => {
      messages.push({ mode: 'followup', msg })
    },
    inject: async (msg) => {
      messages.push({ mode: 'inject', msg })
    },
  }
  let available = true
  const ctx = {
    get(key) {
      if (key === 'systemPrompt') return { section() {} }
      if (key === 'connection') return { requestRejection: () => null }
      if (key === 'agents') return { get: (id) => (available && id === 's-probe' ? agent : undefined) }
      return undefined
    },
    tools: { register: (tool) => tools.push(tool) },
    // 真 webServer.register 会返还一个卸载函数；假桩必须照做，否则「归还路由」这段代码
    // 永远走不到，热重载残留的老 bug 会被一个只会数路由条数的断言放过。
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
    // cordis 的 effect：立即执行 body，拿到清理函数，fiber 卸载时调用它。
    effect: (body, label) => {
      const cleanup = body()
      effects.push({ label, cleanup })
      return () => {}
    },
  }
  mod.apply(ctx, { dataDir, maxOpen, parkPerTurn, wakeMode })
  const emit = (event, ...args) => {
    for (const [name, fn] of events) if (name === event) fn(...args)
  }
  return {
    tools,
    routes,
    events,
    effects,
    messages,
    agent,
    // 模拟一轮对话开始：turn/start 把本轮 park 配额归零，并补投未送达的答复。
    turnStart: (sessionId = 's-probe') => emit('session/event', { id: sessionId }, { type: 'turn/start' }),
    // 模拟插件卸载：只跑 ctx.effect 的清理函数（cordis 没有 'dispose' 事件）。
    dispose: () => {
      for (const { cleanup } of effects.splice(0)) {
        if (typeof cleanup === 'function') cleanup()
      }
    },
    setAvailable: (v) => {
      available = v
    },
  }
}

const invoke = async (route, req) => {
  let resolveEnd
  const ended = new Promise((resolve) => {
    resolveEnd = resolve
  })
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v
    },
    writeHead(code, headers) {
      this.statusCode = code
      Object.assign(this.headers, headers || {})
    },
    end(text) {
      this.body = text
      resolveEnd()
    },
    write() {},
    on() {},
  }
  const handled = route.handler(req, res)
  if (handled && typeof handled.then === 'function') await handled
  const raced = await Promise.race([
    ended.then(() => 'end'),
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 3000)),
  ])
  if (raced === 'timeout' || res.body === undefined) throw new Error(`no response (${res.statusCode})`)
  return { status: res.statusCode, body: JSON.parse(res.body) }
}

function makeClient({ routes }) {
  const find = (path) => {
    const route = routes.find((r) => r.path === path.split('?')[0])
    if (!route) throw new Error(`route not registered: ${path}`)
    return route
  }
  const get = async (path) => {
    const req = Readable.from([])
    req.method = 'GET'
    req.url = path
    req.headers = { host: '127.0.0.1:58083', origin: 'http://127.0.0.1:58083' }
    return invoke(find(path), req)
  }
  const post = async (path, body, headers = {}) => {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'
    req.url = path
    req.headers = {
      host: '127.0.0.1:58083',
      origin: 'http://127.0.0.1:58083',
      'content-type': 'application/json',
      ...headers,
    }
    return invoke(find(path), req)
  }
  return { get, post }
}

const LIST = '/dsh-agenda/v3/list?sessionId=s-probe'
const ANSWER = '/dsh-agenda/v3/answer'
const AUTHD = { 'x-dsh-agenda': '1' }

// ================= 1. park 工具：配额、去重、上限 =================
console.log('park tool')
const dir = mkdtempSync(join(tmpdir(), 'agenda-'))
const A = mount({ dataDir: dir, maxOpen: 3, parkPerTurn: 3 })
const clientA = makeClient(A)
const park = (args, exec) => A.tools[0].execute(args, exec === undefined ? { agent: A.agent } : exec)

A.turnStart()
const r1 = await park({ kind: 'decision', text: 'dev server port: picked 3000', options: ['3000', '4000'], rationale: 'default port' })
check('P1 park a decision', r1.ok === true && r1.pending === 1, r1)

const r2 = await park({ kind: 'question', text: 'db?' })
check('P2 park a question', r2.ok === true && r2.pending === 2, r2)

const dup = await park({ kind: 'decision', text: 'dev server port: picked 3000', options: ['3000', '4000'] })
check('P3 duplicate park is idempotent', dup.ok === true && dup.duplicated === true && dup.id === r1.id, dup)

const r3 = await park({ kind: 'question', text: 'naming style?' })
check('P4 duplicate did not consume the per-turn budget', r3.ok === true && r3.pending === 3, r3)

const over = await park({ kind: 'question', text: 'over the per-turn budget?' })
check('P5 per-turn budget rejects the next park', over.ok === false && /limit 3/.test(over.error), over)

A.turnStart()
const full = await park({ kind: 'question', text: 'agenda is full?' })
check('P6 a new turn resets the budget but maxOpen still rejects', full.ok === false && full.pending === 3 && /full/.test(full.error), full)

// ================= 2. HTTP：读取、鉴权、离线入队 =================
console.log('http routes')
const listed = await clientA.get(LIST)
check('P7 list returns the open items', listed.status === 200 && listed.body.items.length === 3, listed.body)
check(
  'P8 list exposes no internal fields',
  listed.body.items.every((i) => i.status === undefined && i.delivered === undefined),
  listed.body.items[0],
)

const denied = await clientA.post(ANSWER, { sessionId: 's-probe', answers: [{ id: listed.body.items[0].id, value: '4000' }] })
check('P9 write without the x-dsh-agenda header is forbidden', denied.status === 403, denied.body)

const badBody = await clientA.post(ANSWER, { answers: [] }, AUTHD)
check('P10 answer without a sessionId is a 400', badBody.status === 400, badBody.body)

A.setAvailable(false)
const queued = await clientA.post(
  ANSWER,
  {
    sessionId: 's-probe',
    answers: [
      { id: listed.body.items[0].id, value: '4000' },
      { id: listed.body.items[1].id, value: 'postgres' },
    ],
    skipped: [listed.body.items[2].id],
  },
  AUTHD,
)
// handled 是 answered + dismissed 的总数（2 条答复 + 1 条跳过 = 3）；只有答复才投递。
check('P11 offline answer is accepted but not delivered', queued.body.handled === 3 && queued.body.delivered === false, queued.body)

const afterAnswer = await clientA.get(LIST)
check('P12 answered and skipped items leave the open list', afterAnswer.body.items.length === 0, afterAnswer.body)

// 回归：只有跳过的提交（没有任何答复）也必须算「已处理」，否则前端会把写入当成失败、条目被静默吞掉。
A.turnStart()
const solo = await park({ kind: 'question', text: 'skip-only regression?' })
check('P12a a lone item is parked for the skip-only case', solo.ok === true && solo.pending === 1, solo)
const soloList = await clientA.get(LIST)
const beforeSoloMessages = A.messages.length
const skipOnly = await clientA.post(ANSWER, { sessionId: 's-probe', skipped: [soloList.body.items[0].id] }, AUTHD)
check(
  'P12b a skip-only submission reports handled=1 with nothing delivered',
  skipOnly.body.handled === 1 && skipOnly.body.delivered === false,
  skipOnly.body,
)
check('P12c a skip-only submission sends no message to the agent', A.messages.length === beforeSoloMessages, A.messages.length)
const afterSkipOnly = await clientA.get(LIST)
check('P12d a skip-only submission clears the item from the open list', afterSkipOnly.body.items.length === 0, afterSkipOnly.body)

// ================= 3. 事件补投 =================
console.log('redelivery')
const beforeTurn = A.messages.length
A.setAvailable(true)
A.turnStart()
check('P13 turn/start redelivers the stored answers', A.messages.length === beforeTurn + 1, A.messages.length)
check('P14 the redelivered message carries the answers', A.messages[0].msg.content[0].text.includes('4000'), A.messages[0].msg.content[0].text)
A.turnStart()
check('P15 redelivery happens exactly once', A.messages.length === beforeTurn + 1, A.messages.length)

// ================= 4. 在线投递 + 持久化 =================
console.log('online delivery')
const r5 = await park({ kind: 'decision', text: 'theme: picked dark', options: ['dark', 'light'] })
check('P16 park works again after the list drained', r5.ok === true && r5.pending === 1, r5)
const liveList = await clientA.get(LIST)
const online = await clientA.post(ANSWER, { sessionId: 's-probe', answers: [{ id: liveList.body.items[0].id, value: 'light' }] }, AUTHD)
const lastMessage = A.messages[A.messages.length - 1]
check('P17 online answer is delivered immediately by followup', online.body.delivered === true && lastMessage.mode === 'followup', online.body)
check('P18 the delivered message names the changed default', lastMessage.msg.content[0].text.includes('light'), lastMessage.msg.content[0].text)

const saved = JSON.parse(readFileSync(join(dir, 'agenda.json'), 'utf8'))
const savedItems = saved['s-probe'] || []
check('P19 state is persisted per session', savedItems.length >= 4 && savedItems.every((i) => typeof i.status === 'string'), savedItems.length)
check(
  'P20 persisted statuses cover answered and dismissed',
  savedItems.some((i) => i.status === 'answered') && savedItems.some((i) => i.status === 'dismissed'),
  savedItems.map((i) => i.status),
)
check('P21 nobody is left undelivered', savedItems.every((i) => i.delivered !== false), savedItems.filter((i) => i.delivered === false).length)

// ================= 5. 热重载 =================
console.log('lifecycle')
check('P22 two routes are registered', A.routes.length === 2, A.routes.length)

// ================= 4b. 消息契约 =================
// 投递给 agent 的消息必须是宿主 UserMessage 的形状（id/role/content/source），
// 否则会以不合契约的事件流进会话；这一项直接盯住那条曾经缺 id/role 的手搓消息。
const sent = A.messages[0] && A.messages[0].msg
check(
  'P22b delivered messages carry the UserMessage id and role',
  !!sent && typeof sent.id === 'string' && sent.id.length > 0 && sent.role === 'user' && sent.source?.kind === 'user',
  sent && { id: sent.id, role: sent.role, source: sent.source },
)

// 卸载后必须把两条路由还回去，否则热重载下一次注册报 duplicate exact route。
A.dispose()
check('P23 unloading returns both routes', A.routes.length === 0, A.routes.length)

// ================= 6. store 模式 =================
console.log('store mode')
const B = mount({ dataDir: mkdtempSync(join(tmpdir(), 'agenda-')), wakeMode: 'store' })
const clientB = makeClient(B)
B.turnStart()
await B.tools[0].execute({ kind: 'question', text: 'naming?' }, { agent: B.agent })
const listB = await clientB.get(LIST)
const storeAnswer = await clientB.post(ANSWER, { sessionId: 's-probe', answers: [{ id: listB.body.items[0].id, value: 'camelCase' }] }, AUTHD)
check('P24 store mode delivers through inject', storeAnswer.body.delivered === true && B.messages[0].mode === 'inject', B.messages[0] && B.messages[0].mode)

// ================= 7. 参数校验 =================
console.log('validation')
const D = mount({ dataDir: mkdtempSync(join(tmpdir(), 'agenda-')), parkPerTurn: 6 })
const parkD = (args, exec) => D.tools[0].execute(args, exec === undefined ? { agent: D.agent } : exec)
D.turnStart()
const emptyText = await parkD({ kind: 'question', text: '   ' })
check('P25 empty text is rejected', emptyText.ok === false && /empty/.test(emptyText.error), emptyText)
const badKind = await parkD({ kind: 'task', text: 'x' })
check('P26 unknown kind is rejected', badKind.ok === false && /kind must be/.test(badKind.error), badKind)
const noOptions = await parkD({ kind: 'decision', text: 'pick one' })
check('P27 a decision without options is rejected', noOptions.ok === false && /2–4 options/.test(noOptions.error), noOptions)
const noSession = await parkD({ kind: 'question', text: 'x' }, {})
check('P28 park without a session is rejected', noSession.ok === false && /active agent session/.test(noSession.error), noSession)
const tooMany = await parkD({ kind: 'decision', text: 'too many options', options: ['a', 'b', 'c', 'd', 'e'] })
const listD = await makeClient(D).get(LIST)
check('P29 more than 4 options is clamped to 4', tooMany.ok === true && listD.body.items[0].options.length === 4, listD.body.items[0])
const longText = await parkD({ kind: 'question', text: `${'x'.repeat(600)}` })
const listLong = await makeClient(D).get(LIST)
check('P30 oversized text is trimmed to the 400-char cap', longText.ok === true && listLong.body.items.some((i) => i.text.length === 400), listLong.body.items.map((i) => i.text.length))

// ================= 7b. 磁盘异常与投递异常 =================
// 这几条盯的都是「静默吞掉」类缺陷：存档损坏、宿主投递 Promise 拒绝时，
// 原来的空 catch 会让用户以为答复存住了、或者直接在 Node 里炸成未处理拒绝。
console.log('storage resilience')

// 损坏的存档不能被静默覆盖：先挪成 .corrupt 留证，再当空存档继续。
const corruptDir = mkdtempSync(join(tmpdir(), 'agenda-corrupt-'))
writeFileSync(join(corruptDir, 'agenda.json'), '{"s-probe": [{"id": "ag_1", "text": "half-writ')
const E = mount({ dataDir: corruptDir })
E.turnStart()
const parkE = await E.tools[0].execute({ kind: 'question', text: 'still works?' }, { agent: E.agent })
const corruptBackup = readdirSync(corruptDir).filter((f) => f.endsWith('.corrupt'))
check('P30a a corrupt store is moved aside instead of being overwritten', parkE.ok === true && corruptBackup.length === 1, corruptBackup)

// 投递接口抛拒绝时不能变成未处理拒绝：deliver 接住它，答复按「未送达」留着等补投。
const F = mount({ dataDir: mkdtempSync(join(tmpdir(), 'agenda-')), wakeMode: 'store' })
F.agent.inject = () => Promise.reject(new Error('inbox closed'))
let unhandled = 0
const onUnhandled = () => {
  unhandled += 1
}
process.on('unhandledRejection', onUnhandled)
F.turnStart()
await F.tools[0].execute({ kind: 'question', text: 'reject path?' }, { agent: F.agent })
const listF = await makeClient(F).get(LIST)
await makeClient(F).post(ANSWER, { sessionId: 's-probe', answers: [{ id: listF.body.items[0].id, value: 'sure' }] }, AUTHD)
await new Promise((resolve) => setTimeout(resolve, 20))
process.off('unhandledRejection', onUnhandled)
check('P30b a rejected inject does not become an unhandled rejection', unhandled === 0, unhandled)

// ================= 8. 词条一致性 =================
// client.js 里的 fallback 词典和 locale/*.json 是两份手写副本，很容易只改一边。
// 这里直接把 client.js 源码里的 tr('key') 调用和两份 JSON 对一遍。
console.log('locale parity')
const here = dirname(fileURLToPath(import.meta.url))
const zh = JSON.parse(readFileSync(join(here, '..', 'locale', 'zh.json'), 'utf8'))
const en = JSON.parse(readFileSync(join(here, '..', 'locale', 'en.json'), 'utf8'))
const clientSrc = readFileSync(join(here, '..', 'client.js'), 'utf8')

const zhKeys = Object.keys(zh).filter((k) => k !== 'meta').sort()
const enKeys = Object.keys(en).filter((k) => k !== 'meta').sort()
check('P31 zh and en expose the same keys', JSON.stringify(zhKeys) === JSON.stringify(enKeys), {
  missingInEn: zhKeys.filter((k) => !enKeys.includes(k)),
  missingInZh: enKeys.filter((k) => !zhKeys.includes(k)),
})

const usedKeys = [...new Set([...clientSrc.matchAll(/tr\('([^']+)'\)/g)].map((m) => m[1]))].sort()
check(
  'P32 every tr() key exists in both locale files',
  usedKeys.every((k) => zh[k] !== undefined && en[k] !== undefined),
  usedKeys.filter((k) => zh[k] === undefined || en[k] === undefined),
)

// fallback 词典是 client.js 里 FALLBACK 的两块对象；它们必须同样覆盖所有用到的 key，
// 否则 locale 服务缺失时界面会直接漏出键名。
const fallbackBlock = clientSrc.slice(clientSrc.indexOf('const FALLBACK = {'), clientSrc.indexOf('const CSS ='))
const fallbackZh = new Set([...fallbackBlock.matchAll(/^\s{8}([A-Za-z][A-Za-z0-9]*):/gm)].map((m) => m[1]))
check(
  'P33 the client fallback dictionary covers every tr() key',
  usedKeys.every((k) => fallbackZh.has(k)),
  usedKeys.filter((k) => !fallbackZh.has(k)),
)

console.log(`\nALL PASS (${passed} checks)`)
