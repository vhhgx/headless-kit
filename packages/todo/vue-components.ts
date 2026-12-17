import { vueWidget } from '../shared/vue-widget.js'
import { taskWidget, type TaskProps, type ListProps } from '../task-ui/components.js'
export type { TaskProps } from '../task-ui/components.js'
export const TodoList = vueWidget(taskWidget<ListProps>('TodoList'))
export const TaskDetailPopover = vueWidget(taskWidget<TaskProps>('TaskDetailPopover'))
export const TaskDetailPanel = vueWidget(taskWidget<TaskProps>('TaskDetailPanel'))
export const SubtaskList = vueWidget(taskWidget<TaskProps>('SubtaskList'))
export const SubtaskInput = vueWidget(taskWidget<TaskProps>('SubtaskInput'))
export const Checklist = vueWidget(taskWidget<TaskProps>('Checklist'))
