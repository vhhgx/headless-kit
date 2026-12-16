import { it, expect, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { createAgentHandler, sqliteStorage } from '../packages/agent/server.js'
import { createAgentClient } from '../packages/agent/client.js'
import { createAgent, textOf, type AgentState, type Provider } from '../packages/agent/index.js'
it('keeps a run alive through mobile disconnect, then reloads SQLite history', async () => {
  const db = new DatabaseSync(':memory:')
  const storage = sqliteStorage<AgentState>(db, 'user')
  let release!: () => void
  const pending = new Promise<void>((r) => {
    release = r
  })
  const provider: Provider = {
    async *stream() {
      yield { type: 'text', text: 'start' }
      await pending
      yield { type: 'text', text: 'end' }
    },
  }
  const agent = await createAgent({ storage, provider })
  const handler = createAgentHandler({
    resolve: (req) => (req.headers.has('authorization') ? agent : null),
  })
  const endpoint = 'https://example.org/api/agent'
  const fetcher: typeof fetch = async (_, init) => handler(new Request(endpoint, init))
  await expect(createAgentClient({ endpoint, fetch: fetcher })).rejects.toThrow('unauthorized')
  const client = await createAgentClient({
    endpoint,
    headers: { authorization: 'test' },
    fetch: fetcher,
  })
  const disconnect = client.connect()
  const send = agent.send('go')
  await vi.waitFor(() =>
    expect(client.getSnapshot().messages.some((m) => textOf(m) === 'start')).toBe(true),
  )
  disconnect()
  release()
  await send
  await client.reload()
  expect(textOf(client.getSnapshot().messages[1])).toBe('startend')
  await client.sessions.create({ title: 'new' })
  await client.send({ files: [new File(['sample'], 'words.txt')] })
  expect(client.getSnapshot().messages.at(-2)?.parts[0]).toMatchObject({ file: { name: 'words.txt' } })
  const reloaded = await createAgent({ storage, provider })
  expect(reloaded.sessions.list()).toHaveLength(2)
  db.close()
})
it('keeps file bytes out of ongoing mobile updates and rejects foreign write origins', async () => {
  const endpoint = 'https://app.example.org/api/chat'
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const a = await createAgent({
    flushInterval: 0,
    storage: false,
    provider: {
      async *stream() {
        yield { type: 'text', text: 'first' }
        await pending
        yield { type: 'text', text: 'second' }
        await new Promise((r) => setTimeout(r, 200))
      },
    },
  })
  const handler = createAgentHandler({ resolve: () => a })
  const bad = await handler(
    new Request(endpoint, {
      method: 'POST',
      body: '{}',
      headers: { 'Content-Type': 'application/json', origin: 'https://elsewhere.example.org' },
    }),
  )
  expect(bad.status).toBe(403)
  const response = await handler(new Request(endpoint, { headers: { accept: 'text/event-stream' } }))
  const reader = response.body!.getReader()
  await reader.read()
  const operation = a.send({ files: [new File(['huge attachment'], 'a.txt')] })
  const frame = async () => new TextDecoder().decode((await reader.read()).value)
  expect(await frame()).toContain('huge attachment')
  release()
  const next = await frame()
  expect(next).toContain('firstsecond')
  expect(next).not.toContain('huge attachment')
  await reader.cancel()
  await operation
})
it('routes mobile commands and validates draft versions at the server boundary', async () => {
  const a = await createAgent({
    storage: false,
    actions: [
      {
        name: 'playlist',
        description: 'songs',
        schema: { type: 'object', properties: { count: { type: 'integer' } } },
        preview: (p) => p,
        execute: () => ({ id: 'list' }),
      },
    ],
    provider: {
      async *stream() {
        yield { type: 'action', name: 'playlist', params: { count: 2 } }
      },
    },
  })
  const handler = createAgentHandler({ resolve: () => a })
  const endpoint = 'https://app.example.org/api/chat'
  const c = await createAgentClient({
    endpoint,
    fetch: async (_, init) => handler(new Request(endpoint, init)),
  })
  await c.memory.remember('jazz')
  await c.memory.forget(c.getSnapshot().memories[0].id)
  await c.sessions.create({ title: 'music' })
  const key = c.getSnapshot().activeSessionId!
  await c.sessions.select(key)
  await c.sessions.draft(key, 'draft')
  await c.send('a')
  const draft = c.getSnapshot().drafts[0]
  await c.actions.revise(draft.id, 1, { count: 4 })
  await expect(c.actions.confirm(draft.id, 1)).rejects.toThrow('stale_draft')
  await c.actions.confirm(draft.id, 2)
  expect(a.actions.get(draft.id).result).toEqual({ id: 'list' })
  await c.send('b')
  await c.actions.cancel(c.getSnapshot().drafts[1].id, 1)
  await c.stop()
  await c.sessions.clear(key)
  expect(c.getSnapshot().messages).toHaveLength(0)
  await c.sessions.remove(key)
  expect(c.getSnapshot().sessions).toHaveLength(0)
})
