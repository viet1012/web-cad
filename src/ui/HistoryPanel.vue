<script setup lang="ts">
import { ElMessageBox } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { deleteVersion, history, KIND_LABEL, setNote, type Version, when } from '../io/history'
import { originals } from '../io/originals'
import { state } from '../state'
import { compareVersions, compareWithFile, createVersion, downloadOriginal, downloadVersion, restoreVersion } from './actions'

const note = ref('')
const picked = ref<string[]>([])
const chosen = computed(() => history.versions.filter(v => picked.value.includes(v.id)))
watch(
  () => history.versions.map(v => v.id),
  ids => (picked.value = picked.value.filter(id => ids.includes(id)))
)

function toggle(id: string) {
  picked.value = picked.value.includes(id) ? picked.value.filter(x => x !== id) : [...picked.value, id].slice(-2)
}
async function create() {
  await createVersion(note.value)
  note.value = ''
}
async function rename(v: Version) {
  const r = await ElMessageBox.prompt('Bản có ghi chú sẽ không bị tự động xoá.', 'Ghi chú', {
    inputValue: v.note,
    confirmButtonText: 'Lưu',
    cancelButtonText: 'Huỷ'
  }).catch(() => undefined)
  if (r) await setNote(v, (r.value ?? '').trim())
}
async function remove(v: Version) {
  const ok = await ElMessageBox.confirm(`Xoá bản ${when(v.time)}? Không lấy lại được.`, 'Xoá khỏi lịch sử?', {
    confirmButtonText: 'Xoá',
    cancelButtonText: 'Huỷ'
  }).catch(() => false)
  if (ok) await deleteVersion(v)
}

function extra(v: Version) {
  const d = v.diff
  if (!d) return ''
  const list = (names: string[]) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` và ${names.length - 3} mục khác` : '')
  return [
    d.blocks.length && `Block sửa bên trong: ${list(d.blocks)}`,
    d.layers.length && `Layer đổi: ${list(d.layers)}`,
    d.sheets && 'Trang layout có thay đổi'
  ]
    .filter(Boolean)
    .join('. ')
}
</script>

<template>
  <aside class="history" aria-label="Lịch sử thay đổi" @keydown.stop>
    <header>
      <h2>Lịch sử thay đổi</h2>
      <button aria-label="Đóng lịch sử" @click="history.open = false">×</button>
    </header>
    <form class="new" @submit.prevent="create">
      <input v-model="note" maxlength="200" placeholder="Ghi chú, ví dụ: dời máy số 3" aria-label="Ghi chú cho mốc mới" />
      <button :disabled="!!state.busy">Tạo mốc</button>
    </form>

    <ol v-if="history.versions.length">
      <li v-for="v in history.versions" :key="v.id" :class="{ on: picked.includes(v.id) }">
        <label>
          <input type="checkbox" :checked="picked.includes(v.id)" @change="toggle(v.id)" />
          <span>
            <b>{{ when(v.time) }}</b> <small>{{ KIND_LABEL[v.kind] }}</small>
            <span v-if="v.note" class="note">{{ v.note }}</span>
            <span v-if="v.diff" class="diff">
              <template v-if="v.diff.added || v.diff.removed || v.diff.changed">
                <i v-if="v.diff.added" class="add">thêm {{ v.diff.added }}</i>
                <i v-if="v.diff.removed" class="del">xoá {{ v.diff.removed }}</i>
                <i v-if="v.diff.changed" class="mod">sửa {{ v.diff.changed }}</i>
              </template>
              <small v-else>Không đổi đối tượng nào</small>
            </span>
            <small v-if="extra(v)" class="extra">{{ extra(v) }}</small>
          </span>
        </label>
      </li>
    </ol>
    <p v-else class="empty">Chưa có bản nào. Mỗi lần bạn lưu file, bấm Tạo mốc hoặc Agent vẽ xong, một bản sẽ xuất hiện ở đây.</p>

    <section v-if="originals.list.length" class="originals">
      <h3>File gốc, nguyên vẹn như lúc mở</h3>
      <button v-for="o in originals.list" :key="o.id" :disabled="!!state.busy" @click="downloadOriginal(o.id)">
        Tải {{ o.name }} <small>{{ when(o.time) }}</small>
      </button>
    </section>

    <footer>
      <template v-if="chosen.length === 1">
        <button class="primary" :disabled="!!state.busy" @click="compareVersions(chosen)">So với bản hiện tại</button>
        <button :disabled="!!state.busy" @click="restoreVersion(chosen[0])">Khôi phục</button>
        <button :disabled="!!state.busy" @click="downloadVersion(chosen[0])">Tải DWG</button>
        <button @click="rename(chosen[0])">Ghi chú</button>
        <button @click="remove(chosen[0])">Xoá</button>
      </template>
      <button v-else-if="chosen.length === 2" class="primary" :disabled="!!state.busy" @click="compareVersions(chosen)">So sánh 2 bản đã chọn</button>
      <template v-else>
        <p>Chọn 1 bản để so với bản hiện tại, hoặc 2 bản để so với nhau.</p>
        <button :disabled="!!state.busy" @click="compareWithFile">So với file khác…</button>
      </template>
    </footer>
  </aside>
</template>

<style scoped>
.originals {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 14px;
  border-top: 1px solid var(--el-border-color);
}
.originals h3 {
  margin: 0;
  font-size: 13px;
}
.originals button {
  text-align: left;
  overflow-wrap: anywhere;
}
.history {
  position: fixed;
  inset: var(--topbar) 0 0 auto;
  width: var(--history);
  z-index: 9;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
  border-left: 1px solid var(--el-border-color);
  font-size: 14px;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 10px 6px 14px;
}
h2 {
  margin: 0;
  font-size: 15px;
}
header button {
  border-color: transparent;
  font-size: 18px;
  line-height: 1;
}
.new {
  display: flex;
  gap: 8px;
  padding: 4px 14px 12px;
}
.new input {
  flex: 1;
  min-width: 0;
  font: inherit;
  padding: 5px 8px;
  color: inherit;
  background: transparent;
  border: 1px solid var(--el-border-color);
  border-radius: 5px;
}
ol {
  flex: 1;
  overflow: auto;
  list-style: none;
  margin: 0;
  padding: 0;
}
li {
  border-top: 1px solid var(--el-border-color-lighter);
}
li.on {
  background: var(--el-color-primary-light-9);
}
li label {
  display: flex;
  gap: 10px;
  padding: 10px 14px;
  cursor: pointer;
}
li b {
  font-weight: 600;
}
li label > span {
  min-width: 0;
  overflow-wrap: anywhere;
  line-height: 1.5;
}
small {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.note,
.diff,
.extra {
  display: block;
}
.diff i {
  font-style: normal;
  font-size: 13px;
  margin-right: 12px;
}
.diff i::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 5px;
  background: currentColor;
}
.add {
  color: #2fb463;
}
.del {
  color: #ef5a72;
}
.mod {
  color: #d99a2b;
}
.empty {
  flex: 1;
  margin: 0;
  padding: 14px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}
footer {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px 14px;
  border-top: 1px solid var(--el-border-color);
}
footer p {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}
</style>
