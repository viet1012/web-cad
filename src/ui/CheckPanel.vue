<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { onlyZeros, withMeasured } from '../io/scanText'
import { check, confirm, ignore, openTab, pick, remove, removeZeros, step } from './check'
import { underlay } from './underlay'

const list = computed(() => check[check.tab])
const now = computed(() => list.value.find(r => r.key === check.picked))
const text = ref('')
const wide = ref(false)
const input = ref<HTMLInputElement>()
const body = ref<HTMLElement>()

const changed = computed(() => !!now.value && text.value.trim() !== now.value.text)
const suggestion = computed(() => {
  const { value: r } = now
  const better = r?.measured && withMeasured(r.text, r.measured)
  return better && better !== text.value ? better : ''
})

/** Đang ở một dãy số 0 thì cho xoá cả loạt. */
const zeros = computed(() => (now.value && onlyZeros(now.value.text) ? list.value.filter(r => onlyZeros(r.text)).length : 0))

/** Vùng rộng cỡ một dấu mộc. */
const big = computed(() => {
  const { value: r } = now
  return !!r && Math.min(r.box.x1 - r.box.x0, r.box.y1 - r.box.y0) > 8 * check.unit
})

async function load() {
  text.value = now.value?.text ?? ''
  await nextTick()
  body.value?.querySelector('li.on')?.scrollIntoView({ block: 'nearest' })
  if (!now.value || check.fromDrawing) return
  input.value?.focus()
  input.value?.select()
}
watch(now, (a, b) => (a?.key !== b?.key || a?.text !== b?.text) && void load())
onMounted(load)

function insert(symbol: string) {
  const el = input.value
  if (!el) return
  el.setRangeText(symbol, el.selectionStart ?? 0, el.selectionEnd ?? 0, 'end')
  text.value = el.value
  el.focus()
}
function save() {
  if (now.value && text.value.trim()) confirm(now.value, text.value)
}

/** Vùng ảnh quanh chữ đang soát. Chữ đứng thì xoay lại cho dễ đọc. */
const frame = computed(() => {
  const { value: r } = now
  if (!r) return
  const { x0, y0, x1, y1 } = r.box
  const [x, y] = [(x0 + x1) / 2, -(y0 + y1) / 2]
  const upright = Math.abs(Math.sin((r.angle * Math.PI) / 180)) > 0.7
  const length = upright ? y1 - y0 : x1 - x0
  const w = Math.max(1.2 * length + 4 * r.h, 18 * r.h) * (wide.value ? 4 : 1)
  const h = (w * 170) / 312
  // Đừng lật ngược cả ảnh: hình bị đọc nhầm thành chữ hay có hướng ngược.
  const turn = Math.cos((r.angle * Math.PI) / 180) < -0.1 ? r.angle - 180 : r.angle
  return { box: `${x - w / 2} ${y - h / 2} ${w} ${h}`, turn: `rotate(${turn} ${x} ${y})`, pen: w / 312, pad: 0.35 * r.h }
})

/** Cả tờ thu nhỏ, đánh dấu chỗ đang soát. */
const map = computed(() => {
  const { value: r } = now
  if (!r) return
  const { width: w, height: h } = check.size
  const [a, b, c, d, e, f] = check.place
  const xs = [0, a * w, c * h, a * w + c * h].map(v => v + e)
  const ys = [0, b * w, d * h, b * w + d * h].map(v => v + f)
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  const [wide, tall] = [Math.max(...xs) - left, Math.max(...ys) - top]
  // Ô nhỏ quá thì không thấy trên hình cỡ này.
  const least = 0.07 * Math.max(wide, tall)
  const { x0, y0, x1, y1 } = r.box
  const [mw, mh] = [Math.max(least, x1 - x0), Math.max(least, y1 - y0)]
  return { box: `${left} ${top} ${wide} ${tall}`, ratio: wide / tall, x: (x0 + x1 - mw) / 2, y: -(y0 + y1 + mh) / 2, w: mw, h: mh, pen: wide / 60 }
})
</script>

