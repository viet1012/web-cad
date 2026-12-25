import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const lib = 'node_modules/@mlightcad'

/** Nhân 3D nặng 23 MB: khi build thì nén sẵn còn khoảng 7 MB, khi chạy dev thì dùng thẳng. */
function kernelWasm(): Plugin {
  const id = 'virtual:kernel-wasm'
  const source = 'replicad-opencascadejs/wasm'
  let build = false
  return {
    name: 'kernel-wasm',
    enforce: 'pre',
    configResolved(config) {
      build = config.command === 'build'
    },
    resolveId: name => (name === id ? `\0${id}` : undefined),
    // Đường dự phòng trong thư viện làm bản build kèm thêm một bản chưa nén không ai dùng.
    transform(code, name) {
      const spare = 'new URL("replicad_single.wasm",import.meta.url)'
      if (build && /replicad_single\.js$/.test(name.split('?')[0]) && code.includes(spare)) return { code: code.replace(spare, '({href:""})'), map: null }
    },
    async load(name) {
      if (name !== `\0${id}`) return
      if (!build) return `export { default } from '${source}?url'`
      const bytes = await readFile(createRequire(import.meta.url).resolve(source))
      const ref = this.emitFile({ type: 'asset', name: 'solid-kernel.wasm.gz', source: await promisify(gzip)(bytes, { level: 9 }) })
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`
    }
  }
}

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    kernelWasm(),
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
  worker: { format: 'es', plugins: () => [kernelWasm()] },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 12000,
    rollupOptions: { input: { main: 'index.html', compare: 'compare.html' } }
  }
})
