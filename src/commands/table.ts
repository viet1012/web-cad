import { acapActiveSpace, type AcApContext, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  type AcDbDatabase,
  type AcDbEntity,
  AcDbLine,
  AcDbMText,
  AcGePoint3d,
  AcGiMTextAttachmentPoint
} from '@mlightcad/data-model'

import { state } from '../state'
import { suggestTextHeight } from './draw'
import { replaceEntity } from './geometry'
import { askEntity, askPoint, WriteCommand } from './prompt'

/** Bảng được vẽ thành block thường nên mọi phần mềm CAD đều mở và in được. */
export const TABLE_PREFIX = 'WEBCAD_TABLE_'

export interface TableData {
  cells: string[][]
  textHeight: number
  /** Hàng đầu là tên bảng, gộp hết các cột. */
  title: boolean
  colWidths?: number[]
}

type Resolver = (d: TableData | undefined) => void
export const tableRequest = { initial: undefined as TableData | undefined, resolve: undefined as Resolver | undefined }

function openDialog(initial: TableData): Promise<TableData | undefined> {
  return new Promise(resolve => {
    tableRequest.initial = initial
    tableRequest.resolve = data => {
      state.dialog = null
      tableRequest.resolve = undefined
      resolve(data)
    }
    state.dialog = 'table'
  })
}

const escapeMText = (s: string) => s.replace(/\\/g, '\\\\').replace(/([{}])/g, '\\$1').replace(/\r?\n/g, '\\P')
const unescapeMText = (s: string) => s.replace(/\\P/g, '\n').replace(/\\([{}\\])/g, '$1')
const longest = (s: string) => Math.max(...s.split('\n').map(l => l.length), 0)

export function layoutTable(data: TableData) {
  const h = data.textHeight
  const cols = data.cells[0].length
  const body = data.title ? data.cells.slice(1) : data.cells
  const widths = Array.from({ length: cols }, (_, c) => {
    const fit = Math.max(...body.map(r => longest(r[c] ?? '')), 4) * h * 0.95 + 2 * h
    return Math.max(data.colWidths?.[c] ?? 0, fit)
  })
  if (data.title) {
    const need = longest(data.cells[0][0]) * h * 1.3 + 2 * h
    const total = widths.reduce((a, b) => a + b, 0)
    if (need > total) widths[cols - 1] += need - total
  }
  const heights = data.cells.map((row, i) => {
    const lines = Math.max(...row.map(t => t.split('\n').length), 1)
    return (lines * 1.6 + 0.6) * h * (data.title && i === 0 ? 1.25 : 1)
  })
  const xs = [0]
  widths.forEach(w => xs.push(xs[xs.length - 1] + w))
  const ys = [0]
  heights.forEach(v => ys.push(ys[ys.length - 1] - v))
  return { xs, ys }
}

function buildEntities(data: TableData, style: string): AcDbEntity[] {
  const { xs, ys } = layoutTable(data)
  const right = xs[xs.length - 1]
  const bottom = ys[ys.length - 1]
  const out: AcDbEntity[] = []
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    out.push(new AcDbLine({ x: x1, y: y1, z: 0 }, { x: x2, y: y2, z: 0 }))
  ys.forEach(y => line(0, y, right, y))
  xs.forEach((x, i) => {
    const inner = i > 0 && i < xs.length - 1
    const top = inner && data.title ? ys[1] : 0
    if (top !== bottom) line(x, top, x, bottom)
  })
  data.cells.forEach((row, r) => {
    const merged = data.title && r === 0
    row.forEach((text, c) => {
      if (!text.trim() || (merged && c > 0)) return
      const x1 = xs[c]
      const x2 = merged ? right : xs[c + 1]
      const m = new AcDbMText()
      m.contents = escapeMText(text)
      m.height = data.textHeight * (merged ? 1.25 : 1)
      m.width = x2 - x1 - data.textHeight * 0.5
      m.attachmentPoint = AcGiMTextAttachmentPoint.MiddleCenter
      m.location = new AcGePoint3d((x1 + x2) / 2, (ys[r] + ys[r + 1]) / 2, 0)
      m.styleName = style
      out.push(m)
    })
  })
  for (const e of out) e.layer = '0'
  return out
}

