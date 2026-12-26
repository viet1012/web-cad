import './compare.css'
import '../ui/loading.css'

import { AcApDiffViewer, acapRegisterDiffViewerI18n, acapWriteCompareSysVars } from '@mlightcad/cad-diff-viewer'
import { AcApDocManager, AcApI18n, AcApOpenViewMode, AcEdOpenMode, type AcTrView2d } from '@mlightcad/cad-simple-viewer'

import { diffDxf } from '../io/cadWorker'
import { registerDwgConverter } from '../io/dwgConverter'
import { exportDxf } from '../io/exportDxf'
import { installReader } from '../io/source'
import { keepWorkingInBackground } from '../perf/backgroundFrames'
import { guardGraphics } from '../perf/graphics'
import { vi } from './vi'

interface Side {
  name: string
  label: string
  data: ArrayBuffer
}
interface Job {
  left: Side
  right: Side
  baseUrl: string
  theme: 'dark' | 'light'
}

const summary = document.getElementById('summary')!
let started = false

window.addEventListener('message', (e: MessageEvent<Job>) => {
  if (e.origin !== location.origin || e.source !== parent || started || !e.data?.left) return
  started = true
  void run(e.data).catch(error => {
    console.error(error)
    summary.textContent = `Không so sánh được: ${error instanceof Error ? error.message : error}`
  })
})
parent.postMessage('compare-ready', location.origin)

// Thả file vào đây sẽ thay một bên mà tiêu đề không đổi theo, nên chặn lại.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, e => (e.preventDefault(), e.stopImmediatePropagation()), true)
}

async function run(job: Job) {
  keepWorkingInBackground()
  registerDwgConverter()
  installReader()
  AcApI18n.setCurrentLocale('en')
  acapRegisterDiffViewerI18n()
  AcApI18n.mergeLocaleMessage('en', { diffViewer: vi })

  const viewer: AcApDiffViewer = new AcApDiffViewer({
    container: document.getElementById('host')!,
    baseUrl: job.baseUrl,
    theme: job.theme,
    webworkerFileUrls: { mtextRender: './assets/mtext-renderer-worker.js' },
    openDocumentDefaults: {
      mode: AcEdOpenMode.Write,
      minimumChunkSize: 1000,
      openViewMode: AcApOpenViewMode.Extents
    },
    events: {
      opened: (side, doc) => {
        guardGraphics(AcApDocManager.instance.curView as AcTrView2d)
        if (side !== 'left') return
        // Mặc định của thư viện bỏ qua hatch và mọi thay đổi màu, layer, kiểu nét. Ở đây so sánh hết.
        const all = { compareprops: 127, comparehatch: 1, comparercmargin: 1 }
        const session = (viewer as unknown as { sessionSysVars: Parameters<typeof acapWriteCompareSysVars>[0] }).sessionSysVars
        Object.assign(session, all)
        acapWriteCompareSysVars(session, [doc.database])
      },
      compared: showCounts
    }
  })

  // Tên phải khác nhau để hai bản cùng một file không bị coi là một.
  const open = async (side: 'left' | 'right', s: Side) => {
    const name = `${side === 'left' ? 'Cũ' : 'Mới'} - ${s.name}`
    if (!(await viewer.openDocument(side, name, s.data))) throw new Error(`không mở được "${s.label}"`)
  }
  await open('left', job.left)
  await open('right', job.right)
  Object.assign(window, { diffViewer: viewer })

  // Hai bên cuộn, phóng to cùng nhau; khoanh mây sẵn để điểm khác nhỏ vẫn dễ thấy.
  const press = (button: string) => document.querySelector<HTMLButtonElement>(`.ml-diff-toolbar ${button}`)?.click()
  press('.ml-diff-sync-btn')
  const changes = viewer.compareResultSnapshot?.navigation.length ?? 0
  if (changes > 0 && changes <= 300) press('[data-label-key="markupGenerateClouds"]')

  // Thư viện chỉ so đối tượng trong model. Phần block, layer, layout tự kiểm tra thêm.
  const stable = { isStale: () => false, gentle: true }
  const from = await exportDxf(viewer.leftDocument!.database, stable)
  const d = await diffDxf(from, await exportDxf(viewer.rightDocument!.database, stable))
  const list = (names: string[]) => names.slice(0, 6).join(', ') + (names.length > 6 ? ` và ${names.length - 6} mục khác` : '')
  const more = [
    d.blocks.length && `Block sửa bên trong: ${list(d.blocks)}`,
    d.layers.length && `Layer đổi: ${list(d.layers)}`,
    d.sheets && 'Trang layout có thay đổi'
  ].filter(Boolean)
  if (more.length) {
    const note = document.createElement('span')
    note.className = 'more'
    note.textContent = `${more.join('. ')}. Các mục này không tô màu trên bản vẽ.`
    summary.append(note)
  }

  function showCounts(r: { added: unknown[]; deleted: unknown[]; modified: unknown[] }) {
    // Mỗi đối tượng bị sửa xuất hiện ở cả hai bên.
    const n = { add: r.added.length, del: r.deleted.length, mod: r.modified.length / 2 }
    const kept = summary.querySelector('.more')
    summary.replaceChildren()
    if (!n.add && !n.del && !n.mod) summary.append('Các đối tượng trong model giống hệt nhau.')
    else
      for (const [k, label] of [['add', 'Thêm mới'], ['del', 'Đã xoá'], ['mod', 'Đã sửa']] as const) {
        const el = document.createElement('span')
        el.className = k
        el.textContent = `${label}: ${n[k].toLocaleString('vi-VN')}`
        summary.append(el)
      }
    if (kept) summary.append(kept)
  }
}
