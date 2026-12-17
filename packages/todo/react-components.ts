import { reactWidget } from '../shared/react-widget.js'
import { taskWidget, type TaskProps, type ListProps } from '../task-ui/components.js'
export type { TaskProps } from '../task-ui/components.js'
export const TodoList = reactWidget(taskWidget<ListProps>('TodoList'))
export const TaskDetailPopover = reactWidget(taskWidget<TaskProps>('TaskDetailPopover'))
export const TaskDetailPanel = reactWidget(taskWidget<TaskProps>('TaskDetailPanel'))
export const SubtaskList = reactWidget(taskWidget<TaskProps>('SubtaskList'))
export const SubtaskInput = reactWidget(taskWidget<TaskProps>('SubtaskInput'))
export const Checklist = reactWidget(taskWidget<TaskProps>('Checklist'))