function createReference(db: AcDbDatabase, data: TableData) {
  let n = 1
  while (db.tables.blockTable.getAt(TABLE_PREFIX + n)) n++
  const record = new AcDbBlockTableRecord()
  record.name = TABLE_PREFIX + n
  db.tables.blockTable.add(record)
  record.appendEntity(buildEntities(data, db.textstyle || 'Standard'))
  return new AcDbBlockReference(record.name)
}

/** Đọc ngược nội dung bảng từ các nét và chữ trong block. */
export function readTable(record: AcDbBlockTableRecord): TableData | undefined {
  const xs = new Set<number>()
  const ys = new Set<number>()
  const key = (v: number) => Math.round(v * 1e6) / 1e6
  const texts: AcDbMText[] = []
  const verticals: { x: number; top: number }[] = []
  for (const e of record.newIterator()) {
    if (e instanceof AcDbLine) {
      if (key(e.startPoint.x) === key(e.endPoint.x)) {
        xs.add(key(e.startPoint.x))
        verticals.push({ x: key(e.startPoint.x), top: key(Math.max(e.startPoint.y, e.endPoint.y)) })
      } else ys.add(key(e.startPoint.y))
    } else if (e instanceof AcDbMText) texts.push(e)
  }
  const X = [...xs].sort((a, b) => a - b)
  const Y = [...ys].sort((a, b) => b - a)
  if (X.length < 2 || Y.length < 2) return undefined
  const title = X.length > 2 && verticals.some(v => v.x === X[1] && v.top < Y[0])
  const cells = Array.from({ length: Y.length - 1 }, () => Array.from({ length: X.length - 1 }, () => ''))
  let textHeight = 0
  for (const t of texts) {
    const r = Y.findIndex((y, i) => i < Y.length - 1 && t.location.y < y && t.location.y > Y[i + 1])
    let c = X.findIndex((x, i) => i < X.length - 1 && t.location.x > x && t.location.x < X[i + 1])
    if (r < 0) continue
    if (title && r === 0) c = 0
    if (c < 0) continue
    cells[r][c] = unescapeMText(t.contents)
    if (!(title && r === 0)) textHeight = t.height
    else textHeight ||= t.height / 1.25
  }
  return { cells, title, textHeight: textHeight || 2.5, colWidths: X.slice(1).map((x, i) => x - X[i]) }
}

export class TableCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const data = await openDialog({
      cells: Array.from({ length: 5 }, () => ['', '', '', '']),
      title: true,
      textHeight: suggestTextHeight(context)
    })
    if (!data) return
    const at = await askPoint('Specify insertion point (top left corner):')
    if (!at) return
    const db = context.doc.database
    const ref = createReference(db, data)
    ref.position = new AcGePoint3d(at)
    acapActiveSpace(db).appendEntity(ref)
    ;(context.view as AcTrView2d).isDirty = true
  }
}

export class TableEditCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    const selected = context.view.selectionSet.ids[0]
    const pre = selected ? db.tables.blockTable.getEntityById(selected) : undefined
    const entity = pre instanceof AcDbBlockReference ? pre : (await askEntity(context, 'Select a table to edit:'))?.entity
    if (!entity) return
    const record = entity instanceof AcDbBlockReference ? db.tables.blockTable.getAt(entity.blockName) : undefined
    const current = record?.name.toUpperCase().startsWith(TABLE_PREFIX) ? readTable(record) : undefined
    if (!current || !(entity instanceof AcDbBlockReference)) {
      return this.warn('Only tables created with the TABLE command can be edited here.')
    }
    context.view.selectionSet.clear()
    const data = await openDialog(current)
    if (!data) return
    const ref = createReference(db, data)
    ref.position = entity.position.clone()
    ref.rotation = entity.rotation
    ref.scaleFactors = entity.scaleFactors.clone()
    if (!replaceEntity(context, entity, [ref])) this.warn('The table is on a locked layer.')
  }
}
