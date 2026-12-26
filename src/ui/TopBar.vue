<script setup lang="ts">
import { computed } from 'vue'
import { history } from '../io/history'
import { state } from '../state'
import { showAll } from '../commands/zoom'
import { canWriteFiles, run, save, toggleAutoWrite } from './actions'
import { topIcons } from './topIcons'

const emit = defineEmits<{ (e: 'home'): void }>()
const mac = /Mac/.test(navigator.platform)
const writable = canWriteFiles()
const clock = (time: number) => new Date(time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
const status = computed(() => {
  if (state.busy) return `${state.busy}…`
  const auto = writable && state.autoWrite
  if (!state.dirty) return auto && state.writtenAt ? `Đã tự ghi vào file lúc ${clock(state.writtenAt)}` : ''
  if (auto && state.writePaused) return 'Chưa lưu, tự ghi đang tạm dừng'
  if (auto && !state.linked) return 'Chưa lưu, bấm Lưu để chọn file tự ghi'
  if (auto) return state.writtenAt ? `Có thay đổi mới, sẽ tự ghi (lần trước ${clock(state.writtenAt)})` : 'Có thay đổi mới, sẽ tự ghi vào file'
  return state.autosavedAt ? `Chưa lưu, bản dự phòng lúc ${clock(state.autosavedAt)}` : 'Chưa lưu'
})
const autoTitle = writable
  ? 'Khi bật, app tự ghi thay đổi vào file bạn đã chọn, khoảng mỗi phút'
  : 'Trình duyệt này không cho ghi thẳng vào file. Hãy dùng Chrome hoặc Edge, mở app qua localhost hoặc HTTPS'
const key = mac ? 'Cmd' : 'Ctrl'
const tools = computed(() => {
  const free = state.ready && !state.busy
  return [
    [
      { icon: topIcons.new, label: 'Bản vẽ mới', on: free, go: () => run('qnew') },
      { icon: topIcons.open, label: 'Mở file DWG, DXF', on: free, go: () => run('open') },
      { icon: topIcons.save, label: `Lưu (${key}+S)`, on: free, go: save, dirty: state.dirty },
      { icon: topIcons.saveAs, label: `Lưu thành… (${key}+Shift+S)`, on: free, go: () => run('saveas') },
      { icon: topIcons.plot, label: 'In ra PDF', on: free, go: () => run('plot') }
    ],
    [
      { icon: topIcons.undo, label: `Hoàn tác (${key}+Z)`, on: free && state.canUndo, go: () => run('undo') },
      { icon: topIcons.redo, label: `Làm lại (${key}+Y)`, on: free && state.canRedo, go: () => run('redo') }
    ]
  ]
})
</script>

<template>
  <!-- Giữ bàn phím ở bản vẽ: bấm nút xong gõ lệnh được ngay, phím cách không bấm lại nút. -->
  <header class="topbar" @mousedown.prevent>
    <button class="brand" title="Về màn hình bắt đầu" @click="emit('home')"><img src="./logo.svg" alt="" width="20" height="20" />S-CAD</button>
    <div class="tools" role="toolbar" aria-label="Thao tác với file">
      <template v-for="(group, i) in tools" :key="i">
        <span v-if="i" class="line" />
        <el-tooltip v-for="t in group" :key="t.icon" :content="t.label" placement="bottom" :show-after="300" :hide-after="0">
          <button class="icon" :class="{ dirty: 'dirty' in t && t.dirty }" :disabled="!t.on" :aria-label="t.label" @click="t.go" v-html="t.icon" />
        </el-tooltip>
      </template>
    </div>
    <span class="title">
      <span class="name" :title="state.fileName">{{ state.fileName }}</span>
      <span class="status" role="status">{{ status }}</span>
    </span>
    <button :disabled="!state.ready" title="Đưa cả bản vẽ về giữa màn hình (lệnh ZOOM, chọn Extents)" @click="showAll()">Xem toàn bộ</button>
    <button :disabled="!writable || !state.ready || !!state.busy" :aria-pressed="writable && state.autoWrite" :title="autoTitle" @click="toggleAutoWrite">Tự ghi vào file</button>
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
}
.tools {
  display: flex;
  align-items: center;
  gap: 2px;
}
.tools .icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border-color: transparent;
}
.tools .icon:disabled {
  opacity: 0.35;
}
/* Chấm nhỏ trên nút Lưu: còn thay đổi chưa lưu */
.tools .dirty::after {
  content: '';
  position: absolute;
  top: 3px;
  right: 3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--el-color-warning);
}
.line {
  width: 1px;
  height: 18px;
  margin: 0 5px;
  background: var(--el-border-color);
}
.title {
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: center;
  align-items: baseline;
  gap: 10px;
}
.status {
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
@media (max-width: 900px) {
  .status {
    display: none;
  }
}
button[aria-pressed='true'] {
  background: var(--el-fill-color-dark) !important;
}
</style>
