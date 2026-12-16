import { it, expect, vi } from 'vitest'
import {
  createOpenAIProvider,
  completeText,
  normalizeBaseURL,
  type ModelRequest,
} from '../packages/agent/provider.js'
const input: ModelRequest = {
  sessionId: 's',
  runId: 'r',
  purpose: 'chat',
  signal: new AbortController().signal,
  messages: [],
}
it('parses split UTF8 and streamed tool arguments, usage and completion', async () => {
  const lines = [
    {
      choices: [
        {
          delta: { content: '你好', tool_calls: [{ function: { name: 'list', arguments: '{"n":' } }] },
        },
      ],
    },
    {
      choices: [{ delta: { tool_calls: [{ function: { arguments: '3}' } }] } }],
      usage: { prompt_tokens: 3, completion_tokens: 5 },
    },
  ]
  const bytes = new TextEncoder().encode(
    lines.map((l) => 'data: ' + JSON.stringify(l) + '\r\n\r\n').join('') + 'data: [DONE]',
  )
  const fetch = vi.fn(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const b of bytes) c.enqueue(Uint8Array.of(b))
            c.close()
          },
        }),
      ),
  )
  const p = createOpenAIProvider({ baseURL: '/api', model: 'chosen', fetch })
  const events = []
  for await (const e of p.stream(input)) events.push(e)
  expect(events).toMatchObject([
    { text: '你好' },
    { usage: { outputTokens: 5 } },
    { name: 'list', params: { n: 3 } },
  ])
})
it('discovers models, handles non-stream and HTTP errors', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ data: [{ id: 'model' }] }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'hi' } }] }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
  const p = createOpenAIProvider({ baseURL: 'https://example.org', apiKey: 'test', fetch })
  expect(await p.models!()).toEqual(['model'])
  expect(fetch.mock.calls[1][0]).toBe('https://example.org/v1/models')
  expect(await completeText(p, { ...input, model: 'model' })).toBe('hi')
  await expect(p.models!()).rejects.toThrow('401')
  expect(normalizeBaseURL('/api/v1/chat/completions/')).toBe('/api/v1')
})
it('does not treat disconnect as success', async () => {
  const p = createOpenAIProvider({
    baseURL: '/api',
    model: 'm',
    fetch: async () => new Response('data: {"choices":[]}\n\n'),
  })
  await expect(completeText(p, input)).rejects.toThrow('interrupted')
})
