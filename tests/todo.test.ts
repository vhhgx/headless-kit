import { it, expect, vi } from 'vitest'
import { createTodo, parseTodoDueAt } from '../packages/todo/index.js'
const now = () => parseTodoDueAt('2026-01-31')!
it('completes once across entry points and retains the original monthly anchor', async () => {
  const scheduler = { schedule: vi.fn(), cancel: vi.fn() }
  const t = createTodo({ scheduler, now })
  const events = vi.fn()
  t.on('task:completed', events)
  const a = await t.tasks.create({
    title: 'pay',
    dueAt: now(),
    reminderAt: now() + 50,
    repeat: { frequency: 'monthly' },
    tags: ['one'],
  })
  await Promise.all([t.tasks.complete(a.id), t.tasks.complete(a.id)])
  await t.tasks.reopen(a.id)
  await t.tasks.update(a.id, { status: 'completed' })
  expect(t.getTasks()).toHaveLength(2)
  const next = t.query()[0]
  expect(next.tags).toEqual([])
  expect(next.dueAt).toBe(parseTodoDueAt('2026-02-28'))
  expect(scheduler.cancel).toHaveBeenCalledTimes(2)
  expect(events).toHaveBeenCalledTimes(2)
  await t.tasks.complete(next.id)
  expect(t.query()[0].dueAt).toBe(parseTodoDueAt('2026-03-31'))
})
it('moves whole branches, protects inbox and undoes cascade deletion', async () => {
  const t = createTodo({ subtaskPolicy: { completeParentWhenAllDone: true } })
  const list = await t.lists.create({ name: 'Work' })
  const a = await t.tasks.create({ title: 'root' })
  const b = await t.subtasks.create(a.id, { title: 'child' })
  await t.checklist.add(b.id, 'item')
  await expect(t.tasks.setParent(a.id, b.id)).rejects.toThrow('cycle')
  await t.tasks.move(a.id, list.id)
  expect(t.query({ search: 'Work' })).toHaveLength(2)
  await t.subtasks.complete(b.id)
  expect(t.getProgress().percent).toBe(100)
  await t.lists.remove(list.id, 'cascade')
  await t.undo()
  expect(t.checklist.list(b.id)).toHaveLength(1)
  await t.redo()
  expect(t.getTasks()).toHaveLength(0)
  await expect(t.lists.remove('inbox')).rejects.toThrow('protected')
})
it('keeps counts, filters and grouping in sync', async () => {
  const t = createTodo({ now, smartLists: { urgent: { priority: 'high' } } })
  const x = await t.tasks.create({ title: 'x', dueAt: now() - 1, priority: 'high' })
  const y = await t.tasks.create({ title: 'y', pinned: true })
  expect(t.smartList('urgent')[0].id).toBe(x.id)
  expect(t.query()[0].id).toBe(y.id)
  expect(t.groupBy('dueDate').get('overdue')).toHaveLength(1)
  await t.tasks.trash(x.id)
  await t.tasks.abandon(y.id)
  expect(t.stats()).toMatchObject({ overdue: 0, trashed: 1, abandoned: 1 })
  await t.tasks.restore(x.id)
  expect(t.stats().today).toBe(t.count('overdue'))
  await t.tasks.remove(x.id)
  expect(t.stats().total).toBe(1)
})
it('accepts small seed objects and distinguishes a calendar day from a due-by view', async () => {
  const date = now()
  const todo = createTodo({
    now,
    initialState: {
      lists: [{ id: 'main', name: 'work' }],
      tasks: [
        { id: 'a', title: 'today', dueAt: date },
        { id: 'b', title: 'yesterday', dueAt: date - 86400000 },
      ],
    },
  })
  expect(todo.query({ view: 'today' })).toHaveLength(2)
  expect(todo.calendar(date).map((t) => t.id)).toEqual(['a'])
  await todo.tasks.complete('a')
  expect(todo.calendar(date)).toEqual([])
  expect(todo.calendar(date, { showCompleted: true })).toHaveLength(1)
})
it('applies child completion policy and moves surviving tasks to inbox on list removal', async () => {
  const t = createTodo<{ stage: string }>({ subtaskPolicy: { completeChildrenWithParent: true } })
  const l = await t.lists.create({ name: 'new' })
  await t.lists.update(l.id, { name: 'work', color: '#ffffff' })
  await t.lists.reorder(l.id, { beforeListId: 'inbox' })
  expect(t.lists.all()[0].name).toBe('work')
  const a = await t.tasks.create({ title: 'foo', listId: l.id })
  const b = await t.subtasks.create(a.id, { title: 'bar' })
  await t.tasks.updateMeta(a.id, { stage: 'stage' })
  await t.tasks.toggle(a.id)
  expect(t.getCompletedTasks()).toHaveLength(2)
  await t.tasks.setParent(b.id)
  await t.tasks.reorder(b.id, { beforeTaskId: a.id })
  await t.lists.remove(l.id)
  expect(t.query({ view: 'inbox', showCompleted: true, sortBy: ['position'] })[0].id).toBe(b.id)
})
