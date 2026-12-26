import {
  AcCmColor,
  AcCmColorMethod,
  AcDbCircle,
  type AcDbDatabase,
  type AcDbEntity,
  AcDbLayerTableRecord,
  AcDbMText,
  AcDbPolyline,
  AcDbResultBuffer,
  AcDbText,
  AcGeMatrix3d,
  AcGePoint2d,
  AcGePoint3d,
  AcGiMTextAttachmentPoint
} from '@mlightcad/data-model'

import { plain, type Rule } from '../rules.ts'
import { dimStyle } from './dimStyle.ts'
import { type Box, grow, type Item, join, measure, meets, readLayout } from './layout.ts'
import { Ask, codeOf, type Product, toRound } from './product.ts'
import { drawRound } from './round.ts'
import { fmt, type Sheet, type Tol } from './sheet.ts'
import { readTables, words } from './tables.ts'

/** Một chỗ trên bản sửa. `key`: param:L, tol:L, gdt:0, text:<mã đối tượng gốc>, row. */
export interface Field {
  key: string
  name: string
  before: string
  after: string
  /** table: số lấy từ bảng. special: ngoài bảng. edit: người dùng tự đổi. same: chưa đổi. */
  kind: 'table' | 'special' | 'edit' | 'same'
  why?: string
  /** Vị trí trên tờ gốc, nếu tìm thấy. */
  old?: Box
  now: Box
  /** Đã sửa tay nên trả lại được. */
  edited: boolean
}
export interface Revision {
  code?: string
  name: string
  given: Record<string, number>
  edits: Record<string, string>
  /** Vùng tờ gốc và tờ sửa. Điểm (x, y) trên tờ gốc sang tờ sửa: (dx + x·scale, dy + y·scale). */
  from: Box
  to: Box
  scale: number
  dx: number
  dy: number
  fields: Field[]
}

const APP = 'SCAD_REV'
export const MARKS = 'SCAD_MARK'
const COLORS = { table: 140, special: 30, edit: 30, same: 140 }
const SCALES = [0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50]

/** Phần của `cad` trong script mà việc dựng bản sửa cần. */
interface Cad {
  edit: { transaction(label: string, run: () => void): void }
  redraw: { draw(spec: unknown, options: { offset: { x: number; y: number } }): { drawn: boolean; errors: { message: string }[]; checks: { pass: boolean }[]; dimensionChecks: { pass: boolean }[] } }
}

const model = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()]
/** Nhãn app gắn vào đối tượng: đi theo cả file DWG, DXF nên mở lại vẫn biết đâu là bản sửa. */
const tagOf = (e: AcDbEntity) => {
  const data = e.getXData(APP)
  return data && [...e.iterateXData(APP)].filter(v => v.code === 1000).map(v => String(v.value))
}
const setTag = (e: AcDbEntity, ...values: string[]) => e.setXData(new AcDbResultBuffer([{ code: 1001, value: APP }, ...values.map(value => ({ code: 1000, value }))]))

export function readRevision(db: AcDbDatabase): Revision | undefined {
  for (const e of model(db)) {
    const tag = tagOf(e)
    if (tag?.[0] !== 'root') continue
    try {
      return JSON.parse(decodeURIComponent(tag.slice(1).join('')))
    } catch {
      return undefined
    }
  }
}
/** Mã đối tượng của tờ gốc mà một chữ trên bản sửa được chép từ đó. */
export const sourceOf = (e: AcDbEntity) => tagOf(e)?.[0].match(/^src:(.+)$/)?.[1]
/** `live`: chỉ tính bản sửa chưa chốt. */
export const isRevised = (e: AcDbEntity, live = false) => (live ? !!tagOf(e) && tagOf(e)![0] !== 'final' : !!tagOf(e))

/** Đối tượng của người dùng, không tính bản sửa. */
const originals = (db: AcDbDatabase) => measure(model(db).filter(e => !tagOf(e)))

