<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { type Backup, backupDxf, listBackups, removeBackup } from '../io/autosave'
import { ACCEPT } from '../io/pdf2cad'
import { offer } from './scan'

const emit = defineEmits<{ (e: 'new'): void; (e: 'open', file: File): void }>()
const input = ref<HTMLInputElement>()
const backups = ref<Backup[]>([])
const over = ref(false)
const error = ref('')

onMounted(async () => {
  backups.value = await listBackups()
  // Tải sẵn khung vẽ trong lúc người dùng còn đang chọn file.
  setTimeout(() => void import('@mlightcad/cad-editor').catch(() => undefined), 300)
})

function take(files?: FileList | null) {
  over.value = false
  const file = files?.[0]
  if (!file) return
  error.value = ''
  if (input.value) input.value.value = ''
  try {
    if (!offer(file)) emit('open', file)
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function restore(b: Backup) {
  const name = b.name.replace(/( \(khôi phục\))*\.(dwg|dxf)$/i, '')
  emit('open', new File([await backupDxf(b)], `${name} (khôi phục).dxf`))
}
async function remove(b: Backup) {
  await removeBackup(b.id)
  backups.value = await listBackups()
}
const when = (t: number) => new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
</script>

<template>
  <main class="start" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="take($event.dataTransfer?.files)">
    <section>
      <h1><img src="./logo.svg" alt="" width="44" height="44" />S-CAD</h1>
      <p>Mở, vẽ, sửa và lưu bản vẽ DWG, DXF ngay trên trình duyệt. File DWG, DXF được xử lý trên máy bạn, không tải lên máy chủ. PDF và ảnh scan thì nhờ dịch vụ pdf2cad chuyển thành bản vẽ.</p>
      <div class="drop" :class="{ over }">
        <div class="actions">
          <button class="primary big" @click="input?.click()">Mở file</button>
          <button class="big" @click="emit('new')">Bản vẽ mới</button>
        </div>
        <small>Hoặc kéo file thả vào đây: DWG, DXF, PDF, TIF, PNG, JPG, BMP</small>
        <input ref="input" type="file" :accept="ACCEPT" hidden @change="take(($event.target as HTMLInputElement).files)" />
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <template v-if="backups.length">
        <h2>Bản tự động lưu trên máy này</h2>
        <ul>
          <li v-for="b in backups" :key="b.id">
            <span class="file">{{ b.name }}</span>
            <span class="meta">{{ when(b.time) }}, {{ size(b.size) }}</span>
            <button @click="restore(b)">Khôi phục</button>
            <button :aria-label="`Xoá bản tự động lưu ${b.name}`" @click="remove(b)">Xoá</button>
          </li>
        </ul>
      </template>
    </section>
  </main>
</template>

<style scoped>
.start {
  position: fixed;
  inset: 0;
  overflow: auto;
  background: var(--el-bg-color-page);
  color: var(--el-text-color-primary);
  padding: clamp(24px, 9vh, 96px) 20px 40px;
}
section {
  max-width: 640px;
  margin: 0 auto;
}
h1 {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 32px;
  margin: 0 0 8px;
}
h2 {
  font-size: 15px;
  margin: 36px 0 8px;
}
p {
  margin: 0 0 24px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}
.drop {
  border: 1.5px dashed var(--el-border-color);
  border-radius: 8px;
  padding: 28px 24px;
  background: var(--el-bg-color);
}
.drop.over {
  border-color: var(--el-color-primary);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}
small,
.meta {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.error {
  color: var(--el-color-danger);
  margin: 12px 0 0;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
.file {
  flex: 1 1 200px;
  overflow-wrap: anywhere;
}
</style>
