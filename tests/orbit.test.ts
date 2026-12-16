import { expect, it } from 'vitest'
import { createTodo } from '../packages/todo/index.js'
import { orbitStorage, type OrbitList } from '../packages/todo/orbit.js'
import { memoryStorage } from '../packages/shared/storage.js'
it('bridges nested Orbit resources without copying checklist to next occurrence', async () => {
  const raw = memoryStorage<OrbitList[]>([
    {
      id: 'inbox',
      name: '收集箱',
      color: 'red',
      createdAt: 1,
      updatedAt: 2,
      tasks: [
        {
          id: 'x',
          title: 'foo',
          completed: true,
          status: 'active',
          priority: 'none',
          createdAt: 1,
          repeat: 'daily',
          dueAt: 3000,
          subtasks: [{ id: 's', title: 'a', completed: false, createdAt: 3 }],
        },
      ],
    },
  ])
  const t = createTodo({ storage: orbitStorage(raw), now: () => 5000 })
  await t.ready
  expect(t.tasks.get('x').status).toBe('active')
  await t.checklist.toggle('s')
  expect((await raw.load())![0].updatedAt).toBe(5000)
  await t.tasks.complete('x')
  await t.reload()
  expect(t.checklist.list('x')[0].completed).toBe(true)
  expect(t.query()).toHaveLength(1)
  expect(t.checklist.list(t.query()[0].id)).toEqual([])
  await t.tasks.reopen('x')
  await t.tasks.complete('x')
  expect(t.getTasks()).toHaveLength(2)
})
