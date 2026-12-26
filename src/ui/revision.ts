import { AcApDocManager, type AcTrView2d, eventBus } from '@mlightcad/cad-simple-viewer'
import { AcDbDatabase, AcDbRenderingCache, AcGeBox2d } from '@mlightcad/data-model'
import { ElMessage } from 'element-plus'
import { reactive, watch } from 'vue'

import { grow, type Box } from '../ai/draw/layout'
import { type Field, finish, isRevised, MARKS, readRevision, type Revision, sourceOf } from '../ai/draw/revise'
import { dxfToDwg } from '../io/cadWorker'
import { exportAtOnce } from '../io/exportDxf'
import { history } from '../io/history'
import { baseName, download } from '../io/save'
import { straighten } from '../io/svgRules'
import { state } from '../state'

export const revision = reactive({
  open: false,
  now: null as Revision | null,
  /** Ảnh tờ gốc, dạng SVG nên phóng to vẫn nét. */
  image: '',
  /** Phần tờ gốc đang hiện trong ô nhỏ, đi theo màn hình chính. */
  view: { x0: 0, y0: 0, x1: 1, y1: 1 } as Box,
  picked: '',
  /** Chữ vừa bấm trên bản sửa mà chưa có trong danh sách. */
  extra: null as Field | null,
  marks: true,
  overlay: false,
  working: false
})
export const changed = (r: Revision) => r.fields.filter(f => f.kind !== 'same')

const app = () => AcApDocManager.instance
const view = () => app().curView as AcTrView2d | undefined
const database = () => app().curDocument?.database as AcDbDatabase | undefined

/** Ảnh của riêng tờ gốc. Để trong thẻ image chứ không chèn thẳng vào trang, vì chữ trên bản vẽ là dữ liệu lạ. */
async function draw(db: AcDbDatabase, from: Box) {
  const { AcSvgRenderer } = await import('@mlightcad/cad-svg-plugin')
  const g = new AcSvgRenderer()
  g.context.database = db
  g.ltscale = db.ltscale
  g.celtscale = db.celtscale
  g.currentBackgroundColor = 0x212830
  g.changeForeground(0xffffff)
  const { mtext } = g
  g.mtext = (text, ...rest) => mtext.call(g, straighten(text), ...rest)
  const shapes = []
  for (const e of db.tables.blockTable.modelSpace.newIterator()) {
    if (isRevised(e)) continue
    const { min, max } = e.geometricExtents
    if (min.x > from.x1 || max.x < from.x0 || min.y > from.y1 || max.y < from.y0) continue
    const shape = e.worldDraw(g)
    if (shape) shapes.push(shape)
  }
  const svg = g.export(shapes as never)
  // Hình block vừa dựng cho SVG còn trong bộ nhớ chung; để lại thì block chèn sau không hiện lên.
  AcDbRenderingCache.instance.clear()
  const size = { x: from.x0, y: -from.y1, width: from.x1 - from.x0, height: from.y1 - from.y0 }
  return svg
    .replace(/viewBox="[^"]*"/, `viewBox="${size.x} ${size.y} ${size.width} ${size.height}"`)
    .replace(/width="100%" height="100%"/, `width="${size.width}" height="${size.height}"`)
    .replace(/<rect [^>]*\/>/, '')
}

