import { selectBoard } from './view.js'
import type { Source } from '../shared/store.js'
import type { BoardState } from './core.js'
import { useSnapshot } from '../shared/react.js'
export function useKanban<M, C, T extends Source<BoardState<M, C>>>(
  source: Source<BoardState<M, C>> & T,
) {
  const state = useSnapshot(source)
  return { state, kanban: source, ...selectBoard(state) }
}
