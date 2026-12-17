import {
  button,
  icon,
  type Widget,
  type ElementFactory,
  type FieldEvent,
  type Redraw,
} from '../shared/widget.js'
import { activeDraft, selectChat, windowPosition, type AgentProps } from './ui.js'

function init() {
  return {
    page: 'messages',
    memoryText: '',
    drafts: new Map<string, { text: string; file?: File }>(),
    error: '',
    sending: false,
    expanded: false,
    position: undefined as { left: number; top: number } | undefined,
    following: true,
  }
}
type State = ReturnType<typeof init>
type Part = 'AgentWindow' | 'SessionSidebar' | 'MessageList' | 'Composer' | 'MemoryPanel'
const labels = {
  executing: '执行中…',
  executed: '已执行',
  cancelled: '已取消',
  failed: '执行失败',
  draft: '',
}
function render(part: Part, h: ElementFactory, p: AgentProps, s: State, refresh: Redraw) {
  const { agent } = p
  const { activeSession, sessions, messages, running, drafts, memories } = selectChat(
    agent.getSnapshot(),
  )
  const id = activeSession?.id ?? ''
  const draft = s.drafts.get(id) ?? { text: '' }
  const mode = s.expanded ? 'fullscreen' : (p.mode ?? 'embedded')
  function edit(text: string, file?: File) {
    s.drafts.set(id, { text, file })
    refresh()
  }
  async function perform(fn: () => Promise<unknown>) {
    s.error = ''
    try {
      await fn()
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError'))
        s.error = e instanceof Error ? e.message : '操作未完成'
    } finally {
      refresh()
    }
  }
  function submit(prompt?: string) {
    const text = prompt ?? draft.text.trim()
    const file = prompt ? undefined : draft.file
    if (running || s.sending || (!text && !file)) return
    s.sending = true
    s.following = true
    if (!prompt) edit('')
    void perform(async () => {
      try {
        await agent.send({ text, files: file ? [file] : [], sessionId: id || undefined })
      } catch (e) {
        if (!prompt && !s.drafts.get(id)?.text && !(e instanceof Error && e.name === 'AbortError'))
          edit(text, file)
        throw e
      } finally {
        s.sending = false
      }
    })
  }
  function page(name: string) {
    s.page = s.page === name ? 'messages' : name
    s.following = true
    refresh()
  }
  function changeSession(fn: () => Promise<unknown>) {
    void perform(async () => {
      await fn()
      s.page = 'messages'
      s.following = true
    })
  }
  function history() {
    return h(
      'section',
      { 'data-part': 'sessions' },
      h(
        'button',
        { type: 'button', onClick: () => changeSession(() => agent.sessions.create()) },
        icon(h, 'plus'),
        '新建会话',
      ),
      sessions
        .filter((t) => !t.archived)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((t) =>
          h(
            'div',
            { key: t.id, 'data-active': id === t.id },
            h(
              'button',
              { type: 'button', onClick: () => changeSession(() => agent.sessions.select(t.id)) },
              t.title || '新会话',
            ),
            button(h, '删除会话 ' + t.title, 'trash', () => {
              if (confirm('删除此会话及其消息？'))
                void perform(async () => {
                  await agent.sessions.remove(t.id)
                  s.drafts.delete(t.id)
                })
            }),
          ),
        ),
    )
  }
  function memory() {
    return h(
      'section',
      { 'data-part': 'memory' },
      h('strong', null, '长期记忆'),
      h(
        'form',
        {
          onSubmit: (e: Event) => {
            e.preventDefault()
            const text = s.memoryText.trim()
            if (!text) return
            void perform(async () => {
              if ('list' in agent.memory) await agent.memory.remember({ content: text })
              else await agent.memory.remember(text)
              s.memoryText = ''
            })
          },
        },
        h('input', {
          'aria-label': '记忆内容',
          placeholder: '添加一条长期记忆',
          value: s.memoryText,
          onInput: (e: FieldEvent) => {
            s.memoryText = e.currentTarget.value
            refresh()
          },
        }),
        h('button', { type: 'submit', disabled: !s.memoryText.trim() }, '保存记忆'),
      ),
      !memories.length && h('p', null, '暂无已保存的记忆'),
      memories.map((m) =>
        h(
          'div',
          { key: m.id },
          h('span', null, m.content),
          button(h, '忘记这条记忆', 'trash', () => {
            if (confirm('忘记这条记忆？')) void perform(() => agent.memory.forget(m.id))
          }),
        ),
      ),
    )
  }
  function thread() {
    return h(
      'div',
      {
        className: 'hk-thread',
        role: 'log',
        'data-part': 'thread',
        ref: (el: HTMLElement | null) => {
          if (el && messages.length && s.following)
            queueMicrotask(() => {
              el.scrollTop = el.scrollHeight
            })
        },
        onScroll: (e: Event) => {
          const el = e.currentTarget as HTMLElement
          s.following = el.scrollHeight - el.clientHeight - el.scrollTop < 40
        },
      },
      !messages.length &&
        (p.welcome
          ? p.welcome({ submit, running })
          : h(
              'div',
              { 'data-part': 'welcome' },
              icon(h, 'spark'),
              h('strong', null, '有什么可以帮你？'),
            )),
      messages.map((message) =>
        h(
          'div',
          {
            key: message.id,
            className: 'hk-message',
            'data-role': message.role,
            'data-part': 'message',
          },
          p.message
            ? p.message({ message })
            : message.parts.map((item, index) => {
                if (item.type === 'text' || item.type === 'progress')
                  return h('span', { key: index, 'data-part': item.type }, item.text)
                if (item.type === 'attachment')
                  return h(
                    'div',
                    { key: index, 'data-part': 'attachment' },
                    icon(h, 'attach'),
                    item.file.name,
                  )
                if (item.type !== 'action-preview') return null
                const current = activeDraft(drafts, item.actionId, item.version)
                const status = current?.status
                return h(
                  'section',
                  { key: index, className: 'proposal', 'data-part': 'action-preview' },
                  current && p.preview
                    ? p.preview({ draft: current })
                    : h(
                        'strong',
                        null,
                        typeof item.data === 'string'
                          ? item.data
                          : JSON.stringify(item.data ?? current?.params ?? item.action, null, 2),
                      ),
                  status === 'draft'
                    ? [
                        h(
                          'button',
                          {
                            type: 'button',
                            disabled: running,
                            'data-part': 'confirm',
                            onClick: () =>
                              perform(() => agent.actions.confirm(item.actionId, item.version)),
                          },
                          p.confirmLabel ?? '确认执行',
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            disabled: running,
                            onClick: () =>
                              perform(() => agent.actions.cancel(item.actionId, item.version)),
                          },
                          '取消',
                        ),
                      ]
                    : h(
                        'span',
                        null,
                        status === 'executed'
                          ? (p.successLabel ?? labels.executed)
                          : status
                            ? labels[status]
                            : '已被新提案替换',
                      ),
                )
              }),
          message.status === 'stopped' && h('small', null, '已停止'),
          message.status === 'failed' && h('small', null, '发送失败'),
          message.status === 'streaming' && !message.parts.length && h('small', null, '正在回复…'),
        ),
      ),
    )
  }
  function composer() {
    return h(
      'form',
      {
        className: 'hk-composer',
        'data-part': 'composer',
        onSubmit: (e: Event) => {
          e.preventDefault()
          submit()
        },
      },
      draft.file &&
        h(
          'button',
          { type: 'button', className: 'file', onClick: () => edit(draft.text) },
          draft.file.name,
          icon(h, 'close'),
        ),
      h('textarea', {
        rows: 2,
        key: id,
        value: draft.text,
        placeholder: p.placeholder ?? '输入消息…',
        'aria-label': '消息',
        onInput: (e: FieldEvent) => edit(e.currentTarget.value, draft.file),
        onKeyDown: (e: KeyboardEvent & { nativeEvent?: KeyboardEvent }) => {
          if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent ?? e).isComposing) {
            e.preventDefault()
            submit()
          }
        },
      }),
      h(
        'div',
        null,
        h('input', {
          type: 'file',
          hidden: true,
          accept: p.accept,
          onChange: (e: FieldEvent) => {
            edit(draft.text, e.currentTarget.files?.[0])
            e.currentTarget.value = ''
          },
        }),
        button(h, '添加附件', 'attach', (e) =>
          (e.currentTarget as HTMLElement).parentElement?.querySelector('input')?.click(),
        ),
        running
          ? button(h, '停止', 'stop', () => perform(() => agent.stop()), { className: 'hk-send' })
          : h(
              'button',
              {
                type: 'submit',
                className: 'hk-send',
                'aria-label': '发送',
                disabled: s.sending || (!draft.text.trim() && !draft.file),
              },
              icon(h, 'send'),
            ),
      ),
    )
  }
  function startDrag(e: PointerEvent) {
    if (mode !== 'floating' || (e.target as Element).closest('button') || window.innerWidth <= 620)
      return
    const root = (e.currentTarget as HTMLElement).parentElement!
    const r = root.getBoundingClientRect()
    const move = (event: PointerEvent) => {
      s.position = windowPosition(
        r.left + event.clientX - e.clientX,
        r.top + event.clientY - e.clientY,
        r,
        { width: innerWidth, height: innerHeight },
      )
      refresh()
    }
    const controller = new AbortController()
    window.addEventListener('pointermove', move, { signal: controller.signal })
    for (const type of ['pointerup', 'pointercancel', 'blur'])
      window.addEventListener(type, () => controller.abort(), { signal: controller.signal })
  }
  const full = part === 'AgentWindow'
  const standalone = {
    SessionSidebar: history,
    MemoryPanel: memory,
    Composer: composer,
    MessageList: thread,
  }
  const header = () =>
    h(
      'header',
      { 'data-part': 'agent-header', onPointerDown: startDrag },
      icon(h, 'spark'),
      h('strong', null, p.title ?? '助手'),
      p.badge && h('span', { className: 'local' }, p.badge),
      button(h, '会话列表', 'chat', () => page('sessions'), { 'aria-pressed': s.page === 'sessions' }),
      button(h, '记忆管理', 'memory', () => page('memory'), { 'aria-pressed': s.page === 'memory' }),
      button(
        h,
        '清空会话',
        'reset',
        () => {
          if (id && confirm('清空当前会话？已执行的操作会保留。'))
            void perform(() => agent.sessions.clear(id))
        },
        { disabled: running || !messages.length },
      ),
      p.mode !== 'fullscreen' &&
        button(h, s.expanded ? '还原助手' : '全屏助手', s.expanded ? 'shrink' : 'expand', () => {
          s.expanded = !s.expanded
          refresh()
        }),
      p.onClose && button(h, '关闭助手', 'close', p.onClose),
    )
  return h(
    'aside',
    {
      className: 'hk-agent',
      'data-mode': full ? mode : 'embedded',
      'data-part': full ? 'agent-window' : part,
      'data-resizable': !!p.resizable,
      style: {
        '--hk-window-width': (p.width ?? 420) + 'px',
        ...(mode === 'floating' && s.position
          ? { left: s.position.left + 'px', top: s.position.top + 'px', right: 'auto', bottom: 'auto' }
          : {}),
      },
    },
    full && header(),
    full
      ? s.page === 'sessions'
        ? history()
        : s.page === 'memory'
          ? memory()
          : thread()
      : standalone[part](),
    s.error && h('div', { role: 'alert' }, s.error),
    full && s.page === 'messages' && composer(),
  )
}
export function agentWidget(name: Part): Widget<AgentProps, State> {
  return {
    name,
    init,
    props: [
      'agent',
      'mode',
      'width',
      'resizable',
      'title',
      'badge',
      'accept',
      'placeholder',
      'confirmLabel',
      'successLabel',
      'welcome',
      'message',
      'preview',
      'onClose',
    ],
    sources: (p) => [p.agent],
    render: (h, p, s, r) => render(name, h, p, s, r),
  }
}
