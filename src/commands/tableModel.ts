import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  type AcDbDatabase,
  AcDbDictionary,
  type AcDbEntity,
  AcDbLine,
  AcDbMText,
  type AcDbObject,
  AcDbTable,
  AcGePoint3d,
  AcGeVector3d,
  AcGiMTextAttachmentPoint
} from '@mlightcad/data-model'

export interface TableData {
  cells: string[][]
  textHeight: number
  /** Hàng đầu là tên bảng, gộp hết các cột. */
  title: boolean
  colWidths?: number[]
}

const escapeMText = (s: string) => s.replace(/\\/g, '\\\\').replace(/([{}])/g, '\\$1').replace(/\r?\n/g, '\\P')
const unescapeMText = (s: string) => s.replace(/\\([P{}\\])/g, (_, c: string) => (c === 'P' ? '\n' : c))
/** Có mã định dạng (màu, phông, gạch chân...) mà ô nhập chữ thường không giữ được. */
const isFormatted = (s: string) => /[\\{}]/.test(s.replace(/\\[P{}\\]/g, ''))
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

/** AutoCAD ghi ô bị ghi đè căn lề (1) và cỡ chữ (32). */
const OVERRIDES = 1 | 32
/** Thêm 16: kiểu chữ. Ngoài ba thứ này là màu và đường kẻ riêng của ô. */
const PLAIN_OVERRIDES = OVERRIDES | 16
const MARGIN = 0.25

type RawObject = AcDbObject & { rawTags: { body: { code: number; value: unknown }[] } }

/** Kiểu bảng để đối tượng TABLE trỏ tới. Bản vẽ chưa có thì tạo kiểu Standard. */
function tableStyle(db: AcDbDatabase): string | undefined {
  const dict = db.objects.dictionary.getAt('ACAD_TABLESTYLE')
  if (!(dict instanceof AcDbDictionary)) return undefined
  const entries = [...dict.entries()] as [string, AcDbObject][]
  const found = entries.find(([k]) => k.toUpperCase() === 'STANDARD') ?? entries[0]
  if (found) return found[1].objectId
  // Thư viện không công bố lớp giữ nguyên thẻ DXF, nên lấy từ một đối tượng cùng loại đang có.
  const Raw = db.dxfUnknownObjects[0]?.constructor as (new (type: string) => RawObject) | undefined
  if (!Raw) return undefined
  const borders = [274, 275, 276, 277, 278, 279].flatMap((c, i) => [[c, -2], [c + 10, 1], [64 + i, 0]])
  const row = (height: number) => [[7, 'Standard'], [140, height], [170, 5], [62, 0], [63, 7], [283, 0], [90, 512], [91, 0], [1, ''], ...borders]
  const style = new Raw('TABLESTYLE')
  style.rawTags.body.push(
    ...[
      [100, 'AcDbTableStyle'], [280, 0], [3, 'Standard'], [70, 0], [71, 0], [40, 1.5], [41, 1.5], [280, 0], [281, 0],
      ...row(4.5), ...row(6), ...row(4.5)
    ].map(([code, value]) => ({ code: code as number, value }))
  )
  dict.setAt('Standard', style)
  return style.objectId
}

/** Tạo đối tượng TABLE thật, kèm block ẩn chứa nét vẽ như AutoCAD vẫn làm. */
export function createTable(db: AcDbDatabase, data: TableData): AcDbTable {
  let n = 1
  while (db.tables.blockTable.has(`*T${n}`)) n++
  const record = new AcDbBlockTableRecord()
  record.name = `*T${n}`
  db.tables.blockTable.add(record)
  const style = db.textstyle || 'Standard'
  record.appendEntity(buildEntities(data, style))

  const { xs, ys } = layoutTable(data)
  const rows = data.cells.length
  const cols = data.cells[0].length
  const table = new AcDbTable(record.name, rows, cols)
  table.owningBlockRecordId = record.objectId
  table.tableStyleId = tableStyle(db)
  table.tableDataVersion = 0
  table.horizontalDirection = new AcGeVector3d(1, 0, 0)
  table.horizontalCellMargin = table.verticalCellMargin = data.textHeight * MARGIN
  table.suppressTitle = !data.title
  table.suppressHeader = true
  for (let r = 0; r < rows; r++) table.setRowHeight(r, ys[r] - ys[r + 1])
  for (let c = 0; c < cols; c++) table.setColumnWidth(c, xs[c + 1] - xs[c])
  data.cells.forEach((row, r) => {
    const title = data.title && r === 0
    row.forEach((text, c) =>
      table.setCell(r * cols + c, {
        text: title && c > 0 ? '' : escapeMText(text),
        attachmentPoint: AcGiMTextAttachmentPoint.MiddleCenter,
        cellType: 1,
        flagValue: 0,
        mergedValue: title ? 1 : 0,
        autoFit: false,
        borderWidth: title && c === 0 ? cols : 1,
        borderHeight: 1,
        overrideFlag: OVERRIDES,
        virtualEdgeFlag: 0,
        rotation: 0,
        textStyle: style,
        textHeight: data.textHeight * (title ? 1.25 : 1)
      })
    )
  })
  return table
}

/** Đọc bảng để sửa. Trả về undefined nếu bảng có thứ mà hộp thoại không giữ lại được. */
export function readEntity(db: AcDbDatabase, entity: AcDbEntity): TableData | undefined {
  if (!(entity instanceof AcDbBlockReference)) return undefined
  const record = db.tables.blockTable.getAt(entity.blockName)
  if (!(entity instanceof AcDbTable)) {
    // Bảng của phiên bản app trước là block thường; bảng bị kéo giãn được ghi thành block *T.
    const ours = /^(WEBCAD_TABLE_|\*T\d)/i.test(entity.blockName)
    return ours && record ? readTable(record) : undefined
  }
  // Có tô nền, hình hoặc block bên trong thì dựng lại sẽ mất.
  if (record && [...record.newIterator()].some(e => !(e instanceof AcDbLine || e instanceof AcDbMText))) return undefined
  const { numRows: rows, numColumns: cols } = entity
  const cells: string[][] = []
  let title = false
  let textHeight = 0
  for (let r = 0; r < rows; r++) {
    cells.push([])
    for (let c = 0; c < cols; c++) {
      const cell = entity.cell(r * cols + c)
      const wide = cell?.borderWidth ?? 1
      const text = cell?.text ?? ''
      if (cell && (cell.cellType !== 1 || cell.fieldObjetId || (cell.borderHeight ?? 1) > 1)) return undefined
      if (wide > 1) {
        if (r > 0 || c > 0 || wide !== cols) return undefined
        title = true
      }
      if (isFormatted(text) || (cell?.overrideFlag ?? 0) & ~PLAIN_OVERRIDES) return undefined
      if (!(title && r === 0)) textHeight ||= cell?.textHeight ?? 0
      cells[r].push(unescapeMText(text))
    }
  }
  // DWG đời mới không ghi cỡ chữ trong ô, lấy theo chữ đang hiển thị.
  if (!textHeight && record) {
    const heights = [...record.newIterator()].filter(e => e instanceof AcDbMText).map(e => e.height)
    textHeight = Math.min(...heights)
  }
  if (!Number.isFinite(textHeight) || textHeight <= 0) textHeight = 2.5
  return { cells, title, textHeight, colWidths: Array.from({ length: cols }, (_, c) => entity.columnWidth(c)) }
}
