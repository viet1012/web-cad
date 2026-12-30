import { type AcDbDatabase, type AcDbEntity, AcDbLayerTableRecord, AcDbLine, AcDbPolyline, AcDbResultBuffer, AcDbText, AcGePoint3d } from '@mlightcad/data-model'

import { type Box, join, measure } from '../ai/draw/layout.ts'
import { isRevised } from '../ai/draw/revise.ts'

/** Layer của pdf2cad: chữ đọc chắc, và chữ đọc không chắc hoặc có số lệch với hình. */
const READ = 'TEXT_OCR'
const DOUBT = 'TEXT_CHECK'
/** Nhãn "đã có người soát", đi theo cả file DWG, DXF. */
const APP = 'SCAD_OK'

/** Một dòng chữ do máy đọc. Dòng có dấu ～ được pdf2cad tách thành nhiều TEXT vì khác font. */
export interface Reading {
  key: string
  ids: string[]
  text: string
  box: Box
  h: number
  /** Độ. */
  angle: number
  doubt: boolean
  /** Số đo được trên hình, khi khác với số máy đọc. */
  measured?: string
}
export interface Readings {
  doubts: Reading[]
  /** Chữ có số mà máy cho là chắc: vẫn có thể sai. */
  numbers: Reading[]
  done: number
}

const WAVE = /^[~～]$/
const same = (a: number, b: number) => Math.abs(a - b) < 1e-3 * Math.max(1, Math.abs(a))
const lineOf = (e: AcDbText) => e.position.y * Math.cos(e.rotation) - e.position.x * Math.sin(e.rotation)
/** Hai TEXT liền nhau là hai đoạn của một dòng. */
const joined = (a: AcDbText, b: AcDbText) =>
  (WAVE.test(a.textString) || WAVE.test(b.textString)) &&
  a.layer === b.layer && same(a.height, b.height) && same(a.rotation, b.rotation) && Math.abs(lineOf(a) - lineOf(b)) < 0.05 * a.height

/** pdf2cad báo bằng dấu ~ nhưng ghi vào bản vẽ bằng dấu ～. */
const plainWave = (text: string) => text.replace(/～/g, '~')

const checked = (e: AcDbEntity) => !!e.getXData(APP)

/** Dãy toàn số 0 là hàng lỗ tròn bị đọc nhầm thành chữ. */
export const onlyZeros = (text: string) => /^[0O]{3,}$/.test(text.trim())

/** Chữ có thể sai, kể cả dãy số 0 mà máy cho là chắc. */
export const doubtful = (e: AcDbText) => !checked(e) && (e.layer === DOUBT || (e.layer === READ && onlyZeros(e.textString)))

/** Số ghi trong cảnh báo của pdf2cad, dạng "160 (theo hình ≈ 180)". */
export function measuredIn(warning = ''): Record<string, string> {
  const list = warning.split('cần soát): ')[1] ?? ''
  return Object.fromEntries([...list.matchAll(/(?:, )?(.+?) \(theo hình ≈ ([\d.]+)\)/gy)].map(m => [plainWave(m[1]), m[2]]))
}

/** Thay con số trong chữ bằng số đo được, giữ ký hiệu đứng kèm. */
export const withMeasured = (text: string, value: string) => text.replace(/\d+(?:[.,]\d+)?/, value)

export function readScanned(db: AcDbDatabase, measured: Record<string, string> = {}): Readings {
  const lines: AcDbText[][] = []
  let last: AcDbText | undefined
  for (const e of db.tables.blockTable.modelSpace.newIterator()) {
    const mine = e instanceof AcDbText && (e.layer === READ || e.layer === DOUBT) && !isRevised(e)
    if (mine && last && joined(last, e)) lines.at(-1)!.push(e)
    else if (mine) lines.push([e])
    last = mine ? e : undefined
  }
  const out: Readings = { doubts: [], numbers: [], done: 0 }
  for (const parts of lines) {
    if (parts.every(checked)) {
      out.done++
      continue
    }
    const items = measure(parts)
    if (!items.length) continue
    const [first] = parts
    const raw = plainWave(parts.map(e => e.textString).join(''))
    const doubt = parts.some(doubtful)
    const text = items.map(i => i.text).join('')
    if (!doubt && !/\d/.test(text)) continue
    ;(doubt ? out.doubts : out.numbers).push({
      key: first.objectId,
      ids: parts.map(e => e.objectId),
      text,
      box: join(items),
      h: first.height,
      angle: (first.rotation * 180) / Math.PI,
      doubt,
      measured: doubt ? measured[raw] : undefined
    })
  }
  const border = borderLabels([...out.doubts, ...out.numbers])
  for (const kind of ['doubts', 'numbers'] as const) sortRows((out[kind] = out[kind].filter(r => !border.has(r))))
  return out
}

const middle = ({ box: b }: Reading) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]

/**
 * Số ô 1 2 3… in ở viền tờ giấy: cách đều nhau, nằm ngoài mọi số khác. Không phải kích thước nên khỏi soát,
 * nhưng pdf2cad có thể đem chúng ra so với hình rồi báo lệch.
 */
