// Only intrinsic elements cross the renderer boundary. Slots stay native Vue/React nodes.
export type ElementFactory = (
  tag: string,
  attrs: Record<string, unknown> | null,
  ...children: unknown[]
) => unknown
export type Redraw = () => void
export interface Widget<P extends object, S> {
  name: string
  props: (keyof P & string)[]
  init: (props: P) => S
  sources: (props: P) => ({ subscribe(fn: Redraw): () => void } | undefined)[]
  render: (h: ElementFactory, p: P, s: S, redraw: Redraw) => unknown
}
export function listen(sources: ReturnType<Widget<object, unknown>['sources']>, redraw: Redraw) {
  const cleanup = sources.map((source) => source?.subscribe(redraw))
  window.addEventListener('resize', redraw)
  return () => {
    cleanup.forEach((off) => off?.())
    window.removeEventListener('resize', redraw)
  }
}
export type FieldEvent = { currentTarget: HTMLInputElement }
export function icon(h: ElementFactory, name: keyof typeof paths) {
  return h(
    'svg',
    {
      width: 17,
      height: 17,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      style: { strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
      'aria-hidden': true,
    },
    h('path', { d: paths[name] }),
  )
}
const paths = {
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  shrink: 'M4 10h6V4m4 0v6h6m0 4h-6v6m-4 0v-6H4',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  next: 'M9 5l7 7-7 7',
  check: 'M5 12l4 4L19 6',
  list: 'M3 6l2 2 4-5m3 3h9M3 16l2 2 4-5m3 3h9',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18',
  flag: 'M5 21V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0',
  tag: 'M3 3h9l10 10-9 9L3 12z M8 8h.1',
  dots: 'M4 12h1m6 0h1m6 0h1',
  send: 'M12 20V4m-7 7 7-7 7 7',
  stop: 'M6 6h12v12H6z',
  attach: 'M21 11 12 20a6 6 0 0 1-8-9l9-9a4 4 0 1 1 6 6l-9 9a2 2 0 0 1-3-3l9-9',
  chat: 'M3 4h18v13H9l-6 4zM7 9h10m-10 4h6',
  spark: 'M11 3q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9M19 2v5m-2.5-2.5h5',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  memory: 'M5 3h14v18l-7-5-7 5z',
  branch: 'M5 3v12a3 3 0 0 0 3 3h12M5 8h15m-3-3 3 3-3 3m0 4 3 3-3 3',
}
export function button(
  h: ElementFactory,
  label: string,
  symbol: keyof typeof paths,
  click: (e: MouseEvent) => void,
  extra: Record<string, unknown> = {},
) {
  return h(
    'button',
    { type: 'button', 'aria-label': label, title: label, onClick: click, ...extra },
    icon(h, symbol),
  )
}
