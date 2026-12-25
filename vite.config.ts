import { fileURLToPath } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const lib = 'node_modules/@mlightcad'

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    viteStaticCopy({
      targets: [
        { src: `${lib}/cad-simple-viewer/dist/mtext-renderer-worker.js`, dest: 'assets', rename: { stripBase: true } },
        { src: `${lib}/cad-html-plugin/dist/viewer-runtime.iife.js`, dest: 'assets', rename: { stripBase: true } }
      ]
    })
  ],
  resolve: {
    dedupe: ['vue', 'three', 'element-plus', '@mlightcad/data-model', '@mlightcad/cad-simple-viewer'],
    alias: {
      // Khi chạy dev, gói 1.9.0 trỏ mục này vào mã nguồn .ts nhưng bản phát hành không kèm đủ file, làm Vite thoát ngay.
      '@mlightcad/cad-simple-viewer/file-open-panel': fileURLToPath(
        new URL(`${lib}/cad-simple-viewer/dist/cad-simple-viewer-file-open-panel.js`, import.meta.url)
      )
    }
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 12000,
    rollupOptions: { input: { main: 'index.html', compare: 'compare.html' } }
  }
})
