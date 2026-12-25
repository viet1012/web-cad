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
  resolve: { dedupe: ['vue', 'three', 'element-plus', '@mlightcad/data-model', '@mlightcad/cad-simple-viewer'] },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 12000,
    rollupOptions: { input: { main: 'index.html', compare: 'compare.html' } }
  }
})
