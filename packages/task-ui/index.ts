import { DEFAULT_MAX_DEPTH, type Task, type Priority, type ChecklistItem } from '../task-core/index.js'

export type Placement = 'auto' | 'left' | 'right' | 'center'
export interface Anchor {
  left: number
  right: number
  top: number
}
export interface DetailOptions {
  width: number
  height: number
  anchor?: Anchor
  depth?: number
  expanded?: boolean
  placement?: Placement
  preferredWidth?: number
}
export function detailLayout({
  width,
  height,
  anchor,
  depth = 0,
  expanded,
  placement = 'auto',
  preferredWidth,
}: DetailOptions) {
  const gap = 12
  const available = Math.max(0, width - 2 * gap)
  if (width <= 620)
    return { mode: 'sheet', width, left: 0, maxHeight: Math.round(height * 0.88) } as const
  const desired = preferredWidth ?? (depth === 0 ? 640 : depth === 1 ? 580 : 520)
  const right = anchor ? width - anchor.right - 2 * gap : 0
  const left = anchor ? anchor.left - 2 * gap : 0
  const side = placement === 'auto' ? (right >= desired || right >= left ? 'right' : 'left') : placement
  const fit = side === 'right' ? right : left
  if (expanded || !anchor || side === 'center' || Math.max(right, left) < 360) {
    const w = Math.min(available, expanded ? 1120 : desired)
    return {
      mode: expanded ? 'expanded' : 'center',
      width: w,
      left: (width - w) / 2,
      maxHeight: Math.max(0, height - 36),
    } as const
  }
  const useRight = fit < 360 ? right > left : side === 'right'
  const w = Math.min(desired, useRight ? right : left)
  const maxHeight = Math.min(Math.round(height * 0.7), Math.max(0, height - 2 * gap))
  const top = Math.max(gap, Math.min(anchor.top, height - maxHeight - gap))
  return {
    mode: useRight ? 'right' : 'left',
    left: useRight ? anchor.right + gap : anchor.left - gap - w,
    top,
    width: w,
    maxHeight,
  } as const
}

export type TaskRow = Task & { status?: string; columnId?: string; archivedAt?: number }
export interface Fields {
  title: string
  description?: string
  tags?: string[]
  priority?: Priority
  dueAt?: number
}
type Write = Promise<unknown>
interface Operations {
  update(id: string, patch: Partial<Fields>): Write
  remove(id: string): Write
}
interface Source {
  subscribe(listener: () => void): () => void
}
interface Children {
  subtasks: {
    readonly maxDepth?: number
    create(id: string, fields: Fields): Write
    getChildren(id: string): TaskRow[]
  }
  checklist: {
    list(id: string): ChecklistItem[]
    add(id: string, title: string): Write
    toggle(id: string): Write
    rename(id: string, title: string): Write
    remove(id: string): Write
  }
}
export interface TodoSource extends Source, Children {
  getTasks(): readonly TaskRow[]
  tasks: Operations & {
    create(fields: Fields & { status?: 'active' | 'completed' }): Write
    toggle(id: string): Write
  }
}
export interface BoardSource extends Source {
  getColumns(): { id: string; title: string; cards: TaskRow[] }[]
  cards: { move(id: string, target: { toColumnId: string; beforeCardId?: string }): Write }
}
export interface EditableBoard extends BoardSource, Children {
  getSnapshot(): { cards: TaskRow[] }
  cards: BoardSource['cards'] & Operations & { create(input: Fields & { columnId: string }): Write }
}
export interface TaskOptions {
  todo?: TodoSource
  board?: BoardSource
  /** Projected boards delegate creation to their owner. */
  createTask?: (fields: Fields, columnId: string) => Write
}
export const todoStages = [
  { id: 'active', title: '未完成' },
  { id: 'completed', title: '已完成' },
]
export function taskSource({ todo, board, createTask }: TaskOptions) {
  const native = board && 'subtasks' in board ? (board as EditableBoard) : undefined
  const owner = todo ?? native
  const ops = todo?.tasks ?? native?.cards
  const columns = board?.getColumns()
  const tasks =
    todo?.getTasks() ?? native?.getSnapshot().cards ?? columns?.flatMap((c) => c.cards) ?? []
  const visible = (t: TaskRow) =>
    t.archivedAt === undefined && (!t.status || ['active', 'completed'].includes(t.status))
  const byId = new Map(tasks.filter(visible).map((t) => [t.id, t]))
  const stage = new Map(columns?.flatMap((c) => c.cards.map((t) => [t.id, c.id] as const)))
  // Index once per snapshot render. Keep root tasks separate for board counts.
  const groups = new Map<string | undefined, TaskRow[]>()
  for (const t of byId.values()) {
    const group = groups.get(t.parentId) ?? []
    group.push(t)
    groups.set(t.parentId, group)
  }
  for (const group of groups.values()) group.sort((a, b) => a.position - b.position)
  const rows = groups.get(undefined) ?? []
  const maxDepth = owner?.subtasks.maxDepth ?? DEFAULT_MAX_DEPTH
  // Actual ancestry is independent of how many detail windows are open.
  function parentsOf(task: TaskRow) {
    const result: TaskRow[] = []
    let parent = task.parentId
    while (parent !== undefined && result.length < byId.size) {
      const row = byId.get(parent)
      if (!row) break
      result.push(row)
      parent = row.parentId
    }
    return result.reverse()
  }
  function canAddChild(task: TaskRow) {
    const path = parentsOf(task)
    return path.length < maxDepth && (path[0] ?? task).parentId === undefined
  }
  function move(id: string, toColumnId: string, beforeCardId?: string) {
    if (board && !(todo && byId.get(id)?.parentId))
      return board.cards.move(id, { toColumnId, beforeCardId })
    if (todo && byId.get(id)?.status !== toColumnId) return todo.tasks.toggle(id)
    return Promise.resolve()
  }
  function create(fields: Fields, columnId: string) {
    if (createTask) return createTask(fields, columnId)
    if (todo)
      return todo.tasks.create({ ...fields, status: columnId === 'completed' ? 'completed' : 'active' })
    if (native) return native.cards.create({ ...fields, columnId })
    throw Error('Provide createTask for projected boards')
  }
  return {
    todo,
    owner,
    ops,
    columns,
    rows,
    byId,
    create,
    move,
    maxDepth,
    canAddChild,
    parentsOf,
    children: (id: string) => groups.get(id) ?? [],
    stageOf: (t: TaskRow) => stage.get(t.id) ?? t.columnId ?? t.status ?? 'active',
    stages: (t?: TaskRow) => (t?.parentId ? (todo ? todoStages : []) : (columns ?? todoStages)),
  }
}
export type TaskSource = ReturnType<typeof taskSource>
export function dateInput(ms?: number) {
  if (ms === undefined) return ''
  const date = new Date(ms)
  return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
