import { AcApDocManager, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import type { AcDbDatabase, AcDbEntityEventArgs } from '@mlightcad/data-model'
import { ElMessage, ElNotification } from 'element-plus'

import { idleFor, watchInput } from '../perf/idle'
import { state } from '../state'
import { gzipDxf, lostBetween } from './cadWorker'
import { describe } from './census'
import { tx } from './db'
import { StaleExport } from './exportDxf'
import { addVersion, drawingFor, gunzip, linkName, showHistory } from './history'
import { keepOriginal, showOriginals } from './originals'
import { autoWrite, backgroundDxf, isExporting, refreshTarget, wantsAutoWrite } from './save'
import { takeSource } from './source'

export interface Backup {
  id: string
  name: string
  time: number
  size: number
  /** Nội dung nén. Để dạng Blob thì liệt kê danh sách không phải đọc cả nội dung. */
  gz?: Blob
  /** Bản ghi của phiên bản app trước đây */
  dxf?: string | Uint8Array
}

const KEEP = 8
const INTERVAL = 60_000
/** Bản vẽ lớn mất cả phút để xuất, nên giãn ra theo thời gian xuất, nhưng không quá mức này. */
const MAX_INTERVAL = 4 * 60_000
const OVERDUE = 6 * 60_000
/** Tự ghi vào file mỗi phút; nếu lần nào cũng vào lịch sử thì các bản cũ bị đẩy ra hết. */
const RECORD_EVERY = 15 * 60_000
/** Chờ người dùng ngơi tay chừng này rồi mới lưu nền. */
const IDLE = 3000

export async function listBackups(): Promise<Backup[]> {
  try {
    const all = await tx<Backup[]>('backups', 'readonly', s => s('backups').getAll())
    return all.sort((a, b) => b.time - a.time)
  } catch {
    return []
  }
}

export const removeBackup = (id: string) => tx('backups', 'readwrite', s => s('backups').delete(id))

interface Track {
  /** Số thứ tự lần mở; mở file khác trên cùng database thì theo dõi lại từ đầu. */
  operation?: number
  id: string
  /** Mã bản vẽ trong kho lịch sử */
  drawing: Promise<string>
  name: string
  version: number
  /** Phiên bản đã có trong bản dự phòng. */
  backedUp: number
  /** Phiên bản đã nằm trong file trên máy. */
  written: number
  /** Lúc ghi vào lịch sử gần nhất. */
  recordedAt: number
  /** Lúc có thay đổi đầu tiên chưa nằm trong bản dự phòng. */
  unsafeSince: number
  /** Khoảng cách giữa hai lần sao lưu. */
  interval: number
  dirty: boolean
}

let commandRunning = false
let current: Track | undefined
/** Bản lịch sử đang được mở lại vào khung vẽ. */
let restoring: { drawing: string; name: string } | undefined

export const currentTrack = () => current
const tracks = new WeakMap<AcDbDatabase, Track>()

let converted = ''
/** Bản vẽ sắp mở vừa được chuyển từ PDF, ảnh scan: chưa nằm trong file nào trên máy nên tính là chưa lưu. */
export const expectConverted = (name: string) => (converted = name)

function changed(track: Track) {
  if (track.version === track.backedUp) track.unsafeSince = performance.now()
  track.version++
  track.dirty = true
  if (track === current) state.dirty = true
}

/** Block ẩn *D của kích thước được dựng lại lúc hiển thị, không phải người dùng sửa. */
function userEdit(db: AcDbDatabase, args: AcDbEntityEventArgs) {
  return [args.entity].flat().some(e => {
    const owner = db.getObjectById(e.ownerId) as { name?: string } | undefined
    return !owner?.name?.toUpperCase().startsWith('*D')
  })
}

/**
 * Khi vẽ lại toàn bộ, thư viện báo mọi đối tượng và layer cũ như thể vừa được thêm.
 * Trả về hàm cho biết một thứ đã có từ trước lần vẽ lại đang chạy.
 */
function ignoreRedraw(db: AcDbDatabase) {
  let running = 0
  let known = new Set<string>()
  const { regen } = db
  db.regen = async function () {
    const { blockTable, layerTable } = db.tables
    if (!running++) known = new Set()
    for (const block of blockTable.newIterator()) for (const e of block.newIterator()) known.add(e.objectId)
    for (const layer of layerTable.newIterator()) known.add(layer.objectId)
    try {
      await regen.call(db)
    } finally {
      if (!--running) known = new Set()
    }
  }
  return (item: { objectId: string }) => known.has(item.objectId)
}

/** Ghi nhận bản vẽ đang mở đã đổi. */
export function markChanged() {
  if (current) changed(current)
}

/** Ghi nhận bản vẽ đang mở đã được lưu ra file, đồng thời tạo một bản trong lịch sử. */
export function markSaved(name: string, saved: { dxf: Blob; track?: Track; version?: number }, auto = false) {
  const { dxf, track } = saved
  if (!track) return
  track.name = name
  // Sửa thêm trong lúc đang ghi file thì vẫn còn thay đổi chưa lưu.
  if (track.version === saved.version) track.dirty = false
  track.written = saved.version ?? track.written
  if (track === current) {
    state.fileName = name
    // Các lệnh xuất PDF, SVG, ảnh, HTML đặt tên file theo đây.
    ;(AcApDocManager.instance.curDocument as unknown as { _fileName: string })._fileName = name
    state.dirty = track.dirty
  }
  if (auto && Date.now() - track.recordedAt < RECORD_EVERY) return
  track.recordedAt = Date.now()
  void track.drawing
    .then(async drawing => {
      await linkName(drawing, name)
      await addVersion(drawing, 'save', '', dxf)
    })
    .catch(warnHistory)
}

export function warnHistory(error: unknown) {
  console.error(error)
  const full = (error as DOMException)?.name === 'QuotaExceededError'
  ElMessage({
    type: 'warning',
    duration: 8000,
    showClose: true,
    message: full ? 'Trình duyệt hết chỗ lưu lịch sử. Hãy xoá bớt các bản cũ.' : `Không ghi được lịch sử: ${(error as Error)?.message ?? error}`
  })
}

/** Lần kích hoạt tới là nội dung lấy từ lịch sử, không phải file mới. */
export function beginRestore(drawing: string, name: string) {
  restoring = { drawing, name }
}
export const cancelRestore = () => (restoring = undefined)

/** Chờ bản vẽ hiện xong rồi ghi lại trạng thái lúc mở, để sau này so sánh. */
async function recordOpened(track: Track, source?: Blob) {
  for (;;) {
    await new Promise(r => setTimeout(r, 700))
    // Đã sang bản vẽ khác hoặc người dùng đã sửa thì trạng thái lúc mở không còn nữa.
    if (track !== current || track.version > 0) return
    if (!commandRunning && !(AcApDocManager.instance.curView as AcTrView2d).isProcessingEntities) break
  }
  const at = track.version
  try {
    const dxf = await backgroundDxf(() => track !== current || track.version !== at)
    await addVersion(await track.drawing, 'open', '', dxf)
    const lost = source ? await lostBetween(source, dxf) : {}
    if (Object.keys(lost).length && track === current) {
      ElNotification({
        type: 'warning',
        title: 'Có đối tượng app chưa đọc được',
        message: `${describe(lost)}. Chúng sẽ không có trong file bạn lưu ra. File gốc tải lại được ở bảng Lịch sử.`,
        duration: 0
      })
    }
  } catch (error) {
    if (!(error instanceof StaleExport)) throw error
    // Người dùng vừa lưu xen vào mà chưa sửa gì thì ghi lại lần nữa; đã sửa thì thôi.
    if (track === current && track.version === at) await recordOpened(track, source)
  }
}

/** Lượt hỏi Agent đang chạy: bản vẽ và phiên bản của nó lúc hỏi. */
let turn: { track?: Track; version?: number; note: string } | undefined

/** Người dùng vừa gửi một câu cho Agent. */
export function agentAsked(note: string) {
  // Lượt trước bị dừng giữa chừng thì vẫn giữ lại phần đã vẽ.
  agentDone()
  turn = { track: current, version: current?.version, note }
}

/** Agent trả lời xong: bản vẽ có đổi thì tạo một mốc, để xem lại được từng lần vẽ. */
export function agentDone() {
  const track = current
  const done = turn
  turn = undefined
  if (!done || !track || !track.version || (track === done.track && track.version === done.version)) return
  void recordTurn(track, done.note).catch(warnHistory)
}

async function recordTurn(track: Track, note: string) {
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 500))
    if (track !== current) return
    if (commandRunning || (AcApDocManager.instance.curView as AcTrView2d).isProcessingEntities) continue
    const at = track.version
    try {
      const dxf = await backgroundDxf(() => track !== current || track.version !== at)
      await addVersion(await track.drawing, 'agent', note, dxf)
      return
    } catch (error) {
      // Người dùng sửa tiếp hoặc bấm Lưu xen vào thì xuất lại.
      if (!(error instanceof StaleExport)) throw error
    }
  }
}

