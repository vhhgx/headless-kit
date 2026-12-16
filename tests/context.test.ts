import { expect, it } from 'vitest'
import { buildContext, recall, remember, scopeKey, type Memory } from '../packages/agent/context.js'
import type { ModelRequest } from '../packages/agent/provider.js'
const request: ModelRequest = {
  purpose: 'chat',
  signal: new AbortController().signal,
  sessionId: 's',
  runId: 'r',
  messages: [],
}
it('separates scopes, expires and reconciles machine memory', () => {
  const ms: Memory[] = []
  remember(ms, { key: 'style', content: '华语流行' }, 'music')
  remember(ms, { key: 'style', content: 'jazz', source: 'automatic' }, 'music')
  remember(ms, { key: 'genre', content: 'rock', expiresAt: 1 }, 'music')
  remember(ms, { content: 'private' }, 'notes')
  expect(recall(ms, '流行', 'music').map((m) => m.content)).toEqual(['华语流行'])
  expect(scopeKey({ userId: '1' })).not.toEqual(scopeKey({ userId: '2' }))
  expect(() => remember(ms, { content: '密码: 123' }, 'music')).toThrow('sensitive')
})
it('compresses older turns and respects budget', async () => {
  const ctx = {
    request,
    provider: {
      async *stream() {
        yield { type: 'text' as const, text: 'summary' }
      },
    },
    instructions: '',
    history: Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      role: 'user' as const,
      text: 'long data '.repeat(12),
    })),
    current: { role: 'user' as const, content: 'continue' },
    options: { maxTokens: 600, keepRecent: 2, compactThreshold: 0.5 },
  }
  const result = await buildContext({ ...ctx, references: ['x'.repeat(9000)] })
  expect(result.summary).toEqual({ through: '5', text: 'summary' })
  expect(result.usage.omitted).toBe(1)
  expect(result.messages.at(-1)).toEqual(ctx.current)
  await expect(
    buildContext({ ...ctx, current: { role: 'user', content: 'x'.repeat(5000) } }),
  ).rejects.toThrow('budget')
})
