<script setup lang="ts">
import { ElDialog, ElMessage } from 'element-plus'
import { ref } from 'vue'
import { addRule, isTable, rules, storeRules } from '../ai/rules'
import { state } from '../state'

const input = ref<HTMLInputElement>()
const error = ref('')

function keep() {
  try {
    storeRules()
  } catch {
    error.value = 'Trình duyệt không cho lưu. Quy tắc chỉ dùng được tới khi tải lại trang.'
  }
}
async function take(e: Event) {
  const field = e.target as HTMLInputElement
  error.value = ''
  for (const file of field.files ?? []) {
    try {
      addRule(file.name, await file.text())
      ElMessage.success(`Đã nạp ${file.name}`)
    } catch (e) {
      error.value = (e as Error).message
    }
  }
  field.value = ''
  keep()
}
function remove(i: number) {
  rules.list.splice(i, 1)
  keep()
}
</script>

<template>
  <el-dialog :model-value="state.dialog === 'rules'" title="Quy tắc cho Agents" width="min(560px, 94vw)" append-to-body @open="error = ''" @close="state.dialog = null">
    <div class="form">
      <p class="hint">Agents đọc các quy tắc đang bật trước khi trả lời hoặc vẽ. File "có sẵn" đi kèm app; file bạn nạp thêm chỉ lưu trong trình duyệt này. Quy tắc đang bật được gửi cùng câu hỏi tới mô hình AI bạn đã cấu hình. File .json là bảng sản phẩm để Agents vẽ theo mã; app tự tra bảng, mô hình chỉ thấy mã và tên tham số.</p>
      <ul v-if="rules.list.length">
        <li v-for="(r, i) in rules.list" :key="r.name">
          <label class="check"><input v-model="r.on" type="checkbox" @change="keep" /> {{ r.name }}</label>
          <small>{{ isTable(r) ? 'bảng sản phẩm' : `${r.text.length.toLocaleString('vi-VN')} ký tự` }}</small>
          <small v-if="r.builtin">có sẵn</small>
          <button v-else type="button" :aria-label="`Xoá quy tắc ${r.name}`" @click="remove(i)">Xoá</button>
        </li>
      </ul>
      <p v-else class="hint">Chưa có quy tắc nào.</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <input ref="input" type="file" accept=".md,.txt,.json" multiple hidden @change="take" />
      <div class="foot">
        <button type="button" @click="state.dialog = null">Đóng</button>
        <button type="button" class="primary" @click="input?.click()">Nạp file .md, .txt, .json</button>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
ul {
  list-style: none;
  margin: 0 0 12px;
  padding: 0;
}
li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
li .check {
  margin: 0;
  overflow-wrap: anywhere;
}
small {
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}
.error {
  color: var(--el-color-danger);
}
</style>
