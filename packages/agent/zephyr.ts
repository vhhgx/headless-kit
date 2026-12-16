import { check } from '../shared/store.js'
import { createWebSocketTransport } from './websocket.js'
import type { Provider } from './provider.js'
export interface ZephyrAPI {
  createRequirementSession(projectId: string | null, title: string): Promise<{ id: string }>
  sessionEventSocket(id: string): WebSocket
  runRequirementSession(
    id: string,
    data: {
      content: string
      adapterType?: string
      permissionMode?: string
      projectId: string | null
      attachedCardIds?: readonly string[]
      attachedDocumentPaths?: readonly string[]
    },
  ): Promise<unknown>
  stopRequirementSession(id: string): Promise<unknown>
}
export interface ZephyrOptions {
  projectId?: string | null
  adapterType?: string
  permissionMode?: string
  attachedCardIds?: readonly string[]
  attachedDocumentPaths?: readonly string[]
}
// Bind to Zephyr's session endpoint. The CLI, history and permissions stay on its server.
export function createZephyrRuntime(api: ZephyrAPI, options: ZephyrOptions = {}): Provider {
  const running = new Map<string, string>()
  const bindings = new Map<string, string>()
  return {
    async stop(runId) {
      const id = running.get(runId)
      if (id) await api.stopRequirementSession(id)
    },
    async *stream(input) {
      const projectId = options.projectId ?? null
      const content = input.messages
        .map((m) =>
          typeof m.content === 'string'
            ? m.content
            : m.content
                .map((p) => {
                  check(p.type === 'text', 'use_zephyr_file_reference')
                  return p.text
                })
                .join('\n'),
        )
        .join('\n')
      const id =
        input.reference ??
        bindings.get(input.sessionId) ??
        (await api.createRequirementSession(projectId, content.slice(0, 40))).id
      bindings.set(input.sessionId, id)
      input.signal.throwIfAborted()
      running.set(input.runId, id)
      let received = false
      try {
        yield { type: 'reference', id }
        const socket = createWebSocketTransport({
          open: () => api.sessionEventSocket(id),
          start: async () => {
            await api.runRequirementSession(id, { ...options, projectId, content })
          },
          decode(raw) {
            const data = JSON.parse(raw)
            if (data.type !== 'session' || data.sessionId !== id) return
            const p = data.payload
            const frame = { runId: input.runId, sessionId: input.sessionId }
            if (p.kind === 'delta' && p.channel !== 'reasoning' && typeof p.text === 'string') {
              received = true
              return { ...frame, type: 'text', text: p.text }
            }
            if (p.kind === 'error' || p.kind === 'stopped')
              return { ...frame, type: 'error', message: p.message ?? 'stopped' }
            if (p.kind === 'completed') {
              if (!received && p.assistantMessage?.content) fallback = p.assistantMessage.content
              return { ...frame, type: 'done' }
            }
          },
        })
        let fallback = ''
        yield* socket.stream(input)
        if (fallback) yield { type: 'text', text: fallback }
      } finally {
        running.delete(input.runId)
      }
    },
  }
}
