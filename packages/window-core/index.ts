import { check, freeze, uuid } from '../shared/store.js'
export interface Size {
  width: number
  height: number
}
export interface ToolWindow<M = unknown> extends Size {
  id: string
  type: string
  title: string
  meta?: M
  layer: number
  minimized: boolean
  maximized: boolean
}
export interface WindowOptions<M> {
  defaultSize?: Size
  minSize?: Size
  maxSize?: Size
  gap?: number
  margin?: number
  dockHeight?: number
  sheetWidth?: number
  maxWindows?: number
  initial?: ToolWindow<M>[]
}
export function createWindowManager<M = unknown>(opts: WindowOptions<M> = {}) {
  const min = opts.minSize ?? { width: 320, height: 240 }
  const max = opts.maxSize ?? { width: 960, height: 1024 }
  const gap = opts.gap ?? 16
  const margin = opts.margin ?? 16
  let list = freeze(structuredClone(opts.initial ?? []))
  let layer = list.reduce((last, w) => Math.max(w.layer, last), 0)
  const listeners = new Set<(state: readonly ToolWindow<M>[]) => void>()
  function commit(next: ToolWindow<M>[]) {
    list = freeze(structuredClone(next))
    listeners.forEach((fn) => fn(list))
  }
  function lookup(key: string) {
    const win = list.find((w) => w.id === key)
    check(win, 'unknown_window')
    return win
  }
  function patch(key: string, data: Partial<ToolWindow<M>>) {
    lookup(key)
    commit(list.map((w) => (w.id === key ? { ...w, ...data } : w)))
  }
  function clamp(size: Size) {
    check(Number.isFinite(size.width) && Number.isFinite(size.height), 'invalid_size')
    return {
      width: Math.min(max.width, Math.max(min.width, size.width)),
      height: Math.min(max.height, Math.max(min.height, size.height)),
    }
  }
  function focus(key: string) {
    patch(key, { layer: ++layer, minimized: false })
  }
  function getLayout(viewport: Size) {
    const visible = list.filter((w) => !w.minimized).sort((a, b) => b.layer - a.layer)
    const sheet = viewport.width <= (opts.sheetWidth ?? 620)
    const inset = sheet ? 0 : margin
    const bottom = sheet ? 0 : (opts.dockHeight ?? 60)
    let right = inset
    const width = Math.max(0, viewport.width - 2 * inset),
      height = Math.max(0, viewport.height - bottom - inset)
    const tiles: Array<Size & { id: string; right: number; bottom: number; layer: number }> = []
    const overflow: string[] = []
    for (const win of visible) {
      const full = sheet || win.maximized
      const size = clamp(win)
      const w = full ? width : Math.min(size.width, width)
      if (tiles.length && right + w > width + inset) {
        overflow.push(win.id)
        continue
      }
      tiles.push({
        id: win.id,
        right,
        bottom,
        width: w,
        height: full ? height : Math.min(height, size.height),
        layer: win.layer,
      })
      right += w + gap
    }
    return { tiles, overflow, sheet }
  }
  return {
    getSnapshot: () => list as readonly ToolWindow<M>[],
    subscribe(fn: (s: readonly ToolWindow<M>[]) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    open(input: { id?: string; type: string; title: string; meta?: M; size?: Size }) {
      const key = input.id ?? uuid()
      if (list.some((w) => w.id === key)) {
        focus(key)
        return lookup(key)
      }
      check(list.length < (opts.maxWindows ?? Infinity), 'window_limit')
      commit([
        ...list,
        {
          title: input.title,
          type: input.type,
          id: key,
          meta: input.meta,
          layer: ++layer,
          minimized: false,
          maximized: false,
          ...clamp(input.size ?? opts.defaultSize ?? { width: 560, height: 560 }),
        },
      ])
      return lookup(key)
    },
    focus,
    minimize: (key: string) => patch(key, { minimized: true }),
    restore: (key: string) => patch(key, { minimized: false, maximized: false, layer: ++layer }),
    maximize: (key: string) => patch(key, { minimized: false, maximized: true, layer: ++layer }),
    resize: (key: string, size: Size) => patch(key, { ...clamp(size), maximized: false }),
    close(key: string) {
      commit(list.filter((w) => w.id !== key))
    },
    getLayout,
    fit(viewport: Size) {
      const { overflow } = getLayout(viewport)
      if (overflow.length)
        commit(list.map((w) => (overflow.includes(w.id) ? { ...w, minimized: true } : w)))
      return getLayout(viewport)
    },
  }
}
