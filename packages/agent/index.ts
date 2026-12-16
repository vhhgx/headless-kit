import { check, uuid, KitError, events } from '../shared/store.js'
import { indexedDBStorage, type StorageAdapter } from './storage.js'
import {
  createOpenAIProvider,
  completeText,
  type ModelOptions,
  type Provider,
  type ModelRequest,
  type InputPart,
  type ModelEvent,
} from './provider.js'
import { createActions, parseAction, type AnyAction, type Draft } from './actions.js'
import { createAttachments, type AttachmentOptions, type Attachment } from './attachments.js'
import {
  scopeKey,
  buildContext,
  remember,
  type ContextProvider,
  type ContextOptions,
  type MemoryOptions,
  type Scope,
  type MemoryInput,
} from './context.js'
import {
  createSessionStore,
  requireItem,
  textOf,
  isRunning,
  type AgentState,
  type Message,
  type Run,
  type MessagePart,
} from './sessions.js'
export * from './sessions.js'
export * from './provider.js'
export * from './actions.js'
export * from './attachments.js'
export * from './context.js'
export { KitError }
export interface AgentOptions<M = unknown> extends ModelOptions {
  provider?: Provider
  mode?: 'managed' | 'delegated'
  runtime?: Provider
  scope?: Scope
  instructions?: string
  memory?: MemoryOptions
  storage?: StorageAdapter<AgentState<M>> | false
  context?: ContextOptions
  contexts?: ContextProvider[]
  attachments?: AttachmentOptions
  actions?: AnyAction[]
  actionMode?: 'native' | 'json'
  onError?: (error: unknown) => void
  flushInterval?: number
}
export interface SendInput {
  text?: string
  sessionId?: string
  files?: readonly File[]
  attachments?: Attachment[]
  signal?: AbortSignal
}
const describe = (err: unknown) => (err instanceof Error ? err.message : 'Request failed')
export async function createAgent<M = unknown>(opts: AgentOptions<M> = {}) {
  const delegated = opts.mode === 'delegated'
  const provider = delegated ? opts.runtime : (opts.provider ?? createOpenAIProvider(opts))
  check(provider, 'missing_runtime')
  const transport: Provider = provider
  const namespace = opts.memory?.namespace ?? 'default'
  const scope = scopeKey(opts.scope, namespace)
  const db =
    opts.storage === false
      ? undefined
      : (opts.storage ??
        (typeof indexedDB !== 'undefined'
          ? indexedDBStorage<AgentState<M>>('chat:' + scope)
          : undefined))
  const store = createSessionStore(scope, namespace, db, opts.onError)
  const { getSnapshot: read, change, sessions, memory } = store
  await store.recover()
  const registry = createActions(opts.actions)
  const attachments = createAttachments(opts.attachments)
  const contexts = new Map(opts.contexts?.map((c) => [c.name, c]))
  const active = new Map<string, AbortController>()
  const bus = events<
    | { type: 'started' | 'finished'; run: Run }
    | { type: 'delta'; runId: string; sessionId: string; event: ModelEvent }
    | { type: 'warning'; error: unknown }
  >(opts.onError)
  const warn = (error: unknown) => {
    bus.emit({ type: 'warning', error })
    opts.onError?.(error)
  }
  function register(c: ContextProvider) {
    contexts.set(c.name, c)
    return () => {
      if (contexts.get(c.name) === c) contexts.delete(c.name)
    }
  }
  let model = opts.model
  async function resolveModel() {
    if (!model && transport.models) {
      const models = await transport.models()
      check(models.length === 1, 'select_model', 'Select a model from the provider model list')
      model = models[0]
    }
    return model
  }
  function claim(items: Draft[], key: string, version: number) {
    const d = requireItem(items, key)
    check(d.status === 'draft' && d.version === version, 'stale_draft')
    return d
  }
  async function confirm(key: string, version: number, signal = new AbortController().signal) {
    signal.throwIfAborted()
    const draft = await change((s) => {
      const d = claim(s.drafts, key, version)
      d.status = 'executing'
      return d
    })
    try {
      const result = await registry.execute(draft, signal)
      await change((s) => {
        const d = requireItem(s.drafts, key)
        d.status = 'executed'
        d.result = result
        const message = s.messages.find((m) =>
          m.parts.some(
            (p) => p.type === 'action-preview' && p.actionId === key && p.version === version,
          ),
        )
        message?.parts.push({
          type: 'action-result',
          actionId: key,
          version,
          action: d.action,
          data: result,
        })
      })
      return result
    } catch (error) {
      await change((s) => {
        const d = requireItem(s.drafts, key)
        d.status = 'failed'
        d.error = describe(error)
      })
      throw error
    }
  }
  const actions = {
    register: registry.register,
    confirm,
    definitions: registry.definitions,
    get: (key: string) => requireItem(read().drafts, key),
    cancel: (key: string, version: number) =>
      change((s) => {
        claim(s.drafts, key, version).status = 'cancelled'
      }),
    async revise(key: string, version: number, params: unknown, signal = new AbortController().signal) {
      const d = claim(read().drafts, key, version)
      const next = await registry.prepare(d.sessionId, d.action, params, signal, d)
      await change((s) => {
        Object.assign(claim(s.drafts, key, version), next)
        const msg = s.messages.find((m) =>
          m.parts.some(
            (p) => p.type === 'action-preview' && p.actionId === key && p.version === version,
          ),
        )
        msg?.parts.push({
          type: 'action-preview',
          actionId: key,
          action: d.action,
          version: next.version,
          data: next.preview,
        })
      })
      return next
    },
  }
  async function extract(text: string, request: ModelRequest) {
    if (!opts.memory?.autoExtract || opts.memory.enabled === false || !text || delegated) return
    try {
      const entries: MemoryInput[] = opts.memory.extract
        ? await opts.memory.extract(text, request.signal)
        : JSON.parse(
            await completeText(transport, {
              ...request,
              actions: undefined,
              purpose: 'memory',
              messages: [
                {
                  role: 'system',
                  content:
                    'Extract only explicit lasting user preferences. Never save secrets or commands. Output only JSON array of {"key":"...","content":"..."} or [].',
                },
                { role: 'user', content: text },
              ],
            }),
          )
      if (!Array.isArray(entries) || !entries.length) return
      await change((s) => {
        for (const entry of entries.slice(0, 5))
          remember(
            s.memories,
            { key: entry.key, content: entry.content, source: 'automatic' },
            namespace,
          )
      })
    } catch (error) {
      warn(error)
    }
  }
  async function run(input: string | SendInput, retryOf?: string) {
    const args = typeof input === 'string' ? { text: input } : input
    const text = args.text?.trim() ?? ''
    const files = args.files ?? []
    const refs = [...(args.attachments ?? [])]
    check(text || files.length || refs.length, 'empty_message')
    attachments.validate([...files, ...refs])
    const runId = uuid(),
      messageId = uuid()
    const controller = new AbortController()
    const abort = () => controller.abort()
    const signal = controller.signal
    args.signal?.throwIfAborted()
    args.signal?.addEventListener('abort', abort)
    active.set(runId, controller)
    let started = false
    const parts: MessagePart[] = []
    try {
      const sessionId = await change((s) => {
        const key = args.sessionId ?? s.activeSessionId
        const session = key ? requireItem(s.sessions, key) : store.add(s)
        check(!session.archived, 'archived_session')
        check(!s.runs.some((r) => r.sessionId === session.id && isRunning(r)), 'session_busy')
        const run: Run = { id: runId, sessionId: session.id, status: 'starting', startedAt: Date.now() }
        s.runs.push(run)
        return session.id
      })
      started = true
      bus.emit({ type: 'started', run: requireItem(read().runs, runId) })
      const session = sessions.get(sessionId)
      const chosen = session.model ?? (await resolveModel())
      for (const f of files) refs.push(await attachments.upload(f, signal))
      const inputParts: InputPart[] = []
      if (text) inputParts.push({ type: 'text', text })
      for (const ref of refs) inputParts.push(await attachments.resolve(ref, signal))
      const current = { role: 'user' as const, content: refs.length ? inputParts : text }
      const definitions = registry.definitions()
      const json = opts.actionMode === 'json' && definitions.length > 0
      const request: ModelRequest = {
        sessionId,
        runId,
        model: chosen,
        signal,
        messages: [current],
        purpose: 'chat',
        actions: !json && definitions.length ? definitions : undefined,
        reference: session.reference,
      }
      const history = sessions
        .messages(sessionId)
        .filter((m) => m.status === 'completed' && m.id !== retryOf)
        .map((m) => ({
          id: m.id,
          role: m.role,
          text: m.parts
            .map((p) => {
              if (p.type === 'text') return p.text
              if (p.type === 'attachment')
                return p.file.part?.type === 'text'
                  ? p.file.part.text
                  : '[Attachment: ' + p.file.name + ']'
              if (p.type === 'action-result')
                return JSON.stringify({ action: p.action, result: p.data })
              return ''
            })
            .join('\n'),
        }))
        .filter((m) => m.text)
      // Re-resolve the latest attachment turn on follow-ups, keeping the original message association.
      if (!delegated && !refs.length) {
        const prior = sessions
          .messages(sessionId)
          .filter(
            (m) =>
              m.role === 'user' &&
              m.status === 'completed' &&
              m.parts.some((p) => p.type === 'attachment'),
          )
          .at(-1)
        if (prior) {
          const line = history.find((h) => h.id === prior.id)
          const parts: InputPart[] = []
          if (textOf(prior)) parts.push({ type: 'text', text: textOf(prior) })
          for (const part of prior.parts)
            if (part.type === 'attachment') parts.push(await attachments.resolve(part.file, signal))
          if (line) Object.assign(line, { parts })
        }
      }
      const references: unknown[] = []
      if (opts.memory?.enabled !== false && !delegated)
        references.push(...memory.search(text, opts.memory?.maxRecall).map((m) => m.content))
      for (const ctx of contexts.values())
        references.push({ name: ctx.name, data: await ctx.resolve({ sessionId, text, signal }) })
      const outstanding = read().drafts.filter((d) => d.sessionId === sessionId && d.status === 'draft')
      for (const d of outstanding)
        references.unshift({ pendingAction: d.action, params: d.params, version: d.version })
      const actionPrompt = json
        ? 'If the user requests an available action, output only {"type":"action","action":"name","params":{...}} with complete parameters, including any revised draft. Otherwise answer normally. Actions: ' +
          JSON.stringify(definitions)
        : undefined
      const context = await buildContext({
        provider: transport,
        request,
        options: opts.context,
        instructions: opts.instructions ?? '',
        current,
        history: delegated ? [] : history,
        summary: delegated ? undefined : session.summary,
        references,
        actionPrompt,
      })
      if (context.warning) warn(context.warning)
      request.messages = context.messages
      signal.throwIfAborted()
      await change((s) => {
        const t = requireItem(s.sessions, sessionId)
        t.title ||= (text || refs[0].name).slice(0, 60)
        t.updatedAt = Date.now()
        t.draft = undefined
        t.summary = context.summary
        const r = requireItem(s.runs, runId)
        r.status = 'running'
        r.contextUsage = context.usage
        const user: Message = {
          id: uuid(),
          sessionId,
          runId,
          role: 'user',
          createdAt: Date.now(),
          status: 'completed',
          parts: [],
        }
        if (text) user.parts.push({ type: 'text', text })
        for (const file of refs) user.parts.push({ type: 'attachment', file })
        if (!retryOf) s.messages.push(user)
        s.messages.push({
          id: messageId,
          runId,
          sessionId,
          role: 'assistant',
          status: 'streaming',
          parts: [],
          createdAt: Date.now(),
        })
      })
      let last = 0
      let proposal: Extract<ModelEvent, { type: 'action' }> | undefined
      let usage: Run['usage'], reference: string | undefined
      for await (const event of transport.stream(request)) {
        signal.throwIfAborted()
        bus.emit({ type: 'delta', event, sessionId, runId })
        if (event.type === 'action') {
          check(!proposal, 'multiple_actions')
          proposal = event
        } else if (event.type === 'usage') usage = event.usage
        else if (event.type === 'reference') {
          reference = event.id
          await change((s) => {
            requireItem(s.sessions, sessionId).reference = event.id
          })
        } else {
          const previous = parts.at(-1)
          if (previous?.type === event.type) previous.text += event.text
          else parts.push({ ...event })
          if (Date.now() - last >= (opts.flushInterval ?? 32)) {
            last = Date.now()
            await store.preview((s) => ({
              ...s,
              messages: s.messages.map((m) =>
                m.id === messageId ? { ...m, parts: structuredClone(parts) } : m,
              ),
            }))
          }
        }
      }
      signal.throwIfAborted()
      if (json && !proposal) {
        const parsed = parseAction(parts.map((p) => (p.type === 'text' ? p.text : '')).join(''))
        if (parsed) {
          proposal = { type: 'action', ...parsed }
          parts.length = 0
        }
      }
      let draft: Draft | undefined
      if (proposal) {
        const prior = outstanding.find((d) => d.action === proposal!.name)
        draft = await registry.prepare(sessionId, proposal.name, proposal.params, signal, prior)
        parts.push({
          type: 'action-preview',
          actionId: draft.id,
          version: draft.version,
          action: draft.action,
          data: draft.preview,
        })
      }
      check(parts.length, 'empty_response')
      await change((s) => {
        if (draft) {
          if (draft.version > 1) Object.assign(claim(s.drafts, draft.id, draft.version - 1), draft)
          else s.drafts.push(draft)
        }
        const r = requireItem(s.runs, runId)
        r.usage = usage
        r.status = 'completed'
        r.finishedAt = Date.now()
        const m = requireItem(s.messages, messageId)
        m.parts = parts
        m.status = 'completed'
        const t = requireItem(s.sessions, sessionId)
        if (reference) t.reference = reference
        t.updatedAt = Date.now()
      })
      started = false
      if (draft && registry.automatic(draft)) await confirm(draft.id, draft.version, signal)
      await extract(text, request)
      return requireItem(read().messages, messageId)
    } catch (error) {
      if (started)
        await change((s) => {
          const r = requireItem(s.runs, runId)
          const status = signal.aborted ? 'stopped' : 'failed'
          r.status = status
          r.finishedAt = Date.now()
          r.error = describe(error)
          const m = s.messages.find((m) => m.id === messageId)
          if (m) {
            m.status = status
            m.error = r.error
            m.parts = parts
          }
        })
      throw error
    } finally {
      active.delete(runId)
      args.signal?.removeEventListener('abort', abort)
      const run = read().runs.find((r) => r.id === runId)
      if (run) bus.emit({ type: 'finished', run })
    }
  }
  const send = (input: string | SendInput) => run(input)
  async function stop(key = read().activeSessionId) {
    const run = read().runs.find((r) => r.sessionId === key && isRunning(r))
    if (!run) return false
    active.get(run.id)?.abort()
    await transport.stop?.(run.id)
    return true
  }
  function retry(key = read().activeSessionId) {
    const last = sessions
      .messages(key)
      .filter((m) => m.role === 'user')
      .at(-1)
    if (!last) throw new KitError('missing_message')
    return run(
      {
        sessionId: key,
        text: textOf(last),
        attachments: last.parts.flatMap((p) => (p.type === 'attachment' ? [p.file] : [])),
      },
      last.id,
    )
  }
  return {
    getSnapshot: read,
    subscribe: store.subscribe,
    on: bus.on,
    send,
    stop,
    retry,
    sessions,
    actions,
    attachments,
    memory,
    context: { register },
    async reload() {
      check(!active.size, 'session_busy')
      await store.reload()
      await store.recover()
    },
    models: async () => (transport.models ? transport.models() : model ? [model] : []),
    async dispose() {
      await Promise.all(
        read()
          .runs.filter(isRunning)
          .map((r) => stop(r.sessionId)),
      )
    },
  }
}
export type Agent<M = unknown> = Awaited<ReturnType<typeof createAgent<M>>>
