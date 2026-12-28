/**
 * dsh-agenda — 待议清单
 *
 * Agent 把「不阻塞继续工作」的提问、以及「已替你按默认值做掉」的决定，
 * 通过 park 工具暂存到当前会话的一张清单里；用户想回答时在输入框下方
 * 一次性批量处理，提交后由本插件合成一条 followup 唤醒 agent。
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'dsh-agenda'
export const inject = ['tools', 'webServer']

const API = '/dsh-agenda/v3'
const DEFAULTS = { maxOpen: 6, wakeMode: 'wake', parkPerTurn: 2 }
const MAX_TEXT = 400
const MAX_OPTIONS = 4
const KEEP_ANSWERED = 30
const SWEEP_MS = 30 * 24 * 60 * 60 * 1000

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function trim(value, max) {
  const s = typeof value === 'string' ? value.trim() : ''
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

function norm(value) {
  return trim(value, MAX_TEXT).replace(/\s+/g, ' ')
}

/** 磁盘上的会话清单：{ [sessionId]: item[] }，原子写。 */
class AgendaStore {
  constructor(config = {}) {
    const dir = config.dataDir ? String(config.dataDir) : join(dshHome(), 'storages', 'dsh-agenda')
    this.file = join(dir, 'agenda.json')
    this.sessions = new Map()
    this.load()
  }

