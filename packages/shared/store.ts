import type { StorageAdapter } from './storage.js'
export class KitError extends Error {
  constructor(
    public readonly code: string,
    message = code,
  ) {
    super(message)
    this.name = 'KitError'
  }
}
export function check(condition: unknown, code: string, message?: string): asserts condition {
  if (!condition) throw new KitError(code, message)
}
export function title(value: string) {
  check(typeof value === 'string' && value.trim(), 'empty_title')
  return value.trim()
}
export const uuid = () => crypto.randomUUID() as string
export function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) freeze(child)
  }
  return value
}
export interface Source<S> {
  getSnapshot: () => S
  subscribe: (fn: (state: S) => void) => () => void
}
export interface StoreOptions<S> {
  storage?: StorageAdapter<S>
  validate?: (state: S) => void
  optimistic?: boolean
  onError?: (error: unknown) => void
}
export function createStore<S extends object>(initial: S, opts: StoreOptions<S> = {}) {
  let state = freeze(structuredClone(initial))
  opts.validate?.(state)
  const listeners = new Set<(state: S) => void>()
  function notify(fn: () => void) {
    try {
      fn()
    } catch (error) {
      ;(opts.onError ?? console.error)(error)
    }
  }
  function publish(next: S) {
    state = freeze(next)
    listeners.forEach((fn) => notify(() => fn(state)))
  }
  async function load() {
    const value = await opts.storage?.load()
    if (value != null) {
      opts.validate?.(value)
      publish(structuredClone(value))
    }
  }
  const ready = load()
  let queue = ready
  function enqueue<R>(fn: () => Promise<R>) {
    const result = queue.then(fn)
    queue = result.then(
      () => {},
      () => {},
    )
    return result
  }
  let initialized = !opts.storage
  void ready.then(
    () => {
      initialized = true
    },
    () => {},
  )
  const reload = () =>
    enqueue(async () => {
      await load()
      initialized = true
    })
  type Commit<R> = {
    save?: (next: S, previous: S) => Promise<S | void>
    after?: (result: R, next: S, previous: S) => void | Promise<void>
  }
  function change<R>(mutate: (draft: S) => R, options: Commit<R> = {}) {
    return enqueue(async () => {
      check(initialized, 'not_initialized')
      const prev = state
      const draft = structuredClone(prev)
      const result = mutate(draft)
      const next = structuredClone(draft)
      opts.validate?.(next)
      if (opts.optimistic) publish(next)
      try {
        const saved = options.save ? await options.save(next, prev) : await opts.storage?.save(next)
        if (saved) {
          opts.validate?.(saved)
          publish(structuredClone(saved))
        } else if (!opts.optimistic) publish(next)
      } catch (error) {
        if (opts.optimistic) publish(prev)
        throw error
      }
      if (options.after) await options.after(result, state, prev)
      return result
    })
  }
  return {
    ready,
    reload,
    getSnapshot: () => state,
    subscribe(fn: (value: S) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    // For transient displays only. Structural sharing avoids copying history on each token.
    preview(transform: (previous: S) => S) {
      return enqueue(async () => {
        check(initialized, 'not_initialized')
        const next = transform(state)
        if (next !== state) publish(next)
      })
    },
    change,
  }
}
export function events<E extends { type: string }>(onError: (error: unknown) => void = console.error) {
  const fns = new Set<(e: E) => void>()
  return {
    on<K extends E['type'] | '*'>(type: K, fn: (event: K extends '*' ? E : E & { type: K }) => void) {
      const handler = (e: E) => {
        if (type === '*' || type === e.type) (fn as (event: E) => void)(e)
      }
      fns.add(handler)
      return () => {
        fns.delete(handler)
      }
    },
    emit(e: E) {
      for (const fn of fns) {
        try {
          fn(e)
        } catch (error) {
          onError(error)
        }
      }
    },
  }
}
