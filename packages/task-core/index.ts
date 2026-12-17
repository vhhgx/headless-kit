import { check, title, uuid, createStore } from '../shared/store.js'
export { KitError } from '../shared/store.js'
export type Priority = 'none' | 'low' | 'medium' | 'high'
export const priorities = { high: 0, medium: 1, low: 2, none: 3 }
export interface Task<M = unknown> {
  id: string
  title: string
  description?: string
  parentId?: string
  tags: string[]
  priority: Priority
  position: number
  dueAt?: number
  createdAt: number
  updatedAt: number
  completedAt?: number
  meta?: M
}
export type TaskInput<M> = Pick<Task<M>, 'title'> &
  Partial<Pick<Task<M>, 'id' | 'description' | 'parentId' | 'priority' | 'dueAt' | 'tags' | 'meta'>>
export interface ChecklistItem<M = unknown> {
  id: string
  taskId: string
  title: string
  completed: boolean
  position: number
  createdAt: number
  completedAt?: number
  meta?: M
}
export interface Environment {
  now?: () => number
  id?: () => string
}
export const DEFAULT_MAX_DEPTH = 2
export interface SubtaskPolicy {
  /** Number of edges below a root task. A root is at depth 0. */
  maxDepth?: number
  completeChildrenWithParent?: boolean
  completeParentWhenAllDone?: boolean
}
export function tags(input: string[] = []) {
  return [...new Set(input.map((tag) => tag.trim()).filter(Boolean))]
}
export function makeTask<M>(input: TaskInput<M>, now: number, id: string, position: number): Task<M> {
  return {
    id: input.id ?? id,
    title: title(input.title),
    parentId: input.parentId,
    description: input.description,
    priority: input.priority ?? 'none',
    tags: tags(input.tags),
    meta: input.meta,
    dueAt: input.dueAt,
    position,
    createdAt: now,
    updatedAt: now,
  }
}
type Identified = { id: string }
type Node = Identified & { parentId?: string }
export function find<T extends Identified>(items: readonly T[], id: string) {
  const item = items.find((t) => t.id === id)
  check(item, 'not_found', 'Unknown id: ' + id)
  return item
}
export function unique(items: readonly Identified[]) {
  const ids = new Set<string>()
  for (const { id } of items) {
    check(typeof id === 'string' && id.trim() && !ids.has(id), 'invalid_id')
    ids.add(id)
  }
}
export function ancestors<T extends Node>(items: readonly T[], id: string) {
  const byId = new Map(items.map((t) => [t.id, t]))
  let node = byId.get(id)
  check(node, 'not_found')
  const result: T[] = []
  const seen = new Set([id])
  while (node.parentId !== undefined) {
    check(!seen.has(node.parentId), 'cycle')
    seen.add(node.parentId)
    node = byId.get(node.parentId)
    check(node, 'missing_parent')
    result.push(node)
  }
  return result
}
export function subtaskDepthLimit(value = DEFAULT_MAX_DEPTH) {
  check(Number.isSafeInteger(value) && value >= 0, 'invalid_max_depth')
  return value
}

