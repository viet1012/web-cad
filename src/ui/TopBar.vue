<script setup lang="ts">
import { computed } from 'vue'
import { history } from '../io/history'
import { state } from '../state'
import { showAll } from '../commands/zoom'
import { run, save } from './actions'

const emit = defineEmits<{ (e: 'home'): void }>()
const mac = /Mac/.test(navigator.platform)
const status = computed(() => {
  if (state.busy) return `${state.busy}…`
  if (!state.dirty) return ''
  if (!state.autosavedAt) return 'Chưa lưu'
  const time = new Date(state.autosavedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  return `Chưa lưu, bản dự phòng lúc ${time}`
})
</script>

<template>
  <header class="topbar">
    <button class="brand" title="Về màn hình bắt đầu" @click="emit('home')"><img src="./logo.svg" alt="" width="20" height="20" />S-CAD</button>
    <span class="name" :title="state.fileName">{{ state.fileName }}</span>
    <span class="status" role="status">{{ status }}</span>
    <span class="grow" />
    <button :disabled="!state.ready" title="Đưa cả bản vẽ về giữa màn hình (lệnh ZOOM, chọn Extents)" @click="showAll()">Xem toàn bộ</button>
    <button :disabled="!!state.busy" :title="mac ? 'Lưu (Cmd+S)' : 'Lưu (Ctrl+S)'" class="primary" @click="save">Lưu</button>
    <button :disabled="!!state.busy" @click="run('saveas')">Lưu thành…</button>
    <button :disabled="!!state.busy" @click="run('plot')">In PDF</button>
    <button :aria-pressed="history.open" @click="history.open = !history.open">Lịch sử</button>
  </header>
</template>

<style scoped>
.topbar {
  position: fixed;
  inset: 0 0 auto 0;
  height: var(--topbar);
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  background: var(--el-bg-color-page);
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--el-border-color);
  font-size: 13px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: 700;
  border-color: transparent;
  white-space: nowrap;
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 40vw;
}
.status {
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.grow {
  flex: 1;
}
@media (max-width: 640px) {
  .status {
    display: none;
  }
}
button[aria-pressed='true'] {
  background: var(--el-fill-color-dark) !important;
}
</style>