const numeric = (text: string) => {
  const v = Number(text.trim().replace(',', '.').replace(/^[ØøΦφ]|mm$/g, ''))
  if (!text.trim() || !Number.isFinite(v) || v <= 0) throw new Ask(`"${text}" không phải là một kích thước hợp lệ.`)
  return v
}
/** "+0.1/-0.2", "±0.1", "0/-0.2" */
export function readTol(text: string): Tol {
  const t = text.replace(/\s/g, '').replace(/,/g, '.').replace(/−/g, '-').replace(/^\((.*)\)$/, '$1')
  const even = t.match(/^(?:±|\+\/-|\+-)(\d+(?:\.\d+)?)$/)
  if (even) return [Number(even[1]), -Number(even[1])]
  const pair = t.match(/^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/)
  if (!pair || Number(pair[1]) < Number(pair[2])) throw new Ask(`Không hiểu dung sai "${text}". Hãy ghi dạng +0.3/+0.2, 0/-0.2 hoặc ±0.1.`)
  return [Number(pair[1]), Number(pair[2])]
}
const showTol = ([a, b]: Tol) => (a === -b ? `±${fmt(a)}` : [a, b].map(v => (v > 0 ? `+${fmt(v)}` : fmt(v))).join('/'))

const GEOMETRIC: Record<string, string> = { concentricity: 'Độ đồng tâm', roundness: 'Độ tròn', cylindricity: 'Độ trụ', perpendicularity: 'Độ vuông góc' }
const about = (p: Product, k: string) => p.params[k]?.desc?.replace(/\s*[(*].*/, '') || k

interface Draft {
  sheet?: Sheet
  fields: Field[]
  warnings: string[]
  name: string
  scale: number
  /** Chỗ đặt hình mới, tính trên tờ sửa. */
  offset?: { x: number; y: number }
}

/** Số trong bảng ở tờ gốc: ô D và ô d của hàng đang dùng. */
function findRow(items: Item[], keys: string[], given: Record<string, number>): Box[] | undefined {
  const texts = items.filter(i => i.text)
  const heads = keys.map(k => texts.filter(t => t.text === k))
  for (const first of heads[0]) {
    const line = heads.map(list => list.find(t => Math.abs(t.y0 - first.y0) < first.h))
    if (line.some(t => !t)) continue
    const mid = (b: Box) => (b.y0 + b.y1) / 2
    const off = (t: Box, head: Box) => Math.abs((t.x0 + t.x1) / 2 - (head.x0 + head.x1) / 2)
    const cells = line.map((head, i) => texts.filter(t => t.y1 < head!.y0 && Number(t.text) > 0 && off(t, head!) < 2.5 * first.h && line.every(other => off(t, head!) <= off(t, other!))).map(t => ({ ...t, value: Number(t.text), hit: Number(t.text) === given[keys[i]] })))
    const [main, ...rest] = cells
    for (const a of main.filter(c => c.hit)) {
      const found = rest.map(list => list.filter(c => c.hit).sort((x, y) => Math.abs(mid(x) - mid(a)) - Math.abs(mid(y) - mid(a)))[0])
      // Ô đọc sót thì ô gần nhất cùng số lại thuộc hàng khác: khi đó thà không khoanh.
      if (found.every(c => c && main.every(m => m.id === a.id || Math.abs(mid(m) - mid(c)) > Math.abs(mid(a) - mid(c))))) return [a, ...found].map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 }))
    }
  }
}

/** Chữ nằm ngay dưới một nhãn trong khung tên. */
function below(items: Item[], label: RegExp): Item | undefined {
  const texts = items.filter(i => i.text)
  for (const head of texts.filter(t => label.test(t.text!))) {
    const hit = texts.filter(t => t !== head && t.y1 <= head.y0 + 0.2 * head.h && head.y0 - t.y1 < 4 * head.h && t.x0 < head.x1 && t.x1 > head.x0).sort((a, b) => b.y1 - a.y1)[0]
    if (hit) return hit
  }
}

function withEdits(p: Product, edits: Record<string, string>): Product {
  const copy: Product = structuredClone(p)
  copy.drawing ??= {}
  for (const [key, value] of Object.entries(edits)) {
    const [kind, name] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    if (kind === 'tol') (copy.drawing.dims ??= {})[name] = { tol: readTol(value) }
    if (kind === 'gdt' && copy.drawing.gdt?.[Number(name)] && numeric(value)) copy.drawing.gdt[Number(name)].value = value.trim().replace(',', '.')
  }
  return copy
}

