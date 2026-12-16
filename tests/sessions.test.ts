import { it, expect } from 'vitest'
import { memoryStorage } from '../packages/shared/storage.js'
import { createSessionStore, type AgentState } from '../packages/agent/sessions.js'
it('persists dialog and recovers interrupted local state without replaying writes', async () => {
  const db = memoryStorage<AgentState>()
  const a = createSessionStore('a', 'ns', db)
  const s = await a.sessions.create({ title: 'Test' })
  await a.sessions.update(s.id, { draft: 'typing', pinned: true })
  await a.memory.remember({ content: 'music' })
  await a.change((state) =>
    state.runs.push({ id: 'r', sessionId: s.id, startedAt: 0, status: 'running' }),
  )
  await expect(a.sessions.remove(s.id)).rejects.toThrow('session_busy')
  const b = createSessionStore('a', 'ns', db)
  await b.recover()
  expect(b.sessions.list('te')[0].draft).toBe('typing')
  expect(b.getSnapshot().runs[0].status).toBe('stopped')
  await expect(createSessionStore('b', 'ns', db).ready).rejects.toThrow('wrong_scope')
  await b.sessions.remove(s.id)
  expect(b.memory.search('music')).toHaveLength(1)
  await b.memory.clear()
  expect(b.memory.list()).toEqual([])
})
