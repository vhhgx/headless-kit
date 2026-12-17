import { selectChat, type ChatSource } from './view.js'
import type { Draft } from './actions.js'
import type { Message } from './sessions.js'
export { selectChat }
type Write = Promise<unknown>
export interface AgentSource extends ChatSource<unknown> {
  sessions: {
    create(): Write
    select(id: string): Write
    clear(id: string): Write
    remove(id: string): Write
  }
  actions: { confirm(id: string, version: number): Write; cancel(id: string, version: number): Write }
  memory: { forget(id: string): Write } & (
    | { list: () => unknown; remember: (input: { content: string }) => Write }
    | { remember: (text: string) => Write }
  )
}
export type WindowMode = 'embedded' | 'sidebar' | 'floating' | 'fullscreen'
export interface AgentProps {
  agent: AgentSource
  mode?: WindowMode
  width?: number
  resizable?: boolean
  title?: string
  badge?: string
  accept?: string
  placeholder?: string
  confirmLabel?: string
  successLabel?: string
  welcome?: (ctx: { submit: (text: string) => void; running: boolean }) => unknown
  message?: (ctx: { message: Message }) => unknown
  preview?: (ctx: { draft: Draft }) => unknown
  onClose?: () => void
}
export function activeDraft(drafts: Draft[], id: string, version: number) {
  return drafts.find((d) => d.id === id && d.version === version)
}
export function windowPosition(
  x: number,
  y: number,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  return {
    left: Math.max(0, Math.min(x, viewport.width - size.width)),
    top: Math.max(0, Math.min(y, viewport.height - size.height)),
  }
}
