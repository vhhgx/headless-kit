import { useSyncExternalStore } from 'react'
import type { Source } from './store.js'
export function useSnapshot<S>(source: Source<S>) {
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
}
