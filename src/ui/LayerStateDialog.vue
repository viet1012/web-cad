<script setup lang="ts">
import { ElButton, ElDialog } from 'element-plus'
import { computed, ref } from 'vue'

import { layerStates } from '../commands/layerStateDialog'
import { nameProblem, type Part, PARTS } from '../io/layerStates'
import { state } from '../state'

const LABELS: Record<Part, string> = {
  off: 'Bật / tắt', frozen: 'Đóng băng', locked: 'Khoá', plot: 'In / không in', color: 'Màu', linetype: 'Kiểu nét', weight: 'Độ dày nét', clear: 'Độ trong suốt', current: 'Layer hiện hành'
}
const picked = ref('')
const name = ref('')
const note = ref('')
const why = ref('')
/** Đang đổi tên bộ được chọn. */
const renaming = ref(false)
/** Bấm Xoá lần đầu để hỏi lại. */
const sure = ref(false)
const parts = ref<Part[]>([...PARTS])
const hideNew = ref(false)

const chosen = computed(() => layerStates.list.find(s => s.name === picked.value))
const names = computed(() => layerStates.list.map(s => s.name))

function pick(to: string) {
  picked.value = to
  name.value = note.value = why.value = ''
  renaming.value = sure.value = false
}
const opened = () => pick(layerStates.list[0]?.name ?? '')

function save() {
  const text = name.value.trim()
  const from = renaming.value ? chosen.value : undefined
  why.value = nameProblem(text, names.value.filter(n => n !== from?.name)) ?? ''
  if (why.value) return
  if (from) layerStates.rename(from, text, note.value.trim())
  else layerStates.save(text, note.value.trim())
  pick(text)
}
function rename() {
  renaming.value = true
  sure.value = false
  name.value = chosen.value!.name
  note.value = chosen.value!.note
}
function update() {
  layerStates.save(chosen.value!.name, chosen.value!.note)
  pick(picked.value)
  why.value = ''
}
function remove() {
  if (!sure.value) return void (sure.value = true)
  layerStates.remove(chosen.value!)
  opened()
}
const apply = () => chosen.value && layerStates.close?.({ state: chosen.value, parts: [...parts.value], hideNew: hideNew.value })
</script>

<template>
  <el-dialog :model-value="state.dialog === 'layerstate'" title="Trạng thái layer" width="min(620px, 96vw)" append-to-body :close-on-click-modal="false" @open="opened" @close="layerStates.close?.()">
    <div @keydown.stop>
      <div v-if="layerStates.list.length" class="list" role="listbox" aria-label="Các bộ đã lưu">
        <button v-for="s in layerStates.list" :key="s.name" type="button" role="option" :aria-selected="s.name === picked" @click="pick(s.name)" @dblclick="apply">
          <b>{{ s.name }}</b><span>{{ s.note }}</span><small>{{ s.layers.length }} layer</small>
        </button>
      </div>
      <p v-else class="note">Chưa có bộ nào. Chỉnh các layer theo ý, rồi đặt tên và lưu ở dưới để lần sau bấm một cái là về lại như vậy.</p>
      <p v-if="layerStates.foreign.length" class="note">Bộ tạo trong AutoCAD, được giữ nguyên trong file nhưng chỉ dùng được ở AutoCAD: {{ layerStates.foreign.join(', ') }}</p>

      <template v-if="chosen">
        <div class="tools">
          <el-button size="small" @click="update">Cập nhật theo hiện tại</el-button>
          <el-button size="small" @click="rename">Đổi tên</el-button>
          <el-button size="small" :type="sure ? 'danger' : undefined" @click="remove">{{ sure ? 'Bấm lần nữa để xoá' : 'Xoá' }}</el-button>
        </div>
        <fieldset>
          <legend>Khôi phục những gì</legend>
          <label v-for="p in PARTS" :key="p"><input v-model="parts" type="checkbox" :value="p" /> {{ LABELS[p] }}</label>
          <label class="wide"><input v-model="hideNew" type="checkbox" /> Tắt các layer không có trong bộ này</label>
        </fieldset>
      </template>

      <form @submit.prevent="save">
        <strong>{{ renaming ? `Đổi tên “${picked}”` : 'Lưu trạng thái hiện tại thành bộ mới' }}</strong>
        <div class="row">
          <input v-model="name" placeholder="Tên, ví dụ: Bản in" aria-label="Tên" autocomplete="off" />
          <input v-model="note" placeholder="Ghi chú (không bắt buộc)" aria-label="Ghi chú" autocomplete="off" />
          <el-button native-type="submit">{{ renaming ? 'Đổi tên' : 'Lưu' }}</el-button>
          <el-button v-if="renaming" @click="pick(picked)">Thôi</el-button>
        </div>
        <p v-if="why" class="why" role="alert">{{ why }}</p>
      </form>

      <footer>
        <el-button @click="layerStates.close?.()">Đóng</el-button>
        <el-button type="primary" :disabled="!chosen || !(parts.length || hideNew)" @click="apply">Khôi phục</el-button>
      </footer>
    </div>
  </el-dialog>
</template>

<style scoped>
.list {
  display: grid;
  gap: 4px;
  max-height: 220px;
  overflow: auto;
}
.list button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) auto;
  gap: 12px;
  align-items: baseline;
  padding: 7px 10px;
  font: inherit;
  color: var(--el-text-color-primary);
  text-align: left;
  background: transparent;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  cursor: pointer;
}
.list button > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.list span,
.list small,
.note {
  color: var(--el-text-color-secondary);
}
.list button:hover {
  background: var(--el-fill-color-light);
}
.list button[aria-selected='true'] {
  border-color: var(--el-color-primary);
  box-shadow: inset 0 0 0 1px var(--el-color-primary);
}
.tools {
  margin-top: 10px;
}
fieldset {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 6px 12px;
  margin: 14px 0 0;
  padding: 8px 12px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}
fieldset .wide {
  grid-column: 1 / -1;
}
form {
  margin-top: 16px;
}
.row {
  display: flex;
  gap: 8px;
  margin-top: 6px;
}
.row input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 8px;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}
.row input:focus {
  border-color: var(--el-color-primary);
  outline: none;
}
.row .el-button {
  margin: 0;
}
.note {
  margin: 8px 0 0;
}
.why {
  margin: 8px 0 0;
  color: var(--el-color-danger);
}
footer {
  margin-top: 18px;
  text-align: right;
}
</style>
