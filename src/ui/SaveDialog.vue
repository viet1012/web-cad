<script setup lang="ts">
import { ElDialog } from 'element-plus'
import { ref } from 'vue'
import { baseName, FORMATS } from '../io/save'
import { state } from '../state'
import { canWriteFiles, saveWith } from './actions'

const name = ref('')
const format = ref('dwg2018')
function opened() {
  name.value = baseName(state.fileName)
}
async function submit() {
  const f = FORMATS.find(x => x.id === format.value)!
  if (await saveWith(name.value, f)) state.dialog = null
}
</script>

<template>
  <el-dialog :model-value="state.dialog === 'save'" title="Lưu bản vẽ" width="min(440px, 94vw)" append-to-body @open="opened" @close="state.dialog = null">
    <form class="form" @submit.prevent="submit">
      <label>Tên file<input v-model="name" required maxlength="120" autofocus /></label>
      <label>
        Định dạng
        <select v-model="format">
          <option v-for="f in FORMATS" :key="f.id" :value="f.id">{{ f.label }}</option>
        </select>
      </label>
      <p class="hint">File gốc bạn đã mở không bị ghi đè, trừ khi bạn chọn đúng file đó ở bước sau.</p>
      <p v-if="canWriteFiles() && state.autoWrite" class="hint">Tự ghi đang bật: sau lần lưu này, các thay đổi sẽ tự ghi vào file bạn chọn.</p>
      <div class="foot">
        <button type="button" @click="state.dialog = null">Huỷ</button>
        <button class="primary" :disabled="!!state.busy">{{ state.busy ? 'Đang lưu…' : 'Lưu' }}</button>
      </div>
    </form>
  </el-dialog>
</template>