/** Theo dõi mọi thay đổi trên bản vẽ vừa được kích hoạt. */
export function watchDocument(operation?: number) {
  const doc = AcApDocManager.instance.curDocument
  const db = doc.database
  const source = takeSource(db)
  let track = tracks.get(db)
  if (!track) {
    const e = db.events
    const touch = () => changed(tracks.get(db)!)
    const old = ignoreRedraw(db)
    e.entityAppended.addEventListener(args => {
      if (![args.entity].flat().every(old) && userEdit(db, args)) touch()
    })
    for (const event of [e.entityModified, e.entityErased]) event.addEventListener(args => userEdit(db, args) && touch())
    e.layerAppended.addEventListener(args => old(args.layer) || touch())
    e.layerErased.addEventListener(touch)
    e.layerModified.addEventListener(touch)
  }
  if (!track || (operation !== undefined && track.operation !== operation)) {
    const from = restoring
    restoring = undefined
    const fresh = !!converted && converted === doc.fileName
    if (doc.fileName) converted = ''
    track = {
      operation,
      id: crypto.randomUUID?.() ?? String(Date.now()),
      drawing: from ? Promise.resolve(from.drawing) : drawingFor(doc.fileName),
      name: from?.name ?? (doc.fileName || 'Bản vẽ mới'),
      version: 0,
      backedUp: fresh ? -1 : 0,
      written: from || fresh ? -1 : 0,
      recordedAt: 0,
      unsafeSince: fresh ? performance.now() : 0,
      interval: INTERVAL,
      // Bản vừa khôi phục khác với file trên máy cho tới khi được lưu.
      dirty: !!from || fresh
    }
    tracks.set(db, track)
    if (!from && doc.fileName) {
      const { drawing, name } = track
      if (source) void drawing.then(id => keepOriginal(id, name, source).then(() => (track === current ? showOriginals(id) : undefined))).catch(warnHistory)
      void recordOpened(track, source?.dxf).catch(warnHistory)
    }
  }
  current = track
  state.fileName = track.name
  state.dirty = track.dirty
  state.autosavedAt = 0
  refreshTarget()
  const shown = track
  void shown.drawing.then(async id => {
    if (shown !== current) return
    await showHistory(id)
    await showOriginals(id)
  })
}

