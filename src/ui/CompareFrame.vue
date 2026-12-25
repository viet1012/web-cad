<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { state } from '../state'

const props = defineProps<{ dataUrl: string }>()
const frame = ref<HTMLIFrameElement>()
const flipped = ref(0)

function onMessage(e: MessageEvent) {
  if (e.origin !== location.origin || e.source !== frame.value?.contentWindow) return
  if (e.data === 'compare-ready' && state.compare) {
    const [left, right] = state.compare
    const plain = (s: typeof left) => ({ name: s.name, label: s.label, data: s.data })
    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    frame.value!.contentWindow!.postMessage({ left: plain(left), right: plain(right), baseUrl: props.dataUrl, theme }, location.origin)
  }
}
function swap() {
  if (!state.compare) return
  state.compare = [state.compare[1], state.compare[0]]
  flipped.value++
}
onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<template>
  <section v-if="state.compare" class="compare" role="dialog" aria-label="So sánh bản vẽ">
    <header class="topbar">
      <b>So sánh</b>
      <span class="side"><i class="old" />Cũ: {{ state.compare[0].label }}</span>
      <span class="side"><i class="new" />Mới: {{ state.compare[1].label }}</span>
      <span class="grow" />
      <button @click="swap">Đổi bên</button>
      <button class="primary" @click="state.compare = null">Đóng so sánh</button>
    </header>
    <iframe :key="flipped" ref="frame" src="./compare.html" title="So sánh hai bản vẽ" />
  </section>
</template>

<style scoped>
.compare {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color-page);
}
.topbar {
  height: var(--topbar);
  flex: none;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 10px 0 14px;
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--el-border-color);
  font-size: 13px;
}
.side {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.side i {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-right: 6px;
}
.old {
  background: #e11d48;
}
.new {
  background: #22c55e;
}
.grow {
  flex: 1;
}
iframe {
  flex: 1;
  width: 100%;
  border: 0;
}
</style>
