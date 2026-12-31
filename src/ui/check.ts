import { AcApDocManager, type AcTrView2d, eventBus } from '@mlightcad/cad-simple-viewer'
import { type AcDbDatabase, AcGeBox2d } from '@mlightcad/data-model'
import { ElButton, ElMessage, ElNotification } from 'element-plus'
import { h, reactive, watch } from 'vue'

import { grow } from '../ai/draw/layout'
import { currentTrack } from '../io/autosave'
import { convertedAt, isOutdated } from '../io/converted'
import { history } from '../io/history'
import type { Page } from '../io/pdf2cad'
import { type Cleaned, refine } from '../io/refine'
import { align, chain, invert, type Matrix } from '../io/scanAlign'
import { keepScan, type Scan, scanOf } from '../io/scans'
import { longLines, measuredIn, onlyZeros, type Reading, readScanned, removeReading, settle } from '../io/scanText'
import { revision } from './revision'
import { grayOf, setSheet, underlay } from './underlay'

export type Tab = 'doubts' | 'numbers' | 'gaps'

/** Bảng soát chữ do máy đọc từ bản scan. */
export const check = reactive({
  open: false,
  tab: 'doubts' as Tab,
  doubts: [] as Reading[],
  numbers: [] as Reading[],
  /** Bản vừa chuyển có bật xoá dấu mộc: vùng thiếu lớn có thể do bước đó xoá nhầm. */
  wiped: false,
  /** Chỗ trên giấy có nét mà bản vẽ thiếu. */
  gaps: [] as Reading[],
  done: 0,
  picked: '',
  /** Người dùng bấm chữ ngay trên bản vẽ, nên không giành bàn phím của khung vẽ. */
  fromDrawing: false,
  /** Ảnh trang gốc; trống khi không còn giữ. */
  image: '',
  size: { width: 0, height: 0 },
  /** Đặt ảnh vào đúng chỗ của nó trên bản vẽ (trục y hướng xuống như SVG). */
  place: [1, 0, 0, 1, 0, 0] as Matrix,
  sure: true,
  /** 1 mm giấy dài bao nhiêu trên bản vẽ. */
  unit: 1
})

const app = () => AcApDocManager.instance
const view = () => app().curView as AcTrView2d | undefined
const database = () => app().curDocument?.database as AcDbDatabase | undefined

let measured: Record<string, string> = {}
let pending: Page | undefined
/** Trang vừa chuyển sắp được mở. */
export function expectScan(page: Page, wiped: boolean) {
  pending = page
  pendingWiped = wiped
}
let pendingWiped = false

function refresh() {
  const db = database()
  if (!db) return
  Object.assign(check, readScanned(db, measured))
}

/** Cỡ ảnh đủ để dò chỗ khớp. */
const WIDTH = 1400
async function build(db: AcDbDatabase, drawing: string, page: Page): Promise<Scan | undefined> {
  const { picture } = page
  if (!picture) return
  const lines = longLines(db)
  const small = await grayOf(picture.image, picture.width, picture.height, WIDTH)
  const { matrix, sure } = align(small, lines, (picture.mm * picture.width) / small.w, picture.turns)
  const full = chain(matrix, [picture.width / small.w, 0, 0, picture.height / small.h, 0, 0])
  return { drawing, time: Date.now(), picture: { ...picture }, matrix: full, sure, measured: measuredIn(page.warning) }
}

function show(scan: Scan | undefined) {
  if (check.image) URL.revokeObjectURL(check.image)
  check.image = scan ? URL.createObjectURL(scan.picture.image) : ''
  if (!scan) return
  check.size = { width: scan.picture.width, height: scan.picture.height }
  check.place = chain(invert(scan.matrix), [1, 0, 0, -1, 0, 0])
  check.sure = scan.sure
  check.unit = scan.picture.dpi ? (scan.picture.mm * scan.picture.dpi) / 25.4 : 1
}

const skipped = new Set<string>()
function listGaps() {
  check.gaps = underlay.gaps
    .filter(g => !g.stamp && !skipped.has(g.key))
    .map(({ key, box }) => {
      const [w, h] = [box.x1 - box.x0, box.y1 - box.y0]
      return { key, ids: [], text: `Vùng ${w.toFixed(0)} × ${h.toFixed(0)}`, box, h: Math.hypot(w, h) / 10, angle: 0, doubt: false }
    })
}

