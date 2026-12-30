<script setup lang="ts">
import { ElDialog } from 'element-plus'
import { KEYS } from '../commands/drafting'
import { state } from '../state'
import { FROM_POINTS, SNAPS } from './snaps'

const WORDS = [...FROM_POINTS, { word: '.X .Y .Z', name: 'Point Filters', note: 'Lấy riêng từng toạ độ' }, ...SNAPS]
</script>

<template>
  <el-dialog v-model="state.keysHelp" title="Phím tắt khi vẽ" width="min(560px, 94vw)" append-to-body>
    <div class="keys">
      <dl>
        <template v-for="k in KEYS" :key="k.key">
          <dt>{{ k.key }}</dt>
          <dd>{{ k.name }}</dd>
        </template>
        <dt>Ctrl+1</dt>
        <dd>Bảng Properties</dd>
        <dt>Ctrl+Shift+P</dt>
        <dd>Bảng thuộc tính nhỏ khi bấm chọn</dd>
      </dl>
      <dl>
        <template v-for="s in WORDS" :key="s.word">
          <dt>{{ s.word }}</dt>
          <dd>{{ s.name }}: {{ s.note }}</dd>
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
  grid-template-columns: max-content 1fr;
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
