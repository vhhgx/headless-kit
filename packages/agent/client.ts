import { KitError, freeze } from '../shared/store.js'
import { parseSSE } from './provider.js'
import type { AgentState, Message } from './sessions.js'
import type { RemoteOptions, StorageAdapter } from './storage.js'
export interface ClientOptions<M> extends RemoteOptions {
  cache?: StorageAdapter<AgentState<M>>
  scope?: string
  onError?: (error: unknown) => void
  reconnectMs?: number
}
export async function createAgentClient<M = unknown>(opts: ClientOptions<M>) {
  type State = AgentState<M>
  const fetcher = opts.fetch ?? globalThis.fetch
  const listeners = new Set<(s: State) => void>()
  let state: State
  let generation = 0
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let caching = Promise.resolve()
  function update(s: State, save = true) {
    if (opts.scope && opts.scope !== s.scope) throw new KitError('wrong_scope')
    state = freeze(s)
    for (const fn of listeners) fn(s)
    if (opts.cache && save)
      caching = caching.then(() => opts.cache!.save(s)).catch((err) => opts.onError?.(err))
  }
  async function call(init: RequestInit = {}) {
    const headers = new Headers(opts.headers)
    new Headers(init.headers).forEach((v, k) => headers.set(k, v))
    const res = await fetcher(opts.endpoint, { ...init, cache: 'no-store', headers })
    if (!res.ok) throw new KitError((await res.json().catch(() => null))?.error ?? 'http_' + res.status)
    return res
  }
  async function reload() {
    const stamp = ++generation
    const s = await (await call()).json()
    if (stamp === generation) update(s)
  }
  async function command(
    op: string,
    params: Record<string, unknown> = {},
    files: readonly File[] = [],
  ) {
    const data = JSON.stringify({ op, ...params })
    const form = new FormData()
    form.set('input', data)
    for (const f of files) form.append('files', f)
    try {
      await call({
        method: 'POST',
        body: files.length ? form : data,
        headers: files.length ? {} : { 'Content-Type': 'application/json' },
      })
    } finally {
      await reload()
    }
  }
  function disconnect() {
    controller?.abort()
    clearTimeout(timer)
    controller = undefined
  }
  function connect() {
    disconnect()
    const connection = new AbortController()
    controller = connection
    async function stream() {
      try {
        const res = await call({ signal: connection.signal, headers: { accept: 'text/event-stream' } })
        if (!res.body) throw new KitError('missing_stream')
        for await (const frame of parseSSE(res.body)) {
          if (connection.signal.aborted) return
          const payload = JSON.parse(frame)
          if (payload.type === 'stream') {
            const messages = new Map<string, Message>(payload.messages.map((m: Message) => [m.id, m]))
            update(
              {
                ...state,
                messages: state.messages.map((m) =>
                  m.status === 'streaming' ? (messages.get(m.id) ?? m) : m,
                ),
              },
              false,
            )
          } else {
            generation++
            update(payload)
          }
        }
      } catch (e) {
        if (!connection.signal.aborted) opts.onError?.(e)
      }
      if (!connection.signal.aborted) timer = setTimeout(stream, opts.reconnectMs ?? 2000)
    }
    void stream()
    return () => {
      if (controller === connection) disconnect()
    }
  }
  if (opts.cache && !opts.scope) throw new KitError('cache_scope_required')
  const cached = await opts.cache?.load()
  if (cached) {
    update(cached, false)
    void reload().catch((e) => opts.onError?.(e))
  } else await reload()
  return {
    getSnapshot: () => state,
    subscribe(fn: (s: State) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    reload,
    connect,
    disconnect,
    send: (args: string | { text?: string; files?: readonly File[]; sessionId?: string }) =>
      typeof args === 'string'
        ? command('send', { text: args, id: state.activeSessionId })
        : command(
            'send',
            { text: args.text ?? '', id: args.sessionId ?? state.activeSessionId },
            args.files,
          ),
    stop: (id = state.activeSessionId) => command('stop', { id }),
    retry: (id = state.activeSessionId) => command('retry', { id }),
    sessions: {
      create: (input?: { title?: string; model?: string }) => command('new', input),
      select: (id: string) => command('select', { id }),
      clear: (id: string) => command('clear', { id }),
      remove: (id: string) => command('remove', { id }),
      draft: (id: string, text: string) => command('draft', { id, text }),
    },
    actions: {
      confirm: (id: string, version: number) => command('confirm', { id, version }),
      cancel: (id: string, version: number) => command('cancel', { id, version }),
      revise: (id: string, version: number, params: unknown) =>
        command('revise', { id, version, params }),
    },
    memory: {
      remember: (text: string, key?: string) => command('remember', { text, key }),
      forget: (id: string) => command('forget', { id }),
    },
  }
}
