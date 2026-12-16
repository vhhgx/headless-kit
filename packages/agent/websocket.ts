import { KitError } from '../shared/store.js'
import type { ModelRequest, ModelEvent, Provider } from './provider.js'
export type SocketFrame = { sessionId: string; runId: string; sequence?: number } & (
  ModelEvent | { type: 'done' } | { type: 'error'; message: string }
)
export interface SocketTransport {
  open: (input: ModelRequest) => WebSocket
  start?: (socket: WebSocket, input: ModelRequest) => Promise<void> | void
  resume?: (socket: WebSocket, input: ModelRequest, lastSequence: number) => Promise<void> | void
  decode?: (message: string, input: ModelRequest) => SocketFrame | undefined
  stop?: (runId: string) => Promise<void>
  maxReconnects?: number
  reconnectMs?: number
  timeoutMs?: number
}
// Start only after subscribing. Reconnect is opt-in and must resume the same run.
export function createWebSocketTransport(opts: SocketTransport): Provider {
  return {
    stop: opts.stop,
    async *stream(input) {
      const queue: SocketFrame[] = []
      let last = -1,
        attempts = 0,
        closed = false
      let wake: (() => void) | undefined
      let socket: WebSocket | undefined
      let failure: unknown
      let timer: ReturnType<typeof setTimeout> | undefined
      let reconnect: ReturnType<typeof setTimeout> | undefined
      function fail(err: unknown) {
        failure = err
        wake?.()
      }
      function abort() {
        fail(input.signal.reason)
      }
      function reset() {
        clearTimeout(timer)
        timer = setTimeout(() => fail(new KitError('socket_timeout')), opts.timeoutMs ?? 120000)
      }
      function connect() {
        if (closed) return
        let ws: WebSocket
        try {
          ws = opts.open(input)
        } catch (error) {
          fail(error)
          return
        }
        socket = ws
        reset()
        ws.addEventListener('open', async () => {
          if (closed || socket !== ws) return
          try {
            if (attempts > 0) await opts.resume!(ws, input, last)
            else if (opts.start) await opts.start(ws, input)
            else ws.send(JSON.stringify({ ...input, signal: undefined, type: 'start' }))
          } catch (err) {
            fail(err)
          }
        })
        ws.addEventListener('message', (e) => {
          if (closed || socket !== ws) return
          try {
            const event: SocketFrame | undefined = opts.decode
              ? opts.decode(String(e.data), input)
              : JSON.parse(String(e.data))
            if (!event || event.sessionId !== input.sessionId || event.runId !== input.runId) return
            if (event.sequence !== undefined) {
              if (event.sequence <= last) return
              if (last >= 0 && event.sequence !== last + 1) throw new KitError('event_gap')
              last = event.sequence
            }
            reset()
            queue.push(event)
            wake?.()
          } catch (err) {
            fail(err)
          }
        })
        ws.addEventListener('close', () => {
          if (closed || socket !== ws) return
          if (opts.resume && attempts < (opts.maxReconnects ?? 3)) {
            attempts++
            reconnect = setTimeout(connect, opts.reconnectMs ?? 1000)
          } else fail(new KitError('interrupted_stream'))
        })
      }
      input.signal.throwIfAborted()
      input.signal.addEventListener('abort', abort)
      try {
        connect()
        while (true) {
          if (queue.length === 0 && !failure)
            await new Promise<void>((resolve) => {
              wake = resolve
            })
          wake = undefined
          input.signal.throwIfAborted()
          while (queue.length) {
            const event = queue.shift()!
            if (event.type === 'done') return
            if (event.type === 'error') throw new KitError('runtime_error', event.message)
            yield event
          }
          if (failure) throw failure
        }
      } finally {
        closed = true
        clearTimeout(timer)
        clearTimeout(reconnect)
        socket?.close()
        input.signal.removeEventListener('abort', abort)
      }
    },
  }
}
