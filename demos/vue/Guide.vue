<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Copy, X } from 'lucide-vue-next'
import { guide } from '../shared/guide'
const sections = guide('vue')
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const current = ref(0)
const copyText = ref('复制')
onMounted(() => dialog.value?.showModal())
async function copy() {
  try {
    await navigator.clipboard.writeText(sections[current.value].code)
    copyText.value = '已复制'
  } catch {
    copyText.value = '请手动复制'
  }
}
function select(i: number) {
  current.value = i
  copyText.value = '复制'
}
</script>
<template>
  <dialog ref="dialog" class="guide" aria-label="Vue 接入代码" @close="emit('close')">
    <header>
      <h2>Vue 3 接入代码</h2>
      <button aria-label="关闭" @click="dialog?.close()"><X /></button>
    </header>
    <nav>
      <button v-for="(s, i) in sections" :key="s.name" :aria-pressed="current === i" @click="select(i)">
        {{ s.name }}
      </button>
    </nav>
    <p>{{ sections[current].hint }}</p>
    <div class="snippet">
      <button @click="copy"><Copy />{{ copyText }}</button>
      <pre :key="current"><code>{{sections[current].code}}</code></pre>
    </div>
  </dialog>
</template>
