import { shallowRef, onScopeDispose, type ShallowRef } from 'vue'
import type { Source } from './store.js'
export function useSnapshot<S>(source: Source<S>): ShallowRef<S> {
  const state = shallowRef<S>(source.getSnapshot())
  onScopeDispose(
    source.subscribe((next) => {
      state.value = next
    }),
  )
  return state
}
