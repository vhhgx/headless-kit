import {
  makeTask,
  normalizeTodoTaskStatus,
  byPosition,
  type TodoStatus,
  type TodoState,
  type Priority,
  type RepeatRule,
  type TodoTask,
} from './core.js'
import type { StorageAdapter } from './storage.js'
export interface OrbitTask {
  id: string
  title: string
  completed: boolean
  createdAt: number
  completedAt?: number
  status?: TodoStatus
  priority: Priority
  notes?: string
  tags?: string[]
  isPinned?: boolean
  dueAt?: number
  dueHasTime?: boolean
  reminderAt?: number
  repeat?: 'none' | 'daily' | 'weekly' | 'monthly'
  subtasks?: Array<{
    id: string
    title: string
    completed: boolean
    createdAt: number
    completedAt?: number
  }>
  // Additional, backward-compatible fields retain hierarchy and recurrence links.
  kit?: Pick<TodoTask, 'parentId' | 'nextTaskId' | 'previousTaskId' | 'repeat' | 'meta' | 'updatedAt'>
}
export interface OrbitList {
  id: string
  name: string
  color: string
  createdAt: number
  updatedAt: number
  tasks: OrbitTask[]
}
export function importOrbit(lists: OrbitList[]): TodoState {
  const result: TodoState = { inboxId: lists[0]?.id ?? 'inbox', lists: [], tasks: [], checklist: [] }
  if (!lists.length)
    result.lists.push({ id: 'inbox', name: '收集箱', position: 1024, createdAt: 0, updatedAt: 0 })
  for (const [i, l] of lists.entries()) {
    const { tasks, ...info } = l
    result.lists.push({ ...info, position: (i + 1) * 1024 })
    for (const [j, t] of tasks.entries()) {
      const { status, completed } = normalizeTodoTaskStatus(t)
      const repeat: RepeatRule | undefined =
        t.kit?.repeat ?? (t.repeat && t.repeat !== 'none' ? { frequency: t.repeat } : undefined)
      result.tasks.push({
        ...makeTask(t, t.createdAt, t.id, (j + 1) * 1024),
        ...t.kit,
        listId: l.id,
        description: t.notes,
        repeat,
        status,
        completedAt: completed ? t.completedAt : undefined,
        pinned: t.isPinned ?? false,
        dueHasTime: t.dueHasTime,
        reminderAt: t.reminderAt,
      })
      for (const [k, c] of (t.subtasks ?? []).entries())
        result.checklist.push({ ...c, taskId: t.id, position: (k + 1) * 1024 })
    }
  }
  return result
}
export function exportOrbit(s: TodoState): OrbitList[] {
  return [...s.lists]
    .sort(byPosition)
    .sort((a, b) => Number(b.id === s.inboxId) - Number(a.id === s.inboxId))
    .map((l) => ({
      id: l.id,
      name: l.name,
      color: l.color ?? '#6f8fae',
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
      tasks: s.tasks
        .filter((t) => t.listId === l.id)
        .sort(byPosition)
        .map((t) => ({
          id: t.id,
          title: t.title,
          createdAt: t.createdAt,
          completedAt: t.completedAt,
          completed: t.status === 'completed',
          status: t.status,
          priority: t.priority,
          notes: t.description,
          tags: t.tags,
          isPinned: t.pinned,
          dueAt: t.dueAt,
          dueHasTime: t.dueHasTime,
          reminderAt: t.reminderAt,
          repeat: t.repeat && t.repeat.frequency !== 'yearly' ? t.repeat.frequency : 'none',
          kit: {
            parentId: t.parentId,
            meta: t.meta,
            repeat: t.repeat,
            previousTaskId: t.previousTaskId,
            nextTaskId: t.nextTaskId,
            updatedAt: t.updatedAt,
          },
          subtasks: s.checklist
            .filter((c) => c.taskId === t.id)
            .sort(byPosition)
            .map((c) => ({
              id: c.id,
              title: c.title,
              completed: c.completed,
              createdAt: c.createdAt,
              completedAt: c.completedAt,
            })),
        })),
    }))
}
export function orbitStorage(resources: StorageAdapter<OrbitList[]>): StorageAdapter<TodoState> {
  return {
    async load() {
      const lists = await resources.load()
      return lists ? importOrbit(lists) : null
    },
    save: (s) => resources.save(exportOrbit(s)),
  }
}
