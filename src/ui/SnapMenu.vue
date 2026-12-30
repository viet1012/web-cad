<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { pointing, useSnap } from '../commands/pointInput'
import { state } from '../state'
import { FILTERS, FROM_POINTS, SNAPS } from './snaps'

const box = ref<HTMLElement>()
/** Không có lệnh nào đang hỏi điểm thì chỉ xem được. */
const idle = !pointing()
const filters = ref(false)
/** Menu con mở sang trái khi sát mép phải. */
const left = ref(false)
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
  left.value = x + 2 * width > innerWidth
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
    <p v-if="idle">Chạy một lệnh trước (LINE, MOVE…), hoặc bấm vào chấm grip, rồi mở menu này khi lệnh hỏi điểm.</p>
    <button v-for="s in FROM_POINTS" :key="s.word" role="menuitem" :disabled="idle" @click="choose(s.word)">
      <span>{{ s.name }}<small>{{ s.note }}</small></span><kbd>{{ s.word }}</kbd>
    </button>
    <div class="more" @mouseenter="filters = !idle" @mouseleave="filters = false">
      <button role="menuitem" aria-haspopup="menu" :aria-expanded="filters" :disabled="idle" @click="filters = true">
        <span>Point Filters<small>Lấy riêng X, Y, Z</small></span><kbd>▸</kbd>
      </button>
      <div v-if="filters" class="snap-menu sub" :class="{ left }" role="menu" aria-label="Point Filters">
        <button v-for="s in FILTERS" :key="s.word" role="menuitem" @click="choose(s.word)">
          <span>{{ s.name }}<small>{{ s.note }}</small></span>
        </button>
      </div>
    </div>
    <hr />
    <button v-for="s in SNAPS" :key="s.word" role="menuitem" :disabled="idle" @click="choose(s.word)">
      <span>{{ s.name }}<small>{{ s.note }}</small></span><kbd>{{ s.word }}</kbd>
    </button>
  </div>
</template>

<style scoped>
.snap-menu {
  position: fixed;
  z-index: 3000;
  min-width: 280px;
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
button:disabled {
  opacity: 0.45;
  cursor: default;
}
button:hover:enabled {
  background: var(--el-fill-color);
}
.more {
  position: relative;
}
.sub {
  position: absolute;
  top: -5px;
  left: 100%;
  min-width: 210px;
}
.sub.left {
  right: 100%;
  left: auto;
}
small {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
p {
  max-width: 280px;
  margin: 0;
  padding: 6px 10px 8px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
hr {
  margin: 4px 0;
  border: 0;
  border-top: 1px solid var(--el-border-color);
}
kbd {
  font: inherit;
  color: var(--el-text-color-secondary);
}
</style>