  load() {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!raw || typeof raw !== 'object') return
      for (const [sessionId, items] of Object.entries(raw)) {
        if (Array.isArray(items)) this.sessions.set(sessionId, items.filter(isItem))
      }
    } catch (error) {
      // 文件不存在是正常情况；但「存在却读不动」（JSON 损坏、键序被截断）不能静默吞掉：
      // 下一次 persist() 会直接覆盖它，用户攒的清单就此永久消失。先挪到 .corrupt 留证再继续。
      if (error && error.code === 'ENOENT') return
      try {
        renameSync(this.file, `${this.file}.corrupt`)
      } catch {}
    }
  }

  persist() {
    try {
      // 顺手回收：没有 open 项、且最后一次活动已超过 30 天的会话整段删掉。
      const now = Date.now()
      for (const [sessionId, list] of this.sessions) {
        if (list.some((item) => item.status === 'open')) continue
        const newest = list.reduce((max, item) => Math.max(max, item.answeredTs || item.ts || 0), 0)
        if (now - newest > SWEEP_MS) this.sessions.delete(sessionId)
      }
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.sessions)))
      renameSync(tmp, this.file)
      this.lastError = ''
    } catch (error) {
      // 盘满、目录只读、被别的进程占住——写不进去时内存里已经是「已答」了，
      // 重启后这些条目会原样回来。不把失败记下来，用户会以为答复已经存住了。
      this.lastError = String((error && error.message) || error)
    }
  }

  items(sessionId) {
    return this.sessions.get(sessionId) || []
  }

  open(sessionId) {
    return this.items(sessionId).filter((item) => item.status === 'open')
  }

  all(sessionId, status) {
    const list = this.items(sessionId)
    const filtered = status ? list.filter((item) => item.status === status) : list
    return [...filtered].sort((a, b) => b.ts - a.ts)
  }

  park(sessionId, input, maxOpen) {
    const text = norm(input.text)
    const kind = input.kind
    const options = Array.isArray(input.options)
      ? input.options.map((o) => trim(o, 120)).filter(Boolean).slice(0, MAX_OPTIONS)
      : undefined
    if (!text) throw new Error('nothing to park: text is empty')
    if (kind !== 'question' && kind !== 'decision') throw new Error('kind must be "question" or "decision"')
    if (kind === 'decision' && (!options || options.length < 2)) {
      throw new Error('a decision needs 2–4 options (the first one is the default you already used)')
    }

    const open = this.open(sessionId)
    const dup = open.find((item) => item.text === text)
    if (dup) return { item: dup, duplicated: true, pending: open.length }

    if (open.length >= maxOpen) {
      return { full: true, pending: open.length }
    }

    const item = {
      id: `ag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      kind,
      text,
      options: kind === 'decision' ? options : undefined,
      rationale: input.rationale ? trim(input.rationale, 240) : undefined,
      status: 'open',
      ts: Date.now(),
    }

    const list = this.items(sessionId)
    list.push(item)
    this.sessions.set(sessionId, prune(list))
    this.persist()
    return { item, pending: this.open(sessionId).length }
  }

  /**
   * 应用一次批量回答。
   *
   * 返回 { answered, dismissed }：answered 是这一批真正拿到答复、需要投给 agent 的条目；
   * dismissed 是被跳过的条目（同样算「已处理」，只是没有内容要投递）。
   * 调用方必须用这两个数组一起判断有没有处理到东西——只看 answered 会让「全部跳过」
   * 变成一次静默的数据删除。
   */
  answer(sessionId, { answers = [], skipped = [] } = {}) {
    const list = this.items(sessionId)
    const byId = new Map(list.map((item) => [item.id, item]))
    const answered = []
    const dismissed = []
    const now = Date.now()

    for (const answer of Array.isArray(answers) ? answers : []) {
      const item = byId.get(answer && answer.id)
      if (!item || item.status !== 'open') continue
      const value = trim(answer.value, 2000)
      if (!value) continue
      item.status = 'answered'
      item.value = value
      item.answeredTs = now
      item.delivered = false
      answered.push(item)
    }

    for (const id of Array.isArray(skipped) ? skipped : []) {
      const item = byId.get(id)
      if (!item || item.status !== 'open') continue
      item.status = 'dismissed'
      item.answeredTs = now
      dismissed.push(item)
    }

    this.sessions.set(sessionId, prune(list))
    this.persist()
    return { answered, dismissed }
  }

  markDelivered(sessionId, ids) {
    const list = this.items(sessionId)
    for (const item of list) {
      if (ids.includes(item.id)) item.delivered = true
    }
    this.sessions.set(sessionId, prune(list))
    this.persist()
  }

  undelivered(sessionId) {
    return this.items(sessionId).filter((item) => item.status === 'answered' && item.delivered === false)
  }
}

function isItem(item) {
  return item && typeof item === 'object' && typeof item.id === 'string' && typeof item.text === 'string'
}

function prune(list) {
  const answered = list.filter((item) => item.status !== 'open')
  if (answered.length <= KEEP_ANSWERED) return list
  const keep = new Set(
    answered
      .slice()
      .sort((a, b) => (b.answeredTs || 0) - (a.answeredTs || 0))
      .slice(0, KEEP_ANSWERED)
      .map((item) => item.id),
  )
  return list.filter((item) => item.status === 'open' || keep.has(item.id))
}

function composeMessage(items) {
  const lines = items.map((item) => {
    if (item.kind === 'decision') {
      const def = item.options && item.options[0]
      if (def && def === item.value) {
        return `- [决定] ${item.text}\n  用户没有改，保留默认「${item.value}」`
      }
      return `- [决定] ${item.text}\n  用户把默认改成了：${item.value}（原默认「${def || '无'}」）`
    }
    return `- [问题] ${item.text}\n  用户的回答：${item.value}`
  })
  return [
    '用户刚刚在「待议清单」里一次性答复了你此前暂存的、不阻塞继续工作的提问与默认决定：',
    '',
    ...lines,
    '',
    '请按这些答复继续推进：已经纠正的默认值要改过来，已经回答的问题不要重复提问。',
  ].join('\n')
}

function parseBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('payload too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : {})
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, body) {
  try {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
  } catch {}
  res.end(JSON.stringify(body))
}

/** 与宿主 webServer 的信任围栏一致的守卫（本机/受信来源才放行）。 */
function trusted(ctx, req) {
  try {
    const connection = typeof ctx?.get === 'function' ? ctx.get('connection') : null
    if (!connection || typeof connection.requestRejection !== 'function') return false
    const rejection = connection.requestRejection(req)
    return rejection === undefined || rejection === null || rejection === false
  } catch {
    return false
  }
}

function publicItem(item) {
  return {
    id: item.id,
    kind: item.kind,
    text: item.text,
    options: item.options,
    rationale: item.rationale,
    ts: item.ts,
  }
}

/**
 * @returns {void}
 */
export function apply(ctx, config = {}) {
  const settings = { ...DEFAULTS, ...(config && typeof config === 'object' ? config : {}) }
  const maxOpen = Math.min(12, Math.max(1, Number(settings.maxOpen) || DEFAULTS.maxOpen))
  // wake：followup 立即唤回会话，agent 下一轮马上读到答案。
  // store：inject 只把答复排进会话，不唤醒；等 agent 下一次自然开跑时读到。
  const wakeMode = settings.wakeMode === 'store' ? 'store' : 'wake'
  const parkPerTurn = Math.min(6, Math.max(1, Number(settings.parkPerTurn) || DEFAULTS.parkPerTurn))
  const store = new AgendaStore(settings)
  const agents = typeof ctx.get === 'function' ? () => ctx.get('agents') : () => undefined
  // 每个会话在当前这一轮已经 park 了几条；turn/start 时归零。
  const parkedInTurn = new Map()

  function agentOf(sessionId) {
    try {
      const service = agents()
      const agent = service && typeof service.get === 'function' ? service.get(sessionId) : undefined
      return agent && typeof agent === 'object' ? agent : undefined
    } catch {
      return undefined
    }
  }

  /** 把一条消息排给该会话的 agent；返回是否成功排入。 */
  function deliver(sessionId, text) {
    const agent = agentOf(sessionId)
    if (!agent) return false
    // 与宿主 createUserMessage() 产出同一个形状：UserMessage 要求 id / role / content / source。
    // 缺 id 与 role 虽然也能塞进 inbox（inbox 不校验），但会话事件流会收到一条不合契约的消息。
    const message = {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    }
    // wake：followup 唤醒 driver；store：inject 只入 inbox，不打断空闲会话。
    // 投不出去就返回 false，让 turn/start 的补投逻辑在会话下次真正开跑时接手。
    // 宿主的 inject/followup 返回 Promise：不接住 reject 就是一条未处理的 Promise 拒绝，
    // 在 Node 里会直接把宿主进程带下去；这里只负责让它不炸，成败交给补投兜底。
    const settle = (result) => {
      if (result && typeof result.catch === 'function') result.catch(() => {})
      return true
    }
    try {
      if (wakeMode === 'store') {
        if (typeof agent.inject === 'function') return settle(agent.inject(message))
        if (typeof agent.followup !== 'function') return false
        return settle(agent.followup(message))
      }
      if (typeof agent.followup !== 'function') return false
      return settle(agent.followup(message))
    } catch {
      return false
    }
  }

  // ---- HTTP：给输入框下方的 Client 读取/提交清单 ----
  const disposers = []
  const route = (method, path, handler) => {
    const dispose = ctx.webServer.register({
      kind: 'exact',
      path,
      handler: (req, res) => {
        if (!trusted(ctx, req)) {
          sendJson(res, 403, { ok: false, error: 'forbidden' })
          return
        }
        const requestMethod = String(req.method || 'GET').toUpperCase()
        if (requestMethod !== method) {
          sendJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        try {
          const result = handler(req, res)
          if (result && typeof result.catch === 'function') {
            result.catch((error) => {
              sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
            })
          }
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
        }
      },
    })
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  // 插件热重载/卸载时把路由还回去，否则宿主进程里会留下旧 handler，
  // 下一次注册同一路径就会 "duplicate exact route"。
  // 必须走 ctx.effect：cordis 没有 'dispose' 事件（Events 里不存在该成员），
  // 注册上去的监听器永远不会被触发；只有 effect 的清理函数会随 fiber 一起跑。
  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose()
      } catch {}
    }
  }, 'dsh-agenda: http routes')

  route('GET', `${API}/list`, (req, res) => {
    const url = new URL(String(req.url || '/'), 'http://dsh.local')
    const sessionId = url.searchParams.get('sessionId') || ''
    const items = sessionId ? store.open(sessionId).map(publicItem) : []
    sendJson(res, 200, { ok: true, items, pending: items.length })
  })

  route('POST', `${API}/answer`, async (req, res) => {
    // 自定义请求头强制浏览器做 CORS 预检：跨站页面无法伪造成本机提交。
    if (String(req.headers['x-dsh-agenda'] || '') !== '1') {
      sendJson(res, 403, { ok: false, error: 'missing x-dsh-agenda header' })
      return
    }
    let body
    try {
      body = await parseBody(req)
    } catch (error) {
      sendJson(res, 400, { ok: false, error: String((error && error.message) || error) })
      return
    }
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
    if (!sessionId) {
      sendJson(res, 400, { ok: false, error: 'sessionId is required' })
      return
    }
    const { answered, dismissed } = store.answer(sessionId, { answers: body.answers, skipped: body.skipped })
    // handled 必须把跳过的条目也算进来：它们同样已被处理（服务端已标 dismissed），
    // 只统计 answered 会让「全部跳过」在前端显示成「没有可提交的内容」，而数据其实已经没了。
    const handled = answered.length + dismissed.length
    if (handled === 0) {
      sendJson(res, 200, { ok: true, handled: 0, delivered: false, pending: store.open(sessionId).length })
      return
    }
    // 只有真正拿到答复的条目才需要投给 agent；全部跳过时没有消息可投，但同样是「已处理」。
    let delivered = false
    if (answered.length > 0) {
      delivered = deliver(sessionId, composeMessage(answered))
      if (delivered) store.markDelivered(sessionId, answered.map((item) => item.id))
    }
    sendJson(res, 200, {
      ok: true,
      handled,
      delivered,
      pending: store.open(sessionId).length,
    })
  })

  // 会话不在运行中时先记下，等它下一次真正开跑再补投。
  ctx.on('session/event', (session, event) => {
    try {
      const sessionId = session && session.id
      const type = event && event.type
      if (!sessionId || type !== 'turn/start') return
      parkedInTurn.set(sessionId, 0)
      const pending = store.undelivered(sessionId)
      if (pending.length === 0) return
      if (deliver(sessionId, composeMessage(pending))) {
        store.markDelivered(sessionId, pending.map((item) => item.id))
      }
    } catch {}
  })

  // ---- 工具：park ----
  ctx.tools.register({
    name: 'park',
    description: [
      'Park a non-blocking question or a defaulted decision onto the user\'s agenda instead of stopping to ask.',
      'Use it when you can keep working without an answer (e.g. "which port should the dev server use, you picked 3000"),',
      'or when you already chose a sensible default and want the user to be able to override it later.',
      'Do NOT use it for anything that blocks the current step — that still goes to ask_user_question.',
      `Park at most ${parkPerTurn} items per turn. Then continue your work; mention the parked items in one short closing sentence.`,
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['question', 'decision'],
          description: 'question = you need the user\'s answer later; decision = you already applied a default and offer alternatives.',
        },
        text: {
          type: 'string',
          description: 'One short line in the user\'s language, phrased so it can be answered without the surrounding chat (≤200 chars).',
        },
        options: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          maxItems: 4,
          description: 'Only for kind=decision: 2–4 candidate choices, the FIRST one must be the default you already applied.',
        },
        rationale: {
          type: 'string',
          description: 'Optional one-line reason why this is non-blocking, or why the default was chosen (≤240 chars).',
        },
      },
      required: ['kind', 'text'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          id: { type: 'string' },
          pending: { type: 'number' },
        },
        required: ['ok'],
        additionalProperties: true,
      },
      render: (_args, value) => [
        {
          type: 'text',
          text: value && value.ok
            ? `Parked (${value.pending} open on agenda). Keep working — the user will answer in one batch.`
            : 'Could not park this item.',
        },
      ],
    },
    presentCall: (args) => ({
      card: 'generic',
      title: args && args.kind === 'decision' ? 'Parked a decision' : 'Parked a question',
    }),
    async execute(args, exec) {
      const sessionId =
        (exec && exec.agent && exec.agent.id) ||
        (exec && exec.session && exec.session.id) ||
        (typeof exec?.sessionId === 'string' ? exec.sessionId : '')
      if (!sessionId) {
        return { ok: false, error: 'park needs an active agent session' }
      }
      // 重复 park 是幂等的：先认重，再算本轮配额，免得重试被配额挡成一个假失败。
      const open = store.open(sessionId)
      const text = norm(args && args.text)
      const duplicate = text ? open.find((item) => item.text === text) : undefined
      if (duplicate) {
        return { ok: true, id: duplicate.id, pending: open.length, duplicated: true }
      }
      const used = parkedInTurn.get(sessionId) || 0
      if (used >= parkPerTurn) {
        return {
          ok: false,
          pending: open.length,
          error: `already parked ${used} item(s) this turn (limit ${parkPerTurn}); fold anything else into your normal reply`,
        }
      }
      try {
        const result = store.park(sessionId, args || {}, maxOpen)
        if (result.full) {
          return {
            ok: false,
            pending: result.pending,
            error: `agenda is full (${maxOpen} open). Answer or skip something first, or fold this into a normal reply.`,
          }
        }
        if (!result.duplicated) parkedInTurn.set(sessionId, used + 1)
        return { ok: true, id: result.item.id, pending: result.pending, duplicated: result.duplicated === true }
      } catch (error) {
        return { ok: false, error: String((error && error.message) || error) }
      }
    },
  })

  // ---- 系统提示：告诉模型什么时候该用 park ----
  const systemPrompt = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined
  if (systemPrompt && typeof systemPrompt.section === 'function') {
    systemPrompt.section({
      name: 'dsh-agenda',
      order: 900,
      text: [
        'The user sees a small "agenda" queue under the composer that collects what you parked with `park` and delivers every answer at once, later.',
        'Because it is answered out of context, write each parked line so it stands alone, and close your reply by naming what is waiting there.',
      ].join(' '),
    })
  }
}
