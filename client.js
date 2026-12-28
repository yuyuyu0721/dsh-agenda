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
    // 标签页在后台时的低频探活间隔：只在「切回来」这条路上才需要立刻拉全速。
    const HIDDEN_POLL_MS = 60000
    // 与 index.js 的 trim(answer.value, 2000) 同值：超出部分服务端会静默截掉。
    const MAX_ANSWER = 2000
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
        offline: '清单读取失败，正在重试',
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
        offline: 'Could not load the agenda — retrying',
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
/* 状态文字（已送达 / 提交失败 / 读取失败）放在待议条按钮外面：
   按钮里的文本会被 aria-label 覆盖，读屏用户听不到任何反馈。 */
.dsh-agenda-row{display:flex;align-items:center;gap:6px;min-width:0}
.dsh-agenda-row>.dsh-agenda-band{flex:1 1 auto;min-width:0}
.dsh-agenda-row>.dsh-agenda-flash{flex:0 1 auto;min-width:0;justify-content:flex-end}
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
.dsh-agenda-flash{display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-state-success-primary,#24794a);white-space:nowrap;font-size:11px;overflow:hidden;text-overflow:ellipsis}
.dsh-agenda-flash[data-tone="error"]{color:var(--dsw-alias-state-error-primary,#b43c3c)}
.dsh-agenda-flash[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary,#b45309)}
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

    /**
     * 插样式必须在 effect 里做，不能在渲染函数体里做：
     * 渲染期有副作用时，React 丢弃一次渲染（并发渲染、StrictMode 双调用）就会往 head 里多塞一份，
     * 而渲染阶段写 DOM 本身也是 React 明令禁止的。
     */
    function useInjectedStyles() {
      useEffect(() => {
        injectStyles()
      }, [])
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
        // 非 2xx 也要先把 body 读出来：服务端那句 {ok:false,error} 才是能说清原因的话，
        // 只抛 "HTTP 403" 会把「为什么被拒」这条唯一线索丢掉。
        let payload = null
        try {
          payload = await response.json()
        } catch {}
        if (!response.ok || payload === null) {
          const reason = payload && typeof payload.error === 'string' ? payload.error : ''
          throw new Error(reason ? `HTTP ${response.status}: ${reason}` : `HTTP ${response.status}`)
        }
        if (payload.ok !== true) throw new Error((payload && payload.error) || 'request failed')
        return payload
      } finally {
        clearTimeout(timer)
      }
    }

    /** 把异常整理成一句能直接显示的话：超时、HTTP 状态、服务端原文，其余归到通用失败。 */
    function describeError(error, tr) {
      const raw = String((error && error.message) || error || '').trim()
      if (!raw) return tr('failed')
      if (/abort/i.test(raw)) return tr('timedOut')
      if (/^HTTP \d{3}/.test(raw)) return raw
      // JSON 解析失败、网络层 TypeError 这类英文内部信息对用户没有价值，换成人话。
      if (/unexpected token|json|failed to fetch|network|load failed/i.test(raw)) return tr('failed')
      return raw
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
                // 服务端用 trim(value, 2000) 截断；这里先卡住，别让用户敲进去的字被静默截掉。
                maxLength: MAX_ANSWER,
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
              // 与 index.js 的 trim(answer.value, 2000) 对齐：超出的部分服务端会丢，界面得先说清楚。
              maxLength: MAX_ANSWER,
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
        // 提交序号：提交成功后把在途的 list 请求作废，否则 POST 之前发出的 GET 会带着旧清单回来把它覆盖掉。
        const submitEpoch = useRef(0)
        // 轮询连续失败时只提示一次，恢复后清零。
        const offlineRef = useRef(false)
        // 收起面板前把焦点还给待议条，别让键盘用户的焦点掉进 visibility:hidden 的子树里。
        const bandRef = useRef(null)
        // 用 ref 做提交闸门：setBusy 要等下一次渲染才生效，双击会在同一个 tick 里进两次 submit。
        const busyRef = useRef(false)

        useInjectedStyles()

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
          offlineRef.current = false
          // 上一会话在途的提交不会再有意义（finally 里 stillHere() 为假，不会自己清 busy），
          // 不在这里复位的话，新会话的提交按钮会一直卡在「提交中…」。
          busyRef.current = false
          setBusy(false)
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
          const epoch = submitEpoch.current
          refreshSeq.current = seq
          try {
            const payload = await requestJson(`/dsh-agenda/v3/list?sessionId=${encodeURIComponent(forSession)}`)
            if (!alive.current) return true
            if (seq !== refreshSeq.current || sessionRef.current !== forSession) return true
            // 提交成功过的响应一律作废：它的清单是 POST 之前读的，回填会让刚提交的条目复活。
            if (epoch !== submitEpoch.current) return true
            offlineRef.current = false
            const next = Array.isArray(payload.items) ? payload.items : []
            setItems(next)
            publishCount(next.length)
            setDraft((current) => {
              // 轮询每 4s 一次，内容没变就别换对象：每次返回新对象都会让整棵树重渲染一遍。
              const keep = {}
              let changed = false
              for (const item of next) {
                const picked = current[item.id]
                if (picked !== undefined && picked !== '') {
                  keep[item.id] = picked
                  continue
                }
                // 只有用户从没碰过这条（也没有残留的空串）才预填默认项，
                // 否则「其他」里被清空的输入框会在下一次轮询里被自动关掉。
                if (item.kind === 'decision' && Array.isArray(item.options) && item.options.length > 0) {
                  if (current[item.id] === undefined) {
                    keep[item.id] = item.options[0]
                    changed = true
                  } else {
                    keep[item.id] = current[item.id]
                  }
                  continue
                }
                if (current[item.id] !== undefined) keep[item.id] = current[item.id]
                else changed = true
              }
              for (const id of Object.keys(current)) {
                if (!(id in keep)) changed = true
              }
              return changed ? keep : current
            })
            return true
          } catch (error) {
            // 读清单失败不能静默：否则 403/500 时界面永远是「暂无待议」，用户毫无线索。
            // 但轮询每 8~30s 一次，只在「刚开始失败」那一刻提示一次，别把界面刷成霓虹灯。
            if (!alive.current || sessionRef.current !== forSession) return false
            if (!offlineRef.current) {
              offlineRef.current = true
              setFlash(`! ${tr('offline')}`)
            }
            return false
          }
        }, [sessionId, tr])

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
              timer = setTimeout(tick, fails === 0 ? POLL_MS : Math.min(30000, POLL_MS * 2 ** fails))
              return
            }
            // 窗口在后面时没必要继续每 4s 打一次接口：降成 60s 一次的低频探活，
            // 切回来的那一瞬间由 visibilitychange 立刻补一次全速刷新。
            timer = setTimeout(tick, HIDDEN_POLL_MS)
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
          // 记下这次提交是为哪个会话发的：等响应回来时用户可能已经切走了，
          // 那种情况下成功分支的 setDraft({})/setOpen(false) 会把新会话的草稿整片清掉。
          const forSession = sessionId
          const stillHere = () => alive.current && sessionRef.current === forSession
          try {
            const payload = await requestJson('/dsh-agenda/v3/answer', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-dsh-agenda': '1' },
              body: JSON.stringify({ sessionId: forSession, answers, skipped: skip }),
            })
            if (!stillHere()) return
            // handled 是数字（answered + dismissed），不是布尔：全部跳过时它大于 0 但没有消息投递。
            if (!payload.handled || payload.handled <= 0) {
              // 服务端说一条都没处理到：多半是另一个窗口已经清过这份清单，拉一次让本地对齐，
              // 否则这些已经失效的条目会一直留在面板里点不动。
              setFlash(`! ${tr('noop')}`)
              refresh()
              return
            }
            const done = new Set([...answers.map((item) => item.id), ...skip])
            // 服务端才是权威：本地按 id 删完后立刻以服务端清单为准再对一次账。
            // 只信本地 done 集合的话，另一窗口已经答掉的条目会先消失、下一轮轮询又复活。
            submitEpoch.current += 1
            refresh()
            setItems((current) => current.filter((item) => !done.has(item.id)))
            setDraft({})
            setSkipped({})
            setSkipConfirm(false)
            setOpen(false)
            // 收起面板会把提交按钮藏进 visibility:hidden，焦点会掉回 body；先把它还给待议条。
            if (bandRef.current && typeof bandRef.current.focus === 'function') {
              try {
                bandRef.current.focus()
              } catch {}
            }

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
            const reason = describeError(error, tr)
            if (!stillHere()) return
            // 失败时把面板撑开，用户能直接看见哪几条没提交成功；收起状态下只闪一行字太容易被忽略。
            setOpen(true)
            setFlash(`! ${reason}`)
          } finally {
            busyRef.current = false
            // busy 挂在不渲染时也一样要清：切回会话后按钮必须是可点的。
            if (stillHere()) setBusy(false)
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

        const flashTone = flash.startsWith('!') ? 'error' : 'ok'

        return React.createElement(
          'div',
          { className: 'dsh-agenda-dock', 'data-dsh-agenda': '' },
          React.createElement(
            'div',
            { className: 'dsh-agenda-row' },
            React.createElement(
              'button',
              {
                type: 'button',
                className: 'dsh-agenda-band',
                ref: bandRef,
                'data-empty': empty ? 'true' : 'false',
                // 空态下没有任何可展开的内容，做成按钮只会让 Tab 停在一个按了没反应的东西上。
                tabIndex: empty ? -1 : 0,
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
              empty ? null : React.createElement('span', { className: 'dsh-agenda-chevron' }, React.createElement(Chevron)),
            ),
            // 状态文字必须在按钮外面：塞进按钮里会被 aria-label 盖掉，读屏用户根本听不到
            // 「已提交 / 读取失败」这类反馈，而这恰恰是唯一的反馈通道。
            React.createElement(
              'span',
              { className: 'dsh-agenda-flash', 'data-tone': flashTone, role: 'status', 'aria-live': 'polite' },
              flash
                ? React.createElement(
                    React.Fragment,
                    null,
                    flash.startsWith('✓') ? React.createElement(Check) : null,
                    flash.replace(/^[✓!]\s*/, ''),
                  )
                : null,
            ),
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
        useInjectedStyles()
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
        // register() 会返回 disposer；丢掉它，热重载时宿主就会抛
        // `locale namespace "dsh-agenda" already has locale "zh"`。
        // 官方插件统一写成 ctx.effect(() => ctx.locale.register(...), 'label')，这里照做。
        ctx.effect(() => {
          const disposers = []
          for (const tag of Object.keys(FALLBACK)) {
            try {
              const off = ctx.locale.register(NS, tag, FALLBACK[tag])
              if (typeof off === 'function') disposers.push(off)
            } catch {}
          }
          return () => {
            for (const off of disposers.splice(0)) {
              try {
                off()
              } catch {}
            }
          }
        }, 'dsh-agenda: locales')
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
