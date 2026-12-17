import { it, expect } from 'vitest'
import { createTodo } from '../packages/todo/index.js'
import { createKanban } from '../packages/kanban/index.js'
import {
  createChecklist,
  makeTask,
  hierarchy,
  validateTasks,
  matches,
  place,
} from '../packages/task-core/index.js'
it('supports typed checklist metadata and atomic toggles', async () => {
  const c = createChecklist<{ result: string }>()
  const a = await c.add('one')
  const b = await c.add({ title: 'two', meta: { result: 'passed' }, completed: true })
  await c.reorder(b.id, a.id)
  await c.rename(b.id, 'TWO')
  expect(c.list()[0].title).toBe('TWO')
  expect(c.progress().percent).toBe(50)
  await c.toggle(a.id)
  await c.remove(b.id)
  expect(c.progress().percent).toBe(100)
})
it('validates depth, parent ids, anchors and cycles', () => {
  const tasks = ['a', 'b', 'c'].map((id, i) =>
    makeTask({ title: id, parentId: ['a', 'b'][i - 1], tags: [' x', 'x'] }, 0, id, i),
  )
  validateTasks(tasks, [])
  expect(matches(tasks[1], { tags: ['x'], search: 'B', priority: ['none'] })).toBe(true)
  const tree = hierarchy(
    () => tasks,
    () => true,
  )
  expect(tree.getDescendants('a')).toEqual(tasks.slice(1))
  expect(tree.getTree()[0].children[0].children[0].id).toBe('c')
  expect(tree.getParent('c')?.id).toBe('b')
  expect(() => place(tasks, 'b', 'z')).toThrow('invalid_anchor')
  expect(() => validateTasks(tasks, [], 1)).toThrow('max_depth')
  tasks[0].parentId = 'c'
  expect(() => validateTasks(tasks, [])).toThrow('cycle')
  tasks[0].parentId = 'z'
  expect(() => validateTasks(tasks, [])).toThrow('missing_parent')
})

for (const kind of ['todo', 'kanban'] as const) {
  const make = (maxDepth?: number) => {
    const subtaskPolicy = { maxDepth }
    return kind === 'todo'
      ? createTodo({ subtaskPolicy })
      : createKanban({ columns: [{ id: 'a', title: 'A' }], subtaskPolicy })
  }
  it(
    kind + ' limits creation and reparenting to three levels, without limiting siblings or checks',
    async () => {
      const source = make()
      const api = 'tasks' in source ? source.tasks : source.cards
      const create = (title: string, parentId?: string) =>
        api.create({ title, parentId, columnId: 'a' })
      expect(source.subtasks.maxDepth).toBe(2)
      const a = await create('root')
      const b = await source.subtasks.create(a.id, { title: 'second' })
      const c = await create('third', b.id)
      for (let i = 0; i < 4; i++) await source.subtasks.create(b.id, { title: 'sibling' + i })
      await source.checklist.add(c.id, 'allowed')
      const other = await create('other')
      const before = source.getSnapshot()
      await expect(source.subtasks.create(c.id, { title: 'no' })).rejects.toMatchObject({
        code: 'max_depth',
      })
      await expect(create('no', c.id)).rejects.toThrow('max_depth')
      await expect(api.setParent(a.id, other.id)).rejects.toThrow('max_depth')
      await expect(api.setParent(other.id, c.id)).rejects.toThrow('max_depth')
      expect(source.getSnapshot()).toBe(before)
      await api.setParent(b.id, other.id)
      expect(source.subtasks.getAncestors(c.id).map((t) => t.id)).toEqual([b.id, other.id])
    },
  )
  it(kind + ' respects a configurable zero-based depth limit', async () => {
    expect(() => make(-1)).toThrow('invalid_max_depth')
    for (const limit of [0, 1, 3]) {
      const source = make(limit)
      const api = 'tasks' in source ? source.tasks : source.cards
      let row = await api.create({ title: 'root', columnId: 'a' })
      for (let i = 0; i < limit; i++) row = await source.subtasks.create(row.id, { title: 'child' })
      await expect(source.subtasks.create(row.id, { title: 'no' })).rejects.toThrow('max_depth')
    }
  })
}
it('keeps legacy deep branches readable and editable without adding more levels', async () => {
  const todo = createTodo({
    initialState: {
      tasks: ['a', 'b', 'c', 'd'].map((id, i, ids) => ({ id, title: id, parentId: ids[i - 1] })),
    },
  })
  await todo.tasks.update('d', { title: 'kept' })
  expect(todo.tasks.get('d').title).toBe('kept')
  await expect(todo.subtasks.create('d', { title: 'too deep' })).rejects.toThrow('max_depth')
  await todo.tasks.setParent('c')
  await todo.subtasks.create('d', { title: 'now allowed' })
})
