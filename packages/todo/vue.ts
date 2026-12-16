import { selectTodos } from './view.js'
import type { Source } from '../shared/store.js'
import type { TodoState } from './core.js'
import { computed } from 'vue'
import { useSnapshot } from '../shared/vue.js'
export function useTodo<M, C, T extends Source<TodoState<M, C>>>(source: Source<TodoState<M, C>> & T) {
  const state = useSnapshot(source)
  const view = computed(() => selectTodos(state.value))
  return {
    state,
    todo: source,
    tasks: computed(() => view.value.tasks),
    lists: computed(() => view.value.lists),
    activeTasks: computed(() => view.value.activeTasks),
    completedTasks: computed(() => view.value.completedTasks),
    progress: computed(() => view.value.progress),
  }
}