/** Tính toàn bộ bản sửa trước khi đụng tới bản vẽ, để số không hợp lệ thì chưa có gì thay đổi. */
function plan(layout: NonNullable<ReturnType<typeof readLayout>>, given: Record<string, number>, edits: Record<string, string>, p?: Product): Draft {
  const { items, view, room, size } = layout
  const fields: Field[] = []
  const warnings: string[] = []
  let sheet: Sheet | undefined
  let scale = 1
  let offset: Draft['offset']
  let name = ''
  const auto: Record<string, string> = {}
  const box = ({ x0, y0, x1, y1 }: Box): Box => ({ x0, y0, x1, y1 })
  if (p) {
    const params = { ...given }
    for (const [key, value] of Object.entries(edits)) if (key.startsWith('param:')) params[key.slice(6)] = numeric(value)
    const { part, values, warnings: told } = toRound(withEdits(p, edits), params)
    warnings.push(...told)
    name = part.name ?? codeOf(p)
    const ratio = Math.min(1.5, Math.max(0.5, size / 3))
    for (const s of SCALES) {
      const next = drawRound(part, { k: s * ratio, bare: true })
      const { box: b } = next
      if (b.x1 - b.x0 > (room.x1 - room.x0) * s || b.y1 - b.y0 > (room.y1 - room.y0) * s) continue
      scale = s
      sheet = next
      break
    }
    if (!sheet) throw new Error('Chi tiết quá lớn so với ô hình trên tờ gốc.')
    // Đặt giữa chỗ hình cũ, đẩy vào trong nếu tràn ra ngoài chỗ trống.
    const old = join(view)
    const b = sheet.box
    const at = (lo: 'x0' | 'y0', hi: 'x1' | 'y1') => Math.min(room[hi] * scale - b[hi], Math.max(room[lo] * scale - b[lo], ((old[lo] + old[hi]) / 2) * scale - (b[lo] + b[hi]) / 2))
    offset = { x: at('x0', 'x1'), y: at('y0', 'y1') }

    const spots = sheet.spots.map(s => ({ label: s.label, box: { x0: s.x0 + offset!.x, y0: s.y0 + offset!.y, x1: s.x1 + offset!.x, y1: s.y1 + offset!.y } }))
    const oldText = (test: (t: string) => boolean) => view.find(i => i.text && test(i.text))
    const tolOf = (k: string): Tol | undefined => {
      const label = spots.find(s => s === spotOf.get(k))?.label
      const text = label?.match(/±[\d.]+$|\(([^)]*)\)$/)?.[0]
      return text ? readTol(text) : undefined
    }
    const spotOf = new Map<string, (typeof spots)[number]>()
    const free = new Set(spots)
    const { gdt = [] } = p.drawing ?? {}
    for (const [k, def] of Object.entries(p.params)) {
      if (def.info || def.derived || typeof values[k] !== 'number') continue
      const v = fmt(values[k])
      const isGdt = gdt.some(g => g.value === k)
      const hit = spots.find(s => free.has(s) && (isGdt ? s.label === v : new RegExp(`^(?:Ø|M|\\d-C|C)?${v.replace('.', '\\.')}(?![\\d.])`).test(s.label) && (!/^\d-C|^C/.test(s.label) || p.generator?.chamfer === k)))
      if (!hit) continue
      free.delete(hit)
      spotOf.set(k, hit)
      const symbol = isGdt ? k : hit.label.replace(/\s*[±(].*$/, '').replace(new RegExp(`${v.replace('.', '\\.')}$`), k).replace(/C(C)$/, '$1')
      const before = oldText(t => t.trim() === symbol) ?? oldText(t => new RegExp(`(?<![\\p{L}\\d])${symbol.replace(/^Ø/, '[ØøΦφ]\\s*')}(?![\\p{L}\\d])`, 'u').test(t)) ?? oldText(t => [p.drawing?.dims?.[k]?.tol].flat(2).some(x => typeof x === 'number' && x && t.trim() === (x > 0 ? `+${fmt(x)}` : fmt(x))))
      const outside = warnings.find(w => w.startsWith(`${k}=`) && w.includes('ngoài bảng'))
      const edited = `param:${k}` in edits || `tol:${k}` in edits
      const locked = !outside && `param:${k}` in edits && !(k in given)
      fields.push({
        key: `param:${k}`,
        name: about(p, k),
        before: symbol,
        after: hit.label,
        kind: outside ? 'special' : locked || `tol:${k}` in edits ? 'edit' : 'table',
        why: (outside && `Ngoài bảng${outside.match(/; (gần nhất: [^)]*)/)?.[1].replace(/^/, ', ') ?? ''}`) ?? (`tol:${k}` in edits ? 'Dung sai do bạn đổi, khác bảng' : locked ? 'Bạn tự đổi, khác bảng' : k in params ? 'Bạn chọn, có trong bảng' : 'Theo bảng'),
        old: before && box(before),
        now: hit.box,
        edited
      })
    }
    for (const k of [...spotOf.keys()]) {
      if (!p.drawing?.dims?.[k]?.tol) continue
      const tol = tolOf(k)
      if (tol) fields.push({ key: `tol:${k}`, name: `Dung sai ${k}`, before: showTol(tol), after: showTol(tol), kind: 'same', now: spotOf.get(k)!.box, edited: false })
    }
    gdt.forEach((g, i) => {
      if (g.value in p.params) return
      const value = part.gdt![i].value
      const hit = spots.find(s => free.has(s) && s.label === value)
      if (!hit) return
      free.delete(hit)
      const before = oldText(t => t.trim() === g.value)
      const edited = `gdt:${i}` in edits
      fields.push({ key: `gdt:${i}`, name: GEOMETRIC[g.kind] ?? g.kind, before: g.value, after: value, kind: edited ? 'edit' : 'same', why: edited ? 'Bạn tự đổi, khác bảng' : undefined, old: before && box(before), now: hit.box, edited })
    })
    const outside = items.filter(i => !view.includes(i))
    const cells = findRow(outside, [p.table_key].flat(), values as Record<string, number>)
    if (cells) fields.push({ key: 'row', name: 'Hàng trong bảng', before: '', after: [p.table_key].flat().map(k => `${k}${fmt(values[k] as number)}`).join(' '), kind: 'table', why: 'Hàng đang dùng', old: join(cells), now: join(cells), edited: false })
    const title = below(outside, /^(parts?\s*name|part|tên (chi tiết|sản phẩm|bản vẽ)|品\s*名|部品名)\s*:?$/i)
    if (title && words(codeOf(p)).test(title.text!)) auto[`text:${title.id}`] = name
  }
  const place = (b: Box): Box => ({ x0: b.x0 * scale, y0: b.y0 * scale, x1: b.x1 * scale, y1: b.y1 * scale })
  const row = fields.find(f => f.key === 'row')
  if (row) row.now = place(row.now)
  for (const [key, after] of Object.entries({ ...auto, ...edits })) {
    const item = key.startsWith('text:') && items.find(i => i.id === key.slice(5))
    if (!item || view.includes(item)) continue
    const edited = key in edits
    fields.push({ key, name: key in auto ? 'Tên chi tiết' : 'Chữ trên tờ', before: item.text!, after, kind: edited ? 'edit' : 'table', why: edited ? 'Bạn tự đổi' : 'Theo kích thước đã chọn', old: box(item), now: place(item), edited })
  }
  return { sheet, fields, warnings, name, scale, offset }
}

