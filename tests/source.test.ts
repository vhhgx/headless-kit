import { it, expect } from 'vitest'
import { createTodo } from '../packages/todo/index.js'
import { createBoardView } from '../packages/kanban/source.js'
it('projects external todo data without duplicating writes', async () => {
  const todo = createTodo<{ stage: string }>()
  const view = createBoardView({
    columns: ['todo', 'ready'].map((id) => ({ id, title: id })),
    source: {
      getCards: todo.getTasks,
      subscribe: todo.subscribe,
      getId: (t) => t.id,
      getTitle: (t) => t.title,
      getPosition: (t) => t.position,
      getColumnId: (t) => t.meta!.stage,
      move: (id, { toColumnId, beforeCardId }) =>
        todo.tasks.place(id, { meta: { stage: toColumnId }, beforeTaskId: beforeCardId }),
    },
  })
  const a = await todo.tasks.create({ title: 'a', meta: { stage: 'ready' } })
  const b = await todo.tasks.create({ title: 'b', meta: { stage: 'todo' } })
  await view.cards.move(b.id, { toColumnId: 'ready', beforeCardId: a.id })
  expect(todo.tasks.get(b.id).meta?.stage).toBe('ready')
  expect(view.getColumns()[1].cards.map((c) => c.id)).toEqual([b.id, a.id])
  view.dispose()
})

it('commits board order, task status and child completion together or rolls them all back', async () => {
  const todo = createTodo<{ stage: string }>({ subtaskPolicy: { completeChildrenWithParent: true } })
  const first = await todo.tasks.create({ title: 'first' })
  const task = await todo.tasks.create({ title: 'second', meta: { stage: 'doing' } })
  const child = await todo.subtasks.create(task.id, { title: 'child' })
  const snapshot = todo.getSnapshot()
  const move = (beforeTaskId: string) =>
    todo.tasks.place(task.id, { status: 'completed', meta: { stage: 'done' }, beforeTaskId })
  await expect(move(child.id)).rejects.toThrow()
  expect(todo.getSnapshot()).toEqual(snapshot)
  await move(first.id)
  expect(todo.tasks.get(task.id).position).toBeLessThan(todo.tasks.get(first.id).position)
  expect(todo.tasks.get(child.id).status).toBe('completed')
  expect(todo.tasks.get(task.id).meta?.stage).toBe('done')
  await todo.undo()
  expect(todo.getSnapshot()).toEqual(snapshot)
})
