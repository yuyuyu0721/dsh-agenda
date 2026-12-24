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

    const FALLBACK = {
      'zh': {
        label: '待议',
        decisions: '决定',
        questions: '问题',
        expand: '展开',
        collapse: '收起',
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
      },
      'en': {
        label: 'Agenda',
        decisions: 'decisions',
        questions: 'questions',
        expand: 'Expand',
        collapse: 'Collapse',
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
  --da-amber: var(--dsw-alias-state-warning-primary,#b45309);
  box-sizing:border-box;width:100%;min-width:0;margin-top:4px;
  position:relative;z-index:2;
  background:var(--dsw-alias-bg-layer-1,#fff);
  border:1px solid var(--da-line-soft);border-radius:12px;
  padding:3px 6px;
  font:12px/1.55 var(--dsh-font-family-content,system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif);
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
  font:12px/1 var(--dsh-font-family-content,system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif);
  cursor:pointer;transition:background-color .16s ease,color .16s ease;
}
.dsh-agenda-side:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));color:var(--dsw-alias-label-primary,#1f2328)}
.dsh-agenda-side[data-has="true"]{color:var(--dsw-alias-state-warning-primary,#b45309)}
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
.dsh-agenda-body{display:grid;grid-template-rows:0fr;transition:grid-template-rows .2s ease}
.dsh-agenda-body[data-open="true"]{grid-template-rows:1fr}
.dsh-agenda-body>div{overflow:hidden;min-height:0}
.dsh-agenda-panel{
  margin:2px 0 4px;padding:8px 2px 2px;border-top:1px dashed var(--da-line-soft);
  display:flex;flex-direction:column;gap:8px;
  max-height:40vh;overflow:auto;overscroll-behavior:contain;
}
.dsh-agenda-item{display:flex;flex-direction:column;gap:6px;padding:7px 9px;border:1px solid var(--da-line-soft);border-radius:9px;background:color-mix(in srgb,var(--da-ink) 2.4%,transparent)}
.dsh-agenda-item[data-kind="decision"]{border-inline-start:2px solid var(--da-amber)}
.dsh-agenda-item[data-kind="question"]{border-inline-start:2px solid var(--da-accent)}
.dsh-agenda-q{display:flex;align-items:flex-start;gap:6px;color:var(--da-ink);font-weight:500;line-height:1.5;word-break:break-word}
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
.dsh-agenda-skip{
  flex:0 0 auto;border:0;background:transparent;color:var(--da-ink-3);font:inherit;font-size:11px;cursor:pointer;
  padding:2px 4px;border-radius:5px;
}
.dsh-agenda-skip:hover{color:var(--dsw-alias-state-error-primary,#b43c3c);background:var(--da-hover)}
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
        let tag = 'en'
        try {
          if (ctx.locale && typeof ctx.locale.getSnapshot === 'function') tag = ctx.locale.getSnapshot().tag
        } catch {}
        const dict = FALLBACK[tag] || FALLBACK.zh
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

    function DecisionItem({ item, value, onPick, tr, disabled }) {
      const options = Array.isArray(item.options) && item.options.length >= 2 ? item.options : []
      const isOther = value !== undefined && !options.includes(value)
      const [otherOpen, setOtherOpen] = useState(isOther)
      const [otherText, setOtherText] = useState(isOther ? value : '')

      const commitOther = (text) => {
        setOtherText(text)
        if (text.trim()) onPick(text)
      }

      useEffect(() => {
        if (isOther) setOtherOpen(true)
      }, [isOther])

      return React.createElement(
        'div',
        { className: 'dsh-agenda-item', 'data-kind': 'decision' },
        React.createElement(
          'div',
          { className: 'dsh-agenda-q' },
          React.createElement('span', { className: 'dsh-agenda-badge' }, tr('decisions')),
          React.createElement('span', null, item.text),
        ),
        item.rationale ? React.createElement('p', { className: 'dsh-agenda-why' }, item.rationale) : null,
        React.createElement(
          'div',
          { className: 'dsh-agenda-actions', role: 'group' },
          options.map((option, index) =>
            React.createElement(
              'button',
              {
                key: `${item.id}-${index}`,
                type: 'button',
                className: 'dsh-agenda-chip',
                'data-on': value === option ? 'true' : 'false',
                'aria-pressed': value === option ? 'true' : 'false',
                title: index === 0 ? tr('defaultHint') : option,
                disabled,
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
              'data-on': isOther ? 'true' : 'false',
              disabled,
              onClick: () => setOtherOpen((open) => !open),
            },
            tr('other'),
          ),
        ),
        otherOpen
          ? React.createElement(
              'div',
              { className: 'dsh-agenda-other' },
              React.createElement('input', {
                className: 'dsh-agenda-input',
                value: otherText,
                placeholder: tr('answerPlaceholder'),
                disabled,
                onChange: (event) => commitOther(event.target.value),
              }),
            )
          : null,
      )
    }

    function QuestionItem({ item, value, onChange, tr, disabled }) {
      return React.createElement(
        'div',
        { className: 'dsh-agenda-item', 'data-kind': 'question' },
        React.createElement(
          'div',
          { className: 'dsh-agenda-q' },
          React.createElement('span', { className: 'dsh-agenda-badge' }, tr('questions')),
          React.createElement('span', null, item.text),
        ),
        item.rationale ? React.createElement('p', { className: 'dsh-agenda-why' }, item.rationale) : null,
        React.createElement('textarea', {
          className: 'dsh-agenda-textarea',
          rows: 1,
          value: value || '',
          placeholder: tr('answerPlaceholder'),
          disabled,
          onChange: (event) => onChange(event.target.value),
        }),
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

        injectStyles()

        useEffect(() => {
          alive.current = true
          return () => {
            alive.current = false
          }
        }, [])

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
          try {
            const payload = await requestJson(`/dsh-agenda/v3/list?sessionId=${encodeURIComponent(sessionId)}`)
            if (!alive.current) return true
            const next = Array.isArray(payload.items) ? payload.items : []
            setItems(next)
            try {
              window.__dshAgendaCount = next.length
              window.dispatchEvent(new CustomEvent('dsh-agenda:changed', { detail: { count: next.length } }))
            } catch {}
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
          if (busy || items.length === 0) return
          const skipAll = Array.isArray(skipAllIds) && skipAllIds.length > 0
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

          setBusy(true)
          try {
            const payload = await requestJson('/dsh-agenda/v3/answer', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-dsh-agenda': '1' },
              body: JSON.stringify({ sessionId, answers, skipped: skip }),
            })
            if (!alive.current) return
            if (!payload.handled) {
              setFlash(`! ${tr('noop')}`)
              return
            }
            const handled = new Set([...answers.map((item) => item.id), ...skip])
            setItems((current) => current.filter((item) => !handled.has(item.id)))
            setDraft({})
            setSkipped({})
            setSkipConfirm(false)
            setOpen(false)
            setFlash(payload.delivered ? `✓ ${tr('delivered')}` : `✓ ${tr('stored')}`)
          } catch {
            setFlash('!')
          } finally {
            if (alive.current) setBusy(false)
          }
        }, [busy, items, draft, skipped, sessionId, tr])

        const pick = useCallback((id, value) => {
          setDraft((current) => ({ ...current, [id]: value }))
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
                        onPick: (value) => pick(item.id, value),
                        tr,
                        disabled: busy,
                      })
                    : React.createElement(QuestionItem, {
                        key: item.id,
                        item,
                        value: draft[item.id],
                        onChange: (value) => pick(item.id, value),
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
      return function SidebarAction() {
        injectStyles()
        const tr = usePolyglot(ctx)
        const [count, setCount] = useState(0)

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
            title: tr('label'),
            'aria-label': `${tr('label')}${count > 0 ? `: ${count}` : ''}`,
            onClick: open,
          },
          React.createElement(TrayIcon),
          React.createElement('span', null, tr('label')),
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
