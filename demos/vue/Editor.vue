<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { X, Trash2, Plus } from 'lucide-vue-next'
import { useTodo } from '@vhhg/todo/vue'
import { todo } from './kit'
import { tags, stages, fields, dateField, type Task } from '../shared/workspace'

const props = defineProps<{ task?: Task; stage: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())
const title = ref(props.task?.title ?? '')
const tag = ref(props.task?.tags[0] ?? '')
const stageId = ref(props.stage)
const date = ref(dateField(props.task))
const { tasks } = useTodo(todo)
const children = computed(() => tasks.value.filter((t) => t.parentId === props.task?.id))
const child = ref('')
async function addChild() {
  if (props.task && child.value.trim()) {
    await todo.subtasks.create(props.task.id, { title: child.value })
    child.value = ''
  }
}
async function save() {
  if (!title.value.trim()) return
  const data = fields(title.value, stageId.value, tag.value, date.value, props.task)
  if (props.task) await todo.tasks.update(props.task.id, data)
  else await todo.tasks.create(data)
  dialog.value?.close()
}
async function remove() {
  if (props.task && confirm('删除任务及其子任务？')) {
    await todo.tasks.remove(props.task.id)
    dialog.value?.close()
  }
}
</script>
<template>
  <dialog ref="dialog" aria-labelledby="edit-heading" @close="emit('close')">
    <header>
      <h2 id="edit-heading">{{ task ? '编辑任务' : '新建任务' }}</h2>
      <button aria-label="关闭" @click="dialog?.close()"><X /></button>
    </header>
    <form class="editor" id="edit" @submit.prevent="save">
      <label
        >任务名称<input v-model="title" required maxlength="120" placeholder="要完成什么？" autofocus
      /></label>
      <div class="pair">
        <label
          >状态<select v-model="stageId">
            <option v-for="s in stages" :key="s.id" :value="s.id">{{ s.title }}</option>
          </select></label
        >
        <label
          >标签<select v-model="tag">
            <option value="">无标签</option>
            <option v-for="t in tags" :key="t">{{ t }}</option>
          </select></label
        >
      </div>
      <label>截止日期<input v-model="date" type="date" /></label>
    </form>
    <section v-if="task" class="children">
      <b>子任务 · 即时保存</b>
      <label v-for="t in children" :key="t.id"
        ><input
          type="checkbox"
          :checked="t.status === 'completed'"
          @change="todo.tasks.toggle(t.id)"
        />{{ t.title }}</label
      >
      <form @submit.prevent="addChild">
        <input v-model="child" placeholder="添加子任务" maxlength="120" /><button
          aria-label="添加子任务"
          :disabled="!child.trim()"
        >
          <Plus />
        </button>
      </form>
    </section>
    <footer>
      <button v-if="task" class="danger" @click="remove"><Trash2 />删除</button
      ><button class="primary" form="edit" :disabled="!title.trim()">
        {{ task ? '保存修改' : '创建任务' }}
      </button>
    </footer>
  </dialog>
</template>
