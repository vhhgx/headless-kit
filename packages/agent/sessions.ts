import { check, createStore, uuid, title } from '../shared/store.js'
import type { Attachment } from './attachments.js'
import type { Draft } from './actions.js'
import { type Memory, type Summary, type MemoryInput, remember, recall } from './context.js'
import type { Usage } from './provider.js'
import type { StorageAdapter } from './storage.js'
export interface Session<M = unknown> {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  pinned: boolean
  archived: boolean
  meta?: M
  model?: string
  reference?: string
  summary?: Summary
  draft?: string
}
export type MessagePart =
  | { type: 'text' | 'progress'; text: string }
  | { type: 'attachment'; file: Attachment }
  | {
      type: 'action-preview' | 'action-result'
      action: string
      actionId: string
      version: number
      data: unknown
    }
export interface Message {
  id: string
  runId: string
  sessionId: string
  role: 'user' | 'assistant'
  parts: MessagePart[]
  status: 'streaming' | 'completed' | 'stopped' | 'failed'
  createdAt: number
  error?: string
}
export interface Run {
  id: string
  sessionId: string
  startedAt: number
  finishedAt?: number
  status: 'starting' | 'running' | 'completed' | 'stopped' | 'failed'
  usage?: Usage
  error?: string
  contextUsage?: { used: number; budget: number; omitted: number }
}
export interface AgentState<M = unknown> {
  scope: string
  activeSessionId?: string
  sessions: Session<M>[]
  messages: Message[]
  memories: Memory[]
  runs: Run[]
  drafts: Draft[]
}
export const textOf = (m: Message) => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
export function requireItem<T extends { id: string }>(items: T[], id: string) {
  const item = items.find((t) => t.id === id)
  check(item, 'not_found')
  return item
}
export function isRunning(r: Run) {
  return r.status === 'starting' || r.status === 'running'
}
export function createSessionStore<M>(
  scope: string,
  namespace: string,
  storage?: StorageAdapter<AgentState<M>>,
  onError?: (e: unknown) => void,
) {
  const store = createStore<AgentState<M>>(
    { scope, sessions: [], messages: [], memories: [], runs: [], drafts: [] },
    {
      storage,
      onError,
      validate(s) {
        check(s.scope === scope, 'wrong_scope')
      },
    },
  )
  const { change, getSnapshot: read } = store
  function requireIdle(s: AgentState<M>, key: string) {
    check(
      !s.runs.some((r) => r.sessionId === key && isRunning(r)) &&
        !s.drafts.some((d) => d.sessionId === key && d.status === 'executing'),
      'session_busy',
    )
  }
  function clear(s: AgentState<M>, key: string) {
    requireIdle(s, key)
    const session = requireItem(s.sessions, key)
    session.summary = undefined
    session.reference = undefined
    session.draft = undefined
    s.messages = s.messages.filter((m) => m.sessionId !== key)
    s.runs = s.runs.filter((r) => r.sessionId !== key)
    s.drafts = s.drafts.filter((d) => d.sessionId !== key)
  }
  function add(s: AgentState<M>, input: { title?: string; meta?: M; model?: string } = {}) {
    const time = Date.now()
    const item: Session<M> = {
      id: uuid(),
      title: input.title?.trim() ?? '',
      model: input.model,
      meta: input.meta,
      pinned: false,
      archived: false,
      createdAt: time,
      updatedAt: time,
    }
    s.sessions.push(item)
    s.activeSessionId = item.id
    return item
  }
  const sessions = {
    create: (input?: Parameters<typeof add>[1]) => change((s) => add(s, input)),
    select: (key: string) =>
      change((s) => {
        requireItem(s.sessions, key)
        s.activeSessionId = key
      }),
    list: (query = '', includeArchived = false) =>
      read()
        .sessions.filter(
          (t) =>
            (includeArchived || !t.archived) && t.title.toLowerCase().includes(query.toLowerCase()),
        )
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt),
    messages: (key = read().activeSessionId) => read().messages.filter((m) => m.sessionId === key),
    get: (key: string) => requireItem(read().sessions, key),
    update: (
      key: string,
      patch: Partial<Pick<Session<M>, 'meta' | 'title' | 'pinned' | 'archived' | 'model' | 'draft'>>,
    ) =>
      change((s) => {
        const t = requireItem(s.sessions, key)
        if (patch.title !== undefined) t.title = title(patch.title)
        if (patch.model !== undefined && patch.model !== t.model) {
          requireIdle(s, key)
          t.model = patch.model
          t.reference = undefined
        }
        if (patch.archived !== undefined) t.archived = patch.archived
        if (patch.pinned !== undefined) t.pinned = patch.pinned
        if ('draft' in patch) t.draft = patch.draft
        if ('meta' in patch) t.meta = patch.meta
        t.updatedAt = Date.now()
        return t
      }),
    clear: (key: string) => change((s) => clear(s, key)),
    remove: (key: string) =>
      change((s) => {
        clear(s, key)
        s.sessions = s.sessions.filter((t) => t.id !== key)
        if (s.activeSessionId === key) s.activeSessionId = s.sessions.find((t) => !t.archived)?.id
      }),
  }
  const memory = {
    remember: (input: MemoryInput) => change((s) => remember(s.memories, input, namespace)),
    search: (query: string, limit?: number) => recall(read().memories, query, namespace, limit),
    list: () => read().memories.filter((m) => m.namespace === namespace),
    forget: (key: string) =>
      change((s) => {
        s.memories = s.memories.filter((m) => m.namespace !== namespace || m.id !== key)
      }),
    clear: () =>
      change((s) => {
        s.memories = s.memories.filter((m) => m.namespace !== namespace)
      }),
  }
  async function recover() {
    await store.ready
    if (!read().runs.some(isRunning) && !read().drafts.some((d) => d.status === 'executing')) return
    await change((s) => {
      for (const run of s.runs.filter(isRunning)) {
        run.status = 'stopped'
        run.finishedAt = Date.now()
      }
      for (const m of s.messages) if (m.status === 'streaming') m.status = 'stopped'
      for (const d of s.drafts)
        if (d.status === 'executing') {
          d.status = 'failed'
          d.error = 'Interrupted. Verify the result in the application.'
        }
    })
  }
  return { ...store, add, sessions, memory, recover }
}