/** Mây bao quanh chỗ sửa, kèm số thứ tự. */
function mark(b: Box, n: number, color: number, unit: number, under: boolean): AcDbEntity[] {
  const { x0, y0, x1, y1 } = grow(b, 0.5 * unit)
  const cloud = new AcDbPolyline()
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  let i = 0
  corners.forEach(([x, y], c) => {
    const [a, d] = corners[(c + 1) % 4]
    const parts = Math.max(1, Math.round(Math.hypot(a - x, d - y) / (1.6 * unit)))
    for (let s = 0; s < parts; s++) cloud.addVertexAt(i++, new AcGePoint2d(x + ((a - x) * s) / parts, y + ((d - y) * s) / parts), 0.5)
  })
  cloud.closed = true
  const r = 1.1 * unit
  // Kích thước nằm sát hình nên số đặt phía dưới, để không che nét.
  const center = new AcGePoint3d(x1 + 1.2 * unit, under ? y0 - 1.2 * unit : y1 + 1.2 * unit, 0)
  const ring = new AcDbCircle(center, r)
  const text = new AcDbMText()
  Object.assign(text, { contents: `{\\fArial;${n}}`, height: 1.2 * unit, location: center, attachmentPoint: AcGiMTextAttachmentPoint.MiddleCenter })
  for (const e of [cloud, ring, text]) {
    e.layer = MARKS
    e.color = new AcCmColor(AcCmColorMethod.ByACI, color)
  }
  return [cloud, ring, text]
}

