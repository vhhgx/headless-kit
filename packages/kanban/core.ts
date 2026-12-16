import { check, KitError, title } from '../shared/store.js'
import {
  find,
  byPosition,
  place,
  hierarchy,
  unique,
  validateTasks,
  type Task,
  type ChecklistItem,
  type SubtaskPolicy,
} from '../task-core/index.js'
export * from '../task-core/index.js'
export interface Column {
  id: string
  title: string
  position: number
  limit?: number
  color?: string
}
export interface Card<M = unknown> extends Task<M> {
  columnId: string
  archivedAt?: number
  archivedBy?: string
}
export interface BoardState<M = unknown, C = unknown> {
  columns: Column[]
  cards: Card<M>[]
  checklist: ChecklistItem<C>[]
  revision: number
}
export interface Move {
  cardId: string
  toColumnId: string
  beforeCardId?: string
}
export interface GuardInput<M> extends Move {
  card: Card<M>
  fromColumnId: string
  column: Column
  reorder: boolean
}
export type Decision = boolean | { allowed: boolean; reason?: string }
export interface Rules<M = unknown> {
  transitions?: Record<string, readonly string[]>
  guards?: { canMove?: (input: GuardInput<M>) => Decision }
  subtaskPolicy?: Pick<SubtaskPolicy, 'maxDepth'> & {
    followParentColumn?: boolean
    allowIndependentMove?: boolean
  }
}
export type Preview =
  | { allowed: false; reason: string; code: string }
  | { allowed: true; index: number; fromColumnId: string; toColumnId: string; reorder: boolean }
export const active = <M>(c: Card<M>) => c.archivedAt === undefined
export function validateBoard<M>(s: BoardState<M>, rules: Rules<M> = {}) {
  check(Number.isSafeInteger(s.revision) && s.revision >= 0, 'invalid_revision')
  unique(s.columns)
  validateTasks(s.cards, s.checklist, rules.subtaskPolicy?.maxDepth)
  for (const column of s.columns) {
    title(column.title)
    if (column.limit !== undefined) {
      check(Number.isInteger(column.limit) && column.limit >= 0, 'invalid_limit')
      check(
        s.cards.filter((c) => active(c) && !c.parentId && c.columnId === column.id).length <=
          column.limit,
        'wip_limit',
      )
    }
  }
  const map = new Map(s.cards.map((t) => [t.id, t]))
  for (const card of s.cards) {
    find(s.columns, card.columnId)
    if (card.parentId) {
      const parent = map.get(card.parentId)!
      if (active(card)) check(active(parent), 'archived_parent')
      if (rules.subtaskPolicy?.followParentColumn !== false)
        check(card.columnId === parent.columnId, 'parent_column')
    }
  }
}
function plan<M>(state: BoardState<M>, move: Move, rules: Rules<M>) {
  const card = find(state.cards, move.cardId)
  const column = find(state.columns, move.toColumnId)
  const reorder = card.columnId === column.id
  check(active(card), 'archived')
  if (!reorder) {
    if (card.parentId)
      check(
        rules.subtaskPolicy?.allowIndependentMove && rules.subtaskPolicy.followParentColumn === false,
        'child_locked',
      )
    if (rules.transitions)
      check(
        Object.hasOwn(rules.transitions, card.columnId) &&
          rules.transitions[card.columnId].includes(column.id),
        'invalid_transition',
      )
  }
  const siblings = state.cards
    .filter(
      (c) => active(c) && c.parentId === card.parentId && c.id !== card.id && c.columnId === column.id,
    )
    .sort(byPosition)
  if (!card.parentId && !reorder && column.limit !== undefined)
    check(siblings.length < column.limit, 'wip_limit')
  check(move.beforeCardId !== card.id, 'self_anchor')
  const index =
    move.beforeCardId === undefined
      ? siblings.length
      : siblings.findIndex((c) => c.id === move.beforeCardId)
  check(index >= 0, 'invalid_anchor')
  const decision =
    rules.guards?.canMove?.({
      ...move,
      card: structuredClone(card),
      column: { ...column },
      fromColumnId: card.columnId,
      reorder,
    }) ?? true
  if (typeof decision === 'boolean') check(decision, 'guard_rejected')
  else check(decision.allowed, 'guard_rejected', decision.reason)
  return { allowed: true as const, index, fromColumnId: card.columnId, toColumnId: column.id, reorder }
}
export function previewMove<M>(state: BoardState<M>, move: Move, rules: Rules<M> = {}): Preview {
  try {
    return plan(state, move, rules)
  } catch (error) {
    if (error instanceof KitError) return { allowed: false, code: error.code, reason: error.message }
    throw error
  }
}
export const canMoveCard = <M>(state: BoardState<M>, move: Move, rules: Rules<M> = {}) =>
  previewMove(state, move, rules).allowed
export function moveCard<M, C>(
  state: BoardState<M, C>,
  move: Move,
  rules: Rules<M> = {},
  now = Date.now(),
): BoardState<M, C> {
  const { reorder } = plan(state, move, rules)
  const next = structuredClone(state)
  const card = find(next.cards, move.cardId)
  const affected = [card]
  if (!reorder && rules.subtaskPolicy?.followParentColumn !== false)
    affected.push(
      ...hierarchy(
        () => next.cards,
        () => false,
      ).getDescendants(card.id),
    )
  for (const c of affected) {
    c.columnId = move.toColumnId
    c.updatedAt = now
  }
  const siblings = next.cards.filter(
    (c) => active(c) && c.parentId === card.parentId && c.columnId === card.columnId,
  )
  place(siblings, card.id, move.beforeCardId)
  next.revision++
  validateBoard(next, rules)
  return next
}
export function groupCardsByColumn<M>(state: Pick<BoardState<M>, 'columns' | 'cards'>) {
  return [...state.columns].sort(byPosition).map((c) => ({
    ...c,
    cards: state.cards
      .filter((item) => active(item) && !item.parentId && item.columnId === c.id)
      .sort(byPosition),
  }))
}
