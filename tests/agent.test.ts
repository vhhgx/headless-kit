import { expect, it, vi } from 'vitest'
import {
  createAgent,
  defineAction,
  textOf,
  type Provider,
  type ModelRequest,
  type AgentState,
} from '../packages/agent/index.js'
import { memoryStorage } from '../packages/shared/storage.js'
const playlist = (execute = vi.fn()) =>
  defineAction<{ count: number }, string[]>({
    name: 'playlist',
    description: 'create',
    schema: {
      type: 'object',
      properties: { count: { type: 'integer', minimum: 1 } },
      required: ['count'],
    },
    preview: (p) => Array.from({ length: p.count }, (_, i) => 'track' + i),
    execute,
  })
it('previews, revises by chat, cancels stale confirmation and executes once', async () => {
  const execute = vi.fn(async () => ({ id: 'playlist' }))
  let n = 0
  const a = await createAgent({
    storage: false,
    actions: [playlist(execute)],
    provider: {
      async *stream(req) {
        expect(req.actions).toHaveLength(1)
        yield { type: 'action', name: 'playlist', params: { count: ++n } }
      },
    },
  })
  await a.send('one song')
  const draft = a.getSnapshot().drafts[0]
  await a.send('two songs')
  expect(a.actions.get(draft.id).preview).toHaveLength(2)
  await expect(a.actions.confirm(draft.id, 1)).rejects.toThrow('stale')
  await Promise.allSettled([a.actions.confirm(draft.id, 2), a.actions.confirm(draft.id, 2)])
  expect(execute).toHaveBeenCalledOnce()
  expect(a.actions.get(draft.id).status).toBe('executed')
  expect(a.sessions.messages().at(-1)?.parts.at(-1)?.type).toBe('action-result')
})
it('supports JSON-only actions and manual edits without an agent loop', async () => {
  const a = await createAgent({
    actionMode: 'json',
    storage: false,
    actions: [playlist()],
    provider: {
      async *stream(req) {
        expect(req.actions).toBeUndefined()
        yield { type: 'text', text: '{"type":"action","action":"playlist","params":{"count":2}}' }
      },
    },
  })
  await a.send('generate')
  const d = a.getSnapshot().drafts[0]
  const revised = await a.actions.revise(d.id, 1, { count: 3 })
  expect(revised.preview).toHaveLength(3)
  await a.actions.cancel(d.id, 2)
  await expect(a.actions.confirm(d.id, 2)).rejects.toThrow()
})
it('streams plain messages with files, restores memory, usage and ongoing context', async () => {
  const requests: ModelRequest[] = []
  const storage = memoryStorage<AgentState>()
  const provider: Provider = {
    async *stream(req) {
      requests.push(req)
      yield { type: 'text', text: 'hello ' }
      yield { type: 'text', text: 'world' }
      yield { type: 'usage', usage: { inputTokens: 5, outputTokens: 10 } }
    },
  }
  const a = await createAgent({
    provider,
    storage,
    memory: { autoExtract: true, extract: async () => [{ content: 'jazz' }] },
  })
  const msg = await a.send({ text: 'music', files: [new File(['text body'], 'note.txt')] })
  expect(textOf(msg)).toBe('hello world')
  expect(requests[0].messages.at(-1)?.content).toEqual([
    { type: 'text', text: 'music' },
    { type: 'text', text: 'text body' },
  ])
  const b = await createAgent({ provider, storage })
  b.context.register({ name: 'app', resolve: () => ({ selected: 'song' }) })
  expect(b.getSnapshot().runs[0].usage?.outputTokens).toBe(10)
  await b.send('continue')
  for (const part of ['song', 'hello world', 'text body', 'jazz'])
    expect(JSON.stringify(requests[1].messages)).toContain(part)
})
it('isolates running sessions and cancels a single stream', async () => {
  const a = await createAgent({
    storage: false,
    provider: {
      async *stream(req) {
        yield { type: 'text', text: 'a' }
        if (req.messages[0].content === 'wait')
          await new Promise((_, reject) =>
            req.signal.addEventListener('abort', () => reject(req.signal.reason)),
          )
      },
    },
  })
  const s = await a.sessions.create()
  const pending = a.send('wait')
  await vi.waitFor(() => expect(a.sessions.messages().length).toBe(2))
  await expect(a.send('duplicate')).rejects.toThrow('busy')
  const t = await a.sessions.create()
  await a.send('other')
  const rejected = expect(pending).rejects.toThrow()
  await a.stop(s.id)
  await rejected
  expect(a.sessions.messages(s.id)[1].status).toBe('stopped')
  expect(a.sessions.messages(t.id)[1].status).toBe('completed')
})
it('supports managed and delegated models and resumes by reference', async () => {
  let n = 0
  const runtime: Provider = {
    async *stream(req) {
      if (n++ === 0) throw Error('lost')
      if (n === 3) expect(req.reference).toBe('cli')
      expect(req.messages).toHaveLength(1)
      yield { type: 'reference', id: 'cli' }
      yield { type: 'text', text: 'done' }
    },
  }
  const a = await createAgent({ storage: false, runtime, mode: 'delegated' })
  await expect(a.send('x')).rejects.toThrow('lost')
  await a.retry()
  await a.send('next')
  expect(a.getSnapshot().runs.map((r) => r.status)).toEqual(['failed', 'completed', 'completed'])
})
it('re-resolves attachments across follow-ups and avoids duplicated prompts on retry', async () => {
  const requests: ModelRequest[] = []
  const a = await createAgent({
    storage: false,
    provider: {
      async *stream(req) {
        requests.push(req)
        yield { type: 'text', text: 'ok' }
      },
    },
    attachments: { upload: async () => ({ storageKey: 'pdf', providerFileId: 'remote' }) },
  })
  await a.send({ files: [new File(['pdf'], 'file.pdf')], text: 'summarize' })
  await a.send('follow-up')
  expect(JSON.stringify(requests[1].messages)).toContain('remote')
  await a.retry()
  expect(a.sessions.messages().filter((m) => m.role === 'user')).toHaveLength(2)
  expect(requests[2].messages.filter((t) => t.content === 'follow-up')).toHaveLength(1)
})
