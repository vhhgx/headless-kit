import { it, expect, vi } from 'vitest'
import { createKanban } from '../packages/kanban/index.js'
const columns = [
  { id: 'in', title: 'in' },
  { id: 'done', title: 'done', limit: 1 },
]
it('keeps descendants together, enforces WIP and restores history', async () => {
  const k = createKanban({ columns })
  const a = await k.cards.create({ columnId: 'in', title: 'root' })
  const b = await k.subtasks.create(a.id, { title: 'child' })
  const x = await k.cards.create({ columnId: 'in', title: 'other' })
  await k.checklist.add(b.id, 'note')
  await expect(k.cards.move(b.id, { toColumnId: 'done' })).rejects.toThrow('child_locked')
  expect(k.getAllowedTargets(a.id)).toEqual(['done'])
  await k.cards.move(a.id, { toColumnId: 'done' })
  expect(k.subtasks.getProgress(a.id).percent).toBe(100)
  expect(k.getColumns()[1].cards).toHaveLength(1)
  expect(k.canMove(x.id, 'done')).toBe(false)
  await expect(k.cards.move(x.id, { toColumnId: 'done' })).rejects.toThrow('wip_limit')
  await k.cards.archive(a.id)
  await expect(k.cards.update(a.id, { title: 'bad' })).rejects.toThrow('archived')
  await k.cards.restore(a.id)
  await k.cards.remove(a.id)
  expect(k.getSnapshot().checklist).toHaveLength(0)
  await k.undo()
  expect(k.getCard(b.id).columnId).toBe('done')
  await k.redo()
  expect(k.stats().total).toBe(1)
})
it('manages columns, anchors, tags and lanes', async () => {
  const k = createKanban({ columns })
  await k.columns.create({ id: 'qa', title: 'QA' })
  await k.columns.reorder('qa', 'done')
  expect(k.getColumns()[1].id).toBe('qa')
  await k.columns.update('qa', { title: 'Testing' })
  await k.columns.remove('qa')
  const a = await k.cards.create({ columnId: 'in', title: 'first' })
  const b = await k.cards.create({ columnId: 'in', title: 'second' })
  await k.cards.reorder(b.id, { beforeCardId: a.id })
  await k.cards.update(b.id, { priority: 'high', tags: ['x'] })
  expect(k.getCards()[0].id).toBe(b.id)
  expect(k.query({ tags: ['x'] })).toHaveLength(1)
  expect(k.swimlanes((c) => c.priority)).toHaveLength(2)
})
it('rolls back remote conflicts before processing next operation', async () => {
  const s = createKanban({ columns }).getSnapshot()
  const execute = vi
    .fn()
    .mockRejectedValueOnce(Error('conflict'))
    .mockImplementation(async (cmd) => cmd.proposed)
  const k = createKanban({ columns, transport: { load: async () => s, execute } })
  await k.ready
  const states: number[] = []
  k.subscribe((s) => states.push(s.cards.length))
  await Promise.allSettled(['one', 'two'].map((title) => k.cards.create({ columnId: 'in', title })))
  expect(states).toEqual([1, 0, 1, 1])
  expect(k.getCards()[0].title).toBe('two')
  expect(execute.mock.calls[1][0].expectedRevision).toBe(0)
})
it('deduplicates in-flight and completed moves with caller ids', async () => {
  const k = createKanban({ columns, cards: [{ id: 'one', title: 'one', columnId: 'in' }] })
  const move = () => k.cards.move('one', { toColumnId: 'done', requestId: 'abc' })
  await Promise.all([move(), move()])
  await move()
  expect(k.history()).toHaveLength(1)
  await expect(k.cards.move('one', { toColumnId: 'in', requestId: 'abc' })).rejects.toThrow('conflict')
})
it('preserves independently archived children across a parent restore', async () => {
  const k = createKanban({ columns, cards: [{ id: 'a', title: 'a', columnId: 'in' }] })
  const b = await k.subtasks.create('a', { title: 'child' })
  await k.cards.archive(b.id)
  await k.cards.archive('a')
  await expect(k.checklist.add('a', 'late')).rejects.toThrow('archived')
  await k.cards.restore('a')
  expect(k.subtasks.getChildren('a')).toEqual([])
  await k.cards.restore(b.id)
  expect(k.subtasks.getChildren('a')).toHaveLength(1)
})
it('enforces workflow rules on independent subtasks even when parent following is disabled', async () => {
  const board = createKanban({
    columns,
    subtaskPolicy: { followParentColumn: false, allowIndependentMove: true },
    transitions: { in: ['done'], done: [] },
  })
  const root = await board.cards.create({ columnId: 'in', title: 'work' })
  const child = await board.subtasks.create(root.id, { title: 'testing' })
  await board.subtasks.move(child.id, { toColumnId: 'done' })
  expect(board.getCard(root.id).columnId).toBe('in')
  expect(board.previewMove({ cardId: child.id, toColumnId: 'in' }).allowed).toBe(false)
  expect(board.subtasks.getProgress(root.id).percent).toBe(100)
})
it('holds pushed revisions until rollback finishes and ignores old snapshots', async () => {
  const base = createKanban({ columns }).getSnapshot()
  let receive!: (snapshot: typeof base) => void
  const dispose = vi.fn()
  const b = createKanban({
    columns,
    transport: {
      load: async () => base,
      subscribe(fn) {
        receive = fn
        return dispose
      },
      async execute() {
        receive({ ...base, revision: 3 })
        receive({ ...base, revision: 2 })
        throw Error('conflict')
      },
    },
  })
  await b.ready
  await expect(b.cards.create({ title: 'race', columnId: 'in' })).rejects.toThrow('conflict')
  await b.reload()
  expect(b.getSnapshot().revision).toBe(3)
  expect(b.getCards()).toHaveLength(0)
  b.dispose()
  expect(dispose).toHaveBeenCalledOnce()
})