const chunks = (text: string) => encodeURIComponent(text).match(/.{1,240}/g) ?? []
const erase = (db: AcDbDatabase, list: AcDbEntity[]) => list.forEach(e => db.openEntityForWrite(e.objectId)?.erase())

export interface Result {
  revision: Revision
  /** Các chỗ vừa đổi, khi chỉ sửa thêm trên bản sửa đang có. */
  touched?: string[]
  warnings: string[]
  checked: string
}

/** Dựng bản sửa từ tờ gốc. Bản sửa trước đó chưa chốt thì được thay. Trả về undefined khi không nhận ra tờ gốc. */
export function build(cad: Cad, db: AcDbDatabase, input: { product?: Product; given: Record<string, number>; edits: Record<string, string> }): Result | undefined {
  const own = originals(db)
  const layout = readLayout(own, input.product)
  if (!layout) return
  const { product, given, edits } = input
  const { sheet, fields, warnings, name, scale, offset } = plan(layout, given, edits, product)
  const { items, box, view, size } = layout
  const unit = size * scale
  const old = model(db).filter(e => tagOf(e) && tagOf(e)![0] !== 'final')
  const others = measure(model(db).filter(e => !old.includes(e)))
  const dx = Math.max(...others.map(i => i.x1)) + 0.12 * (box.x1 - box.x0) * scale - box.x0 * scale
  const dy = box.y0 - box.y0 * scale
  const move = (b: Box): Box => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy })
  for (const f of fields) f.now = move(f.now)
  const revision: Revision = {
    code: product && codeOf(product),
    name: name || 'Sửa chữ',
    given,
    edits,
    from: box,
    to: { x0: dx + box.x0 * scale, y0: dy + box.y0 * scale, x1: dx + box.x1 * scale, y1: dy + box.y1 * scale },
    scale,
    dx,
    dy,
    fields
  }
  const space = db.tables.blockTable.modelSpace
  let checked = ''
  cad.edit.transaction(`Bản sửa ${revision.name}`, () => {
    erase(db, old)
    if (!db.tables.layerTable.has(MARKS)) db.tables.layerTable.add(new AcDbLayerTableRecord({ name: MARKS, isOff: false, isPlottable: true, color: new AcCmColor(AcCmColorMethod.ByACI, 140), linetype: 'Continuous' }))
    const matrix = new AcGeMatrix3d().makeTranslation(dx, dy, 0).multiply(new AcGeMatrix3d().makeScale(scale, scale, scale))
    const gone = new Set(view)
    const add = (e: AcDbEntity, ...tag: string[]) => {
      setTag(e, ...tag)
      space.appendEntity(e)
    }
    const texts = new Map(fields.filter(f => f.key.startsWith('text:')).map(f => [f.key.slice(5), f.after]))
    for (const item of items) {
      if (gone.has(item)) continue
      const copy = item.entity.clone()
      copy.transformBy(matrix)
      const text = texts.get(item.id)
      if (text !== undefined) rewrite(copy, text)
      add(copy, `src:${item.id}`)
    }
    if (sheet && offset) {
      const before = new Set(model(db).map(e => e.objectId))
      dimStyle(db, 3 * sheet.k)
      const done = cad.redraw.draw(sheet.spec(), { offset: { x: offset.x + dx, y: offset.y + dy } })
      if (!done.drawn) throw new Error(`Không vẽ được: ${done.errors.map(e => e.message).join('; ')}`)
      for (const e of model(db)) if (!before.has(e.objectId)) setTag(db.openEntityForWrite(e.objectId) ?? e, 'view')
      const checks = [...done.checks, ...done.dimensionChecks]
      checked = `${checks.filter(c => c.pass).length}/${checks.length} kích thước đo lại đúng`
    }
    fields.filter(f => f.kind !== 'same').forEach((f, i) => mark(f.now, i + 1, COLORS[f.kind], unit, f.key.startsWith('param:') && !product?.drawing?.gdt?.some(g => `param:${g.value}` === f.key)).forEach(e => add(e, 'mark')))
    const heading = (text: string, b: Box, height: number) => {
      const e = new AcDbMText()
      Object.assign(e, { contents: `{\\fArial;${text}}`, height, location: new AcGePoint3d(b.x0, b.y1 + 2 * height, 0), attachmentPoint: AcGiMTextAttachmentPoint.BottomLeft, layer: MARKS })
      return e
    }
    add(heading('BẢN GỐC', box, 1.6 * size), 'mark')
    add(heading(`BẢN SỬA, CHƯA DUYỆT: ${revision.name}`, revision.to, 1.6 * unit), 'root', ...chunks(JSON.stringify(revision)))
  })
  return { revision, warnings, checked }
}

