<script setup lang="ts">
import { ElDialog } from 'element-plus'
import { isPdf, mayHavePages } from '../io/pdf2cad'
import { state } from '../state'
import { begin, look, openPage, scan, stop } from './scan'

const emit = defineEmits<{ (e: 'quick', file: File): void }>()
function close() {
  stop()
  if (state.dialog === 'scan') state.dialog = null
}
function quick() {
  const { file } = scan
  close()
  if (file) emit('quick', file)
}
</script>

<template>
  <el-dialog :model-value="state.dialog === 'scan'" title="Chuyển thành bản vẽ" width="min(540px, 94vw)" append-to-body :close-on-click-modal="false" @close="close">
    <div v-if="scan.file" class="form scan">
      <p class="file">{{ scan.file.name }}</p>

      <form v-if="scan.step === 'ask'" @submit.prevent="begin">
        <p v-if="scan.service === undefined" class="hint" role="status">Đang tìm dịch vụ pdf2cad…</p>
        <template v-else-if="scan.service">
          <p class="hint">
            File được gửi tới dịch vụ pdf2cad trên máy <b>{{ scan.service.host || 'đã cấu hình' }}</b>, chuyển xong thì xoá khỏi đó.
            Bản scan mất khoảng nửa phút mỗi trang.
          </p>
          <p v-if="!scan.service.ocr" class="warn">Dịch vụ chưa cài bộ đọc chữ, nên chữ trên bản scan sẽ không thành chữ sửa được.</p>
          <p v-if="scan.service.waiting" class="hint">Đang có {{ scan.service.waiting }} việc chạy trước.</p>
          <label v-if="mayHavePages(scan.file.name)">Trang cần lấy<input v-model="scan.options.pages" placeholder="Để trống là lấy hết. Ví dụ: 1-3,5" pattern="[\d\s,\-]*" title="Ví dụ: 1-3,5" /></label>
          <label class="check"><input v-model="scan.options.removeStamps" type="checkbox" /> Xoá dấu mộc trên bản scan (chữ nằm dưới mộc có thể mất theo)</label>
          <label class="check"><input v-model="scan.options.dimensions" type="checkbox" /> Dựng kích thước thật, sửa được như kích thước vẽ trong CAD</label>
        </template>
        <template v-else>
          <p class="warn">Chưa thấy dịch vụ pdf2cad. Mở thư mục pdf2cad, bấm đúp <b>run_server.bat</b>, chờ cửa sổ đen hiện dòng "Server" rồi bấm Thử lại.</p>
          <p v-if="isPdf(scan.file.name)" class="hint">PDF xuất từ phần mềm CAD thì mở được ngay bằng nút "Mở không cần dịch vụ". PDF là bản scan thì phải có dịch vụ.</p>
        </template>
        <p v-if="scan.error" class="error" role="alert">{{ scan.error }}</p>
        <div class="foot">
          <button type="button" @click="close">Huỷ</button>
          <button v-if="isPdf(scan.file.name)" type="button" title="Đọc nét và chữ của PDF ngay trong trình duyệt. Không đọc được bản scan" @click="quick">Mở không cần dịch vụ</button>
          <button v-if="scan.service === null" type="button" class="primary" @click="look">Thử lại</button>
          <button v-else class="primary" :disabled="!scan.service">Chuyển</button>
        </div>
      </form>

      <template v-else-if="scan.step === 'work'">
        <progress max="100" :value="scan.progress.percent || undefined" :aria-label="scan.progress.stage" />
        <p class="hint" role="status">{{ scan.progress.stage }}{{ scan.progress.percent ? `, ${Math.round(scan.progress.percent)}%` : '' }}</p>
        <div class="foot"><button type="button" @click="stop">Dừng</button></div>
      </template>

      <template v-else>
        <ul>
          <li v-for="p in scan.pages" :key="p.page">
            <div>
              <b>Trang {{ p.page }}</b>
              <p v-if="p.error" class="error">{{ p.error }}</p>
              <p v-else class="hint">{{ p.scale }}</p>
              <p v-if="p.warning" class="warn">{{ p.warning }}</p>
            </div>
            <button type="button" class="primary" :disabled="!p.dxf" :aria-label="`Mở trang ${p.page}`" @click="openPage(p)">Mở</button>
          </li>
        </ul>
        <div class="foot">
          <button type="button" @click="((scan.step = 'ask'), look())">Chuyển lại</button>
          <button type="button" @click="close">Đóng</button>
        </div>
      </template>
    </div>
  </el-dialog>
</template>

<style scoped>
.file {
  margin: 0 0 12px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.warn,
.error {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.5;
}
.warn {
  color: var(--el-color-warning);
}
.error {
  color: var(--el-color-danger);
}
progress {
  width: 100%;
  height: 8px;
  accent-color: var(--el-color-primary);
}
ul {
  list-style: none;
  margin: 0 0 12px;
  padding: 0;
  max-height: 50vh;
  overflow: auto;
}
li {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
li p {
  margin: 4px 0 0;
}
</style>
