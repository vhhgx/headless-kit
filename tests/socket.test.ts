import { expect, it } from 'vitest'
import { createWebSocketTransport } from '../packages/agent/websocket.js'
import { createAgent, textOf } from '../packages/agent/index.js'
class Fake extends EventTarget {
  constructor() {
    super()
    queueMicrotask(() => this.dispatchEvent(new Event('open')))
  }
  close() {
    this.dispatchEvent(new Event('close'))
  }
}
it('routes by run, deduplicates and resumes rather than resending', async () => {
  const frame = (ws: WebSocket, runId: string, sessionId: string, sequence: number, text?: string) =>
    ws.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ type: text ? 'text' : 'done', runId, sessionId, sequence, text }),
      }),
    )
  const runtime = createWebSocketTransport({
    open: () => new Fake() as unknown as WebSocket,
    reconnectMs: 1,
    start(ws, { runId, sessionId }) {
      frame(ws, 'other', sessionId, 1, 'wrong')
      frame(ws, runId, sessionId, 1, 'hello')
      ws.close()
    },
    resume(ws, { runId, sessionId }, last) {
      expect(last).toBe(1)
      frame(ws, runId, sessionId, 1, 'hello')
      frame(ws, runId, sessionId, 2, ' world')
      frame(ws, runId, sessionId, 3)
    },
  })
  const a = await createAgent({ runtime, mode: 'delegated', storage: false })
  expect(textOf(await a.send('test'))).toBe('hello world')
})
