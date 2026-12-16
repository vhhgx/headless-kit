import { it, expect } from 'vitest'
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
