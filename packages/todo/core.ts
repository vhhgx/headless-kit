import { check } from '../shared/store.js'
import {
  priorities,
  matches,
  byPosition,
  type Task,
  type ChecklistItem,
  type Priority,
} from '../task-core/index.js'
export * from '../task-core/index.js'
export type TodoStatus = 'active' | 'completed' | 'abandoned' | 'trashed'
export interface RepeatRule {
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval?: number
  weekdays?: number[]
  monthDay?: number
  endAt?: number
}
export interface TodoList {
  id: string
  name: string
  color?: string
  position: number
  createdAt: number
  updatedAt: number
}
export interface TodoTask<M = unknown> extends Task<M> {
  listId: string
  status: TodoStatus
  pinned: boolean
  repeat?: RepeatRule
  reminderAt?: number
  dueHasTime?: boolean
  nextTaskId?: string
  previousTaskId?: string
}
export interface TodoState<M = unknown, C = unknown> {
  inboxId: string
  lists: TodoList[]
  tasks: TodoTask<M>[]
  checklist: ChecklistItem<C>[]
}
export function normalizeTodoTaskStatus(t: { status?: TodoStatus; completed?: boolean }) {
  const status = t.status ?? (t.completed ? 'completed' : 'active')
  return { status, completed: status === 'completed' }
}
export function validateRepeat(rule: RepeatRule) {
  check(['daily', 'weekly', 'monthly', 'yearly'].includes(rule.frequency), 'invalid_repeat')
  const step = rule.interval ?? 1
  check(Number.isSafeInteger(step) && step > 0, 'invalid_interval')
  if (rule.monthDay !== undefined)
    check(Number.isInteger(rule.monthDay) && rule.monthDay >= 1 && rule.monthDay <= 31, 'invalid_day')
  if (rule.weekdays !== undefined)
    check(
      rule.frequency === 'weekly' &&
        rule.weekdays.every((n) => Number.isInteger(n) && n >= 0 && n <= 6),
      'invalid_weekdays',
    )
  if (rule.endAt !== undefined) check(Number.isFinite(rule.endAt), 'invalid_end')
}
const dayIndex = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000
// Local calendar arithmetic preserves wall-clock time across DST changes.
export function nextTodoDueAt(task: Pick<TodoTask, 'dueAt' | 'repeat'>, now = Date.now()) {
  const { dueAt, repeat: r } = task
  if (dueAt === undefined || !r) return
  validateRepeat(r)
  const base = new Date(dueAt),
    target = new Date(Math.max(dueAt, now))
  check(Number.isFinite(base.getTime()) && Number.isFinite(target.getTime()), 'invalid_date')
  const interval = r.interval ?? 1
  const days = dayIndex(target) - dayIndex(base)
  const limit = r.endAt ?? Infinity
  function at(offset: number) {
    const d = new Date(base)
    d.setDate(d.getDate() + offset)
    return d.getTime()
  }
  if (r.frequency === 'weekly' && r.weekdays?.length) {
    const start = Math.floor((days + base.getDay()) / (7 * interval)) * interval * 7 - base.getDay()
    const choices = [...r.weekdays].sort((a, b) => a - b)
    for (const week of [start, start + 7 * interval]) {
      for (const day of choices) {
        const t = at(week + day)
        if (t > target.getTime()) return t <= limit ? t : undefined
      }
    }
    return
  }
  if (r.frequency === 'daily' || r.frequency === 'weekly') {
    const step = interval * (r.frequency === 'daily' ? 1 : 7)
    const offset = Math.max(1, Math.ceil(days / step)) * step
    const t = at(offset) > target.getTime() ? at(offset) : at(offset + step)
    return t <= limit ? t : undefined
  }
  const months = (target.getFullYear() - base.getFullYear()) * 12 + target.getMonth() - base.getMonth()
  const step = (r.frequency === 'monthly' ? 1 : 12) * interval
  const start = Math.max(1, Math.ceil(months / step)) * step
  for (const offset of [start, start + step]) {
    const next = new Date(base)
    next.setDate(1)
    next.setMonth(base.getMonth() + offset)
    next.setDate(
      Math.min(
        r.monthDay ?? base.getDate(),
        new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate(),
      ),
    )
    if (next > target) return next.getTime() <= limit ? next.getTime() : undefined
  }
}
export function parseTodoDueAt(date: string, time = '09:00', now = Date.now()) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time || '09:00')
  if (!match || +match[1] > 23 || +match[2] > 59) return
  const d = new Date(now)
  d.setHours(+match[1], +match[2], 0, 0)
  const offsets: Record<string, number> = { 今天: 0, 明天: 1, 后天: 2, today: 0, tomorrow: 1 }
  if (Object.hasOwn(offsets, date)) d.setDate(d.getDate() + offsets[date])
  else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    const [y, m, day] = date.split('-').map(Number)
    d.setFullYear(y, m - 1, day)
    if (d.getFullYear() !== y || d.getMonth() !== m - 1 || d.getDate() !== day) return
  }
  return d.getTime()
}
export const isCompleted = (task: TodoTask) => task.status === 'completed'
export const isActive = (task: TodoTask) => task.status === 'active'
export const isTrashed = (task: TodoTask) => task.status === 'trashed'
export const isOverdue = (task: TodoTask, now = Date.now()) =>
  isActive(task) && task.dueAt !== undefined && task.dueAt < now
