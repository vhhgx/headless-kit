import { createElement, useEffect, useReducer, useState, type ReactNode } from 'react'
import { listen, type Widget, type ElementFactory } from './widget.js'
const element: ElementFactory = (tag, attrs, ...children) => {
  const props = { ...attrs }
  if (props.onInput) {
    props.onChange = props.onInput
    delete props.onInput
  }
  return createElement(tag, props, ...(children.flat() as ReactNode[]))
}
export function reactWidget<P extends object, S>(widget: Widget<P, S>) {
  function Component(props: P) {
    const [state] = useState(() => widget.init(props))
    const [, redraw] = useReducer((i: number) => i + 1, 0)
    const sources = widget.sources(props)
    useEffect(() => {
      const off = listen(sources, redraw)
      redraw()
      return off
    }, sources)
    return widget.render(element, props, state, redraw) as ReactNode
  }
  Component.displayName = widget.name
  return Component
}