function borderLabels(list: Reading[]) {
  const out = new Set<Reading>()
  const digits = list.filter(r => /^[1-9]$/.test(r.text) && Math.abs(r.angle) < 5)
  for (const a of digits)
    for (const b of digits) {
      const [[ax, ay], [bx, by]] = [middle(a), middle(b)]
      const pitch = (bx - ax) / (+b.text - +a.text)
      if (+b.text <= +a.text || pitch < 10 * a.h || Math.abs(by - ay) > 2 * a.h) continue
      const level = (x: number) => ay + ((by - ay) * (x - ax)) / (bx - ax)
      const row = digits.filter(r => {
        const [x, y] = middle(r)
        return Math.abs(x - ax - pitch * (+r.text - +a.text)) < 0.1 * pitch && Math.abs(y - level(x)) < a.h
      })
      if (new Set(row.map(r => r.text)).size < 3) continue
      const off = list.filter(r => !row.includes(r)).map(r => middle(r)[1] - level(middle(r)[0]))
      if (off.every(d => d < 2 * a.h) || off.every(d => d > -2 * a.h)) row.forEach(r => out.add(r))
    }
  return out
}

/** Từ trên xuống, trong hàng từ trái qua phải, để so với tờ gốc theo đúng thứ tự đọc. */
function sortRows(list: Reading[]) {
  const mid = (r: Reading) => (r.box.y0 + r.box.y1) / 2
  list.sort((a, b) => mid(b) - mid(a))
  const rows: Reading[][] = []
  for (const r of list) {
    const row = rows.at(-1)
    if (row && Math.abs(mid(row[0]) - mid(r)) <= 0.6 * Math.min(row[0].h, r.h)) row.push(r)
    else rows.push([r])
  }
  list.splice(0, list.length, ...rows.flatMap(row => row.sort((a, b) => a.box.x0 - b.box.x0)))
}

const encode = (text: string) => text.replace(/[ØøΦφ⌀]/g, '%%c').replace(/±/g, '%%p').replace(/°/g, '%%d')

/** Xác nhận một dòng chữ, kèm nội dung mới nếu máy đọc sai. Hoàn tác được bằng Undo. */
export function settle(db: AcDbDatabase, r: Reading, text = r.text) {
  const changed = text.trim() !== r.text
  db.runDatabaseEdit(changed ? 'Sửa chữ máy đọc' : 'Xác nhận chữ', () => {
    const parts = r.ids.map(id => db.openEntityForWrite(id)).filter(e => e instanceof AcDbText)
    if (!parts.length) return
    if (!db.tables.layerTable.has(READ)) db.tables.layerTable.add(new AcDbLayerTableRecord({ name: READ, isOff: false, isPlottable: true, linetype: 'Continuous' }))
    for (const e of changed ? rewrite(parts, encode(text.trim())) : parts) {
      e.layer = READ
      e.setXData(new AcDbResultBuffer([{ code: 1001, value: APP }, { code: 1000, value: 'ok' }]))
    }
  })
}

/** Ghi chữ mới vào các đoạn. Trả về các đoạn còn lại. */
function rewrite(parts: AcDbText[], text: string): AcDbText[] {
  const [first, ...rest] = parts
  const pieces = text.split(/([~～])/)
  if (rest.length && pieces.length === parts.length && pieces.every(Boolean)) {
    const { x, y } = first.position
    const starts = parts.map(e => Math.hypot(e.position.x - x, e.position.y - y))
    let shift = 0
    parts.forEach((e, i) => {
      const old = e.textString
      const from = starts[i] + shift
      if (shift) e.position = new AcGePoint3d(x + from * Math.cos(e.rotation), y + from * Math.sin(e.rotation), e.position.z)
      // Đoạn dài ra hay ngắn lại thì các đoạn sau dời theo.
      if (i + 1 < parts.length) shift += (starts[i + 1] - starts[i]) * (pieces[i].length / old.length - 1)
      e.textString = WAVE.test(pieces[i]) && WAVE.test(old) ? old : pieces[i]
    })
    return parts
  }
  // Số đoạn khác trước: dồn vào một TEXT, dùng font có dấu ～ nếu còn dấu đó.
  const wave = parts.find(e => WAVE.test(e.textString))
  if (wave && /[~～]/.test(text)) first.styleName = wave.styleName
  first.textString = wave ? text.replace(/~/g, '～') : text
  for (const e of rest) e.erase()
  return [first]
}

/** Nét bẩn bị máy đọc thành chữ. */
export function removeReading(db: AcDbDatabase, ...list: Reading[]) {
  db.runDatabaseEdit('Xoá chữ đọc nhầm', () => list.flatMap(r => r.ids).forEach(id => db.openEntityForWrite(id)?.erase()))
}

/** Các đoạn thẳng dài của tờ gốc, dùng để khớp với ảnh. */
export function longLines(db: AcDbDatabase): [[number, number], [number, number]][] {
  const out: { line: [[number, number], [number, number]]; length: number }[] = []
  const put = (a: { x: number; y: number }, b: { x: number; y: number }) => out.push({ line: [[a.x, a.y], [b.x, b.y]], length: Math.hypot(b.x - a.x, b.y - a.y) })
  for (const e of db.tables.blockTable.modelSpace.newIterator()) {
    if (isRevised(e)) continue
    if (e instanceof AcDbLine) put(e.startPoint, e.endPoint)
    else if (e instanceof AcDbPolyline) for (let i = 1; i < e.numberOfVertices; i++) put(e.getPoint2dAt(i - 1), e.getPoint2dAt(i))
  }
  const longest = out.reduce((max, l) => Math.max(max, l.length), 0)
  return out.filter(l => l.length > longest / 20).sort((a, b) => b.length - a.length).slice(0, 400).map(l => l.line)
}