let drawn = ''
let red = ''
const urlOf = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
async function redrawImage(db: AcDbDatabase, now: Revision) {
  const key = `${app().curDocument.fileName} ${JSON.stringify(now.from)}`
  if (key === drawn) return
  drawn = key
  try {
    const svg = await draw(db, now.from)
    if (drawn !== key) return
    for (const url of [revision.image, red]) if (url) URL.revokeObjectURL(url)
    revision.image = urlOf(svg)
    red = urlOf(svg.replace(/#[0-9a-f]{6}\b/gi, '#ff5a5a'))
    follow()
  } catch (e) {
    drawn = ''
    console.error('Không dựng được ảnh tờ gốc:', e)
  }
}

let shift = { x: 0, y: 0 }
/** Vùng đang nhìn thấy trên màn hình, theo toạ độ bản vẽ. */
function visible(v: AcTrView2d): Box {
  const [a, b] = [v.screenToWorld({ x: 0, y: v.height }), v.screenToWorld({ x: v.width, y: 0 })]
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }
}
const holds = (b: Box, x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1

/** Ô tờ gốc nhìn đúng chỗ mà màn hình chính đang nhìn trên bản sửa. */
function follow() {
  const { now } = revision
  const v = view()
  if (!now || !v || !revision.open) return paintOverlay()
  const seen = visible(v)
  const [x, y] = [(seen.x0 + seen.x1) / 2, (seen.y0 + seen.y1) / 2]
  const { scale, dx, dy, from, to } = now
  const whole = grow(from, (from.x1 - from.x0) * 0.02)
  if (holds(to, x, y)) {
    const [cx, cy] = [(x - dx) / scale + shift.x, (y - dy) / scale + shift.y]
    const [w, h] = [(seen.x1 - seen.x0) / scale / 2, (seen.y1 - seen.y0) / scale / 2]
    revision.view = w > (from.x1 - from.x0) * 0.6 ? whole : { x0: cx - w, y0: cy - h, x1: cx + w, y1: cy + h }
  } else revision.view = holds(from, x, y) && seen.x1 - seen.x0 < (from.x1 - from.x0) * 1.2 ? seen : whole
  paintOverlay()
}

let layer: SVGSVGElement | undefined
/** Tờ gốc màu đỏ đè lên bản sửa. */
function paintOverlay() {
  const { now, overlay, open } = revision
  const v = view()
  if (!now || !v || !overlay || !open || !red || !v.isPlanView()) {
    layer?.remove()
    layer = undefined
    return
  }
  const ns = 'http://www.w3.org/2000/svg'
  if (!layer) {
    layer = document.createElementNS(ns, 'svg')
    layer.setAttribute('class', 'draft-overlay revision-overlay')
    layer.setAttribute('preserveAspectRatio', 'none')
    layer.append(document.createElementNS(ns, 'image'))
  }
  if (layer.previousSibling !== v.canvas) v.canvas.after(layer)
  const { from, scale, dx, dy } = now
  const image = layer.firstElementChild!
  for (const [k, value] of Object.entries({ href: red, x: from.x0, y: -from.y1, width: from.x1 - from.x0, height: from.y1 - from.y0 })) if (image.getAttribute(k) !== String(value)) image.setAttribute(k, String(value))
  const seen = visible(v)
  const [x0, x1, y1] = [(seen.x0 - dx) / scale, (seen.x1 - dx) / scale, (seen.y1 - dy) / scale]
  layer.setAttribute('viewBox', `${x0} ${-y1} ${x1 - x0} ${(seen.y1 - seen.y0) / scale}`)
  Object.assign(layer.style, { left: `${v.canvas.offsetLeft}px`, top: `${v.canvas.offsetTop}px`, width: `${v.width}px`, height: `${v.height}px` })
}

function zoom(b: Box) {
  view()?.zoomTo(new AcGeBox2d({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }), 1.05)
}
export function pick(field: Field) {
  const { now } = revision
  if (!now) return
  revision.picked = field.key
  const middle = (b: Box) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 })
  const at = middle(field.now)
  const old = field.old && middle(field.old)
  // Hình mới có tỷ lệ khác hình cũ nên cùng một kích thước nằm ở hai chỗ khác nhau; ô tờ gốc phải dời theo.
  shift = old ? { x: old.x - (at.x - now.dx) / now.scale, y: old.y - (at.y - now.dy) / now.scale } : { x: 0, y: 0 }
  zoom(grow(field.now, ((now.to.y1 - now.to.y0) / 12)))
  follow()
}
export function showAll() {
  const { now } = revision
  if (!now) return
  shift = { x: 0, y: 0 }
  revision.picked = ''
  zoom(now.to)
  follow()
}
export function showBoth() {
  const { now } = revision
  if (!now) return
  shift = { x: 0, y: 0 }
  zoom({ x0: Math.min(now.from.x0, now.to.x0), y0: Math.min(now.from.y0, now.to.y0), x1: Math.max(now.from.x1, now.to.x1), y1: Math.max(now.from.y1, now.to.y1) })
  follow()
}

let last = ''
function refresh() {
  const db = database()
  const now = (db && readRevision(db)) ?? null
  const text = JSON.stringify(now)
  if (text === last) return
  const fresh = now && (!revision.now || revision.now.name !== now.name)
  last = text
  revision.now = now
  revision.extra = null
  if (!now) {
    revision.open = false
    return follow()
  }
  revision.marks = !db!.tables.layerTable.getAt(MARKS)?.isOff
  if (fresh) {
    revision.open = true
    shift = { x: 0, y: 0 }
    revision.picked = ''
    // Bảng vừa mở làm khung vẽ hẹp lại, chờ xong mới phóng cho vừa.
    setTimeout(showAll, 400)
  }
  void redrawImage(db!, now)
  follow()
}

