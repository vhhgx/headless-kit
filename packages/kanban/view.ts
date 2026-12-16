import { groupCardsByColumn, type BoardState } from './core.js'
export function selectBoard<M, C>(state: BoardState<M, C>) {
  return { columns: groupCardsByColumn(state), cards: state.cards, revision: state.revision }
}
