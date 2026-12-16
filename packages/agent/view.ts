import type { AgentState } from './sessions.js'
import { isRunning } from './sessions.js'
import type { Source } from '../shared/store.js'
export type ChatSource<M> = Source<AgentState<M>> & {
  send: (
    input: string | { text?: string; files?: readonly File[]; sessionId?: string },
  ) => Promise<unknown>
  stop: (sessionId?: string) => Promise<unknown>
  retry: (sessionId?: string) => Promise<unknown>
}
export function selectChat<M>(state: AgentState<M>) {
  const session = state.sessions.find((s) => s.id === state.activeSessionId)
  const runs = state.runs.filter((r) => r.sessionId === session?.id)
  const run = runs.at(-1)
  return {
    sessions: state.sessions,
    activeSession: session,
    messages: state.messages.filter((m) => m.sessionId === session?.id),
    runs,
    running: !!run && isRunning(run),
    error: run?.error,
    usage: run?.usage,
    contextUsage: run?.contextUsage,
    memories: state.memories,
    drafts: state.drafts.filter((d) => d.sessionId === session?.id),
  }
}
