import { it, expect } from 'vitest'
import { nextTodoDueAt, parseTodoDueAt, normalizeTodoTaskStatus } from '../packages/todo/core.js'
const at = (v: string) => parseTodoDueAt(v)!
it('preserves local month and leap-day anchors, skips missed occurrences', () => {
  const dueAt = at('2026-01-31')
  const task = { dueAt, repeat: { frequency: 'monthly' as const } }
  expect(nextTodoDueAt(task, dueAt)).toBe(at('2026-02-28'))
  expect(nextTodoDueAt(task, at('2026-02-28'))).toBe(at('2026-03-31'))
  expect(
    nextTodoDueAt({ dueAt: at('2024-02-29'), repeat: { frequency: 'yearly' } }, at('2024-08-01')),
  ).toBe(at('2025-02-28'))
  expect(nextTodoDueAt({ dueAt, repeat: { frequency: 'weekly', weekdays: [1, 5] } }, dueAt)).toBe(
    at('2026-02-02'),
  )
  expect(
    nextTodoDueAt({ dueAt, repeat: { frequency: 'daily', interval: 2, endAt: dueAt } }, dueAt),
  ).toBeUndefined()
  expect(() => nextTodoDueAt({ dueAt, repeat: { frequency: 'daily', interval: 0 } })).toThrow(
    'interval',
  )
})
it('parses calendar input strictly and migrates status', () => {
  expect(at('2025-02-29')).toBeUndefined()
  expect(parseTodoDueAt('明天', '09:00', at('2026-04-30'))).toBe(at('2026-05-01'))
  expect(normalizeTodoTaskStatus({ completed: true, status: 'active' }).completed).toBe(false)
})
