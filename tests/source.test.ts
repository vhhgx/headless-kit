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
