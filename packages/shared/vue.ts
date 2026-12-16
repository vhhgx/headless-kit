import { shallowRef, onScopeDispose } from 'vue'
import type { Source } from './store.js'
export function useSnapshot<S>(source: Source<S>) {
  const state = shallowRef<S>(source.getSnapshot())
  onScopeDispose(
    source.subscribe((next) => {
      state.value = next
    }),
  )
  return state
}
