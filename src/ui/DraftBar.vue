<script setup lang="ts">
import { AcDbSysVarManager } from '@mlightcad/data-model'
import { nextTick, onBeforeUnmount, onMounted } from 'vue'
import { flip } from '../commands/drafting'
import { state } from '../state'

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
const modes = [
  { name: 'grid', label: 'Lưới (F7)', icon: svg('<path d="M4 4h16v16H4zM9.300 4v16M14.700 4v16M4 9.300h16M4 14.700h16"/>') },
  { name: 'snap', label: 'Bước theo mắt lưới (F9)', icon: svg('<path d="M5 5h.01M12 5h.01M19 5h.01M5 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01" stroke-width="2.600"/><path d="M12 9v6M9 12h6"/>') },
  { name: 'osnap', label: 'Bắt điểm (F3)', icon: svg('<path d="M4 9h11v11H4z"/><path d="M15 9l5-5"/><path d="M12 6h6v6h-6z" stroke-width="2.200"/>') },
  { name: 'otrack', label: 'Truy bắt điểm (F11)', icon: svg('<path d="M4 18h.01M8 18h2M13 18h2M18 18h2M6 16v-2M6 11V9M6 6V4" /><path d="M13 9h6M16 6v6"/>') },
  { name: 'quickProps', label: 'Thuộc tính nhanh khi bấm chọn (Ctrl+Shift+P)', icon: svg('<path d="M4 4l5 12 2-5 5-2z"/><path d="M14 15h6M14 19h6"/>') }
] as const

/** Nằm chung hàng với các nút của thư viện ở thanh trạng thái; thanh đó có thể bị ẩn rồi dựng lại. */
const host = Object.assign(document.createElement('div'), { className: 'draft-bar' })
const attach = () => {
  const bar = document.querySelector('.ml-status-bar-right')
  if (bar && host.parentElement !== bar) bar.prepend(host)
}
const later = () => void nextTick(attach)
onMounted(() => {
  later()
  AcDbSysVarManager.instance().events.sysVarChanged.addEventListener(later)
})
onBeforeUnmount(() => {
  AcDbSysVarManager.instance().events.sysVarChanged.removeEventListener(later)
  host.remove()
})
</script>

<template>
  <Teleport :to="host">
    <el-tooltip v-for="m in modes" :key="m.name" :content="`${m.label}: ${state[m.name] ? 'đang bật' : 'đang tắt'}`" placement="top" :hide-after="0">
      <button class="mode" :aria-label="m.label" :aria-pressed="state[m.name]" @mousedown.prevent @click="flip(m.name)" v-html="m.icon" />
    </el-tooltip>
  </Teleport>
</template>

<style>
.draft-bar {
  display: flex;
  align-items: center;
}
.draft-bar .mode {
  display: grid;
  place-items: center;
  width: 28px;
  height: 24px;
  padding: 0;
  color: var(--el-text-color-regular);
  background: transparent;
  border: 0;
  border-radius: 3px;
  cursor: pointer;
}
.draft-bar .mode:hover {
  background: var(--el-fill-color);
}
.draft-bar .mode[aria-pressed='true'] {
  color: var(--el-color-primary);
}
</style>
