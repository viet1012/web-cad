<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { flip } from '../commands/drafting'
import { dismiss, edit, quick } from './quickProps'
import { run } from './actions'

const GAP = 22
const box = ref<HTMLElement>()
const place = ref({ left: '0px', top: '0px' })

/** Bên phải, phía trên con trỏ; hết chỗ thì sang bên kia, để không nằm dưới con trỏ. */
function settle() {
  if (!box.value) return
  const { width, height } = box.value.getBoundingClientRect()
  const { x, y } = quick.at
  const roof = document.querySelector('.ml-cad-container')?.getBoundingClientRect().top ?? 0
  const free = {
    x: x + GAP + width < innerWidth ? x + GAP : x - GAP - width,
    y: y - GAP - height > roof ? y - GAP - height : y + GAP
  }
  const p = quick.pinned ?? free
  place.value = { left: `${Math.max(4, Math.min(p.x, innerWidth - width - 4))}px`, top: `${Math.max(4, Math.min(p.y, innerHeight - height - 4))}px` }
}
onMounted(settle)
watch(() => [quick.at, quick.pinned, quick.summary?.rows.length], () => void nextTick(settle))

function drag(e: PointerEvent) {
  if ((e.target as Element).closest('button')) return
  const bar = e.currentTarget as HTMLElement
  const { left, top } = box.value!.getBoundingClientRect()
  const [dx, dy] = [e.clientX - left, e.clientY - top]
  bar.setPointerCapture(e.pointerId)
  const move = (m: PointerEvent) => (quick.pinned = { x: m.clientX - dx, y: m.clientY - dy })
  bar.addEventListener('pointermove', move)
  bar.addEventListener('lostpointercapture', () => bar.removeEventListener('pointermove', move), { once: true })
}

type Box = HTMLInputElement | HTMLSelectElement
/** Xong thì trả bàn phím về cho dòng lệnh. */
function commit(e: Event, key: string, old: string | undefined) {
  const input = e.target as Box
  if (input.value !== (old ?? '') && !edit(key, input.value)) input.value = old ?? ''
  input.blur()
}
function giveUp(e: Event, old: string | undefined) {
  const input = e.target as Box
  input.value = old ?? ''
  input.blur()
}
function more() {
  dismiss()
  run('properties')
}
</script>

<template>
  <section ref="box" class="quick" aria-label="Thuộc tính nhanh" :style="place" @keydown.stop @contextmenu.prevent>
    <header title="Kéo để dời bảng" @pointerdown="drag">
      <i class="swatch" :style="{ background: quick.summary!.swatch ?? 'transparent' }" />
      <h2>{{ quick.summary!.title }}</h2>
      <button title="Tắt bảng này. Bật lại ở thanh trạng thái hoặc Ctrl+Shift+P" @mousedown.prevent @click="flip('quickProps')">Tắt</button>
      <button aria-label="Ẩn cho lần chọn này" title="Ẩn cho lần chọn này" @mousedown.prevent @click="dismiss">×</button>
    </header>
    <dl>
      <template v-for="r in quick.summary!.rows" :key="r.key">
        <dt>{{ r.name }}</dt>
        <dd>
          <select v-if="r.options" :value="r.value ?? ''" :disabled="!r.editable" :aria-label="r.name" @change="commit($event, r.key, r.value)" @keydown.esc="giveUp($event, r.value)">
            <option v-if="r.value === undefined" value="" disabled>Khác nhau</option>
            <option v-for="o in r.options" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
          <input
            v-else-if="r.editable"
            :value="r.value ?? ''"
            :placeholder="r.value === undefined ? 'Khác nhau' : ''"
            :aria-label="r.name"
            autocomplete="off"
            spellcheck="false"
            @focus="($event.target as HTMLInputElement).select()"
            @change="commit($event, r.key, r.value)"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @keydown.esc="giveUp($event, r.value)"
          />
          <span v-else :title="r.value">{{ r.value ?? 'Khác nhau' }}</span>
        </dd>
      </template>
    </dl>
    <p v-if="quick.why" role="alert">{{ quick.why }}</p>
    <button class="all" @mousedown.prevent @click="more">Xem tất cả (Ctrl+1)</button>
  </section>
</template>

<style scoped>
.quick {
  position: fixed;
  z-index: 1500;
  width: 250px;
  font-size: 12.5px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  box-shadow: var(--el-box-shadow-light);
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 6px 6px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  cursor: move;
  touch-action: none;
  user-select: none;
}
h2 {
  flex: 1;
  margin: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.swatch {
  flex: none;
  width: 12px;
  height: 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 2px;
}
button {
  padding: 2px 6px;
  font: inherit;
  color: var(--el-text-color-secondary);
  background: transparent;
  border: 0;
  border-radius: 3px;
  cursor: pointer;
}
button:hover {
  color: var(--el-text-color-primary);
  background: var(--el-fill-color);
}
dl {
  display: grid;
  grid-template-columns: 78px 1fr;
  gap: 3px 8px;
  align-items: center;
  margin: 0;
  padding: 7px 10px;
}
dt {
  color: var(--el-text-color-secondary);
}
dd {
  min-width: 0;
  margin: 0;
}
input,
select,
span {
  box-sizing: border-box;
  display: block;
  width: 100%;
  height: 24px;
  padding: 0 5px;
  overflow: hidden;
  font: inherit;
  line-height: 22px;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: inherit;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 3px;
}
select {
  padding: 0 1px;
}
option {
  color: var(--el-text-color-primary);
  background: var(--el-bg-color-overlay);
}
input,
select:enabled {
  border-color: var(--el-border-color-lighter);
}
input:hover,
select:enabled:hover {
  border-color: var(--el-border-color-hover);
}
input:focus,
select:focus {
  border-color: var(--el-color-primary);
  outline: none;
}
p {
  margin: 0;
  padding: 0 10px 6px;
  color: var(--el-color-danger);
}
.all {
  width: 100%;
  padding: 5px 10px;
  text-align: left;
  border-top: 1px solid var(--el-border-color-lighter);
  border-radius: 0 0 6px 6px;
}
</style>
