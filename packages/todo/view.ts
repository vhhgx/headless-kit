import { queryTasks, progress, isCompleted, isActive, type TodoState, byPosition } from './core.js'
export function selectTodos<M, C>(state: TodoState<M, C>) {
  return {
    tasks: state.tasks,
    lists: [...state.lists].sort(byPosition),
    activeTasks: queryTasks(state),
    completedTasks: queryTasks(state, { view: 'completed' }),
    progress: progress(
      state.tasks.filter((t) => isCompleted(t) || isActive(t)),
      isCompleted,
    ),
  }
}
