<script setup lang="ts">
import { ElDialog } from 'element-plus'
import { KEYS } from '../commands/drafting'
import { state } from '../state'
import { SNAPS } from './snaps'
</script>

<template>
  <el-dialog v-model="state.keysHelp" title="Phím tắt khi vẽ" width="min(560px, 94vw)" append-to-body>
    <div class="keys">
      <dl>
        <template v-for="k in KEYS" :key="k.key">
          <dt>{{ k.key }}</dt>
          <dd>{{ k.name }}</dd>
        </template>
      </dl>
      <dl>
        <template v-for="s in SNAPS" :key="s.word">
          <dt>{{ s.word }}</dt>
          <dd>{{ s.name }}</dd>
        </template>
      </dl>
    </div>
    <p>Cột bên phải gõ khi lệnh đang hỏi điểm, hoặc giữ Shift rồi bấm chuột phải để chọn.</p>
  </el-dialog>
</template>

<style scoped>
.keys {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 0 24px;
}
dl {
  display: grid;
  grid-template-columns: 44px 1fr;
  gap: 8px;
  align-content: start;
  margin: 0;
}
dt {
  font-weight: 600;
  color: var(--el-color-primary);
}
dd {
  margin: 0;
}
</style>