/** Thay nội dung một chữ, thu nhỏ khi dài hơn chữ cũ để không tràn ô. */
function rewrite(e: AcDbEntity, text: string) {
  if (e instanceof AcDbText) {
    const old = plainLength(e.textString)
    e.textString = text.replace(/[ØøΦφ](?=[\d\p{L}])/gu, '%%c').replace(/±/g, '%%p').replace(/°/g, '%%d')
    if (text.length > 1.2 * old && old > 6) e.height *= Math.max(0.6, (1.2 * old) / text.length)
  } else if (e instanceof AcDbMText) e.contents = text.replace(/[\\{}]/g, '\\$&')
}
const plainLength = (raw: string) => raw.replace(/%%\w/g, '0').length

/** Đổi vài chỗ trên bản sửa đang có; giá trị null là trả lại như trước. Chưa có bản sửa thì lập mới để sửa chữ. */
export function change(cad: Cad, db: AcDbDatabase, list: Rule[], changes: Record<string, string | number | null>): Result {
  const now = readRevision(db)
  const product = now?.code ? readTables(list).find(p => codeOf(p) === now.code) : undefined
  if (now?.code && !product) throw new Ask(`Chưa bật bảng ${now.code} nên không dựng lại được bản sửa. Hãy bật bảng này ở AI → Agent Rules.`)
  const edits = { ...now?.edits }
  const touched: string[] = []
  for (const [key, value] of Object.entries(changes)) {
    const full = keyFor(db, now, key)
    touched.push(full.replace(/^tol:/, 'param:'))
    if (value === null || value === '') delete edits[full]
    else edits[full] = String(value).trim()
  }
  const done = build(cad, db, { product, given: now?.given ?? {}, edits })
  if (!done) throw new Ask('Không tìm thấy tờ bản vẽ gốc để lập bản sửa.')
  return now ? { ...done, touched } : done
}

/** Người dùng gọi một chỗ theo nhiều cách: L, "độ đồng tâm", "dung sai L", hoặc đúng chữ đang có trên tờ. */
export function keyFor(db: AcDbDatabase, now: Revision | undefined, key: string): string {
  const fields = now?.fields ?? []
  const k = key.trim()
  if (fields.some(f => f.key === k) || /^text:/.test(k)) return k
  // Chữ đứng một mình là tên tham số nên phải đúng hoa thường: d và D là hai kích thước khác nhau.
  const loose = (s: string) => s.trim().split(/\s+/).map(w => (w.length === 1 ? w : plain(w))).join(' ')
  const same = (a: string, b: string) => loose(a) === loose(b)
  const named = fields.find(f => f.key === `param:${k}`) ?? fields.find(f => f.key !== 'row' && same(f.name, k))
  if (named) return named.key
  // Gọi tắt: "chiều dài" cho "Chiều dài L".
  const short = k.length > 4 ? fields.filter(f => f.key !== 'row' && loose(f.name).startsWith(`${loose(k)} `)) : []
  if (short.length === 1) return short[0].key
  const byValue = fields.filter(f => f.key !== 'row' && !f.key.startsWith('tol:') && (f.before === k || f.after === k))
  const inView = new Set(fields.filter(f => f.old && !f.key.startsWith('text:')).map(f => JSON.stringify(f.old)))
  const texts = originals(db).filter(i => i.text === k && !inView.has(JSON.stringify({ x0: i.x0, y0: i.y0, x1: i.x1, y1: i.y1 })))
  const hits = [...new Set([...byValue.map(f => f.key), ...texts.map(t => `text:${t.id}`)])]
  if (hits.length === 1) return hits[0]
  throw new Ask(hits.length ? `Có ${hits.length} chỗ ghi "${k}". Hãy bấm thẳng vào chỗ cần sửa trên bản sửa rồi nhập giá trị mới.` : `Không thấy "${k}" trên tờ bản vẽ. Hãy bấm thẳng vào chữ cần sửa trên bản sửa.`)
}

