import { it, expect } from 'vitest'
import { detailLayout, taskSource, type EditableBoard } from '../packages/task-ui/index.js'
import { createTodo } from '../packages/todo/index.js'
import { createKanban } from '../packages/kanban/index.js'
it('positions nested details within the viewport and adapts to phones', () => {
  const opts = { width: 1400, height: 850, anchor: { left: 80, right: 340, top: 800 } }
  const first = detailLayout(opts)
  expect(first).toMatchObject({ mode: 'right', left: 352, width: 640, top: 243 })
  expect(
    detailLayout({
      ...opts,
      depth: 1,
      anchor: { left: 900, right: 1320, top: 10 },
      placement: 'right',
    }),
  ).toMatchObject({ mode: 'left', width: 580, left: 308 })
  expect(detailLayout({ ...opts, depth: 2 }).width).toBe(520)
  expect(detailLayout({ ...opts, width: 640 }).mode).toBe('center')
  expect(detailLayout({ ...opts, expanded: true }).width).toBe(1120)
  expect(detailLayout({ ...opts, width: 390 })).toMatchObject({ mode: 'sheet', width: 390 })
})
it('adapts both native sources without importing a UI framework', async () => {
  const board: EditableBoard = createKanban({
    columns: [
      { id: 'a', title: 'a' },
      { id: 'b', title: 'b' },
    ],
  })
  const todo = createTodo()
  for (const opts of [{ board }, { todo }]) {
    const model = () => taskSource(opts)
    await model().create({ title: 'A' }, 'a')
    const { id } = model().rows[0]
    await model().owner!.subtasks.create(id, { title: 'sub' })
    expect(model().children(id)).toHaveLength(1)
    const next = opts.todo ? 'completed' : 'b'
    await model().move(id, next)
    expect(model().stageOf(model().rows[0])).toBe(next)
  }
})

it('uses the configured depth of the data owner when a nested task opens directly', async () => {
  const todo = createTodo({ subtaskPolicy: { maxDepth: 1 } })
  const board = createKanban({ columns: [{ id: 'a', title: 'A' }], subtaskPolicy: { maxDepth: 1 } })
  for (const opts of [{ todo }, { board }]) {
    const read = () => taskSource(opts)
    await read().create({ title: 'root' }, 'a')
    const root = read().rows[0]
    expect(read().canAddChild(root)).toBe(true)
    await read().owner!.subtasks.create(root.id, { title: 'leaf' })
    const view = read()
    const child = view.children(root.id)[0]
    expect(view.canAddChild(child)).toBe(false)
    expect(view.parentsOf(child).map((t) => t.id)).toEqual([root.id])
    expect(view.rows).toHaveLength(1)
  }
})
