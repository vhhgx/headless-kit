import { check, KitError } from '../shared/store.js'
export type InputPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'file'; file: { file_id?: string; file_data?: string; filename?: string } }
export interface Turn {
  role: 'system' | 'assistant' | 'user'
  content: string | InputPart[]
}
export interface Usage {
  inputTokens: number
  outputTokens: number
  cachedTokens?: number
}
export type ModelEvent =
  | { type: 'text'; text: string }
  | { type: 'progress'; text: string }
  | { type: 'usage'; usage: Usage }
  | { type: 'action'; name: string; params: unknown }
  | { type: 'reference'; id: string }
export interface ActionDefinition {
  name: string
  description: string
  schema: object
}
export interface ModelRequest {
  sessionId: string
  runId: string
  model?: string
  messages: Turn[]
  signal: AbortSignal
  actions?: ActionDefinition[]
  purpose: 'chat' | 'summary' | 'memory'
  reference?: string
}
export interface Provider {
  stream(request: ModelRequest): AsyncIterable<ModelEvent>
  models?(): Promise<string[]>
  stop?(runId: string): Promise<void>
}
export interface ModelOptions {
  baseURL?: string
  apiKey?: string
  model?: string
  fetch?: typeof fetch
  headers?: HeadersInit
  streaming?: boolean
  timeoutMs?: number
  idleTimeoutMs?: number
}
export function normalizeBaseURL(value: string) {
  const url = value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|models)$/, '')
  check(/^https?:\/\//.test(url) || url.startsWith('/'), 'invalid_endpoint')
  return url
}
export async function* parseSSE(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = '',
    lines: string[] = []
  try {
    while (true) {
      const { done, value } = await reader.read()
      pending += decoder.decode(value, { stream: !done })
      if (done) pending += '\n\n'
      let index: number
      while ((index = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, index).replace(/\r$/, '')
        pending = pending.slice(index + 1)
        if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''))
        if (line === '' && lines.length) {
          const frame = lines.join('\n')
          lines = []
          yield frame
        }
      }
      if (done) break
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
export function createOpenAIProvider(opts: ModelOptions): Provider {
  check(opts.baseURL, 'missing_base_url')
  const base = normalizeBaseURL(opts.baseURL)
  const endpoints = [base]
  if (/^https?:\/\/[^/]+$/.test(base)) endpoints.push(base + '/v1')
  const request = opts.fetch ?? globalThis.fetch
  const headers = new Headers(opts.headers)
  if (opts.apiKey) headers.set('Authorization', 'Bearer ' + opts.apiKey)
  headers.set('Content-Type', 'application/json')
  async function call(path: string, signal: AbortSignal, body?: unknown) {
    for (const root of endpoints) {
      const res = await request(root + '/' + path, {
        method: body ? 'POST' : 'GET',
        headers,
        signal,
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
      })
      if (res.ok) return res
      if (res.status !== 404) throw new KitError('provider_http', 'Model API HTTP ' + res.status)
    }
    throw new KitError('endpoint_missing')
  }
  return {
    async models() {
      const res = await call('models', AbortSignal.timeout(opts.timeoutMs ?? 15000))
      const data = await res.json()
      check(Array.isArray(data.data), 'invalid_models')
      return data.data
        .map((item: { id: string }) => item.id)
        .filter((id: unknown) => typeof id === 'string' && id)
    },
    async *stream(input) {
      const { signal } = input
      signal.throwIfAborted()
      check(input.model || opts.model, 'missing_model')
      const controller = new AbortController()
      const abort = () => controller.abort(signal.reason)
      signal.addEventListener('abort', abort)
      let timer: ReturnType<typeof setTimeout>
      function arm(ms: number) {
        clearTimeout(timer)
        timer = setTimeout(() => controller.abort(new KitError('timeout')), ms)
      }
      arm(opts.timeoutMs ?? 30000)
      try {
        const streaming = opts.streaming !== false
        const res = await call('chat/completions', controller.signal, {
          model: input.model ?? opts.model,
          messages: input.messages,
          stream: streaming,
          tools: input.actions?.length
            ? input.actions.map((a) => ({
                type: 'function',
                function: { name: a.name, description: a.description, parameters: a.schema },
              }))
            : undefined,
        })
        check(res.body, 'missing_stream')
        const frames =
          res.headers.get('content-type')?.includes('application/json') || !streaming
            ? [await res.text()]
            : parseSSE(res.body)
        const calls = new Map<number, { name: string; args: string }>()
        let finished = Array.isArray(frames)
        arm(opts.idleTimeoutMs ?? 120000)
        for await (const frame of frames) {
          arm(opts.idleTimeoutMs ?? 120000)
          if (frame.trim() === '[DONE]') {
            finished = true
            break
          }
          const data = JSON.parse(frame)
          check(!data.error, 'provider_error')
          const choice = data.choices?.[0]
          if (choice?.finish_reason) finished = true
          const chunk = choice?.delta ?? choice?.message
          if (typeof chunk?.content === 'string' && chunk.content)
            yield { type: 'text', text: chunk.content }
          for (const [i, part] of (chunk?.tool_calls ?? []).entries()) {
            const index = part.index ?? i
            const record = calls.get(index) ?? { name: '', args: '' }
            record.name += part.function?.name ?? ''
            record.args += part.function?.arguments ?? ''
            calls.set(index, record)
          }
          if (data.usage)
            yield {
              type: 'usage',
              usage: {
                inputTokens: data.usage.prompt_tokens ?? 0,
                outputTokens: data.usage.completion_tokens ?? 0,
                cachedTokens: data.usage.prompt_tokens_details?.cached_tokens,
              },
            }
        }
        check(finished, 'interrupted_stream')
        check(calls.size <= 1, 'multiple_actions')
        for (const call of calls.values())
          yield { type: 'action', name: call.name, params: JSON.parse(call.args) }
      } finally {
        clearTimeout(timer!)
        signal.removeEventListener('abort', abort)
        controller.abort()
      }
    },
  }
}
export async function completeText(provider: Provider, input: ModelRequest) {
  let output = ''
  for await (const e of provider.stream(input)) if (e.type === 'text') output += e.text
  return output.trim()
}
