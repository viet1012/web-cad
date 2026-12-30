<script setup lang="ts">
import { AcDbPatSvgRenderer, AcDbPredefinedAcadIsoPat } from '@mlightcad/data-model'
import { ElButton, ElDialog } from 'element-plus'
import { computed, nextTick, ref } from 'vue'
import { hatchRequest } from '../commands/hatchDialog'
import type { HatchLook } from '../commands/hatchEdit'
import { state } from '../state'

/** Mẫu hay dùng trong bản vẽ cơ khí nằm trước. */
const OFTEN = ['SOLID', 'ANSI31', 'ANSI32', 'ANSI33', 'ANSI37', 'ANSI38']
const draw = new AcDbPatSvgRenderer()
const swatches = new Map<string, string>()
const swatch = (name: string) => {
  const pattern = AcDbPredefinedAcadIsoPat.patterns.find(p => p.name.toUpperCase() === name)
  if (!swatches.has(name)) swatches.set(name, pattern ? draw.renderPattern(pattern, { width: 56, height: 36, stroke: 'currentColor', background: 'transparent' }) : '')
  return swatches.get(name)!
}
const names = [...new Set([...OFTEN, ...AcDbPredefinedAcadIsoPat.patterns.map(p => p.name.toUpperCase())])]

const pattern = ref<string>()
const scale = ref('')
const angle = ref('')
const search = ref('')
const why = ref('')
const list = ref<HTMLElement>()
const solid = computed(() => pattern.value === 'SOLID')
const shown = computed(() => names.filter(n => n.includes(search.value.trim().toUpperCase())))
/** Mẫu riêng của file, không có trong danh sách. */
const foreign = computed(() => (hatchRequest.initial.pattern && !names.includes(hatchRequest.initial.pattern) ? hatchRequest.initial.pattern : ''))

async function opened() {
  const { initial } = hatchRequest
  pattern.value = initial.pattern
  scale.value = initial.scale === undefined ? '' : String(initial.scale)
  angle.value = initial.angle === undefined ? '' : String(initial.angle)
  search.value = why.value = ''
  await nextTick()
  list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
}
const number = (text: string) => (text.trim() ? Number(text.trim().replace(',', '.')) : undefined)
function apply() {
  const { initial } = hatchRequest
  // Chỉ gửi thứ đã đổi, để các mặt cắt khác nhau giữ phần còn lại của mình.
  const look: HatchLook = {}
  if (pattern.value !== initial.pattern) look.pattern = pattern.value
  if (!solid.value) {
    if (number(scale.value) !== initial.scale) look.scale = number(scale.value)
    if (number(angle.value) !== initial.angle) look.angle = number(angle.value)
  }
  why.value = hatchRequest.check(look) ?? ''
  if (!why.value) hatchRequest.resolve?.(look)
}
</script>

<template>
  <el-dialog :model-value="state.dialog === 'hatch'" :title="hatchRequest.count > 1 ? `Sửa ${hatchRequest.count} mặt cắt` : 'Sửa mặt cắt'" width="min(560px, 96vw)" append-to-body :close-on-click-modal="false" @open="opened" @close="hatchRequest.resolve?.(undefined)">
    <form @submit.prevent="apply" @keydown.stop>
      <label class="find">Mẫu <input v-model="search" type="search" placeholder="Tìm theo tên" autocomplete="off" @keydown.enter.prevent /></label>
      <p v-if="foreign" class="note">Đang dùng mẫu riêng của file: {{ foreign }}</p>
      <p v-else-if="pattern === undefined" class="note">Các mặt cắt đang chọn dùng mẫu khác nhau.</p>
      <div ref="list" class="list" role="listbox" aria-label="Mẫu mặt cắt">
        <button v-for="n in shown" :key="n" type="button" role="option" :aria-selected="n === pattern" @click="pattern = n">
          <i v-if="n === 'SOLID'" class="full" /><i v-else v-html="swatch(n)" />{{ n }}
        </button>
        <p v-if="!shown.length" class="note">Không có mẫu nào khớp.</p>
      </div>
      <div class="row">
        <label>Tỉ lệ <input v-model="scale" inputmode="decimal" :disabled="solid" :placeholder="hatchRequest.initial.scale === undefined ? 'Khác nhau' : ''" autocomplete="off" /></label>
        <label>Góc (độ) <input v-model="angle" inputmode="decimal" :disabled="solid" :placeholder="hatchRequest.initial.angle === undefined ? 'Khác nhau' : ''" autocomplete="off" /></label>
      </div>
      <p v-if="why" class="why" role="alert">{{ why }}</p>
      <footer>
        <el-button @click="hatchRequest.resolve?.(undefined)">Huỷ</el-button>
        <el-button type="primary" native-type="submit">Áp dụng</el-button>
      </footer>
    </form>
  </el-dialog>
</template>

<style scoped>
.find,
.row label {
  display: flex;
  align-items: center;
  gap: 10px;
}
input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}
input:focus {
  border-color: var(--el-color-primary);
  outline: none;
}
input:disabled {
  opacity: 0.45;
}
.list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  gap: 6px;
  max-height: 260px;
  margin: 10px 0;
  overflow: auto;
}
.list button {
  display: grid;
  gap: 4px;
  justify-items: center;
  padding: 6px 4px;
  overflow: hidden;
  font: inherit;
  font-size: 11.5px;
  color: var(--el-text-color-primary);
  background: transparent;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  cursor: pointer;
}
.list button:hover {
  background: var(--el-fill-color-light);
}
.list button[aria-selected='true'] {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 1px var(--el-color-primary);
}
.list i {
  width: 56px;
  height: 36px;
}
.full {
  background: currentColor;
}
.row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.note {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
}
.why {
  margin: 10px 0 0;
  color: var(--el-color-danger);
}
footer {
  margin-top: 16px;
  text-align: right;
}
</style>
