<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Field } from '../ai/draw/revise'
import { apply, changed, discard, finalize, pick, revision, showAll, showBoth, toggleMarks } from './revision'

const now = computed(() => revision.now!)
const list = computed(() => changed(now.value))
const rest = computed(() => now.value.fields.filter(f => f.kind === 'same'))
const WHY = { table: 'theo bảng', special: 'ngoài bảng', edit: 'tự đổi', same: '' }

const editing = ref('')
const value = ref('')
const more = ref(false)
const closing = ref(false)
const request = ref('')
const note = ref('')
const body = ref<HTMLElement>()

/** Phần số để sửa: bỏ ký hiệu Ø, 2-C và dung sai đứng kèm. */
const start = (f: Field) => (f.key.startsWith('param:') ? (f.after.replace(/\s*[±(].*$/, '').match(/[\d.]+$/)?.[0] ?? f.after) : f.after)
async function edit(f: Field) {
  if (f.key === 'row') return
  editing.value = f.key
  value.value = start(f)
  await nextTick()
  const input = body.value?.querySelector<HTMLInputElement>('.edit input')
  input?.focus()
  input?.select()
}
function choose(f: Field) {
  editing.value = ''
  pick(f)
}
async function save(f: Field) {
  const text = value.value.trim()
  if (!text || text === start(f)) return (editing.value = '')
  if (await apply({ [f.key]: text })) editing.value = ''
}
async function finalizeNow() {
  await finalize({ request: request.value.trim(), text: note.value.trim() })
  closing.value = false
}
// Bấm vào số hoặc chữ trên bản vẽ: mở ô sửa của đúng chỗ đó.
watch(
  () => revision.extra,
  f => f && void edit(f)
)
watch(
  () => revision.picked,
  async key => {
    if (rest.value.some(f => f.key === key)) more.value = true
    await nextTick()
    body.value?.querySelector('li.on')?.scrollIntoView({ block: 'nearest' })
  }
)

const frame = computed(() => {
  const { x0, y0, x1, y1 } = revision.view
  return `${x0} ${-y1} ${x1 - x0} ${y1 - y0}`
})
const pen = computed(() => (revision.view.x1 - revision.view.x0) / 340)
</script>

<template>
  <aside class="history revision" aria-label="Bản sửa" @keydown.stop>
    <header>
      <h2>Bản sửa <small>{{ now.name }}</small></h2>
      <button aria-label="Đóng bảng bản sửa" @click="revision.open = false">×</button>
    </header>

    <figure>
      <figcaption>Tờ gốc, cùng chỗ với màn hình chính</figcaption>
      <svg :viewBox="frame" role="img" aria-label="Tờ gốc">
        <image v-if="revision.image" :href="revision.image" :x="now.from.x0" :y="-now.from.y1" :width="now.from.x1 - now.from.x0" :height="now.from.y1 - now.from.y0" />
        <template v-for="(f, i) in list" :key="f.key">
          <g v-if="f.old" :class="[f.kind, { on: revision.picked === f.key }]">
            <rect :x="f.old.x0 - 3 * pen" :y="-f.old.y1 - 3 * pen" :width="f.old.x1 - f.old.x0 + 6 * pen" :height="f.old.y1 - f.old.y0 + 6 * pen" :stroke-width="(revision.picked === f.key ? 2.5 : 1.2) * pen" />
            <text :x="f.old.x1 + 5 * pen" :y="-f.old.y1 + 4 * pen" :font-size="12 * pen">{{ i + 1 }}</text>
          </g>
        </template>
      </svg>
    </figure>

    <div class="tools">
      <button @click="showAll">Cả tờ sửa</button>
      <button @click="showBoth">Hai tờ</button>
      <button :class="{ active: revision.marks }" :aria-pressed="revision.marks" @click="toggleMarks">Dấu</button>
      <button :class="{ active: revision.overlay }" :aria-pressed="revision.overlay" title="Đè tờ gốc màu đỏ lên bản sửa" @click="revision.overlay = !revision.overlay">Chồng bản gốc</button>
    </div>

    <div ref="body" class="body">
      <p v-if="revision.extra" class="hint">Chữ vừa bấm trên bản sửa:</p>
      <ol>
        <li v-for="f in revision.extra ? [revision.extra] : []" :key="f.key" class="on">
          <form class="edit" @submit.prevent="save(f)">
            <span>{{ f.before }} →</span>
            <input v-model="value" aria-label="Nội dung mới" @keydown.esc="revision.extra = null" />
            <button :disabled="revision.working">Đổi</button>
          </form>
        </li>
        <li v-for="(f, i) in list" :key="f.key" :class="{ on: revision.picked === f.key }">
          <button class="row" @click="choose(f)">
            <i :class="f.kind">{{ i + 1 }}</i>
            <span>
              <b>{{ f.name }}</b>
              <span class="values"><s v-if="f.before">{{ f.before }}</s> {{ f.after }}</span>
              <small :class="f.kind">{{ f.why ?? WHY[f.kind] }}</small>
            </span>
          </button>
          <span class="actions">
            <button v-if="f.edited" :disabled="revision.working" title="Trả lại như trước khi tự đổi" @click="apply(f.key.startsWith('param:') ? { [f.key]: null, [f.key.replace('param:', 'tol:')]: null } : { [f.key]: null })">Trả lại</button>
            <button v-if="f.key !== 'row'" :disabled="revision.working" @click="edit(f)">Sửa</button>
          </span>
          <form v-if="editing === f.key" class="edit" @submit.prevent="save(f)">
            <input v-model="value" :aria-label="`Giá trị mới của ${f.name}`" @keydown.esc="editing = ''" />
            <button :disabled="revision.working">Đổi</button>
          </form>
        </li>
      </ol>
      <button v-if="rest.length" class="more" :aria-expanded="more" @click="more = !more">{{ more ? 'Ẩn' : 'Hiện' }} {{ rest.length }} số chưa đổi</button>
      <ol v-if="more">
        <li v-for="f in rest" :key="f.key" :class="{ on: revision.picked === f.key }">
          <button class="row" @click="choose(f)">
            <span><b>{{ f.name }}</b> <span class="values">{{ f.after }}</span></span>
          </button>
          <span class="actions"><button :disabled="revision.working" @click="edit(f)">Sửa</button></span>
          <form v-if="editing === f.key" class="edit" @submit.prevent="save(f)">
            <input v-model="value" :aria-label="`Giá trị mới của ${f.name}`" @keydown.esc="editing = ''" />
            <button :disabled="revision.working">Đổi</button>
          </form>
        </li>
      </ol>
      <p class="hint">Muốn sửa chữ khác, bấm thẳng vào chữ đó trên bản sửa.</p>
    </div>

    <form v-if="closing" class="finish" @submit.prevent="finalizeNow">
      <label>Nội dung sửa (ghi vào bảng CORRECTIONS)<input v-model="note" required maxlength="40" /></label>
      <label>Số yêu cầu<input v-model="request" maxlength="20" /></label>
      <p>Con dấu và chữ ký trên tờ là của bản gốc. Tờ sửa vẫn ghi "CHƯA DUYỆT", cần trình duyệt lại trước khi dùng.</p>
      <div>
        <button class="primary">Chốt và tải DWG</button>
        <button type="button" @click="closing = false">Huỷ</button>
      </div>
    </form>
    <footer v-else>
      <button class="primary" :disabled="revision.working" @click="closing = true">Chốt bản sửa…</button>
      <button :disabled="revision.working" @click="discard">Bỏ bản sửa</button>
    </footer>
  </aside>
</template>

<style scoped>
.revision {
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
small {
  font-size: 12.5px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
figure {
  margin: 0;
  padding: 0 14px;
}
figcaption {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  padding-bottom: 4px;
}
figure svg {
  display: block;
  width: 100%;
  height: 210px;
  background: #212830;
  border: 1px solid var(--el-border-color);
}
figure rect {
  fill: none;
}
figure .table {
  stroke: #00bfff;
  fill: #00bfff;
}
figure .special,
figure .edit {
  stroke: #ff9326;
  fill: #ff9326;
}
figure g {
  opacity: 0.6;
}
figure g.on {
  opacity: 1;
}
figure text {
  stroke: none;
}
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 14px;
}
.history .tools button,
.history .actions button,
.history .edit button {
  padding: 3px 8px;
  font-size: 13px;
}
.tools .active {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.body {
  flex: 1;
  overflow: auto;
}
ol {
  list-style: none;
  margin: 0;
  padding: 0;
}
li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  border-top: 1px solid var(--el-border-color-lighter);
}
li.on {
  background: var(--el-color-primary-light-9);
}
.history .row {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 10px;
  padding: 8px 6px 8px 14px;
  border: 0;
  border-radius: 0;
  text-align: left;
  white-space: normal;
  line-height: 1.45;
}
.row > span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.row b {
  font-weight: 600;
}
.row i {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-style: normal;
  font-size: 12px;
  font-weight: 600;
  color: #10161d;
}
.row i.table {
  background: #00bfff;
}
.row i.special,
.row i.edit {
  background: #ff9326;
}
.values,
.row small {
  display: block;
}
.values s {
  color: var(--el-text-color-secondary);
  margin-right: 4px;
}
small.special,
small.edit {
  color: #ff9326;
}
.actions {
  display: flex;
  gap: 4px;
  padding-right: 10px;
}
.edit {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 0 14px 8px;
}
li > .edit:first-child {
  padding-top: 8px;
}
input {
  flex: 1;
  min-width: 0;
  font: inherit;
  padding: 4px 8px;
  color: inherit;
  background: transparent;
  border: 1px solid var(--el-border-color);
  border-radius: 5px;
}
.history .more {
  margin: 8px 14px;
  padding: 3px 8px;
  font-size: 13px;
}
.hint {
  margin: 0;
  padding: 8px 14px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
footer,
.finish {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px 14px;
  border-top: 1px solid var(--el-border-color);
}
.finish {
  flex-direction: column;
  flex-wrap: nowrap;
}
.finish label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.finish p {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: #ff9326;
}
.finish div {
  display: flex;
  gap: 8px;
}
</style>