/**
 * Chốt: bỏ khoanh mây, thêm một dòng vào bảng CORRECTIONS nếu còn chỗ. Trả về false khi không thêm được dòng.
 * Chữ "chưa duyệt" được giữ lại vì con dấu trên tờ là của bản gốc.
 */
export function finish(cad: Cad, db: AcDbDatabase, note: { request: string; text: string; date: string }): { row: boolean; ids: string[] } {
  const now = readRevision(db)
  if (!now) throw new Ask('Chưa có bản sửa nào để chốt.')
  const tagged = model(db).filter(e => tagOf(e) && tagOf(e)![0] !== 'final')
  const keep = tagged.filter(e => tagOf(e)![0] !== 'mark')
  const added = correctionRow(measure(keep), note)
  const ids: string[] = []
  cad.edit.transaction(`Chốt bản sửa ${now.name}`, () => {
    erase(db, tagged.filter(e => !keep.includes(e)))
    for (const e of keep) {
      const open = db.openEntityForWrite(e.objectId) ?? e
      setTag(open, 'final')
      ids.push(e.objectId)
    }
    for (const e of added ?? []) {
      setTag(e, 'final')
      db.tables.blockTable.modelSpace.appendEntity(e)
      ids.push(e.objectId)
    }
  })
  return { row: !!added, ids }
}

/** Chép hàng cuối của bảng sửa đổi xuống một hàng rồi thay chữ. */
function correctionRow(items: Item[], note: { request: string; text: string; date: string }): AcDbEntity[] | undefined {
  const texts = items.filter(i => i.text)
  const mid = (b: Box) => (b.y0 + b.y1) / 2
  const center = (b: Box) => (b.x0 + b.x1) / 2
  const head = texts.find(t => /^(corrections?|revisions?|nội dung (sửa đổi|thay đổi)|訂正|改訂)/i.test(t.text!))
  if (!head) return
  const line = texts.filter(t => Math.abs(mid(t) - mid(head)) < head.h)
  const pick = (re: RegExp) => line.find(t => re.test(t.text!))
  const [date, request, no] = [pick(/^(date|ngày|日付)/i), pick(/request|yêu cầu|依頼/i), pick(/^(no\.?|stt)$/i)]
  if (!date) return
  const x0 = Math.min(head.x0, date.x0, request?.x0 ?? Infinity, no?.x0 ?? Infinity) - 1.5 * head.h
  const column = texts.filter(t => mid(t) < mid(head) - head.h && Math.abs(center(t) - center(date)) < 4 * date.h).sort((a, b) => mid(b) - mid(a))
  const x1 = Math.max(head.x1, date.x1, ...column.slice(0, 3).map(t => t.x1)) + 2 * head.h
  // Các hàng cách đều nhau; hết cách đều là hết bảng.
  const pitch = column.length ? mid(date) - mid(column[0]) : 0
  let last = column[0]
  for (const t of column.slice(1)) if (Math.abs(mid(last) - mid(t) - pitch) < 0.4 * pitch) last = t
  if (!last || pitch > 6 * head.h) return
  const y = mid(last)
  const band = { x0, x1, y0: y - 0.65 * pitch, y1: y + 0.65 * pitch }
  // Cột chữ ký nằm sát bên phải bảng nên chỉ xét tới hết chữ của cột ngày.
  const next = { x0, x1: x1 - 1.8 * head.h, y0: band.y0 - 0.75 * pitch, y1: y - 0.7 * pitch }
  if (items.some(i => meets(next, i) && !(i.x1 - i.x0 < 0.3 * head.h && i.y1 > y))) return
  const row = items.filter(i => i.x0 >= band.x0 && i.x1 <= band.x1 && i.y0 >= band.y0 && i.y1 <= band.y1 && i.y0 < y + 0.35 * pitch)
  const down = new AcGeMatrix3d().makeTranslation(0, -pitch, 0)
  const values = new Map([[date, note.date], [head, note.text], ...(request ? [[request, note.request] as const] : [])] as [Item, string][])
  return row.flatMap(item => {
    const copy = item.entity.clone()
    copy.transformBy(down)
    if (item.text !== undefined) {
      const near = line.reduce((a, b) => (Math.abs(center(b) - center(item)) < Math.abs(center(a) - center(item)) ? b : a))
      const value = values.get(near)
      if (!value) return []
      rewrite(copy, value)
    }
    return [copy]
  })
}
