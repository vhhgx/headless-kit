import { it, expect } from 'vitest'
import { makeTask, moveCard, previewMove, groupCardsByColumn } from '../packages/kanban/core.js'
const base = {
  columns: ['a', 'b'].map((id, i) => ({ id, title: id, position: i })),
  cards: ['x', 'y', 'z'].map((id, i) => ({
    ...makeTask({ title: id }, 0, id, i),
    columnId: i ? 'b' : 'a',
  })),
  revision: 1,
  checklist: [],
}
const move = { cardId: 'x', toColumnId: 'b', beforeCardId: 'y' }
it('previews and executes identical anchor semantics without mutation', () => {
  const s = moveCard(base, move)
  expect(groupCardsByColumn(s)[1].cards.map((t) => t.id)).toEqual(['x', 'y', 'z'])
  expect(base.cards[0].columnId).toBe('a')
  expect(previewMove(s, { ...move, beforeCardId: 'z' })).toMatchObject({
    allowed: true,
    index: 1,
    reorder: true,
  })
  for (const beforeCardId of ['missing', 'x']) {
    const bad = { ...move, beforeCardId }
    expect(previewMove(base, bad).allowed).toBe(false)
    expect(() => moveCard(base, bad)).toThrow()
  }
})
it('requires explicit transitions and guard approval', () => {
  expect(() => moveCard(base, move, { transitions: { a: [] } })).toThrow('transition')
  expect(
    previewMove(base, move, {
      guards: { canMove: () => ({ allowed: false, reason: 'approval needed' }) },
    }),
  ).toMatchObject({ allowed: false, reason: 'approval needed' })
})
