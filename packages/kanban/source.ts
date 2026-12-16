import {
  moveCard,
  previewMove,
  groupCardsByColumn,
  makeTask,
  validateBoard,
  type Move,
  type Rules,
  type BoardState,
  type Card,
} from './core.js'
import type { ColumnInput } from './index.js'
export interface ExternalSource<T> {
  getCards(): readonly T[]
  subscribe(listener: () => void): () => void
  getColumnId(item: T): string
  getId(item: T): string
  getTitle(item: T): string
  getParentId?(item: T): string | undefined
  getPosition?(item: T): number
  move(id: string, target: Omit<Move, 'cardId'>, order: readonly string[]): Promise<unknown>
}
// A projection only. External order and identity are owned by the source.
export function createBoardView<T>(
  options: Rules<T> & { columns: ColumnInput[]; source: ExternalSource<T> },
) {
  const { source } = options
  function build(): BoardState<T> {
    const state = {
      revision: 0,
      checklist: [],
      columns: options.columns.map((c, i) => ({ ...c, position: c.position ?? i })),
      cards: source
        .getCards()
        .map((row, i): Card<T> => ({
          ...makeTask<T>(
            { meta: row, title: source.getTitle(row), parentId: source.getParentId?.(row) },
            0,
            source.getId(row),
            source.getPosition?.(row) ?? i,
          ),
          columnId: source.getColumnId(row),
        })),
    }
    validateBoard(state, options)
    return state
  }
  let current = build()
  const listeners = new Set<(s: BoardState<T>) => void>()
  function refresh() {
    current = build()
    listeners.forEach((fn) => fn(current))
  }
  const dispose = source.subscribe(refresh)
  return {
    getSnapshot: () => current,
    getColumns: () => groupCardsByColumn(current),
    subscribe(fn: (s: BoardState<T>) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    dispose() {
      dispose()
      listeners.clear()
    },
    previewMove: (m: Move) => previewMove(current, m, options),
    cards: {
      async move(cardId: string, target: Omit<Move, 'cardId'>) {
        const next = moveCard(current, { cardId, ...target }, options)
        const moved = next.cards.find((t) => t.id === cardId)!
        const order = next.cards
          .filter((t) => t.columnId === moved.columnId && t.parentId === moved.parentId)
          .sort((a, b) => a.position - b.position)
          .map((t) => t.id)
        await source.move(cardId, target, order)
      },
    },
  }
}