/** Bấm vào một số hay một chữ trên bản sửa thì mở đúng dòng đó để sửa. */
function onSelect(ids: string[]) {
  const { now, open } = revision
  const db = database()
  const v = view()
  if (!now || !open || !db || !v || ids.length !== 1 || revision.working) return
  const e = db.getObjectById(ids[0]) as Parameters<typeof isRevised>[0] | undefined
  if (!e || !isRevised(e)) return
  const { x, y } = v.curPos
  const unit = (now.to.y1 - now.to.y0) / 80
  const source = sourceOf(e)
  const known = now.fields.find(f => (source ? f.key === `text:${source}` : !f.key.startsWith('tol:') && !/^(text:|row)/.test(f.key) && holds(grow(f.now, unit), x, y)))
  if (known) {
    revision.extra = null
    revision.picked = known.key
    return
  }
  const text = source && textOn(db, source)
  if (!text) return
  const b = e.geometricExtents
  revision.extra = { key: `text:${source}`, name: 'Chữ trên tờ', before: text, after: text, kind: 'same', now: { x0: b.min.x, y0: b.min.y, x1: b.max.x, y1: b.max.y }, edited: false }
  revision.picked = revision.extra.key
}
function textOn(db: AcDbDatabase, id: string) {
  const e = db.getObjectById(id) as { textString?: string; contents?: string } | undefined
  return (e?.textString ?? e?.contents)?.replace(/%%c/gi, 'Ø').replace(/%%p/gi, '±').replace(/%%d/gi, '°')
}

/** Chạy một lệnh dựng lại bản sửa, giống như Agent gọi, nên cùng một cách kiểm tra và hoàn tác. */
export async function apply(changes: Record<string, string | null>) {
  const db = database()
  if (!db || revision.working) return false
  revision.working = true
  try {
    const { createDatabaseSession, executeCadScript } = await import('@mlightcad/cad-script-core')
    const r = await executeCadScript({ code: `return scad.change(cad, ${JSON.stringify(changes)})` }, createDatabaseSession(db))
    if (!r.success) {
      ElMessage({ type: 'warning', duration: 8000, showClose: true, message: String(r.error).replace(/ Hãy hỏi lại người dùng, không tự chọn\.$/, '') })
      return false
    }
    refresh()
    return true
  } finally {
    revision.working = false
  }
}

export function toggleMarks() {
  const db = database()
  const found = db?.tables.layerTable.getAt(MARKS)
  if (!db || !found) return
  db.runDatabaseEdit('Dấu bản sửa', () => {
    const open = (db.openObjectForWrite(found.objectId) as typeof found | undefined) ?? found
    open.isOff = !open.isOff
  })
  revision.marks = !db.tables.layerTable.getAt(MARKS)?.isOff
}

const edit = (db: AcDbDatabase) => ({ edit: { transaction: (label: string, run: () => void) => void db.runDatabaseEdit(label, run) } }) as Parameters<typeof finish>[0]

export function discard() {
  const db = database()
  if (!db) return
  const list = [...db.tables.blockTable.modelSpace.newIterator()].filter(e => isRevised(e, true))
  db.runDatabaseEdit('Bỏ bản sửa', () => list.forEach(e => db.openEntityForWrite(e.objectId)?.erase()))
  refresh()
  ElMessage.info('Đã bỏ bản sửa. Bấm Undo để lấy lại.')
}

/** Chốt rồi tải riêng tờ đã sửa. Bản vẽ đang mở vẫn giữ cả hai tờ. */
export async function finalize(note: { request: string; text: string }) {
  const db = database()
  const { now } = revision
  if (!db || !now) return
  const date = new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.')
  const { row, ids } = finish(edit(db), db, { ...note, date })
  refresh()
  const alone = db.wblock(ids)
  download(await dxfToDwg(exportAtOnce(alone), 'AC1032'), `${baseName(state.fileName)} - ${now.name.replace(/[\\/:*?"<>|]/g, '-')}.dwg`)
  ElMessage({ type: row ? 'success' : 'warning', duration: 8000, showClose: true, message: row ? 'Đã chốt và tải riêng tờ đã sửa.' : 'Đã chốt và tải riêng tờ đã sửa. Không thêm được dòng vào bảng CORRECTIONS (không thấy bảng hoặc hết chỗ), bạn thêm tay nhé.' })
}

export function installRevision() {
  const seen = new WeakSet<object>()
  const attach = () => {
    const v = view()
    if (v && !seen.has(v)) {
      seen.add(v)
      v.events.viewChanged.addEventListener(follow)
      v.events.viewResize.addEventListener(follow)
    }
    if (v && !seen.has(v.selectionSet)) {
      seen.add(v.selectionSet)
      v.selectionSet.events.selectionAdded.addEventListener(args => onSelect(args.ids))
    }
    refresh()
  }
  eventBus.on('undo-stack-changed', attach)
  app().events.documentActivated.addEventListener(attach)
  watch(() => revision.open, open => {
    if (open) history.open = false
    follow()
  })
  watch(() => history.open, open => open && (revision.open = false))
  watch(() => revision.overlay, paintOverlay)
  attach()
}