export function dayEnd(time: number, offset = 0) {
  const d = new Date(time)
  d.setDate(d.getDate() + offset)
  return d.setHours(23, 59, 59, 999)
}
export type View =
  'all' | 'inbox' | 'today' | 'week' | 'next7Days' | 'overdue' | 'completed' | 'abandoned' | 'trash'
export type SortField = 'pinned' | 'priority' | 'createdAt' | 'dueAt' | 'position' | 'title'
export interface TodoQuery<M = unknown> {
  view?: View
  listId?: string
  parentId?: string | null
  status?: TodoStatus | 'any'
  showCompleted?: boolean
  search?: string
  tags?: string[]
  priority?: Priority | Priority[]
  sortBy?: SortField[]
  where?: (task: TodoTask<M>) => boolean
}
export function queryTasks<M>(state: TodoState<M>, q: TodoQuery<M> = {}, now = Date.now()) {
  const view = q.view ?? 'all'
  const status =
    view === 'trash' ? 'trashed' : view === 'completed' || view === 'abandoned' ? view : q.status
  const lists = new Map(state.lists.map((l) => [l.id, l.name]))
  const until = dayEnd(now, view === 'today' ? 0 : 7)
  return state.tasks
    .filter((t) => {
      if (
        status
          ? status !== 'any' && status !== t.status
          : !(isActive(t) || (q.showCompleted && isCompleted(t)))
      )
        return false
      if (view === 'inbox' && state.inboxId !== t.listId) return false
      if (q.listId && q.listId !== t.listId) return false
      if (q.parentId !== undefined && (t.parentId ?? null) !== q.parentId) return false
      if (view === 'overdue' && !isOverdue(t, now)) return false
      if (['today', 'week', 'next7Days'].includes(view) && (t.dueAt === undefined || t.dueAt > until))
        return false
      return matches(t, q, lists.get(t.listId)) && (!q.where || q.where(t))
    })
    .sort((a, b) => {
      for (const field of q.sortBy ?? ['pinned', 'priority', 'dueAt', 'createdAt']) {
        const diff =
          field === 'pinned'
            ? Number(b.pinned) - Number(a.pinned)
            : field === 'priority'
              ? priorities[a.priority] - priorities[b.priority]
              : field === 'title'
                ? a.title.localeCompare(b.title)
                : (a[field] ?? Infinity) - (b[field] ?? Infinity)
        if (diff) return diff
      }
      return byPosition(a, b)
    })
}
export function groupTasks<M>(
  tasks: TodoTask<M>[],
  field: 'dueDate' | 'priority' | 'list' | 'status',
  now = Date.now(),
) {
  const groups = new Map<string, TodoTask<M>[]>()
  for (const t of tasks) {
    const key =
      field === 'dueDate'
        ? t.dueAt === undefined
          ? 'undated'
          : isOverdue(t, now)
            ? 'overdue'
            : dayEnd(t.dueAt) === dayEnd(now)
              ? 'today'
              : t.dueAt < now
                ? 'past'
                : 'upcoming'
        : field === 'list'
          ? t.listId
          : t[field]
    const group = groups.get(key) ?? []
    group.push(t)
    groups.set(key, group)
  }
  return groups
}
export function reminderFor(t: TodoTask, now = Date.now()) {
  if (isActive(t) && t.reminderAt !== undefined && t.reminderAt > now)
    return { id: t.id, title: t.title, when: t.reminderAt }
}
export interface ReminderScheduler {
  schedule: (entry: NonNullable<ReturnType<typeof reminderFor>>) => void | Promise<void>
  cancel: (id: string) => void | Promise<void>
}