// Apply the default to new edges only. Older snapshots may contain deeper branches.
export function checkTaskPlacement(
  items: readonly Node[],
  parentId: string | undefined,
  maxDepth: number,
  movingId?: string,
) {
  if (parentId === undefined) return
  const path = ancestors(items, parentId)
  if (movingId !== undefined)
    check(parentId !== movingId && !path.some((t) => t.id === movingId), 'cycle')
  let depth = path.length + 1
  check(depth <= maxDepth, 'max_depth')
  if (movingId === undefined) return
  const groups = new Map<string, string[]>()
  for (const item of items) {
    if (item.parentId === undefined) continue
    const group = groups.get(item.parentId) ?? []
    group.push(item.id)
    groups.set(item.parentId, group)
  }
  let level = groups.get(movingId) ?? []
  while (level.length) {
    check(++depth <= maxDepth, 'max_depth')
    level = level.flatMap((id) => groups.get(id) ?? [])
  }
}
export function validateTasks(tasks: Task[], items: ChecklistItem[], maxDepth = 64) {
  unique(tasks)
  unique(items)
  const parents = new Map(tasks.map((t) => [t.id, t]))
  const depths = new Map<string, number>()
  for (const t of tasks) {
    title(t.title)
    check(Object.hasOwn(priorities, t.priority), 'invalid_priority')
    check(t.dueAt === undefined || Number.isFinite(t.dueAt), 'invalid_due')
    const path: Task[] = []
    let node: Task | undefined = t
    while (node && !depths.has(node.id)) {
      check(!path.includes(node), 'cycle')
      path.push(node)
      if (node.parentId === undefined) {
        node = undefined
        break
      }
      node = parents.get(node.parentId)
      check(node, 'missing_parent')
    }
    let depth = node ? depths.get(node.id)! : -1
    for (const entry of path.reverse()) depths.set(entry.id, ++depth)
    check(depth <= maxDepth, 'max_depth')
  }
  for (const c of items) {
    title(c.title)
    check(parents.has(c.taskId), 'missing_task')
  }
}
export const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position
export function nextPosition(items: { position: number }[]) {
  return items.reduce((max, t) => Math.max(max, t.position), 0) + 1024
}
export function place<T extends Identified & { position: number }>(
  items: T[],
  id: string,
  beforeId?: string,
) {
  const moving = find(items, id)
  const ordered = items.filter((i) => i !== moving).sort(byPosition)
  check(beforeId !== id, 'self_anchor')
  const at = beforeId === undefined ? ordered.length : ordered.findIndex((i) => i.id === beforeId)
  check(at >= 0, 'invalid_anchor')
  ordered.splice(at, 0, moving)
  ordered.forEach((item, index) => {
    item.position = (index + 1) * 1024
  })
  return ordered
}
export function progress<T>(items: readonly T[], done: (item: T) => boolean) {
  const total = items.length,
    completed = items.filter(done).length
  return { total, completed, percent: total ? Math.round((completed * 100) / total) : 0 }
}
export type Tree<T> = T & { children: Tree<T>[] }
export function hierarchy<T extends Node & { position: number }>(
  read: () => T[],
  done: (item: T) => boolean,
) {
  const getChildren = (id?: string) =>
    read()
      .filter((t) => t.parentId === id)
      .sort(byPosition)
  function getTree(parentId?: string): Tree<T>[] {
    const groups = new Map<string | undefined, T[]>()
    for (const item of [...read()].sort(byPosition)) {
      const entries = groups.get(item.parentId) ?? []
      entries.push(item)
      groups.set(item.parentId, entries)
    }
    const build = (id?: string): Tree<T>[] =>
      (groups.get(id) ?? []).map((item) => ({ ...item, children: build(item.id) }))
    return build(parentId)
  }
  return {
    getChildren,
    getTree,
    getAncestors: (id: string) => ancestors(read(), id),
    getParent: (id: string) => ancestors(read(), id)[0],
    getDescendants(id: string) {
      const result: T[] = []
      const stack = getChildren(id).reverse()
      while (stack.length) {
        const node = stack.pop()!
        result.push(node)
        stack.push(...getChildren(node.id).reverse())
      }
      return result
    },
    getProgress: (id: string) => progress(getChildren(id), done),
  }
}
export function checklistApi<M>(
  read: () => ChecklistItem<M>[],
  write: <R>(fn: (items: ChecklistItem<M>[]) => R) => Promise<R>,
  env: Environment = {},
) {
  const now = env.now ?? Date.now,
    id = env.id ?? uuid
  const list = (taskId: string) =>
    read()
      .filter((c) => c.taskId === taskId)
      .sort(byPosition)
  function update(
    itemId: string,
    patch: Partial<Pick<ChecklistItem<M>, 'title' | 'completed' | 'meta'>>,
    toggle = false,
  ) {
    return write((items) => {
      const c = find(items, itemId)
      if (patch.title !== undefined) c.title = title(patch.title)
      if ('meta' in patch) c.meta = patch.meta
      const completed = toggle ? !c.completed : patch.completed
      if (completed !== undefined && completed !== c.completed) {
        c.completed = completed
        c.completedAt = completed ? now() : undefined
      }
      return c
    })
  }
  return {
    list,
    update,
    getProgress: (taskId: string) => progress(list(taskId), (c) => c.completed),
    add(taskId: string, input: string | { title: string; meta?: M; completed?: boolean }) {
      const data = typeof input === 'string' ? { title: input } : input
      return write((items) => {
        const time = now()
        const item = {
          title: title(data.title),
          id: id(),
          taskId,
          position: nextPosition(items),
          createdAt: time,
          completed: data.completed ?? false,
          completedAt: data.completed ? time : undefined,
          meta: data.meta,
        }
        items.push(item)
        unique(items)
        return item
      })
    },
    toggle: (itemId: string) => update(itemId, {}, true),
    rename: (itemId: string, value: string) => update(itemId, { title: value }),
    remove: (itemId: string) =>
      write((items) => {
        items.splice(items.indexOf(find(items, itemId)), 1)
      }),
    reorder: (itemId: string, beforeId?: string) =>
      write((items) =>
        place(
          items.filter((c) => c.taskId === find(items, itemId).taskId),
          itemId,
          beforeId,
        ),
      ),
  }
}
export function createChecklist<M = unknown>(env: Environment = {}) {
  const store = createStore<ChecklistItem<M>[]>([])
  const api = checklistApi(store.getSnapshot, store.change, env)
  return {
    ...api,
    subscribe: store.subscribe,
    getSnapshot: store.getSnapshot,
    add: (item: Parameters<typeof api.add>[1]) => api.add('root', item),
    list: () => api.list('root'),
    progress: () => api.getProgress('root'),
  }
}
export function matches(
  task: Task,
  query: { search?: string; tags?: string[]; priority?: Priority | Priority[] },
  extra = '',
) {
  const p = query.priority
  const text = [task.title, task.description, ...task.tags, extra].join(' ').toLowerCase()
  return (
    (!p || (Array.isArray(p) ? p.includes(task.priority) : p === task.priority)) &&
    (!query.tags || query.tags.every((t) => task.tags.includes(t))) &&
    text.includes((query.search ?? '').trim().toLowerCase())
  )
}
