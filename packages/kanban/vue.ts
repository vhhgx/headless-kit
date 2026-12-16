import { selectBoard } from './view.js'
import type { Source } from '../shared/store.js'
import type { BoardState } from './core.js'
import { computed } from 'vue'
import { useSnapshot } from '../shared/vue.js'
export function useKanban<M, C, T extends Source<BoardState<M, C>>>(
  source: Source<BoardState<M, C>> & T,
) {
  const state = useSnapshot(source)
  const view = computed(() => selectBoard(state.value))
  return {
    state,
    kanban: source,
    columns: computed(() => view.value.columns),
    cards: computed(() => view.value.cards),
    revision: computed(() => view.value.revision),
  }
}