<template>
  <aside class="history check" aria-label="Soát chữ máy đọc" @keydown.stop>
    <header>
      <h2>Soát chữ máy đọc</h2>
      <button aria-label="Đóng bảng soát chữ" @click="check.open = false">×</button>
    </header>

    <div class="tabs">
      <button :aria-pressed="check.tab === 'doubts'" title="Máy đọc không chắc, hoặc số ghi lệch với hình" @click="openTab('doubts')">Nghi ngờ ({{ check.doubts.length }})</button>
      <button :aria-pressed="check.tab === 'numbers'" title="Máy cho là đúng nhưng vẫn có thể sai" @click="openTab('numbers')">Các số còn lại ({{ check.numbers.length }})</button>
      <button v-if="underlay.ready && check.sure" :aria-pressed="check.tab === 'gaps'" title="Trên giấy có nét mà bản vẽ thiếu" @click="openTab('gaps')">Nét sót ({{ check.gaps.length }})</button>
    </div>

    <label v-if="underlay.ready" class="under"><input v-model="underlay.on" type="checkbox" /> Hiện ảnh gốc dưới bản vẽ</label>

    <template v-if="now && frame">
      <figure>
        <figcaption>
          <span>{{ !check.image ? 'Không có ảnh gốc' : check.tab === 'gaps' ? 'Ảnh gốc: chỗ thiếu nằm trong ô cam' : 'Ảnh gốc: chữ cần xem nằm trong ô cam' }}</span>
          <button v-if="check.image" :aria-pressed="wide" @click="wide = !wide">Nhìn rộng</button>
        </figcaption>
        <svg v-if="check.image" :viewBox="frame.box" role="img" :aria-label="`Ảnh gốc tại chữ ${now.text}`">
          <g :transform="frame.turn">
            <image :href="check.image" :width="check.size.width" :height="check.size.height" :transform="`matrix(${check.place.join(' ')})`" />
            <rect :x="now.box.x0 - frame.pad" :y="-now.box.y1 - frame.pad" :width="now.box.x1 - now.box.x0 + 2 * frame.pad" :height="now.box.y1 - now.box.y0 + 2 * frame.pad" :stroke-width="1.5 * frame.pen" />
          </g>
        </svg>
        <p v-else class="hint">Ảnh chỉ có trên máy và trình duyệt đã chuyển bản scan này. Hãy so với bản giấy hoặc file scan.</p>
        <p v-if="check.image && !check.sure" class="hint">Chưa khớp được ảnh với bản vẽ nên khung có thể lệch chỗ. Bấm "Nhìn rộng" nếu không thấy chữ.</p>
      </figure>

      <div class="ask">
        <svg v-if="check.image && map" :viewBox="map.box" :style="{ aspectRatio: map.ratio }" role="img" aria-label="Vị trí trên cả tờ">
          <image :href="check.image" :width="check.size.width" :height="check.size.height" :transform="`matrix(${check.place.join(' ')})`" />
          <rect :x="map.x" :y="map.y" :width="map.w" :height="map.h" :stroke-width="map.pen" />
        </svg>
        <p v-if="check.tab === 'gaps'">Nét màu cam trên bản vẽ là nét có trên giấy mà bản vẽ chưa có. Vẽ bù bằng Line, Circle…, vẽ xong thì dòng này tự hết.</p>
        <p v-else-if="now.measured">Máy đọc là <b>{{ now.text }}</b>, nhưng đo trên hình thì khoảng <b>{{ now.measured }}</b>. Trên giấy in số nào thì ghi đúng số đó; không phải số thì bấm Xoá chữ.</p>
        <p v-else-if="now.doubt">Máy đọc là <b>{{ now.text }}</b> nhưng không chắc. Trên giấy in gì thì ghi đúng như vậy; là hình vẽ chứ không phải chữ thì bấm Xoá chữ.</p>
        <p v-else>Máy cho là đúng. So với ảnh gốc, khớp thì bấm Enter.</p>
      </div>

      <div v-if="check.tab === 'gaps'" class="lost">
        <p v-if="check.wiped && big" class="hint warn">Vùng này là chữ hay hình của bản vẽ? Có thể bước xoá dấu mộc đã xoá nhầm. Mở lại file scan và bỏ chọn "Xoá dấu mộc".</p>
        <div class="acts">
          <button type="button" @click="step(1)">Chỗ kế</button>
          <button type="button" title="Dấu mộc, nét bẩn: không cần vẽ" @click="ignore(now)">Bỏ qua</button>
        </div>
      </div>
      <form v-else @submit.prevent="save">
        <label>Chữ ghi vào bản vẽ
          <input ref="input" v-model="text" autocomplete="off" spellcheck="false" @keydown.up.prevent="step(-1)" @keydown.down.prevent="step(1)" @keydown.esc="text = now.text" />
        </label>
        <div class="symbols">
          <button v-for="s in ['Ø', '±', '°', '～']" :key="s" type="button" :aria-label="`Chèn ${s}`" @click="insert(s)">{{ s }}</button>
          <button v-if="suggestion" type="button" class="suggest" title="Số đo được trên hình. Hãy nhìn ảnh gốc trước khi dùng" @click="text = suggestion">Hình đo được {{ suggestion }}</button>
        </div>
        <div class="acts">
          <button class="primary" :disabled="!text.trim()">{{ changed ? 'Sửa và sang chữ kế' : 'Đúng, sang chữ kế' }}</button>
          <button type="button" title="Để sau (phím ↓)" @click="step(1)">Để sau</button>
          <button type="button" title="Nét bẩn, đường kẻ bị đọc nhầm thành chữ" @click="remove(now)">Xoá chữ</button>
          <button v-if="zeros > 1" type="button" title="Hàng lỗ tròn hay bị đọc nhầm thành dãy số 0. Undo một lần là lấy lại đủ" @click="removeZeros">Xoá cả {{ zeros }} chữ toàn số 0</button>
        </div>
      </form>
    </template>
    <p v-else-if="!list.length" class="hint">
      {{ check.tab === 'gaps' ? 'Không còn nét nào bị sót.' : check.tab === 'numbers' ? 'Không còn số nào cần soát.' : check.numbers.length ? 'Đã hết chữ nghi ngờ. Máy vẫn có thể đọc sai cả chữ nó cho là đúng, nên hãy xem qua "Các số còn lại".' : 'Đã soát hết.' }}
    </p>

    <div ref="body" class="body">
      <ol>
        <li v-for="r in list" :key="r.key" :class="{ on: r.key === check.picked }">
          <button @click="pick(r)">{{ r.text || '(trống)' }} <small v-if="r.measured">hình đo được ≈ {{ r.measured }}</small></button>
        </li>
      </ol>
    </div>
    <footer v-if="check.tab === 'gaps'">Bản vẽ đã có {{ (100 * underlay.kept).toFixed(1) }}% nét trên giấy, chưa tính chữ đọc sai.</footer>
    <footer v-else>Đã soát {{ check.done }} chữ. Enter: xác nhận. ↑ ↓: chuyển chữ. Sai thì bấm Undo.</footer>
  </aside>
