import { check, createStore, events, title, uuid } from '../shared/store.js'
import type { StorageAdapter } from './storage.js'
import {
  checklistApi,
  checkTaskPlacement,
  subtaskDepthLimit,
  find,
  hierarchy,
  tags,
  validateTasks,
  unique,
  place,
  makeTask,
  nextPosition,
  byPosition,
  queryTasks,
  groupTasks,
  nextTodoDueAt,
  validateRepeat,
  isCompleted,
  progress,
  reminderFor,
  type TodoQuery,
  type TodoState,
  type TodoTask,
  type TaskInput,
  type TodoStatus,
  type ReminderScheduler,
  type SubtaskPolicy,
  type Environment,
  type TodoList,
  type View,
} from './core.js'
export * from './core.js'
export type { StorageAdapter }
export type CreateTask<M = unknown> = TaskInput<M> &
  Partial<Pick<TodoTask<M>, 'listId' | 'status' | 'repeat' | 'reminderAt' | 'pinned' | 'dueHasTime'>>
export type TaskPatch<M> = Partial<Omit<CreateTask<M>, 'id' | 'parentId' | 'listId'>>
export interface TodoOptions<M = unknown, C = unknown> extends Environment {
  initialState?: Partial<Omit<TodoState<M, C>, 'lists' | 'tasks'>> & {
    lists?: (Pick<TodoList, 'id' | 'name'> & Partial<TodoList>)[]
    tasks?: (Pick<TodoTask<M>, 'title'> & Partial<TodoTask<M>>)[]
  }
  storage?: StorageAdapter<TodoState<M, C>>
  scheduler?: ReminderScheduler
  subtaskPolicy?: SubtaskPolicy
  smartLists?: Record<string, TodoQuery<M>>
  historyLimit?: number
  onError?: (error: unknown) => void
}
export type TodoEvent<M> =
  | { type: 'task:created' | 'task:updated' | 'task:completed' | 'task:removed'; task: TodoTask<M> }
  | { type: 'changed' }
