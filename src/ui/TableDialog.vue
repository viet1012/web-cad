<script setup lang="ts">
import { ElDialog } from 'element-plus'
import { computed, ref } from 'vue'
import { tableRequest } from '../commands/table'
import { state } from '../state'

const MAX = 500
const cells = ref<string[][]>([['']])
const title = ref(true)
const textHeight = ref(2.5)
const colWidths = ref<number[] | undefined>()
const editing = ref(false)
const cols = computed(() => cells.value[0].length)

function opened() {
  const d = tableRequest.initial!
  cells.value = d.cells.map(r => [...r])
  title.value = d.title
  textHeight.value = Number(d.textHeight.toPrecision(6))
  colWidths.value = d.colWidths
  editing.value = !!d.colWidths
}
const finish = (ok: boolean) =>
  tableRequest.resolve?.(
    ok ? { cells: cells.value, title: title.value, textHeight: textHeight.value, colWidths: colWidths.value?.length === cols.value ? colWidths.value : undefined } : undefined
  )

const addRow = () => cells.value.length < MAX && cells.value.push(Array(cols.value).fill(''))
const addCol = () => cols.value < 50 && cells.value.forEach(r => r.push(''))
const delRow = (i: number) => cells.value.length > 1 && cells.value.splice(i, 1)
const delCol = () => cols.value > 1 && cells.value.forEach(r => r.pop())

/** Tách dữ liệu dán từ Excel, kể cả ô có xuống dòng nằm trong ngoặc kép. */
function parseTsv(text: string) {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === '\t' || ch === '\n') {
      rows[rows.length - 1].push(cell)
      cell = ''
      if (ch === '\n') rows.push([])
    } else cell += ch
  }
  rows[rows.length - 1].push(cell)
  return rows
}
function paste(e: ClipboardEvent, r: number, c: number) {
  const text = e.clipboardData?.getData('text/plain') ?? ''
  if (!/[\t\n]/.test(text)) return
  e.preventDefault()
  parseTsv(text)
    .slice(0, MAX - r)
    .forEach((row, i) => {
      while (cells.value.length <= r + i) addRow()
      row.slice(0, 50 - c).forEach((v, j) => {
        while (cols.value <= c + j) addCol()
        cells.value[r + i][c + j] = v
      })
    })
}
</script>

<template>
  <el-dialog :model-value="state.dialog === 'table'" :title="editing ? 'Sửa bảng' : 'Tạo bảng'" width="min(860px, 96vw)" append-to-body :close-on-click-modal="false" @open="opened" @close="finish(false)">
    <form class="form" @submit.prevent="finish(true)">
      <p class="hint">Có thể chép một vùng trong Excel rồi dán vào ô bất kỳ.</p>
      <div class="grid" @keydown.stop>
        <table>
          <tbody>
            <tr v-for="(row, r) in cells" :key="r">
              <template v-for="(_, c) in row" :key="c">
                <td v-if="!(title && r === 0 && c > 0)" :colspan="title && r === 0 ? cols : 1" :class="{ head: title && r === 0 }">
                  <textarea v-model="row[c]" rows="1" :aria-label="`Hàng ${r + 1}, cột ${c + 1}`" :placeholder="title && r === 0 ? 'Tên bảng' : ''" @paste="paste($event, r, c)" />
                </td>
              </template>
              <td class="del"><button type="button" :aria-label="`Xoá hàng ${r + 1}`" @click="delRow(r)">×</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="row tools">
        <button type="button" @click="addRow">Thêm hàng</button>
        <button type="button" @click="addCol">Thêm cột</button>
        <button type="button" :disabled="cols < 2" @click="delCol">Bớt cột cuối</button>
      </div>
      <div class="row">
        <label>Chiều cao chữ<input v-model.number="textHeight" type="number" min="0.000001" step="any" required /></label>
        <label class="check"><input v-model="title" type="checkbox" /> Hàng đầu là tên bảng</label>
      </div>
      <div class="foot">
        <button type="button" @click="finish(false)">Huỷ</button>
        <button class="primary">{{ editing ? 'Cập nhật bảng' : 'Đặt vào bản vẽ' }}</button>
      </div>
    </form>
  </el-dialog>
</template>

<style scoped>
.grid {
  max-height: 46vh;
  overflow: auto;
  border: 1px solid var(--el-border-color);
}
table {
  border-collapse: collapse;
  width: 100%;
}
td {
  border: 1px solid var(--el-border-color-lighter);
  padding: 0;
  min-width: 90px;
}
td.del {
  min-width: 0;
  width: 30px;
}
td.del button {
  border: 0;
  width: 30px;
  padding: 4px 0;
}
td textarea {
  display: block;
  width: 100%;
  border: 0;
  border-radius: 0;
  resize: none;
  field-sizing: content;
  min-height: 30px;
}
td.head textarea {
  text-align: center;
  font-weight: 600;
}
.tools {
  justify-content: flex-start;
}
.tools > * {
  flex: 0 0 auto;
}
</style>