/** Dọn nét bị vỡ hay trùng của bản chuyển từ ảnh. */
export function cleanScan(unit?: number): Cleaned | undefined {
  const db = database()
  if (!db) return
  const done = refine(db, unit)
  const { rings, dashes, lines } = done
  const list = [rings && `dựng lại ${rings} vòng tròn và cung`, dashes && `gộp ${dashes} đường tâm, nét khuất`, lines && `bỏ ${lines} nét trùng`].filter(Boolean)
  if (list.length) ElMessage({ type: 'success', message: `Đã dọn nét scan: ${list.join(', ')}. Bấm Undo nếu muốn giữ như cũ.`, duration: 8000 })
  return done
}

/** Bản vẽ vừa mở: tìm ảnh gốc đi kèm. Vừa chuyển xong thì mở bảng soát luôn. */
export async function lookForScan() {
  const track = currentTrack()
  const db = database()
  if (!track || !db) return
  const page = pending?.name === track.name ? pending : undefined
  if (page) pending = undefined
  notice?.close()
  skipped.clear()
  check.open = false
  check.picked = ''
  check.wiped = !!page && pendingWiped
  measured = page ? measuredIn(page.warning) : {}
  show(undefined)
  void setSheet(undefined, () => true)
  refresh()
  if (page && (check.doubts.length || check.numbers.length)) openCheck()
  try {
    const drawing = await track.drawing
    const scan = page ? await build(db, drawing, page) : await scanOf(drawing)
    if (track !== currentTrack()) return
    measured = scan?.measured ?? measured
    // Khớp ảnh xong mới dọn: ảnh khớp theo các nét dài, hai việc không đụng nhau.
    if (page) cleanScan(page.picture?.dpi && (page.picture.mm * page.picture.dpi) / 25.4)
    show(scan)
    refresh()
    await setSheet(scan, () => track === currentTrack())
    if (page && scan) await keepScan(scan)
  } catch (e) {
    console.warn('Không dùng được ảnh gốc để soát chữ:', e)
  }
  if (page || track !== currentTrack() || check.open) return
  const made = convertedAt(db)
  if (made && isOutdated(made) && !quiet().includes(made.toISOString())) warnOld(made)
  else if (check.doubts.length) remind()
}

