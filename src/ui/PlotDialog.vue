<script setup lang="ts">
import { AcApDocManager, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import { ElDialog } from 'element-plus'
import { computed, reactive, ref } from 'vue'
import { type Box, fitScale, modelBox, type Paper, PAPERS, plot, plotWindow, sheetSize, unitName, unitToMm } from '../commands/plot'
import { state } from '../state'
import { busy, run } from './actions'

const form = reactive({ paper: 'A3' as Paper, portrait: false, area: 'all' as 'all' | 'view' | 'window', scale: 'fit', custom: 30, margin: 10, mono: true, keepLayout: false })
const PDF_ONLY = 'cad.plotPdf'
const toPrinter = ref(localStorage.getItem(PDF_ONLY) !== '1')
const SCALES = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]
const box = ref<Box>({ minX: 0, minY: 0, maxX: 1, maxY: 1 })
const unit = ref('mm')
const mm = ref(1)

function readBox(): Box {
  const { doc, view } = AcApDocManager.instance.context
  if (form.area === 'window' && plotWindow.box) return plotWindow.box
  if (form.area === 'view') {
    const v = view as AcTrView2d
    const a = v.screenToWorld({ x: 0, y: 0 })
    const b = v.screenToWorld({ x: v.width, y: v.height })
    return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) }
  }
  return modelBox(doc.database)
}
function refresh() {
  box.value = readBox()
}
function opened() {
  const db = AcApDocManager.instance.curDocument.database
  unit.value = unitName(db)
  mm.value = unitToMm(db)
  form.keepLayout = false
  if (plotWindow.box) form.area = 'window'
  refresh()
  form.portrait = box.value.maxY - box.value.minY > (box.value.maxX - box.value.minX) * 1.1
}
function pickWindow() {
  state.dialog = null
  run('plotwindow')
}
function close() {
  state.dialog = null
  plotWindow.box = undefined
  if (form.area === 'window') form.area = 'all'
}

const fit = computed(() => fitScale({ ...form, box: box.value }, mm.value))
const wanted = computed(() => (form.scale === 'fit' ? undefined : form.scale === 'custom' ? Number(form.custom) : Number(form.scale)))
const valid = computed(() => wanted.value === undefined || wanted.value > 0)
const overflow = computed(() => valid.value && wanted.value !== undefined && wanted.value < fit.value * 0.999)
const sheet = computed(() => sheetSize(form))
const drawn = computed(() => {
  const n = (valid.value ? wanted.value : undefined) ?? fit.value
  const w = Math.min(((box.value.maxX - box.value.minX) * mm.value) / n, sheet.value.w - 2 * form.margin)
  const h = Math.min(((box.value.maxY - box.value.minY) * mm.value) / n, sheet.value.h - 2 * form.margin)
  return { x: (sheet.value.w - w) / 2, y: (sheet.value.h - h) / 2, w, h }
})
const ratio = (n: number) => (n < 1 ? `${show(1 / n)}:1` : `1:${show(n)}`)
const show = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 100) / 100).toLocaleString('vi-VN')

async function submit() {
  if (!valid.value) return
  const options = { paper: form.paper, portrait: form.portrait, margin: form.margin, scale: wanted.value, box: { ...box.value }, mono: form.mono, keepLayout: form.keepLayout, toPrinter: toPrinter.value }
  localStorage.setItem(PDF_ONLY, toPrinter.value ? '0' : '1')
  close()
  await busy(options.toPrinter ? 'In' : 'Xuất PDF', () => plot(options))
}
</script>

<template>
  <el-dialog :model-value="state.dialog === 'plot'" title="In bản vẽ" width="min(680px, 96vw)" append-to-body @open="opened" @close="state.dialog === 'plot' && close()">
    <form class="form split" @submit.prevent="submit">
      <div>
        <label>
          In ra
          <select v-model="toPrinter">
            <option :value="true">Máy in (chọn máy ở bước sau)</option>
            <option :value="false">File PDF</option>
          </select>
        </label>
        <div class="row">
          <label>
            Khổ giấy
            <select v-model="form.paper">
              <option v-for="(_, k) in PAPERS" :key="k">{{ k }}</option>
            </select>
          </label>
          <label>
            Hướng giấy
            <select v-model="form.portrait">
              <option :value="false">Ngang</option>
              <option :value="true">Dọc</option>
            </select>
          </label>
        </div>
        <label>
          Vùng in
          <select v-model="form.area" @change="refresh">
            <option value="all">Toàn bộ bản vẽ</option>
            <option value="view">Phần đang nhìn thấy</option>
            <option value="window" :disabled="!plotWindow.box">Vùng đã khoanh</option>
          </select>
        </label>
        <button type="button" class="wide" @click="pickWindow">Khoanh vùng in trên bản vẽ</button>
        <div class="row">
          <label>
            Tỉ lệ
            <select v-model="form.scale">
              <option value="fit">Vừa khổ giấy</option>
              <option v-for="n in SCALES" :key="n" :value="String(n)">1:{{ n }}</option>
              <option value="custom">Khác…</option>
            </select>
          </label>
          <label v-if="form.scale === 'custom'">1 : n<input v-model.number="form.custom" type="number" min="0.01" step="any" required /></label>
          <label v-else>Lề (mm)<input v-model.number="form.margin" type="number" min="0" max="60" required /></label>
        </div>
        <label class="check"><input v-model="form.mono" type="checkbox" /> In đen trắng</label>
        <label class="check"><input v-model="form.keepLayout" type="checkbox" /> Giữ lại trang in thành layout trong bản vẽ</label>
      </div>
      <figure>
        <svg :viewBox="`-4 -4 ${sheet.w + 8} ${sheet.h + 8}`" role="img" aria-label="Vị trí bản vẽ trên tờ giấy">
          <rect :width="sheet.w" :height="sheet.h" class="paper" />
          <rect :x="drawn.x" :y="drawn.y" :width="drawn.w" :height="drawn.h" class="area" :class="{ overflow }" />
        </svg>
        <figcaption>
          <template v-if="overflow">Bản vẽ lớn hơn tờ giấy ở tỉ lệ này, phần thừa sẽ bị cắt. Cần 1:{{ show(Math.ceil(fit)) }} trở lên.</template>
          <template v-else>{{ wanted ? `Tỉ lệ ${ratio(wanted)}` : `Tỉ lệ khoảng ${ratio(fit)}` }}. Đơn vị bản vẽ: {{ unit }}.</template>
        </figcaption>
      </figure>
      <div class="foot">
        <button type="button" @click="close">Huỷ</button>
        <button class="primary" :disabled="!valid || !!state.busy">{{ toPrinter ? 'In…' : 'Xuất PDF' }}</button>
      </div>
    </form>
  </el-dialog>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}
.split .foot {
  grid-column: 1 / -1;
}
figure {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
svg {
  width: 100%;
  height: 230px;
}
.paper {
  fill: #fff;
  stroke: #8a8f99;
  stroke-width: 1;
}
.area {
  fill: #409eff33;
  stroke: #1f7ae0;
  stroke-width: 1.5;
}
.area.overflow {
  fill: #f56c6c33;
  stroke: #d03a3a;
}
figcaption {
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}
@media (max-width: 560px) {
  .split {
    grid-template-columns: 1fr;
  }
}
</style>
