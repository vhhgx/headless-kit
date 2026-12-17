import {
  h,
  defineComponent,
  shallowRef,
  onMounted,
  watchEffect,
  type DefineComponent,
  type VNodeChild,
} from 'vue'
import { listen, type Widget, type ElementFactory } from './widget.js'
const element: ElementFactory = (tag, attrs, ...children) => {
  const props = { ...attrs }
  if ('className' in props) {
    props.class = props.className
    delete props.className
  }
  if (props.onKeyDown) {
    props.onKeydown = props.onKeyDown
    delete props.onKeyDown
  }
  for (const event of ['DragStart', 'DragEnd', 'DragOver', 'PointerDown']) {
    const name = 'on' + event
    if (props[name]) {
      props['on' + event[0] + event.slice(1).toLowerCase()] = props[name]
      delete props[name]
    }
  }
  return h(tag, props, children.flat() as VNodeChild[])
}
export function vueWidget<P extends object, S>(widget: Widget<P, S>) {
  return defineComponent({
    name: widget.name,
    props: widget.props,
    setup(props, { slots }) {
      const state = widget.init(props as P)
      const revision = shallowRef(0)
      const redraw = () => {
        revision.value++
      }
      onMounted(() => watchEffect((cleanup) => cleanup(listen(widget.sources(props as P), redraw))))
      return () => {
        void revision.value
        const merged = { ...props } as Record<string, unknown>
        if (merged.resizable === '') merged.resizable = true
        for (const [key, slot] of Object.entries(slots))
          merged[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = slot
        return widget.render(element, merged as P, state, redraw) as VNodeChild
      }
    },
  }) as unknown as DefineComponent<P>
}