const QUIET = 'cad.oldScans'
/** Các bản chuyển cũ mà người dùng không muốn nhắc nữa, nhận theo lúc tạo vì tên file hay đổi. */
function quiet(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(QUIET) ?? '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** File do pdf2cad đời cũ chuyển: thiếu nét, sai chữ nằm sẵn trong file, chỉ chuyển lại từ bản gốc mới hết. */
function warnOld(made: Date) {
  const then = (run?: () => void) => () => {
    notice?.close()
    run?.()
  }
  const forget = () => {
    try {
      localStorage.setItem(QUIET, JSON.stringify([...quiet(), made.toISOString()].slice(-200)))
    } catch {
      // Trình duyệt chặn lưu thì lần sau nhắc lại.
    }
  }
  const text = `Bản vẽ này được chuyển từ PDF hoặc ảnh scan ngày ${made.toLocaleDateString('vi-VN')}, trước đợt sửa lớn của bộ chuyển. Bản cũ hay thiếu nét, gãy vòng tròn và sai chữ. Nên mở file gốc (PDF, TIF) để chuyển lại. Những chỗ bạn đã sửa trong file này sẽ không tự sang bản mới.`
  notice = ElNotification({
    type: 'warning',
    title: 'File chuyển bằng bản cũ',
    message: h('div', [
      h('p', { style: 'margin: 0 0 8px' }, text),
      h(ElButton, { size: 'small', type: 'primary', onClick: then(() => app().sendStringToExecute('open')) }, () => 'Mở file gốc'),
      check.doubts.length ? h(ElButton, { size: 'small', onClick: then(() => !check.open && toggleCheck()) }, () => `Soát ${check.doubts.length} chữ`) : undefined,
      h(ElButton, { size: 'small', text: true, onClick: then(forget) }, () => 'Không nhắc nữa')
    ]),
    duration: 0
  })
}

let notice: { close(): void } | undefined
/** File đã chuyển từ trước mở lại: còn chữ nghi ngờ thì nhắc, không tự mở bảng. */
function remind() {
  const start = () => {
    notice?.close()
    if (!check.open) toggleCheck()
  }
  notice = ElNotification({
    type: 'warning',
    title: `Còn ${check.doubts.length} chữ máy đọc chưa chắc`,
    message: h('div', [
      h('p', { style: 'margin: 0 0 8px' }, `Bản vẽ này chuyển từ ảnh scan nên chữ và số có thể sai.${check.image ? '' : ' Trình duyệt này không giữ ảnh gốc của nó. Muốn soát kèm ảnh thì mở lại file scan bằng S-CAD.'}`),
      h(ElButton, { size: 'small', type: 'primary', onClick: start }, () => 'Soát chữ')
    ]),
    duration: 0
  })
}

function openCheck() {
  check.open = true
  check.tab = check.doubts.length ? 'doubts' : check.numbers.length ? 'numbers' : 'gaps'
  // Bảng vừa mở làm khung vẽ hẹp lại, chờ xong mới phóng tới chữ đầu tiên.
  setTimeout(() => check.open && !check.picked && check[check.tab][0] && pick(check[check.tab][0]), 400)
}

/** Trả về false khi bản vẽ không có chữ nào do máy đọc. */
export function toggleCheck() {
  if (check.open) {
    check.open = false
    return true
  }
  refresh()
  if (!check.doubts.length && !check.numbers.length && !check.done && !check.gaps.length) return false
  check.picked = ''
  openCheck()
  return true
}

let selecting = false
function select(ids: string[]) {
  const set = view()?.selectionSet
  if (!set) return
  selecting = true
  try {
    set.clear()
    if (ids.length) set.add(ids)
  } finally {
    selecting = false
  }
}

export function pick(r: Reading) {
  check.fromDrawing = false
  check.picked = r.key
  const b = grow(r.box, 9 * r.h)
  view()?.zoomTo(new AcGeBox2d({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }), 1.05)
  select(r.ids)
}

export function step(by: number) {
  const list = check[check.tab]
  if (!list.length) return
  const i = list.findIndex(r => r.key === check.picked)
  pick(list[i < 0 ? 0 : (i + by + list.length) % list.length])
}

export function openTab(tab: Tab) {
  check.tab = tab
  check.picked = ''
  if (check[tab][0]) pick(check[tab][0])
}

/** Làm xong một dòng thì sang dòng kế. */
function act(r: Reading, run: (db: AcDbDatabase) => void) {
  const db = database()
  if (!db) return
  const i = check[check.tab].findIndex(x => x.key === r.key)
  select([])
  run(db)
  refresh()
  const list = check[check.tab]
  const next = list[Math.min(i, list.length - 1)]
  if (next) pick(next)
  else check.picked = ''
}
export const confirm = (r: Reading, text: string) => act(r, db => settle(db, r, text))
/** Nét bẩn, dấu mộc: không cần có trong bản vẽ. Chỉ nhớ tới khi đóng bản vẽ. */
export function ignore(r: Reading) {
  const i = check.gaps.findIndex(x => x.key === r.key)
  skipped.add(r.key)
  listGaps()
  const next = check.gaps[Math.min(i, check.gaps.length - 1)]
  if (next) pick(next)
  else check.picked = ''
}
export const remove = (r: Reading) => act(r, db => removeReading(db, r))
/** Xoá mọi dãy số 0 trong mục đang mở, Undo một lần là về đủ. */
export function removeZeros() {
  const list = check[check.tab]
  const zeros = list.filter(r => onlyZeros(r.text))
  if (!zeros.length) return
  // Đang đứng ở đâu thì sang chữ kế từ đó.
  const from = list.findIndex(r => r.key === check.picked)
  const next = [...list.slice(from + 1), ...list].find(r => !zeros.includes(r))
  act(zeros[0], db => removeReading(db, ...zeros))
  const now = check[check.tab].find(r => r.key === next?.key)
  if (now) pick(now)
  ElMessage({ type: 'success', message: `Đã xoá ${zeros.length} chữ toàn số 0. Bấm Undo một lần nếu muốn lấy lại.`, duration: 6000 })
}

/** Bấm vào một chữ trên bản vẽ thì mở đúng dòng đó. */
function onSelect(ids: string[]) {
  if (!check.open || selecting || ids.length !== 1) return
  for (const tab of ['doubts', 'numbers'] as const) {
    const hit = check[tab].find(r => r.ids.includes(ids[0]))
    if (!hit) continue
    check.fromDrawing = true
    check.tab = tab
    check.picked = hit.key
  }
}

export function installCheck() {
  const seen = new WeakSet<object>()
  const attach = () => {
    const set = view()?.selectionSet
    if (set && !seen.has(set)) {
      seen.add(set)
      set.events.selectionAdded.addEventListener(args => onSelect(args.ids))
    }
    if (check.open) refresh()
  }
  eventBus.on('undo-stack-changed', attach)
  app().events.documentActivated.addEventListener(attach)
  watch(() => underlay.gaps, listGaps)
  watch(() => check.open, open => {
    if (open) history.open = revision.open = false
    else select([])
  })
  watch(() => history.open || revision.open, open => open && (check.open = false))
  attach()
}
