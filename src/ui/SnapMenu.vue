<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useSnap } from '../commands/pointInput'
import { state } from '../state'
import { SNAPS } from './snaps'

const box = ref<HTMLElement>()
const place = ref({ left: '0px', top: '0px' })
const close = () => (state.snapMenu = null)
function choose(word: string) {
  close()
  useSnap(word)
}
const outside = (e: Event) => {
  if (!box.value?.contains(e.target as Node)) close()
}
function escape(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  // Chỉ đóng menu, lệnh đang chạy vẫn tiếp tục.
  e.stopImmediatePropagation()
  e.preventDefault()
  close()
}
onMounted(() => {
  const { x, y } = state.snapMenu!
  const { width, height } = box.value!.getBoundingClientRect()
  place.value = { left: `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`, top: `${Math.max(4, Math.min(y, innerHeight - height - 4))}px` }
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', escape, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('keydown', escape, true)
})
</script>

<template>
  <!-- Giữ bàn phím ở ô nhập của lệnh đang chạy. -->
  <div ref="box" class="snap-menu" role="menu" aria-label="Bắt điểm cho lần bấm kế tiếp" :style="place" @mousedown.prevent @contextmenu.prevent>
    <button v-for="s in SNAPS" :key="s.word" role="menuitem" :class="{ first: s.word === 'M2P' }" @click="choose(s.word)">
      <span>{{ s.name }}</span><kbd>{{ s.word }}</kbd>
    </button>
  </div>
</template>

<style scoped>
.snap-menu {
  position: fixed;
  z-index: 3000;
  min-width: 230px;
  padding: 4px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  box-shadow: var(--el-box-shadow);
}
button {
  display: flex;
  justify-content: space-between;
  gap: 24px;
  width: 100%;
  padding: 6px 10px;
  font: inherit;
  font-size: 13px;
  text-align: left;
  color: var(--el-text-color-primary);
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}
button:hover {
  background: var(--el-fill-color);
}
.first {
  margin-bottom: 4px;
  font-weight: 600;
}
kbd {
  font: inherit;
  color: var(--el-text-color-secondary);
}
</style>
