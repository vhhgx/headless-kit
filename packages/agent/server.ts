import { check, KitError } from '../shared/store.js'
import type { StorageAdapter } from './storage.js'
import type { Agent, AgentState } from './index.js'
// Structural subset of node:sqlite DatabaseSync. The host owns the database lifecycle.
export interface SqlDatabase {
  exec(sql: string): unknown
  prepare(sql: string): { get(...values: string[]): unknown; run(...values: string[]): unknown }
}
export function sqliteStorage<S>(db: SqlDatabase, key: string): StorageAdapter<S> {
  db.exec('CREATE TABLE IF NOT EXISTS agent_snapshots(scope TEXT PRIMARY KEY, body TEXT NOT NULL)')
  const get = db.prepare('SELECT body FROM agent_snapshots WHERE scope=?')
  const save = db.prepare(
    'INSERT INTO agent_snapshots(scope,body) VALUES (?,?) ON CONFLICT(scope) DO UPDATE SET body=excluded.body',
  )
  return {
    async load() {
      const row = get.get(key) as { body: string } | undefined
      return row ? (JSON.parse(row.body) as S) : null
    },
    async save(s) {
      save.run(key, JSON.stringify(s))
    },
  }
}
export interface HandlerOptions<M> {
  // Authenticate every request and return the same instance for a given user/scope.
  resolve: (request: Request) => Promise<Agent<M> | null> | Agent<M> | null
  onError?: (error: unknown) => void
}
export function createAgentHandler<M>({ resolve, onError }: HandlerOptions<M>) {
  return async function handle(request: Request): Promise<Response> {
    const headers = { 'Cache-Control': 'private, no-store' }
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers })
    try {
      const agent = await resolve(request)
      if (!agent) return json({ error: 'unauthorized' }, 401)
      if (request.method === 'GET') {
        if (request.headers.get('accept') !== 'text/event-stream') return json(agent.getSnapshot())
        return eventStream(request, agent)
      }
      if (request.method !== 'POST') return json({ error: 'method' }, 405)
      const origin = request.headers.get('origin')
      if (origin && origin !== new URL(request.url).origin)
        return json({ error: 'origin_mismatch' }, 403)
      if (
        !/^(application\/json|multipart\/form-data)(;|$)/i.test(
          request.headers.get('content-type') ?? '',
        )
      )
        return json({ error: 'invalid_content_type' }, 415)
      const form = request.headers.get('content-type')?.includes('multipart/form-data')
        ? await request.formData()
        : null
      const data = form ? JSON.parse(String(form.get('input'))) : await request.json()
      check(data && typeof data === 'object', 'invalid_input')
      const { op, id, version } = data
      for (const field of ['id', 'key', 'text', 'title', 'model'])
        if (field in data) check(typeof data[field] === 'string', 'invalid_input')
      if (['select', 'clear', 'remove', 'confirm', 'cancel', 'forget', 'draft', 'revise'].includes(op))
        check(typeof id === 'string', 'invalid_id')
      switch (op) {
        case 'send': {
          const files = (form?.getAll('files') ?? []).filter((f): f is File => typeof f !== 'string')
          check(typeof data.text === 'string' && (files.length || data.text.trim()), 'empty_message')
          // Deliberately independent of request.signal. Closing the tab only detaches this observer.
          const message = await agent.send({ text: data.text, sessionId: id, files })
          return json({ id: message.id })
        }
        case 'stop':
          await agent.stop(id)
          break
        case 'retry':
          await agent.retry(id)
          break
        case 'new':
          await agent.sessions.create({ title: data.title, model: data.model })
          break
        case 'select':
          await agent.sessions.select(id)
          break
        case 'draft':
          await agent.sessions.update(id, { draft: data.text })
          break
        case 'clear':
          await agent.sessions.clear(id)
          break
        case 'remove':
          await agent.sessions.remove(id)
          break
        case 'confirm':
          await agent.actions.confirm(id, version)
          break
        case 'revise':
          await agent.actions.revise(id, version, data.params)
          break
        case 'cancel':
          await agent.actions.cancel(id, version)
          break
        case 'forget':
          await agent.memory.forget(id)
          break
        case 'remember':
          await agent.memory.remember({ content: data.text, key: data.key })
          break
        default:
          return json({ error: 'unknown_operation' }, 400)
      }
      return json({ ok: true })
    } catch (error) {
      onError?.(error)
      if (error instanceof KitError)
        return json(
          { error: error.code },
          ['stale_draft', 'session_busy'].includes(error.code) ? 409 : 400,
        )
      if (error instanceof SyntaxError) return json({ error: 'invalid_json' }, 400)
      return json({ error: 'operation_failed' }, 500)
    }
  }
}
function eventStream<M>(request: Request, agent: Agent<M>) {
  let close: () => void
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder()
      let ended = false
      let dirty = false
      let previous: AgentState<M> | undefined
      const push = () => {
        if (ended) return
        if ((controller.desiredSize ?? 1) <= 0) {
          dirty = true
          return
        }
        dirty = false
        const state = agent.getSnapshot()
        // A preview changes only streaming messages. Full snapshots delimit persisted revisions.
        const frame =
          previous?.runs === state.runs
            ? { type: 'stream', messages: state.messages.filter((m) => m.status === 'streaming') }
            : state
        previous = state
        controller.enqueue(encoder.encode('data: ' + JSON.stringify(frame) + '\n\n'))
      }
      const off = agent.subscribe(() => {
        dirty = true
      })
      const tick = setInterval(() => {
        if (dirty) push()
      }, 100)
      const ping = setInterval(() => {
        if ((controller.desiredSize ?? 1) > 0) controller.enqueue(encoder.encode(': heartbeat\n\n'))
      }, 15000)
      close = () => {
        if (ended) return
        ended = true
        clearInterval(tick)
        clearInterval(ping)
        off()
        request.signal.removeEventListener('abort', close)
        try {
          controller.close()
        } catch {
          /* consumer cancelled */
        }
      }
      request.signal.addEventListener('abort', close, { once: true })
      if (request.signal.aborted) close()
      else push()
    },
    cancel() {
      close()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-store',
      'X-Accel-Buffering': 'no',
    },
  })
}
