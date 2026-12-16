import { check, uuid } from '../shared/store.js'
import type { ActionDefinition } from './provider.js'
export type Schema =
  | { type: 'string'; enum?: readonly string[]; maxLength?: number; minLength?: number }
  | { type: 'number' | 'integer'; minimum?: number; maximum?: number }
  | { type: 'boolean' }
  | { type: 'array'; items: Schema; maxItems?: number; minItems?: number }
  | {
      type: 'object'
      properties: Record<string, Schema>
      required?: readonly string[]
      additionalProperties?: false
    }
export function validateParams(s: Schema, v: unknown): void {
  const ok = (condition: boolean) => check(condition, 'invalid_action_params')
  switch (s.type) {
    case 'object': {
      check(
        !!v &&
          typeof v === 'object' &&
          !Array.isArray(v) &&
          Object.getPrototypeOf(v) === Object.prototype,
        'invalid_action_params',
      )
      for (const key of s.required ?? []) ok(Object.hasOwn(v, key))
      for (const [key, child] of Object.entries(v)) {
        ok(!['constructor', '__proto__', 'prototype'].includes(key) && Object.hasOwn(s.properties, key))
        validateParams(s.properties[key], child)
      }
      break
    }
    case 'boolean':
      ok(typeof v === 'boolean')
      break
    case 'integer':
    case 'number':
      ok(
        typeof v === 'number' &&
          Number.isFinite(v) &&
          (s.type !== 'integer' || Number.isSafeInteger(v)) &&
          v >= (s.minimum ?? -Infinity) &&
          v <= (s.maximum ?? Infinity),
      )
      break
    case 'string':
      ok(
        typeof v === 'string' &&
          v.length <= (s.maxLength ?? 8192) &&
          v.length >= (s.minLength ?? 0) &&
          (!s.enum || s.enum.includes(v)),
      )
      break
    case 'array':
      check(
        Array.isArray(v) && v.length <= (s.maxItems ?? 1000) && v.length >= (s.minItems ?? 0),
        'invalid_action_params',
      )
      for (const child of v) validateParams(s.items, child)
      break
    default:
      throw Error('Unsupported schema')
  }
}
export interface Draft {
  id: string
  sessionId: string
  action: string
  version: number
  params: unknown
  preview: unknown
  result?: unknown
  error?: string
  status: 'draft' | 'executing' | 'executed' | 'cancelled' | 'failed'
}
export interface ActionContext {
  sessionId: string
  actionId: string
  version: number
  idempotencyKey: string
  signal: AbortSignal
}
export interface Action<P = unknown, V = unknown, R = unknown> extends ActionDefinition {
  schema: Extract<Schema, { type: 'object' }>
  confirmation?: 'required' | 'none'
  preview?: (params: P, context: ActionContext) => Promise<V> | V
  execute: (params: P, preview: V, context: ActionContext) => Promise<R> | R
}
export function defineAction<P, V = undefined, R = unknown>(action: Action<P, V, R>) {
  return action
}
export function parseAction(text: string) {
  const raw = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  if (!raw.startsWith('{')) return
  try {
    const obj = JSON.parse(raw)
    if (obj.type === 'action' && typeof obj.action === 'string')
      return { name: obj.action as string, params: obj.params as unknown }
  } catch {
    return
  }
}
export type AnyAction = Action<any, any, any>
export function createActions(list: AnyAction[] = []) {
  const entries = new Map<string, AnyAction>()
  function register<P, V, R>(a: Action<P, V, R>) {
    check(/^[a-zA-Z0-9_-]{1,64}$/.test(a.name) && !entries.has(a.name), 'invalid_action_name')
    entries.set(a.name, a)
    return () => {
      entries.delete(a.name)
    }
  }
  for (const a of list) register(a)
  function get(name: string, params: unknown) {
    const a = entries.get(name)
    check(a, 'unknown_action')
    validateParams(a.schema, params)
    return a
  }
  const context = (d: Draft, signal: AbortSignal): ActionContext => ({
    sessionId: d.sessionId,
    actionId: d.id,
    version: d.version,
    idempotencyKey: d.id + ':' + d.version,
    signal,
  })
  async function prepare(
    sessionId: string,
    name: string,
    params: unknown,
    signal: AbortSignal,
    previous?: Draft,
  ) {
    const a = get(name, params)
    if (previous)
      check(
        previous.sessionId === sessionId && previous.action === name && previous.status === 'draft',
        'stale_draft',
      )
    const draft: Draft = {
      sessionId,
      id: previous?.id ?? uuid(),
      version: (previous?.version ?? 0) + 1,
      action: name,
      params,
      status: 'draft',
      preview: null,
    }
    draft.preview = (await a.preview?.(structuredClone(params), context(draft, signal))) ?? null
    signal.throwIfAborted()
    return draft
  }
  async function execute(d: Draft, signal: AbortSignal) {
    check(d.status === 'executing', 'unclaimed_draft')
    return get(d.action, d.params).execute(d.params, d.preview, context(d, signal))
  }
  const definitions = () =>
    Array.from(entries.values(), ({ name, description, schema }) => ({ name, description, schema }))
  return {
    register,
    prepare,
    execute,
    definitions,
    automatic: (d: Draft) => get(d.action, d.params).confirmation === 'none',
  }
}
