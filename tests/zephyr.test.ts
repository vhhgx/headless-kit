import { expect, it, vi } from 'vitest'
import { createAgent, textOf } from '../packages/agent/index.js'
import { createZephyrRuntime } from '../packages/agent/zephyr.js'
it('maps Zephyr global session events, filters other runs and reuses remote session', async () => {
  let ws: WebSocket
  const create = vi.fn(async () => ({ id: 'session-id' }))
  const runtime = createZephyrRuntime({
    createRequirementSession: create,
    sessionEventSocket: () => {
      ws = Object.assign(new EventTarget(), { close: () => {} }) as unknown as WebSocket
      queueMicrotask(() => ws.dispatchEvent(new Event('open')))
      return ws
    },
    runRequirementSession: async (id) => {
      const send = (sessionId: string, payload: object) =>
        ws.dispatchEvent(
          new MessageEvent('message', {
            data: JSON.stringify({ sessionId, type: 'session', payload }),
          }),
        )
      send('other', { kind: 'delta', text: 'other' })
      send(id, { kind: 'delta', text: 'answer' })
      send(id, { kind: 'completed' })
    },
    stopRequirementSession: vi.fn(),
  })
  const agent = await createAgent({ mode: 'delegated', runtime, storage: false })
  expect(textOf(await agent.send('hello'))).toBe('answer')
  await agent.send('next')
  expect(create).toHaveBeenCalledOnce()
  expect(agent.sessions.list()[0].reference).toBe('session-id')
})
