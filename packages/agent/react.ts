import { selectChat, type ChatSource } from './view.js'

import { useSnapshot } from '../shared/react.js'
export function useAgent<M, T extends ChatSource<M>>(source: ChatSource<M> & T) {
  const state = useSnapshot(source)
  return {
    state,
    agent: source,
    ...selectChat(state),
    send: source.send,
    stop: source.stop,
    retry: source.retry,
  }
}
