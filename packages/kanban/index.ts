import { KitError, check, createStore, title, uuid, events } from '../shared/store.js'
import { type StorageAdapter } from './storage.js'
import {
  type BoardState,
  type Card,
  type Column,
  type Move,
  type Environment,
  type Rules,
  type TaskInput,
  type Priority,
  validateBoard,
  active,
  makeTask,
  byPosition,
  find,
  hierarchy,
  checklistApi,
  checkTaskPlacement,
  subtaskDepthLimit,
  place,
  nextPosition,
  tags,
  matches,
  groupCardsByColumn,
  moveCard,
  previewMove,
} from './core.js'
export * from './core.js'
export type { StorageAdapter }
export type ColumnInput = Omit<Column, 'position'> & { position?: number }
export type CardInput<M = unknown> = TaskInput<M> & { columnId: string }
export interface BoardCommand<M, C> {
  type: string
  requestId: string
  expectedRevision: number
  move?: Move
  proposed: BoardState<M, C>
}
export interface BoardOptions<M = unknown, C = unknown> extends Rules<M>, Environment {
  columns: ColumnInput[]
  cards?: CardInput<M>[]
  initialState?: BoardState<M, C>
  storage?: StorageAdapter<BoardState<M, C>>
  transport?: {
    load: () => Promise<BoardState<M, C>>
    subscribe?: (receive: (snapshot: BoardState<M, C>) => void) => () => void
    execute: (command: BoardCommand<M, C>) => Promise<BoardState<M, C>>
  }
  isCompleted?: (card: Card<M>) => boolean
  optimistic?: boolean
  historyLimit?: number
  onError?: (e: unknown) => void
}
export type CardQuery<M> = {
  search?: string
  tags?: string[]
  priority?: Priority | Priority[]
  columnId?: string
  archived?: boolean
  includeChildren?: boolean
  where?: (card: Card<M>) => boolean
}
export interface BoardChange {
  type: string
  requestId: string
  revision: number
  move?: Move
  at: number
}
export function createKanban<M = unknown, C = unknown>(opts: BoardOptions<M, C>) {
  type State = BoardState<M, C>
  const maxDepth = subtaskDepthLimit(opts.subtaskPolicy?.maxDepth)
  const id = opts.id ?? uuid,
    now = opts.now ?? Date.now
  const column = (c: ColumnInput, i: number) => ({
    ...c,
    title: title(c.title),
    position: c.position ?? (i + 1) * 1024,
  })
  const initial: State = opts.initialState ?? {
    columns: opts.columns.map(column),
    cards: (opts.cards ?? []).map((c, i) => ({
      ...makeTask(c, now(), c.id ?? id(), (i + 1) * 1024),
      columnId: c.columnId,
    })),
    checklist: [],
    revision: 0,
  }
  const remote = opts.transport
  check(!remote || !opts.storage, 'conflicting_persistence')
  const store = createStore(initial, {
    storage: remote
      ? {
          load: () => remote.load(),
          save: async () => {
            throw Error('Use command transport')
          },
        }
      : opts.storage,
    optimistic: opts.optimistic ?? !!remote,
    onError: opts.onError,
    validate: (s) => validateBoard(s, opts),
  })
  const read = store.getSnapshot
  // Queue live snapshots behind pending writes so rollback never overwrites a newer revision.
  let disposed = false
  const unsubscribe = remote?.subscribe?.((snapshot) => {
    if (disposed) return
    const incoming = structuredClone(snapshot)
    void store
      .preview((current) => {
        if (disposed || incoming.revision <= current.revision) return current
        validateBoard(incoming, opts)
        return incoming
      })
      .catch((error) => (opts.onError ?? console.error)(error))
  })
  const done = opts.isCompleted ?? ((c: Card<M>) => c.columnId === 'done')
  const tree = (s: State) => hierarchy(() => s.cards, done)
  const history: BoardChange[] = [],
    past: State[] = [],
    future: State[] = []
  const bus = events<BoardChange>(opts.onError)
  function write<R>(type: string, fn: (s: State) => R, move?: Move, requestId = uuid()) {
    return store.change(
      (s) => {
        const revision = s.revision
        const value = fn(s)
        s.revision = revision + 1
        return value
      },
      {
        save: remote
          ? async (proposed, prev) => {
              const saved = await remote.execute({
                type,
                move,
                requestId,
                expectedRevision: prev.revision,
                proposed,
              })
              check(saved.revision > prev.revision, 'stale_revision')
              return saved
            }
          : undefined,
        after(_, s, prev) {
          const limit = opts.historyLimit ?? 50
          if (type === 'undo') {
            past.pop()
            future.push(prev)
          } else if (!remote) {
            if (type === 'redo') future.pop()
            else future.length = 0
            past.push(prev)
            if (past.length > limit) past.shift()
          }
          const event = { type, requestId, revision: s.revision, move, at: now() }
          history.push(event)
          if (history.length > limit) history.shift()
          bus.emit(event)
        },
      },
    )
  }
  const columns = {
    create: (input: ColumnInput) =>
      write('column:created', (s) => {
        const c = column(
          { ...input, position: input.position ?? nextPosition(s.columns) },
          s.columns.length,
        )
        s.columns.push(c)
        return c
      }),
    update: (key: string, patch: Partial<Pick<Column, 'title' | 'color' | 'limit'>>) =>
      write('column:updated', (s) => {
        const c = find(s.columns, key)
        if (patch.title !== undefined) c.title = title(patch.title)
        if ('color' in patch) c.color = patch.color
        if ('limit' in patch) c.limit = patch.limit
        return c
      }),
    reorder: (key: string, beforeColumnId?: string) =>
      write('column:reordered', (s) => place(s.columns, key, beforeColumnId)),
    remove: (key: string) =>
      write('column:removed', (s) => {
        check(!s.cards.some((t) => t.columnId === key), 'nonempty_column')
        s.columns.splice(s.columns.indexOf(find(s.columns, key)), 1)
      }),
  }
  function add(s: State, input: TaskInput<M> & { columnId?: string }) {
    const parent = input.parentId ? find(s.cards, input.parentId) : undefined
    check(!parent || active(parent), 'archived_parent')
    checkTaskPlacement(s.cards, input.parentId, maxDepth)
    const columnId = input.columnId ?? parent?.columnId
    check(columnId, 'missing_column')
    const card = { ...makeTask(input, now(), input.id ?? id(), nextPosition(s.cards)), columnId }
    s.cards.push(card)
    return card
  }
  function moveOnce(
    key: string,
    target: { toColumnId?: string; beforeCardId?: string; requestId?: string },
  ) {
    const op: Move = {
      cardId: key,
      toColumnId: target.toColumnId ?? '',
      beforeCardId: target.beforeCardId,
    }
    return write(
      target.toColumnId === undefined ? 'card:reordered' : 'card:moved',
      (s) => {
        if (target.toColumnId === undefined) op.toColumnId = find(s.cards, key).columnId
        Object.assign(s, moveCard(s, op, opts, now()))
        return find(s.cards, key)
      },
      op,
      target.requestId,
    )
  }
  // A caller-provided request id identifies one operation, including its anchor.
  const receipts = new Map<string, { signature: string; result: Promise<Card<M>> }>()
  function execute(
    key: string,
    target: { toColumnId?: string; beforeCardId?: string; requestId?: string },
  ) {
    const requestId = target.requestId
    if (requestId === undefined) return moveOnce(key, target)
    if (!requestId.trim()) return Promise.reject(new KitError('empty_request_id'))
    const signature = JSON.stringify([key, target.toColumnId, target.beforeCardId])
    const cached = receipts.get(requestId)
    if (cached)
      return cached.signature === signature
        ? cached.result
        : Promise.reject(new KitError('request_id_conflict'))
    const result = moveOnce(key, target).then(() => find(read().cards, key))
    receipts.set(requestId, { signature, result })
    result.then(
      () => {
        if (receipts.size > 512) receipts.delete(receipts.keys().next().value!)
      },
      () => receipts.delete(requestId),
    )
    return result
  }
  function archive(key: string, value: boolean) {
    return write(value ? 'card:archived' : 'card:restored', (s) => {
      const branch = [find(s.cards, key), ...tree(s).getDescendants(key)]
      const at = now()
      for (const c of branch) {
        if (value) {
          if (!active(c)) continue
          c.archivedAt = at
          c.archivedBy = key
        } else {
          if (c.archivedBy && c.archivedBy !== key) continue
          delete c.archivedAt
          delete c.archivedBy
        }
        c.updatedAt = at
      }
    })
  }
  const cards = {
    create: (input: CardInput<M>) => write('card:created', (s) => add(s, input)),
    get: (key: string) => find(read().cards, key),
    update: (key: string, patch: Partial<Omit<TaskInput<M>, 'id' | 'parentId'>>) =>
      write('card:updated', (s) => {
        const c = find(s.cards, key)
        check(active(c), 'archived')
        if (patch.title !== undefined) c.title = title(patch.title)
        if (patch.tags) c.tags = tags(patch.tags)
        if ('meta' in patch) c.meta = patch.meta
        if (patch.priority) c.priority = patch.priority
        if ('description' in patch) c.description = patch.description
        if ('dueAt' in patch) c.dueAt = patch.dueAt
        c.updatedAt = now()
        return c
      }),
    setParent: (key: string, parentId?: string) =>
      write('card:reparented', (s) => {
        const c = find(s.cards, key)
        check(active(c), 'archived')
        if (parentId) check(find(s.cards, parentId).columnId === c.columnId, 'different_column')
        if (parentId !== c.parentId) checkTaskPlacement(s.cards, parentId, maxDepth, c.id)
        c.parentId = parentId
        c.updatedAt = now()
      }),
    move: (key: string, target: { toColumnId: string; beforeCardId?: string; requestId?: string }) =>
      execute(key, target),
    reorder: (key: string, target: { beforeCardId?: string; requestId?: string } = {}) =>
      execute(key, target),
    archive: (key: string) => archive(key, true),
    restore: (key: string) => archive(key, false),
    remove: (key: string) =>
      write('card:removed', (s) => {
        const removed = new Set([
          find(s.cards, key).id,
          ...tree(s)
            .getDescendants(key)
            .map((t) => t.id),
        ])
        s.cards = s.cards.filter((c) => !removed.has(c.id))
        s.checklist = s.checklist.filter((c) => !removed.has(c.taskId))
      }),
  }
  function query(q: CardQuery<M> = {}) {
    return read()
      .cards.filter(
        (c) =>
          (q.includeChildren || !c.parentId) &&
          active(c) !== !!q.archived &&
          (!q.columnId || c.columnId === q.columnId) &&
          matches(c, q) &&
          (!q.where || q.where(c)),
      )
      .sort(byPosition)
  }
  const canMove = (cardId: string, toColumnId: string, beforeCardId?: string) =>
    previewMove(read(), { cardId, toColumnId, beforeCardId }, opts).allowed
  function restoreHistory(stack: State[], type: string) {
    check(!remote, 'use_server_history')
    return write(type, (s) => {
      check(stack.length, 'empty_history')
      Object.assign(s, stack.at(-1))
    })
  }
  return {
    ready: store.ready,
    dispose() {
      if (!disposed) {
        disposed = true
        unsubscribe?.()
      }
    },
    subscribe: store.subscribe,
    on: bus.on,
    getSnapshot: read,
    columns,
    cards,
    query,
    canMove,
    async reload() {
      if (remote) {
        const next = await remote.load()
        await store.preview((current) => {
          validateBoard(next, opts)
          return next.revision < current.revision ? current : structuredClone(next)
        })
      } else await store.reload()
      past.length = 0
      future.length = 0
    },
    undo: () => restoreHistory(past, 'undo'),
    redo: () => restoreHistory(future, 'redo'),
    history: () => [...history],
    subtasks: {
      maxDepth,
      ...cards,
      ...hierarchy(() => read().cards.filter(active), done),
      create: (parentId: string, input: TaskInput<M>) =>
        write('card:created', (s) => add(s, { ...input, parentId })),
    },
    checklist: checklistApi<C>(
      () => read().checklist,
      (fn) =>
        write('checklist:updated', (s) => {
          const before = new Map(read().checklist.map((item) => [item.id, item]))
          const result = fn(s.checklist)
          const changed = new Set<string>()
          for (const item of s.checklist) {
            if (JSON.stringify(before.get(item.id)) !== JSON.stringify(item)) changed.add(item.taskId)
            before.delete(item.id)
          }
          for (const item of before.values()) changed.add(item.taskId)
          for (const key of changed) {
            const c = find(s.cards, key)
            check(active(c), 'archived')
            c.updatedAt = now()
          }
          return result
        }),
      opts,
    ),
    getColumns: () => groupCardsByColumn(read()),
    getCards: (columnId?: string) => query({ columnId }),
    getCard: cards.get,
    previewMove: (move: Move) => previewMove(read(), move, opts),
    getAllowedTargets: (key: string) =>
      read()
        .columns.filter((c) => c.id !== cards.get(key).columnId && canMove(key, c.id))
        .map((c) => c.id),
    swimlanes: (group: (card: Card<M>) => string) => {
      const lanes = new Map<string, Card<M>[]>()
      for (const card of query()) {
        const key = group(card)
        const lane = lanes.get(key) ?? []
        lane.push(card)
        lanes.set(key, lane)
      }
      return [...lanes].map(([key, items]) => ({
        key,
        columns: groupCardsByColumn({ columns: read().columns, cards: items }),
      }))
    },
    stats: () => ({
      total: query().length,
      completed: query().filter(done).length,
      archived: query({ archived: true }).length,
      counts: Object.fromEntries(read().columns.map((c) => [c.id, query({ columnId: c.id }).length])),
    }),
  }
}
export type Kanban<M = unknown, C = unknown> = ReturnType<typeof createKanban<M, C>>
export { createBoardView, type ExternalSource } from './source.js'