let backingUp = false

async function storeBackup(track: Track, dxf: Blob, at: number, started: number) {
  const gz = new Blob([await gzipDxf(dxf)])
  await tx('backups', 'readwrite', s =>
    s('backups').put({ id: track.id, name: track.name, time: Date.now(), size: gz.size, gz } satisfies Backup)
  )
  track.backedUp = at
  track.unsafeSince = started
  if (track === current) state.autosavedAt = Date.now()
  for (const old of (await listBackups()).slice(KEEP)) await removeBackup(old.id)
}

export async function backupNow(): Promise<boolean> {
  const track = current
  if (backingUp || isExporting() || !state.ready || commandRunning || !track) return false
  const toFile = () => wantsAutoWrite() && track.version !== track.written
  if (track.version === track.backedUp && !toFile()) return false
  backingUp = true
  try {
    const at = track.version
    // Quá lâu chưa có bản dự phòng thì không nhường nữa, chấp nhận hơi giật để khỏi mất việc.
    const urgent = () => performance.now() - track.unsafeSince > OVERDUE
    const started = performance.now()
    const dxf = await backgroundDxf(() => track !== current || track.version !== at, { gentle: true, urgent })
    const pace = () => (track.interval = Math.min(Math.max(INTERVAL, (performance.now() - started) * 5), MAX_INTERVAL))
    pace()
    try {
      if (at !== track.backedUp) await storeBackup(track, dxf, at, started)
    } finally {
      // Kho của trình duyệt đầy thì vẫn phải ghi được ra file.
      if (toFile() && (await autoWrite({ dxf, track, version: at }, () => track.written < at))) pace()
    }
    return true
  } catch (error) {
    if (error instanceof StaleExport) return false
    throw error
  } finally {
    backingUp = false
  }
}

export async function backupDxf(b: Backup): Promise<BlobPart> {
  return b.gz ? gunzip(b.gz) : (b.dxf as BlobPart)
}

export function startAutosave() {
  const { editor } = AcApDocManager.instance
  editor.events.commandWillStart.addEventListener(() => (commandRunning = true))
  editor.events.commandEnded.addEventListener(() => (commandRunning = false))

  watchInput()
  let lastBackup = performance.now()

  const attempt = () =>
    void backupNow()
      .then(done => {
        if (done) lastBackup = performance.now()
      })
      .catch(e => console.warn('Tự động lưu lỗi:', e))
  setInterval(() => {
    if (performance.now() - lastBackup >= (current?.interval ?? INTERVAL) && idleFor() >= IDLE) attempt()
  }, 2000)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) attempt()
  })
  window.addEventListener('beforeunload', e => {
    if (state.dirty) e.preventDefault()
  })
}