</template>

<style scoped>
.check {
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
header,
figcaption {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
header {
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
.tabs,
.symbols,
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tabs {
  padding: 0 14px 10px;
}
.history .tabs button,
.history .symbols button,
.history figcaption button {
  padding: 3px 8px;
  font-size: 13px;
}
.history [aria-pressed='true'] {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
figure {
  margin: 0;
  padding: 0 14px;
}
figcaption {
  padding-bottom: 4px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
svg {
  display: block;
  width: 100%;
  aspect-ratio: 312 / 170;
  background: #fff;
  border: 1px solid var(--el-border-color);
}
rect {
  fill: none;
  stroke: #e8590c;
}
.ask {
  display: flex;
  gap: 10px;
  padding: 10px 14px 0;
}
.ask svg {
  flex: none;
  width: 104px;
  align-self: flex-start;
}
.ask p {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
}
form,
.lost {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px 12px;
}
label {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
form input {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 6px 9px;
  font: 18px Consolas, 'Courier New', monospace;
  color: var(--el-text-color-primary);
  background: transparent;
  border: 1px solid var(--el-border-color);
  border-radius: 5px;
}
.under {
  padding: 0 14px 10px;
}
.under input {
  vertical-align: -2px;
}
.symbols button {
  min-width: 30px;
}
.history .suggest {
  color: #ff9326;
  border-color: #ff9326;
}
.hint {
  margin: 0;
  padding: 8px 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
.warn {
  padding-top: 0;
  color: #ff9326;
}
.check > .hint {
  padding: 8px 14px;
}
.body {
  flex: 1;
  overflow: auto;
  border-top: 1px solid var(--el-border-color);
}
ol {
  list-style: none;
  margin: 0;
  padding: 0;
}
li {
  border-bottom: 1px solid var(--el-border-color-lighter);
}
li.on {
  background: var(--el-color-primary-light-9);
}
.history li button {
  width: 100%;
  padding: 7px 14px;
  border: 0;
  border-radius: 0;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}
li small {
  color: #ff9326;
  font-size: 12.5px;
}
footer {
  padding: 10px 14px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
  border-top: 1px solid var(--el-border-color);
}
</style>
