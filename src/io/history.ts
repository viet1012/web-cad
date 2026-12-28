import { reactive } from 'vue'

import type { StoredDigest } from './cad.worker'
import { diffStored, pack } from './cadWorker'
import { tx } from './db'
import { type Diff, isSame } from './digest'
import { outdated } from './keep'

export type VersionKind = 'open' | 'save' | 'manual' | 'restore' | 'agent'

export interface Version {
  id: string
  drawing: string
  time: number
  kind: VersionKind
  note: string
  /** Ghi chú do app tự đặt, nên bản này vẫn được tự xoá khi quá nhiều. */
  auto?: boolean
  size: number
  /** Khác gì so với bản liền trước; bản đầu tiên thì không có. */
  diff?: Diff
}
interface Content {
  id: string
  gz: ArrayBuffer
  digest: StoredDigest
}

export const history = reactive({ open: false, drawing: '', versions: [] as Version[] })

const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Cùng một bản vẽ dù lưu DWG hay DXF, hay mở từ bản khôi phục. */
const nameKey = (name: string) =>
  name
    .replace(/\.(dwg|dxf)$/i, '')
    .replace(/ \(khôi phục\)$/, '')
    .trim()
    .toLowerCase()

/** Tìm bản vẽ theo tên file; chưa có thì tạo mới. */
export async function drawingFor(fileName?: string): Promise<string> {
  if (!fileName) return newId()
  const name = nameKey(fileName)
  try {
    const found = await tx<{ drawing: string } | undefined>('names', 'readonly', s => s('names').get(name))
    if (found) return found.drawing
    const drawing = newId()
    await linkName(drawing, fileName)
    return drawing
  } catch {
    return newId()
  }
}

/** Lần sau mở file tên này sẽ thấy lại đúng lịch sử. */
export const linkName = (drawing: string, fileName: string) =>
  tx('names', 'readwrite', s => s('names').put({ name: nameKey(fileName), drawing }))

const listFor = async (drawing: string) =>
  (await tx<Version[]>('versions', 'readonly', s => s('versions').index('drawing').getAll(drawing))).sort((a, b) => b.time - a.time)

const contentOf = (id: string) => tx<Content | undefined>('contents', 'readonly', s => s('contents').get(id))

export async function showHistory(drawing: string) {
  history.drawing = drawing
  const versions = await listFor(drawing).catch(() => [])
  if (history.drawing === drawing) history.versions = versions
}

let queue: Promise<unknown> = Promise.resolve()

/** Ghi thêm một bản. Nội dung không đổi so với bản mới nhất thì không tạo bản trùng. */
export function addVersion(drawing: string, kind: VersionKind, note: string, dxf: Blob): Promise<'added' | 'same'> {
  const job = queue.then(async () => {
    const all = await listFor(drawing)
    const last = all[0]
    const before = last && (await contentOf(last.id))
    const { buffer: gz, digest, diff } = await pack(dxf, before?.digest)
    if (last && diff && isSame(diff) && kind !== 'restore') {
      // Người dùng kịp bấm Lưu trước khi app tạo mốc: ghi câu hỏi vào bản đó, trừ khi họ đã tự ghi chú.
      if (note && !(kind === 'agent' && last.note)) await setNote(last, note, kind === 'agent')
      return 'same' as const
    }
    const version: Version = { id: newId(), drawing, time: Date.now(), kind, note, auto: kind === 'agent' || undefined, size: gz.byteLength, diff }
    await tx(['versions', 'contents'], 'readwrite', s => {
      s('contents').put({ id: version.id, gz, digest } satisfies Content)
      return s('versions').put(JSON.parse(JSON.stringify(version)))
    })
    for (const old of outdated([version, ...all])) await deleteVersion(old, false)
    void navigator.storage?.persist?.()
    await refresh(drawing)
    return 'added' as const
  })
  queue = job.catch(() => {})
  return job
}

const refresh = async (drawing: string) => {
  if (history.drawing === drawing) await showHistory(drawing)
}

export async function setNote(version: Version, note: string, auto = false) {
  await tx('versions', 'readwrite', s => s('versions').put(JSON.parse(JSON.stringify({ ...version, note, auto: auto || undefined }))))
  await refresh(version.drawing)
}

export async function deleteVersion(version: Version, show = true) {
  const all = await listFor(version.drawing)
  const i = all.findIndex(v => v.id === version.id)
  if (i < 0) return
  // Bản ngay sau nó giờ phải so với bản ngay trước nó.
  const next = all[i - 1]
  const previous = all[i + 1]
  if (next) {
    const [a, b] = await Promise.all([previous && contentOf(previous.id), contentOf(next.id)])
    next.diff = a && b ? await diffStored(a.digest, b.digest) : undefined
  }
  await tx(['versions', 'contents'], 'readwrite', s => {
    if (next) s('versions').put(next)
    s('contents').delete(version.id)
    return s('versions').delete(version.id)
  })
  if (show) await refresh(version.drawing)
}

export async function versionDxf(id: string): Promise<ArrayBuffer> {
  const content = await contentOf(id)
  if (!content) throw new Error('Không tìm thấy nội dung của bản này')
  return gunzip(content.gz)
}

export const gunzip = (data: ArrayBuffer | Blob) =>
  new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()

export const KIND_LABEL: Record<VersionKind, string> = {
  open: 'Lúc mở file',
  save: 'Lưu ra file',
  manual: 'Mốc tự tạo',
  restore: 'Khôi phục',
  agent: 'Agent vẽ, sửa'
}

export function when(time: number) {
  const d = new Date(time)
  const clock = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? `Hôm nay ${clock}` : `${d.toLocaleDateString('vi-VN')} ${clock}`
}
