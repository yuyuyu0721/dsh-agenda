/**
 * dsh-agenda — Client
 *
 * 在输入框下方（conversation.composer.dock）渲染一条安静的「待议」条：
 * 展开后可以一次性回答 agent 暂存的提问、改掉它替你做的默认决定。
 */
window.__ModuleLoader__.load({
  id: 'dsh-agenda',
  factory: (require) => {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const NS = 'dsh-agenda'
    const POLL_MS = 4000
    const SKIP_CONFIRM_MS = 6000

    const FALLBACK = {
      'zh': {
        label: '待议',
        decisions: '决定',
        questions: '问题',
        submit: '提交并唤醒',
        submitting: '提交中…',
        skipAll: '全部跳过',
        confirmSkip: '确认全部跳过',
        unanswered: '还有问题没回答',
        noop: '没有可提交的内容',
        skip: '跳过',
        other: '其他',
        defaultTag: '默认',
        defaultHint: 'agent 已按这一项继续执行',
        answerPlaceholder: '在这里回答…',
        delivered: '已送达，agent 会在下一轮读到',
        stored: '已保存，会话空闲时会在下一轮送达',
        empty: '暂无待议',
        skipped: '已跳过',
        skipItem: '跳过这条',
        undoSkip: '取消跳过',
        failed: '提交失败',
        timedOut: '请求超时',
      },
      'en': {
        label: 'Agenda',
        decisions: 'decisions',
        questions: 'questions',
        submit: 'Submit & wake agent',
        submitting: 'Submitting…',
        skipAll: 'Skip all',
        confirmSkip: 'Confirm skip all',
        unanswered: 'Some questions are still unanswered',
        noop: 'Nothing to submit',
        skip: 'Skip',
        other: 'Other',
        defaultTag: 'default',
        defaultHint: 'the agent already continued with this option',
        answerPlaceholder: 'Answer here…',
        delivered: 'Delivered — the agent reads it next turn',
        stored: 'Saved — will be delivered when the session next runs',
        empty: 'Nothing parked',
        skipped: 'skipped',
        skipItem: 'Skip this',
        undoSkip: 'Unskip',
        failed: 'Submit failed',
        timedOut: 'Request timed out',
      },
    }

    const CSS = `
.dsh-agenda-dock{
  --da-ink: var(--dsw-alias-label-primary,#1f2328);
  --da-ink-2: var(--dsw-alias-label-secondary,#667085);
  --da-ink-3: var(--dsw-alias-label-tertiary,#8a919f);
  --da-line: var(--dsw-alias-border-l2,rgba(127,127,127,.24));
  --da-line-soft: var(--dsw-alias-border-l1,rgba(127,127,127,.16));
  --da-hover: var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));
  --da-accent: var(--dsw-alias-state-business-primary,#4f6bdb);
  --da-amber: var(--dsw-alias-state-warn-primary,#b45309);
  box-sizing:border-box;width:100%;min-width:0;margin-top:4px;
  position:relative;z-index:2;
  background:var(--dsw-alias-bg-layer-1,#fff);
  border:1px solid var(--da-line-soft);border-radius:12px;
  padding:3px 6px;
  font:12px/1.55 var(--dsh-font-family-text-default,system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif);
  color:var(--da-ink-2);
}
.dsh-agenda-dock *{box-sizing:border-box}
.dsh-agenda-band{
  display:flex;align-items:center;gap:8px;width:100%;min-width:0;
  padding:4px 8px;border:0;border-radius:8px;background:transparent;
  color:var(--da-ink-2);font:inherit;text-align:start;cursor:pointer;
  transition:background-color .16s ease,color .16s ease;
}
.dsh-agenda-band:hover{background:var(--da-hover);color:var(--da-ink)}
.dsh-agenda-side{
  display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border:0;border-radius:8px;
  background:transparent;color:var(--dsw-alias-label-secondary,#667085);
  font:12px/1 var(--dsh-font-family-text-default,system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif);
  cursor:pointer;transition:background-color .16s ease,color .16s ease;
}
.dsh-agenda-side:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));color:var(--dsw-alias-label-primary,#1f2328)}
.dsh-agenda-side[data-has="true"]{color:var(--dsw-alias-state-warn-primary,#b45309)}
.dsh-agenda-side[data-wide="false"]{gap:4px;padding:6px 7px}
.dsh-agenda-side-count{flex:0 0 auto;min-width:16px;padding:0 4px;border-radius:8px;background:color-mix(in srgb,currentColor 14%,transparent);color:inherit;font-size:10px;font-weight:600;line-height:16px;text-align:center}
.dsh-agenda-band:focus-visible{outline:2px solid var(--da-accent);outline-offset:1px}
.dsh-agenda-band[data-empty="true"]{cursor:default}
.dsh-agenda-icon{display:inline-flex;flex:0 0 auto;color:var(--da-amber);opacity:.92}
.dsh-agenda-count{display:inline-flex;align-items:baseline;gap:5px;min-width:0;color:var(--da-ink);font-weight:600}
.dsh-agenda-count b{font-weight:650;font-variant-numeric:tabular-nums}
.dsh-agenda-split{display:inline-flex;align-items:center;gap:4px;min-width:0;color:var(--da-ink-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-agenda-split i{font-style:normal}
.dsh-agenda-spacer{flex:1 1 auto;min-width:4px}
.dsh-agenda-flash{display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-state-success-primary,#24794a);white-space:nowrap;font-size:11px}
.dsh-agenda-chevron{display:inline-flex;flex:0 0 auto;color:var(--da-ink-3);transition:transform .18s ease}
.dsh-agenda-band[aria-expanded="true"] .dsh-agenda-chevron{transform:rotate(180deg)}
/* 收起时用 visibility:hidden 而不是 inert：visibility 能把整棵子树从 tab 顺序和
   无障碍树里摘掉，并且各版本 React 都无需处理布尔属性的序列化差异。
   注意要配合 transition，让动画播完再隐藏。 */
.dsh-agenda-body{display:grid;grid-template-rows:0fr;visibility:hidden;transition:grid-template-rows .2s ease,visibility 0s linear .2s}
.dsh-agenda-body[data-open="true"]{grid-template-rows:1fr;visibility:visible;transition:grid-template-rows .2s ease,visibility 0s}
.dsh-agenda-body>div{overflow:hidden;min-height:0}
.dsh-agenda-panel{
  margin:2px 0 4px;padding:8px 2px 2px;border-top:1px dashed var(--da-line-soft);
  display:flex;flex-direction:column;gap:8px;
  max-height:40vh;overflow:auto;overscroll-behavior:contain;
}
.dsh-agenda-item{display:flex;flex-direction:column;gap:6px;padding:7px 9px;border:1px solid var(--da-line-soft);border-radius:9px;background:color-mix(in srgb,var(--da-ink) 2.4%,transparent)}
.dsh-agenda-item[data-kind="decision"]{border-inline-start:2px solid var(--da-amber)}
.dsh-agenda-item[data-kind="question"]{border-inline-start:2px solid var(--da-accent)}
.dsh-agenda-head{display:flex;align-items:flex-start;gap:6px;min-width:0}
.dsh-agenda-q{display:flex;align-items:flex-start;gap:6px;min-width:0;flex:1 1 auto;color:var(--da-ink);font-weight:500;line-height:1.5;word-break:break-word}
.dsh-agenda-qtext{flex:1 1 auto;min-width:0}
.dsh-agenda-skipbtn{
  flex:0 0 auto;border:0;background:transparent;color:var(--da-ink-3);
  font:inherit;font-size:10px;line-height:1.6;cursor:pointer;padding:1px 4px;border-radius:4px;
  transition:color .14s ease,background-color .14s ease;
}
.dsh-agenda-skipbtn:hover{color:var(--dsw-alias-state-error-primary,#b43c3c);background:var(--da-hover)}
.dsh-agenda-skipbtn[data-on="true"]{color:var(--dsw-alias-state-warn-primary,#b45309);font-weight:600}
.dsh-agenda-item[data-skipped="true"]{opacity:.55}
.dsh-agenda-item[data-skipped="true"] .dsh-agenda-qtext{text-decoration:line-through;text-decoration-thickness:1px}
.dsh-agenda-badge{flex:0 0 auto;font-size:10px;font-weight:600;line-height:1.7;letter-spacing:.02em;padding:0 5px;border-radius:5px;color:var(--da-ink-3);background:color-mix(in srgb,var(--da-ink) 6%,transparent)}
.dsh-agenda-why{margin:0;color:var(--da-ink-3);font-size:11px;line-height:1.45}
.dsh-agenda-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.dsh-agenda-chip{
  display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;cursor:pointer;
  border:1px solid var(--da-line);background:transparent;color:var(--da-ink-2);font:inherit;font-size:11px;
  transition:border-color .14s ease,color .14s ease,background-color .14s ease;
}
.dsh-agenda-chip:hover{border-color:var(--da-ink-3);color:var(--da-ink)}
.dsh-agenda-chip[data-on="true"]{border-color:var(--da-accent);color:var(--da-accent);background:color-mix(in srgb,var(--da-accent) 9%,transparent);font-weight:600}
.dsh-agenda-chip:focus-visible{outline:2px solid var(--da-accent);outline-offset:1px}
.dsh-agenda-def{
  font-size:9px;font-weight:600;line-height:1.6;letter-spacing:.02em;
  padding:0 4px;border-radius:4px;color:#fff;background:var(--da-amber);opacity:.9;
}
.dsh-agenda-other{display:flex;align-items:center;gap:6px;width:100%}
.dsh-agenda-input,.dsh-agenda-textarea{
  flex:1 1 auto;min-width:0;width:100%;padding:4px 8px;border:1px solid var(--da-line);border-radius:7px;
  background:transparent;color:var(--da-ink);font:inherit;font-size:12px;line-height:1.5;
}
.dsh-agenda-input::placeholder,.dsh-agenda-textarea::placeholder{color:var(--da-ink-3)}
.dsh-agenda-input:focus,.dsh-agenda-textarea:focus{outline:none;border-color:var(--da-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--da-accent) 16%,transparent)}
.dsh-agenda-textarea{resize:vertical;min-height:26px}
.dsh-agenda-foot{display:flex;align-items:center;gap:8px;padding-top:2px}
.dsh-agenda-submit{
  display:inline-flex;align-items:center;gap:5px;padding:4px 11px;border-radius:7px;cursor:pointer;
  border:1px solid color-mix(in srgb,var(--da-accent) 55%,transparent);background:transparent;color:var(--da-accent);font:inherit;font-size:12px;font-weight:600;
  transition:background-color .14s ease,opacity .14s ease,transform .14s ease;
}
.dsh-agenda-submit:hover{background:color-mix(in srgb,var(--da-accent) 10%,transparent)}
.dsh-agenda-submit:active{transform:translateY(1px)}
.dsh-agenda-submit:disabled{opacity:.55;cursor:default;transform:none}
.dsh-agenda-submit:focus-visible{outline:2px solid var(--da-accent);outline-offset:2px}
.dsh-agenda-error{color:var(--dsw-alias-state-error-primary,#b43c3c)}
.dsh-agenda-link{
  border:0;background:transparent;color:var(--da-ink-3);font:inherit;font-size:11px;cursor:pointer;
  padding:3px 4px;border-radius:5px;
}
.dsh-agenda-link:hover{color:var(--da-ink);background:var(--da-hover)}
.dsh-agenda-spin{width:10px;height:10px;border:1.5px solid color-mix(in srgb,currentColor 30%,transparent);border-top-color:currentColor;border-radius:50%;animation:dsh-agenda-spin .7s linear infinite}
@keyframes dsh-agenda-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){
  .dsh-agenda-band,.dsh-agenda-body,.dsh-agenda-chip,.dsh-agenda-submit,.dsh-agenda-chevron{transition:none;animation:none}
  .dsh-agenda-spin{animation:none}
}
`

    function injectStyles() {
      if (typeof document === 'undefined') return
      if (document.getElementById('dsh-agenda-css')) return
      const style = document.createElement('style')
      style.id = 'dsh-agenda-css'
      style.textContent = CSS
      document.head.appendChild(style)
    }

    function resolveSessionId(props) {
      const candidates = [
        props && props.sessionId,
        props && props.session && props.session.id,
        props && props.sessionStatus && props.sessionStatus.sessionId,
      ]
      for (const value of candidates) {
        if (typeof value === 'string' && value) return value
      }
      return ''
    }

    /**
     * 把待议条数广播给侧栏入口。无 window（假 DOM 测试）时安静跳过，
     * 但不吞掉 CustomEvent 构造失败之类的真实错误。
     */
    function publishCount(count) {
      if (typeof window === 'undefined') return
      if (typeof CustomEvent !== 'function') return
      window.__dshAgendaCount = count
      window.dispatchEvent(new CustomEvent('dsh-agenda:changed', { detail: { count } }))
    }

    function usePolyglot(ctx) {
      const [, bump] = useState(0)
      useEffect(() => {
        try {
          const off = ctx.locale && typeof ctx.locale.subscribe === 'function'
            ? ctx.locale.subscribe(() => bump((n) => n + 1))
            : undefined
          return () => {
            try { off && off() } catch {}
          }
        } catch {
          return undefined
        }
      }, [ctx])

      return useCallback((key) => {
        try {
          if (ctx.locale && typeof ctx.locale.bind === 'function') {
            const t = ctx.locale.bind(NS)
            const value = typeof t === 'function' ? t(key) : undefined
            if (typeof value === 'string' && value && value !== key) return value
          }
        } catch {}
        // LocaleSnapshot 的字段是 active（不是 tag）；取不到时按浏览器语言猜，最后才用英文兜底。
        let tag = 'en'
        try {
          if (ctx.locale && typeof ctx.locale.getSnapshot === 'function') {
            const snapshot = ctx.locale.getSnapshot()
            const active = snapshot && snapshot.active
            if (typeof active === 'string' && active) tag = active
          }
        } catch {}
        if (tag === 'en' && typeof navigator !== 'undefined' && /^zh/i.test(String(navigator.language || ''))) tag = 'zh'
        const base = String(tag).toLowerCase().split(/[-_]/)[0]
        const dict = FALLBACK[base] || FALLBACK.en
        return dict[key] || FALLBACK.zh[key] || key
      }, [ctx])
    }

    async function requestJson(url, init, timeoutMs = 6000) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
      const timer = setTimeout(() => {
        try { controller && controller.abort() } catch {}
      }, timeoutMs)
      try {
        const response = await fetch(url, { cache: 'no-store', ...init, signal: controller && controller.signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const payload = await response.json()
        if (!payload || payload.ok !== true) throw new Error((payload && payload.error) || 'request failed')
        return payload
      } finally {
        clearTimeout(timer)
      }
    }

    function sizeOf(items) {
      const decisions = items.filter((item) => item.kind === 'decision').length
      return { decisions, questions: items.length - decisions }
    }

    /** 形状极简的「收件托盘」图标。 */
    function TrayIcon() {
      return React.createElement(
        'svg',
        { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        React.createElement('path', {
          d: 'M1.75 9.25h3.1l.9 1.5h4.5l.9-1.5h3.1',
          stroke: 'currentColor',
          strokeWidth: 1.2,
          strokeLinejoin: 'round',
          strokeLinecap: 'round',
        }),
        React.createElement('path', {
          d: 'M3.1 3.25h9.8l1.35 6v2.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-2.5l1.35-6Z',
          stroke: 'currentColor',
          strokeWidth: 1.2,
          strokeLinejoin: 'round',
        }),
      )
    }

    function Chevron() {
      return React.createElement(
        'svg',
        { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        React.createElement('path', {
          d: 'M4 6.25 8 10l4-3.75',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function Check() {
      return React.createElement(
        'svg',
        { width: 11, height: 11, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        React.createElement('path', {
          d: 'M3.25 8.5 6.5 11.5 12.75 4.75',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function DecisionItem({ item, value, onPick, onToggleSkip, skipped, tr, disabled }) {
      const options = Array.isArray(item.options) && item.options.length >= 2 ? item.options : []
      const isOther = value !== undefined && !options.includes(value)
      const [otherOpen, setOtherOpen] = useState(isOther)
      const [otherText, setOtherText] = useState(isOther ? value : '')

      // 外部把 value 改回某个预设项时，本地草稿要跟着回到那条选项，否则输入框会留下
      // 上一次的残字（draft 与本地状态漂移）。
      useEffect(() => {
        if (isOther) {
          setOtherOpen(true)
          setOtherText(value)
          return
        }
        setOtherOpen(false)
        setOtherText('')
      }, [isOther, value])

      const commitOther = (text) => {
        setOtherText(text)
        // 清空也要同步回 draft：否则输入框看着空了、提交时却带着上一次的残字。
        // 空值在 submit 里等价于「这条没答」，条目会留在清单里等下一次。
        onPick(text)
      }

      const head = React.createElement(
        'div',
        { className: 'dsh-agenda-q' },
        React.createElement('span', { className: 'dsh-agenda-badge' }, tr('decisions')),
        React.createElement('span', { className: 'dsh-agenda-qtext' }, item.text),
      )

      const body = [
        item.rationale ? React.createElement('p', { key: 'why', className: 'dsh-agenda-why' }, item.rationale) : null,
        React.createElement(
          'div',
          { key: 'actions', className: 'dsh-agenda-actions', role: 'group', 'aria-label': item.text },
          options.map((option, index) =>
            React.createElement(
              'button',
              {
                key: `${item.id}-${index}`,
                type: 'button',
                className: 'dsh-agenda-chip',
                'data-on': !skipped && value === option ? 'true' : 'false',
                'aria-pressed': !skipped && value === option ? 'true' : 'false',
                title: index === 0 ? tr('defaultHint') : option,
                disabled: disabled || skipped,
                onClick: () => onPick(option),
              },
              index === 0
                ? React.createElement('span', { className: 'dsh-agenda-def', 'aria-hidden': 'true' }, tr('defaultTag'))
                : null,
              option,
            ),
          ),
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'dsh-agenda-chip',
              'data-on': !skipped && isOther ? 'true' : 'false',
              'aria-pressed': !skipped && isOther ? 'true' : 'false',
              'aria-expanded': otherOpen,
              disabled: disabled || skipped,
              onClick: () => setOtherOpen((open) => !open),
            },
            tr('other'),
          ),
        ),
        otherOpen && !skipped
          ? React.createElement(
              'div',
              { key: 'other', className: 'dsh-agenda-other' },
              React.createElement('input', {
                className: 'dsh-agenda-input',
                value: otherText,
                'aria-label': item.text,
                placeholder: tr('answerPlaceholder'),
                disabled: disabled || skipped,
                onChange: (event) => commitOther(event.target.value),
              }),
            )
          : null,
      ]

      return itemShell({ item, skipped, onToggleSkip, tr, disabled, head, body, kind: 'decision' })
    }

    function QuestionItem({ item, value, onChange, onToggleSkip, skipped, tr, disabled }) {
      const head = React.createElement(
        'div',
        { className: 'dsh-agenda-q' },
        React.createElement('span', { className: 'dsh-agenda-badge' }, tr('questions')),
        React.createElement('span', { className: 'dsh-agenda-qtext' }, item.text),
      )

      const body = [
        item.rationale ? React.createElement('p', { key: 'why', className: 'dsh-agenda-why' }, item.rationale) : null,
        skipped
          ? null
          : React.createElement('textarea', {
              key: 'answer',
              className: 'dsh-agenda-textarea',
              rows: 1,
              value: value || '',
              'aria-label': item.text,
              placeholder: tr('answerPlaceholder'),
              disabled,
              onChange: (event) => onChange(event.target.value),
            }),
      ]

      return itemShell({ item, skipped, onToggleSkip, tr, disabled, head, body, kind: 'question' })
    }

    /** 两种条目共用的外壳：卡片 + 标题行 + 「跳过这条」开关。 */
    function itemShell({ item, skipped, onToggleSkip, tr, disabled, head, body, kind }) {
      return React.createElement(
        'div',
        { className: 'dsh-agenda-item', 'data-kind': kind, 'data-skipped': skipped ? 'true' : 'false' },
        React.createElement(
          'div',
          { className: 'dsh-agenda-head' },
          head,
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'dsh-agenda-skipbtn',
              'data-on': skipped ? 'true' : 'false',
              'aria-pressed': skipped ? 'true' : 'false',
              title: skipped ? tr('undoSkip') : tr('skipItem'),
              disabled,
              onClick: () => onToggleSkip(item.id),
            },
            skipped ? tr('undoSkip') : tr('skip'),
          ),
        ),
        ...body,
      )
    }

    function makeAgendaDock(ctx) {
      return function AgendaDock(props) {
        const tr = usePolyglot(ctx)
        const sessionId = resolveSessionId(props)
        const [items, setItems] = useState([])
        const [open, setOpen] = useState(false)
        const [draft, setDraft] = useState({})
        const [skipped, setSkipped] = useState({})
        const [busy, setBusy] = useState(false)
        const [flash, setFlash] = useState('')
        const [skipConfirm, setSkipConfirm] = useState(false)
        const alive = useRef(true)
        const sessionRef = useRef(sessionId)
        const refreshSeq = useRef(0)
        // 用 ref 做提交闸门：setBusy 要等下一次渲染才生效，双击会在同一个 tick 里进两次 submit。
        const busyRef = useRef(false)

        injectStyles()

        useEffect(() => {
          alive.current = true
          return () => {
            alive.current = false
          }
        }, [])

        // 面板收起 / 换会话时把「确认全部跳过」的二次确认状态解除，避免一次误点残留到下一次。
        useEffect(() => {
          if (!skipConfirm) return undefined
          if (!open) {
            setSkipConfirm(false)
            return undefined
          }
          const timer = setTimeout(() => setSkipConfirm(false), SKIP_CONFIRM_MS)
          return () => clearTimeout(timer)
        }, [skipConfirm, open])

        useEffect(() => {
          if (sessionRef.current === sessionId) return
          sessionRef.current = sessionId
          setItems([])
          setDraft({})
          setSkipped({})
          setOpen(false)
          setFlash('')
          setSkipConfirm(false)
        }, [sessionId])

        const refresh = useCallback(async () => {
          if (!sessionId) return true
          if (typeof document !== 'undefined' && document.hidden) return true
          // 每次请求都带上是为哪个会话发的；响回来时再比一次，切换会话造成的迟到响应直接丢掉，
          // 否则 A 会话的清单会落到 B 会话的 dock 上。
          const forSession = sessionId
          const seq = refreshSeq.current + 1
          refreshSeq.current = seq
          try {
            const payload = await requestJson(`/dsh-agenda/v3/list?sessionId=${encodeURIComponent(forSession)}`)
            if (!alive.current) return true
            if (seq !== refreshSeq.current || sessionRef.current !== forSession) return true
            const next = Array.isArray(payload.items) ? payload.items : []
            setItems(next)
            publishCount(next.length)
            setDraft((current) => {
              const keep = {}
              for (const item of next) {
                const picked = current[item.id]
                if (picked !== undefined && picked !== '') keep[item.id] = picked
                else if (item.kind === 'decision' && Array.isArray(item.options) && item.options.length > 0) keep[item.id] = item.options[0]
              }
              return keep
            })
            return true
          } catch {
            return false
          }
        }, [sessionId])

        // 侧栏入口（以及任何外部调用）通过事件把面板展开并刷新一次。
        useEffect(() => {
          if (typeof window === 'undefined') return undefined
          const onOpen = () => {
            setOpen(true)
            refresh()
          }
          window.addEventListener('dsh-agenda:open', onOpen)
          return () => window.removeEventListener('dsh-agenda:open', onOpen)
        }, [refresh])

        useEffect(() => {
          if (!sessionId) return undefined
          let stopped = false
          let timer
          let fails = 0
          const tick = async () => {
            if (stopped) return
            const visible = !(typeof document !== 'undefined' && document.hidden)
            if (visible) {
              const ok = await refresh()
              if (stopped) return
              fails = ok ? 0 : Math.min(fails + 1, 4)
            }
            timer = setTimeout(tick, fails === 0 ? POLL_MS : Math.min(30000, POLL_MS * 2 ** fails))
          }
          tick()
          const onVisible = () => {
            if (typeof document !== 'undefined' && !document.hidden) {
              fails = 0
              refresh()
            }
          }
          try {
            document.addEventListener('visibilitychange', onVisible)
          } catch {}
          return () => {
            stopped = true
            clearTimeout(timer)
            try {
              document.removeEventListener('visibilitychange', onVisible)
            } catch {}
          }
        }, [sessionId, refresh])

        useEffect(() => {
          if (!flash) return undefined
          const timer = setTimeout(() => setFlash(''), 2800)
          return () => clearTimeout(timer)
        }, [flash])

        const counts = useMemo(() => sizeOf(items), [items])

        const submit = useCallback(async (skipAllIds) => {
          // onClick={submit} 会把点击事件当第一个参数传进来；只认数组，别把事件当成 id 列表。
          if (busyRef.current || items.length === 0) return
          const ids = Array.isArray(skipAllIds) ? skipAllIds.filter((id) => typeof id === 'string') : []
          const skipAll = ids.length > 0
          const answers = []
          const skip = []
          for (const item of items) {
            if (skipAll || skipped[item.id]) {
              skip.push(item.id)
              continue
            }
            const value = (draft[item.id] || '').trim()
            if (item.kind === 'question') {
              if (!value) {
                setOpen(true)
                setFlash(`! ${tr('unanswered')}`)
                return
              }
              answers.push({ id: item.id, value })
            } else if (value) {
              answers.push({ id: item.id, value })
            }
          }
          if (answers.length === 0 && skip.length === 0) {
            setFlash(`! ${tr('noop')}`)
            return
          }

          busyRef.current = true
          setBusy(true)
          try {
            const payload = await requestJson('/dsh-agenda/v3/answer', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-dsh-agenda': '1' },
              body: JSON.stringify({ sessionId, answers, skipped: skip }),
            })
            if (!alive.current) return
            // handled 是数字（answered + dismissed），不是布尔：全部跳过时它大于 0 但没有消息投递。
            if (!payload.handled || payload.handled <= 0) {
              // 服务端说一条都没处理到：多半是另一个窗口已经清过这份清单，拉一次让本地对齐，
              // 否则这些已经失效的条目会一直留在面板里点不动。
              setFlash(`! ${tr('noop')}`)
              refresh()
              return
            }
            const done = new Set([...answers.map((item) => item.id), ...skip])
            setItems((current) => current.filter((item) => !done.has(item.id)))
            setDraft({})
            setSkipped({})
            setSkipConfirm(false)
            setOpen(false)
            setFlash(
              payload.delivered
                ? `✓ ${tr('delivered')}`
                : answers.length === 0
                  ? `✓ ${tr('skipped')}`
                  : `✓ ${tr('stored')}`,
            )
            // 侧栏徽章是全局的，提交成功后立刻按新数量同步一次，别等下一次轮询。
            publishCount(Math.max(0, items.length - done.size))
          } catch (error) {
            // 403 / 500 / 超时都压成一个 '!' 是没法排查的，把真实原因带到界面上。
            const detail = String((error && error.message) || error || '')
            const reason = /abort/i.test(detail) ? tr('timedOut') : detail || tr('failed')
            if (alive.current) setOpen(true)
            setFlash(`! ${tr('failed')}: ${reason}`)
          } finally {
            busyRef.current = false
            if (alive.current) setBusy(false)
          }
        }, [items, draft, skipped, sessionId, tr, refresh])

        const pick = useCallback((id, value) => {
          setDraft((current) => ({ ...current, [id]: value }))
        }, [])

        const toggleSkip = useCallback((id) => {
          setSkipped((current) => {
            const next = { ...current }
            if (next[id]) delete next[id]
            else next[id] = true
            return next
          })
        }, [])

        if (!sessionId) return null
        if (items.length === 0 && !flash) return null

        const toggle = () => {
          if (items.length === 0) return
          setOpen((value) => !value)
        }

        const empty = items.length === 0

        return React.createElement(
          'div',
          { className: 'dsh-agenda-dock', 'data-dsh-agenda': '' },
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'dsh-agenda-band',
              'data-empty': empty ? 'true' : 'false',
              'aria-expanded': empty ? undefined : open,
              'aria-label': empty ? tr('empty') : `${tr('label')}: ${items.length}`,
              onClick: toggle,
            },
            React.createElement('span', { className: 'dsh-agenda-icon' }, React.createElement(TrayIcon)),
            empty
              ? React.createElement('span', { className: 'dsh-agenda-split' }, tr('empty'))
              : React.createElement(
                  React.Fragment,
                  null,
                  React.createElement(
                    'span',
                    { className: 'dsh-agenda-count' },
                    tr('label'),
                    ' ',
                    React.createElement('b', null, items.length),
                  ),
                  React.createElement(
                    'span',
                    { className: 'dsh-agenda-split' },
                    counts.decisions > 0
                      ? React.createElement('span', null, `${tr('decisions')} ${counts.decisions}`)
                      : null,
                    counts.decisions > 0 && counts.questions > 0 ? React.createElement('i', null, '·') : null,
                    counts.questions > 0
                      ? React.createElement('span', null, `${tr('questions')} ${counts.questions}`)
                      : null,
                  ),
                ),
            React.createElement('span', { className: 'dsh-agenda-spacer' }),
            flash
              ? React.createElement(
                  'span',
                  { className: 'dsh-agenda-flash' },
                  flash.startsWith('✓') ? React.createElement(Check) : null,
                  flash.replace(/^[✓!]\s*/, ''),
                )
              : null,
            empty ? null : React.createElement('span', { className: 'dsh-agenda-chevron' }, React.createElement(Chevron)),
          ),
          React.createElement(
            'div',
            { className: 'dsh-agenda-body', 'data-open': open ? 'true' : 'false' },
            React.createElement(
              'div',
              null,
              React.createElement(
                'div',
                { className: 'dsh-agenda-panel' },
                items.map((item) =>
                  item.kind === 'decision'
                    ? React.createElement(DecisionItem, {
                        key: item.id,
                        item,
                        value: draft[item.id],
                        skipped: skipped[item.id] === true,
                        onPick: (value) => pick(item.id, value),
                        onToggleSkip: toggleSkip,
                        tr,
                        disabled: busy,
                      })
                    : React.createElement(QuestionItem, {
                        key: item.id,
                        item,
                        value: draft[item.id],
                        skipped: skipped[item.id] === true,
                        onChange: (value) => pick(item.id, value),
                        onToggleSkip: toggleSkip,
                        tr,
                        disabled: busy,
                      }),
                ),
                React.createElement(
                  'div',
                  { className: 'dsh-agenda-foot' },
                  React.createElement(
                    'button',
                    { type: 'button', className: 'dsh-agenda-submit', disabled: busy, onClick: submit },
                    busy ? React.createElement('span', { className: 'dsh-agenda-spin' }) : null,
                    busy ? tr('submitting') : tr('submit'),
                  ),
                  React.createElement(
                    'button',
                    {
                      type: 'button',
                      className: skipConfirm ? 'dsh-agenda-link dsh-agenda-error' : 'dsh-agenda-link',
                      disabled: busy,
                      onClick: () => {
                        if (!skipConfirm) {
                          setSkipConfirm(true)
                          return
                        }
                        setSkipConfirm(false)
                        submit(items.map((item) => item.id))
                      },
                    },
                    skipConfirm ? tr('confirmSkip') : tr('skipAll'),
                  ),
                ),
              ),
            ),
          ),
        )
      }
    }

    /** 侧栏页脚的入口：和输入框下方那条待议条共用同一份清单。 */
    function makeSidebarAction(ctx) {
      return function SidebarAction(props) {
        injectStyles()
        const tr = usePolyglot(ctx)
        const [count, setCount] = useState(0)
        // 侧栏折叠成 56px 轨道时宿主传 wide:false（SidebarFooterActionOwnerProps），
        // 此时只留图标和计数——文字塞进轨道会换行或被裁掉。缺省按宽栏处理。
        const wide = !props || props.wide !== false

        useEffect(() => {
          if (typeof window === 'undefined') return undefined
          const sync = (event) => {
            const value = event && event.detail && typeof event.detail.count === 'number' ? event.detail.count : 0
            setCount(value)
          }
          try {
            setCount(typeof window.__dshAgendaCount === 'number' ? window.__dshAgendaCount : 0)
          } catch {}
          window.addEventListener('dsh-agenda:changed', sync)
          return () => window.removeEventListener('dsh-agenda:changed', sync)
        }, [])

        const open = () => {
          try {
            window.dispatchEvent(new CustomEvent('dsh-agenda:open'))
          } catch {}
        }

        return React.createElement(
          'button',
          {
            type: 'button',
            className: 'dsh-agenda-side',
            'data-has': count > 0 ? 'true' : 'false',
            'data-wide': wide ? 'true' : 'false',
            title: tr('label'),
            'aria-label': `${tr('label')}${count > 0 ? `: ${count}` : ''}`,
            onClick: open,
          },
          React.createElement(TrayIcon),
          wide ? React.createElement('span', null, tr('label')) : null,
          count > 0 ? React.createElement('span', { className: 'dsh-agenda-side-count' }, count) : null,
        )
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        for (const tag of Object.keys(FALLBACK)) {
          try {
            ctx.locale.register(NS, tag, FALLBACK[tag])
          } catch {}
        }
        const AgendaDock = makeAgendaDock(ctx)
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            { name: 'conversation.composer.dock', id: 'dsh-agenda', order: 6 },
            AgendaDock,
          ),
        )
        const SidebarAction = makeSidebarAction(ctx)
        ctx.slots.inject('sidebar.footer.action', () =>
          ctx.slots.register(
            { name: 'sidebar.footer.action', id: 'dsh-agenda', order: 12 },
            SidebarAction,
          ),
        )
      },
    }
  },
})
