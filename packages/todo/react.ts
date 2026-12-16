import { selectTodos } from './view.js'
import type { Source } from '../shared/store.js'
import type { TodoState } from './core.js'
import { useSnapshot } from '../shared/react.js'
export function useTodo<M, C, T extends Source<TodoState<M, C>>>(source: Source<TodoState<M, C>> & T) {
  const state = useSnapshot(source)
  return { state, todo: source, ...selectTodos(state) }
}