export function createTodo<M = unknown, C = unknown>(opts: TodoOptions<M, C> = {}) {
  type State = TodoState<M, C>
  type Item = TodoTask<M>
  const now = opts.now ?? Date.now,
    id = opts.id ?? uuid,
    policy = opts.subtaskPolicy ?? {}
  const maxDepth = subtaskDepthLimit(policy.maxDepth)
  const time = now()
  const initial = opts.initialState
  const inboxId = initial?.inboxId ?? initial?.lists?.[0]?.id ?? 'inbox'
  const bus = events<TodoEvent<M>>(opts.onError)
  const store = createStore<State>(
    {
      inboxId,
      lists: initial?.lists?.length
        ? initial.lists.map((list, i) => ({
            ...list,
            name: title(list.name),
            createdAt: list.createdAt ?? time,
            updatedAt: list.updatedAt ?? time,
            position: list.position ?? (i + 1) * 1024,
          }))
        : [{ id: inboxId, name: 'Inbox', createdAt: time, updatedAt: time, position: 1024 }],
      tasks:
        initial?.tasks?.map((task, i) => ({
          ...task,
          ...makeTask(task, task.createdAt ?? time, task.id ?? id(), task.position ?? (i + 1) * 1024),
          listId: task.listId ?? inboxId,
          pinned: task.pinned ?? false,
          status: task.status ?? 'active',
          updatedAt: task.updatedAt ?? time,
          completedAt: task.status === 'completed' ? (task.completedAt ?? time) : undefined,
        })) ?? [],
      checklist: initial?.checklist ?? [],
    },
    {
      storage: opts.storage,
      onError: opts.onError,
      validate(s) {
        unique(s.lists)
        find(s.lists, s.inboxId)
        validateTasks(s.tasks, s.checklist, policy.maxDepth)
        const map = new Map(s.tasks.map((t) => [t.id, t]))
        for (const task of s.tasks) {
          find(s.lists, task.listId)
          check(['active', 'completed', 'abandoned', 'trashed'].includes(task.status), 'invalid_status')
          if (task.parentId) check(map.get(task.parentId)?.listId === task.listId, 'different_list')
          if (task.repeat) validateRepeat(task.repeat)
          if (task.reminderAt !== undefined) check(Number.isFinite(task.reminderAt), 'invalid_reminder')
        }
      },
    },
  )
  const read = store.getSnapshot
  const tree = (s: State) => hierarchy(() => s.tasks, isCompleted)
  const history: State[] = [],
    future: State[] = []
  async function sync(next: State, prev?: State) {
    const scheduler = opts.scheduler
    if (!scheduler) return
    const time = now()
    const old = new Map(prev?.tasks.map((t) => [t.id, t]))
    const ids = new Set(next.tasks.map((t) => t.id))
    for (const t of [...next.tasks, ...(prev?.tasks.filter((t) => !ids.has(t.id)) ?? [])]) {
      const before = old.get(t.id)
      if (
        prev &&
        ids.has(t.id) &&
        before &&
        before.reminderAt === t.reminderAt &&
        before.title === t.title &&
        before.status === t.status
      )
        continue
      const reminder = ids.has(t.id) ? reminderFor(t, time) : undefined
      try {
        if (reminder) await scheduler.schedule(reminder)
        else if (t.reminderAt !== undefined || before?.reminderAt !== undefined)
          await scheduler.cancel(t.id)
      } catch (error) {
        ;(opts.onError ?? console.error)(error)
      }
    }
  }
  const ready = store.ready.then(() => sync(read()))
  function write<R>(fn: (s: State) => R, mode: 'undo' | 'redo' | 'edit' = 'edit') {
    return store.change(fn, {
      async after(_, next, prev) {
        if (mode === 'undo') {
          history.pop()
          future.push(prev)
        } else {
          if (mode === 'redo') future.pop()
          else future.length = 0
          history.push(prev)
          if (history.length > (opts.historyLimit ?? 30)) history.shift()
        }
        const old = new Map(prev.tasks.map((t) => [t.id, t]))
        for (const task of next.tasks) {
          const was = old.get(task.id)
          if (!was) bus.emit({ type: 'task:created', task })
          else if (!isCompleted(was) && isCompleted(task)) bus.emit({ type: 'task:completed', task })
          else if (JSON.stringify(task) !== JSON.stringify(was))
            bus.emit({ type: 'task:updated', task })
          old.delete(task.id)
        }
        for (const task of old.values()) bus.emit({ type: 'task:removed', task })
        bus.emit({ type: 'changed' })
        await sync(next, prev)
      },
    })
  }
  function touch(s: State, t: Item) {
    t.updatedAt = now()
    find(s.lists, t.listId).updatedAt = t.updatedAt
  }
  function add(s: State, input: CreateTask<M>) {
    const parent = input.parentId ? find(s.tasks, input.parentId) : null
    checkTaskPlacement(s.tasks, input.parentId, maxDepth)
    const status = input.status ?? 'active'
    const t: Item = {
      ...makeTask(input, now(), input.id ?? id(), nextPosition(s.tasks)),
      listId: parent?.listId ?? input.listId ?? s.inboxId,
      status,
      completedAt: status === 'completed' ? now() : undefined,
      pinned: input.pinned ?? false,
      reminderAt: input.reminderAt,
      repeat: input.repeat,
      dueHasTime: input.dueHasTime,
    }
    s.tasks.push(t)
    touch(s, t)
    return t
  }
  function transition(s: State, t: Item, status: TodoStatus) {
    if (t.status === status) return
    const previous = t.status
    t.status = status
    t.completedAt = status === 'completed' ? now() : undefined
    touch(s, t)
    if (status !== 'completed' || previous !== 'active') return
    if (policy.completeChildrenWithParent) {
      for (const child of tree(s).getChildren(t.id))
        if (child.status === 'active') transition(s, child, 'completed')
    }
    if (t.repeat && !t.nextTaskId) {
      const dueAt = nextTodoDueAt(t, now())
      if (dueAt !== undefined) {
        const repeat = { ...t.repeat }
        if (!repeat.monthDay && (repeat.frequency === 'monthly' || repeat.frequency === 'yearly'))
          repeat.monthDay = new Date(t.dueAt!).getDate()
        const next = add(s, {
          title: t.title,
          priority: t.priority,
          listId: t.listId,
          parentId: t.parentId,
          repeat,
          dueAt,
          dueHasTime: t.dueHasTime,
        })
        next.previousTaskId = t.id
        t.nextTaskId = next.id
      }
    }
    if (policy.completeParentWhenAllDone && t.parentId) {
      const parent = find(s.tasks, t.parentId)
      if (parent.status === 'active' && tree(s).getChildren(parent.id).every(isCompleted))
        transition(s, parent, 'completed')
    }
  }
  function setStatus(key: string, status: TodoStatus | 'toggle') {
    return write((s) => {
      const t = find(s.tasks, key)
      transition(s, t, status === 'toggle' ? (isCompleted(t) ? 'active' : 'completed') : status)
      return t
    })
  }
  function moveTree(s: State, t: Item, listId: string, parentId?: string) {
    find(s.lists, listId)
    if (parentId !== t.parentId) checkTaskPlacement(s.tasks, parentId, maxDepth, t.id)
    const branch = [t, ...tree(s).getDescendants(t.id)]
    t.parentId = parentId
    for (const item of branch) {
      touch(s, item)
      item.listId = listId
      touch(s, item)
    }
  }
  function erase(s: State, items: Item[]) {
    const ids = new Set(items.map((t) => t.id))
    s.tasks = s.tasks.filter((t) => !ids.has(t.id))
    s.checklist = s.checklist.filter((c) => !ids.has(c.taskId))
  }
  const lists = {
    all: () => [...read().lists].sort(byPosition),
    create(input: { name: string; color?: string; id?: string }) {
      return write((s) => {
        const list: TodoList = {
          ...input,
          id: input.id ?? id(),
          name: title(input.name),
          position: nextPosition(s.lists),
          createdAt: now(),
          updatedAt: now(),
        }
        s.lists.push(list)
        return list
      })
    },
    update(key: string, input: { name?: string; color?: string }) {
      return write((s) => {
        const list = find(s.lists, key)
        if (input.name !== undefined) list.name = title(input.name)
        if ('color' in input) list.color = input.color
        list.updatedAt = now()
        return list
      })
    },
    reorder: (key: string, opts: { beforeListId?: string } = {}) =>
      write((s) => place(s.lists, key, opts.beforeListId)),
    remove: (key: string, mode: 'moveToInbox' | 'cascade' = 'moveToInbox') =>
      write((s) => {
        check(key !== s.inboxId, 'protected_inbox')
        s.lists.splice(s.lists.indexOf(find(s.lists, key)), 1)
        const affected = s.tasks.filter((t) => t.listId === key)
        if (mode === 'cascade') erase(s, affected)
        else
          for (const t of affected) {
            t.listId = s.inboxId
            touch(s, t)
          }
      }),
  }
  const tasks = {
    place: (key: string, target: { meta?: Partial<M>; status?: TodoStatus; beforeTaskId?: string }) =>
      write((s) => {
        const t = find(s.tasks, key)
        if (target.meta) t.meta = { ...t.meta, ...target.meta } as M
        if (target.status) transition(s, t, target.status)
        touch(s, t)
        place(
          s.tasks.filter((i) => i.listId === t.listId && i.parentId === t.parentId),
          key,
          target.beforeTaskId,
        )
        return t
      }),

    get: (key: string) => find(read().tasks, key),
    create: (input: CreateTask<M>) => write((s) => add(s, input)),
    update: (key: string, patch: TaskPatch<M>) =>
      write((s) => {
        const t = find(s.tasks, key)
        if (patch.title !== undefined) t.title = title(patch.title)
        if (patch.tags) t.tags = tags(patch.tags)
        for (const field of [
          'priority',
          'meta',
          'description',
          'dueAt',
          'dueHasTime',
          'reminderAt',
          'pinned',
          'repeat',
        ] as const)
          if (field in patch) Object.assign(t, { [field]: patch[field] })
        if (patch.status) transition(s, t, patch.status)
        touch(s, t)
        return t
      }),
    updateMeta: (key: string, meta: Partial<M>) =>
      write((s) => {
        const t = find(s.tasks, key)
        t.meta = { ...t.meta, ...meta } as M
        touch(s, t)
        return t
      }),
    move: (key: string, listId: string) => write((s) => moveTree(s, find(s.tasks, key), listId)),
    setParent: (key: string, parentId?: string) =>
      write((s) => {
        const t = find(s.tasks, key)
        moveTree(s, t, parentId ? find(s.tasks, parentId).listId : t.listId, parentId)
      }),
    reorder: (key: string, options: { beforeTaskId?: string } = {}) =>
      write((s) => {
        const t = find(s.tasks, key)
        touch(s, t)
        return place(
          s.tasks.filter((i) => i.listId === t.listId && i.parentId === t.parentId),
          key,
          options.beforeTaskId,
        )
      }),
    complete: (key: string) => setStatus(key, 'completed'),
    reopen: (key: string) => setStatus(key, 'active'),
    toggle: (key: string) => setStatus(key, 'toggle'),
    abandon: (key: string) => setStatus(key, 'abandoned'),
    trash: (key: string) => setStatus(key, 'trashed'),
    restore: (key: string) => setStatus(key, 'active'),
    remove: (key: string) =>
      write((s) => {
        const t = find(s.tasks, key)
        touch(s, t)
        erase(s, [t, ...tree(s).getDescendants(key)])
      }),
  }
  const query = (q: TodoQuery<M> = {}) => queryTasks(read(), q, now())
  const count = (view: View) => query({ view }).length
  return {
    ready,
    getSnapshot: read,
    subscribe: store.subscribe,
    on: bus.on,
    lists,
    tasks,
    query,
    count,
    async reload() {
      const prev = read()
      await store.reload()
      history.length = 0
      future.length = 0
      await sync(read(), prev)
    },
    syncReminders: () => sync(read()),
    undo: () =>
      write((s) => {
        check(history.length, 'no_history')
        Object.assign(s, history.at(-1))
      }, 'undo'),
    redo: () =>
      write((s) => {
        check(future.length, 'no_future')
        Object.assign(s, future.at(-1))
      }, 'redo'),
    subtasks: {
      maxDepth,
      ...tasks,
      ...hierarchy(() => read().tasks, isCompleted),
      create: (parentId: string, input: CreateTask<M>) => tasks.create({ ...input, parentId }),
    },
    checklist: checklistApi<C>(
      () => read().checklist,
      (fn) =>
        write((s) => {
          const before = new Map(read().checklist.map((c) => [c.id, c]))
          const result = fn(s.checklist)
          const changed = new Set<string>()
          for (const c of s.checklist) {
            if (JSON.stringify(c) !== JSON.stringify(before.get(c.id))) changed.add(c.taskId)
            before.delete(c.id)
          }
          for (const c of before.values()) changed.add(c.taskId)
          for (const taskId of changed) touch(s, find(s.tasks, taskId))
          return result
        }),
      opts,
    ),
    calendar: (day: number, q: TodoQuery<M> = {}) => {
      const start = new Date(day)
      const from = start.setHours(0, 0, 0, 0),
        until = start.setDate(start.getDate() + 1)
      return query(q).filter((t) => t.dueAt !== undefined && t.dueAt >= from && t.dueAt < until)
    },
    smartList: (key: string) => {
      const q = opts.smartLists?.[key]
      check(q && Object.hasOwn(opts.smartLists!, key), 'unknown_view')
      return query(q)
    },
    groupBy: (field: Parameters<typeof groupTasks>[1], q?: TodoQuery<M>) =>
      groupTasks(query(q), field, now()),
    getTasks: () => read().tasks,
    getCompletedTasks: () => query({ view: 'completed' }),
    getProgress: () =>
      progress(
        read().tasks.filter((t) => t.status === 'active' || isCompleted(t)),
        isCompleted,
      ),
    stats: () => ({
      total: read().tasks.length,
      active: count('all'),
      completed: count('completed'),
      abandoned: count('abandoned'),
      trashed: count('trash'),
      today: count('today'),
      overdue: count('overdue'),
    }),
  }
}
export type Todo<M = unknown, C = unknown> = ReturnType<typeof createTodo<M, C>>
