import { selectChat, type ChatSource } from './view.js'

import { computed } from 'vue'
import { useSnapshot } from '../shared/vue.js'
export function useAgent<M, T extends ChatSource<M>>(source: ChatSource<M> & T) {
  const state = useSnapshot(source)
  const view = computed(() => selectChat(state.value))
  return {
    state,
    agent: source,
    sessions: computed(() => view.value.sessions),
    activeSession: computed(() => view.value.activeSession),
    messages: computed(() => view.value.messages),
    runs: computed(() => view.value.runs),
    running: computed(() => view.value.running),
    error: computed(() => view.value.error),
    usage: computed(() => view.value.usage),
    contextUsage: computed(() => view.value.contextUsage),
    memories: computed(() => view.value.memories),
    drafts: computed(() => view.value.drafts),
    send: source.send,
    stop: source.stop,
    retry: source.retry,
  }
}
