import { it, expect, vi } from 'vitest'
import { createActions, parseAction } from '../packages/agent/actions.js'
it('validates proposals, versions changes, never executes preview implicitly', async () => {
  const a = createActions(),
    execute = vi.fn()
  const off = a.register({
    name: 'playlist',
    description: 'make playlist',
    schema: {
      type: 'object',
      properties: {
        count: { type: 'integer', minimum: 1, maximum: 50 },
        tags: { type: 'array', items: { type: 'string', enum: ['pop'] } },
      },
      required: ['count'],
    },
    preview: () => ['track'],
    execute,
  })
  const signal = new AbortController().signal
  for (const params of [
    {},
    { count: 51 },
    { count: 1.2 },
    { count: 2, extra: 'x' },
    { count: 1, tags: ['bad'] },
  ]) {
    await expect(a.prepare('s', 'playlist', params, signal)).rejects.toThrow('params')
  }
  const d = await a.prepare('s', 'playlist', { count: 3 }, signal)
  const change = await a.prepare('s', 'playlist', { count: 5 }, signal, d)
  expect(change).toMatchObject({ id: d.id, version: 2 })
  expect(execute).not.toHaveBeenCalled()
  await expect(a.execute(d, signal)).rejects.toThrow('unclaimed')
  await a.execute({ ...change, status: 'executing' }, signal)
  expect(execute).toHaveBeenCalledOnce()
  off()
  await expect(a.prepare('s', 'playlist', { count: 1 }, signal)).rejects.toThrow('unknown')
  expect(parseAction('{"type":"action","action":"hello","params":{}}')).toEqual({
    name: 'hello',
    params: {},
  })
  expect(parseAction('{"type":"action"')).toBeUndefined()
})
