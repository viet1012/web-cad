import {
  AcCmColor, AcDb3PointAngularDimension, AcDbArc, AcDbBlockReference, AcDbCircle, AcDbCurve, type AcDbDatabase, AcDbDimension, type AcDbEntity, AcDbHatch, AcDbLine, AcDbMText, AcDbPolyline, AcDbRegion, AcDbText
} from '@mlightcad/data-model'

import { plainText } from '../ai/drawingText.ts'
import { plateIn } from '../solid/entity.ts'

export interface Choice {
  value: string
  label: string
}
export interface Row {
  key: string
  name: string
  /** undefined: các đối tượng đang chọn không giống nhau. */
  value?: string
  /** Chọn trong danh sách. */
  options?: Choice[]
  editable: boolean
}
export interface Summary {
  title: string
  rows: Row[]
  /** Màu đang hiện trên màn hình. */
  swatch?: string
}

type Got = string | number | undefined
interface Field<T extends AcDbEntity = AcDbEntity> {
  key: string
  name: string
  get(e: T): Got
  /** Trả về lý do khi giá trị không dùng được. */
  set?(e: T, text: string): string | void
}
interface Kind {
  type: abstract new (...args: never[]) => AcDbEntity
  title: string
  fields: Field[]
}

const show = (v: number) => String(Number(v.toFixed(4)) || 0)
const degrees = (v: number) => {
  const d = Number((((v * 180) / Math.PI + 360) % 360).toFixed(4))
  return `${d === 360 ? 0 : d}°`
}
const lengthOf = (e: AcDbCurve) => e.getDistAtParam(e.endParam) || undefined
const positive = (text: string, use: (v: number) => void) => {
  const v = Number(text.trim().replace(',', '.'))
  if (!(v > 0) || !Number.isFinite(v)) return 'Cần một số lớn hơn 0.'
  use(v)
}

/** Số đo của kích thước. Kích thước vừa vẽ chưa có số ghi sẵn nên phải tính. */
export function measured(d: AcDbDimension): number | undefined {
  return d.measurement ?? (d as unknown as { computeMeasurement(): number | undefined }).computeMeasurement()
}

const kind = <T extends AcDbEntity>(type: abstract new (...args: never[]) => T, title: string, fields: Field<T>[]) => ({ type, title, fields }) as unknown as Kind
const radius = <T extends AcDbArc | AcDbCircle>(): Field<T> => ({ key: 'radius', name: 'Bán kính', get: e => e.radius, set: (e, t) => positive(t, v => (e.radius = v)) })
const area = <T extends AcDbCurve | AcDbHatch>(): Field<T> => ({ key: 'area', name: 'Diện tích', get: e => (e instanceof AcDbHatch || e.closed ? Math.abs(e.area) || undefined : undefined) })
const length = <T extends AcDbCurve>(name = 'Chiều dài'): Field<T> => ({ key: 'length', name, get: lengthOf })

/** Xếp loại riêng trước, loại chung sau. */
const KINDS: Kind[] = [
  kind(AcDbLine, 'Đường thẳng', [
    length(),
    { key: 'angle', name: 'Góc', get: e => degrees(Math.atan2(e.endPoint.y - e.startPoint.y, e.endPoint.x - e.startPoint.x)) }
  ]),
  kind(AcDbCircle, 'Đường tròn', [
    { key: 'diameter', name: 'Đường kính', get: e => e.radius * 2, set: (e, t) => positive(t, v => (e.radius = v / 2)) },
    radius(), area()
  ]),
  kind(AcDbArc, 'Cung tròn', [radius(), length('Dài cung'), { key: 'sweep', name: 'Góc mở', get: e => degrees(e.endAngle - e.startAngle) }]),
  kind(AcDbPolyline, 'Polyline', [length(), area(), { key: 'vertices', name: 'Số đỉnh', get: e => e.numberOfVertices }]),
  kind(AcDbText, 'Chữ', [
    { key: 'text', name: 'Nội dung', get: e => e.textString, set: (e, t) => (t.trim() ? void (e.textString = t) : 'Chữ không được để trống.') },
    { key: 'height', name: 'Cao chữ', get: e => e.height, set: (e, t) => positive(t, v => (e.height = v)) },
    { key: 'style', name: 'Kiểu chữ', get: e => e.styleName }
  ]),
  kind(AcDbMText, 'Đoạn chữ', [
    { key: 'text', name: 'Nội dung', get: e => plainText(e.contents, true) },
    { key: 'height', name: 'Cao chữ', get: e => e.height, set: (e, t) => positive(t, v => (e.height = v)) },
    { key: 'style', name: 'Kiểu chữ', get: e => e.styleName }
  ]),
  kind(AcDbDimension, 'Kích thước', [
    { key: 'measured', name: 'Số đo', get: e => { const v = measured(e); return v !== undefined && e instanceof AcDb3PointAngularDimension ? degrees(v) : v } },
    { key: 'text', name: 'Chữ ghi thay', get: e => plainText(e.dimensionText ?? '', true) || undefined },
    { key: 'style', name: 'Kiểu', get: e => e.dimensionStyleName || undefined }
  ]),
  kind(AcDbBlockReference, 'Block', [
    { key: 'block', name: 'Tên block', get: e => e.blockName },
    { key: 'scale', name: 'Tỉ lệ', get: e => [...new Set([e.scaleFactors.x, e.scaleFactors.y].map(show))].join(' × ') },
    { key: 'angle', name: 'Góc xoay', get: e => degrees(e.rotation) }
  ]),
  kind(AcDbHatch, 'Mặt cắt (Hatch)', [{ key: 'pattern', name: 'Mẫu', get: e => e.patternName }, { key: 'scale', name: 'Tỉ lệ', get: e => (e.isSolidFill ? undefined : e.patternScale) }, area()]),
  kind(AcDbRegion, 'Vùng (Region)', [{ key: 'area', name: 'Diện tích', get: e => plateIn(e)?.area }, { key: 'perimeter', name: 'Chu vi', get: e => plateIn(e)?.perimeter }]),
  kind(AcDbCurve, '', [length(), area()])
]
const OTHERS: Record<string, string> = { SPLINE: 'Đường cong (Spline)', ELLIPSE: 'Elip', '3DSOLID': 'Khối 3D', POLYLINE: 'Polyline 3D', ACAD_TABLE: 'Bảng', MULTILEADER: 'Chú dẫn', LEADER: 'Chú dẫn', WIPEOUT: 'Vùng che', TOLERANCE: 'Dung sai hình học', SOLID: 'Mặt tô đặc', POINT: 'Điểm' }

const kindOf = (e: AcDbEntity) => KINDS.find(k => e instanceof k.type)
const titleOf = (e: AcDbEntity) => kindOf(e)?.title || OTHERS[e.dxfTypeName] || e.dxfTypeName

const COLORS = ['ByLayer', 'ByBlock', '1 Đỏ', '2 Vàng', '3 Xanh lá', '4 Xanh lơ', '5 Xanh dương', '6 Tím hồng', '7 Trắng / đen', '8 Xám', '9 Xám nhạt'].map(label => ({ value: label.split(' ')[0], label }))

/** Giá trị chung, hoặc undefined nếu có một cái khác. */
function common<T, V>(items: T[], get: (e: T) => V): V | undefined {
  const first = get(items[0])
  return items.every(e => get(e) === first) ? first : undefined
}
/** Các bộ đọc file viết hoa, viết thường tên ByLayer khác nhau. */
const tidyName = (s: string) => ({ BYLAYER: 'ByLayer', BYBLOCK: 'ByBlock' })[s.toUpperCase()] ?? s
/** Danh sách không trùng, luôn có cả giá trị đang dùng. */
function choices(list: Choice[], now?: string): Choice[] {
  const all = now === undefined || list.some(c => c.value === now) ? list : [...list, { value: now, label: now }]
  return all.filter((c, i) => all.findIndex(d => d.value.toUpperCase() === c.value.toUpperCase()) === i)
}
const names = (list: string[]): Choice[] => list.map(value => ({ value, label: value }))

/** Nhiều hơn mức này thì chỉ hiện layer, màu, kiểu nét: đo hết từng cái sẽ làm khựng. */
export const MEASURE_UP_TO = 500

export function summarize(db: AcDbDatabase, items: AcDbEntity[], locked = false): Summary | undefined {
  if (!items.length) return undefined
  const layer = common(items, e => e.layer)
  const color = common(items, e => tidyName(e.color.toString()))
  const lineType = common(items, e => tidyName(e.lineType))
  const layers = [...db.tables.layerTable.newIterator()].map(l => l.name).sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }))
  const lines = [...db.tables.linetypeTable.newIterator()].map(l => tidyName(l.name)).filter(n => n !== 'ByLayer' && n !== 'ByBlock')
  const rows: Row[] = [
    { key: 'layer', name: 'Layer', value: layer, options: choices(names(layers), layer), editable: !locked },
    { key: 'color', name: 'Màu', value: color, options: choices(COLORS, color), editable: !locked },
    { key: 'lineType', name: 'Kiểu nét', value: lineType, options: choices(names(['ByLayer', 'ByBlock', ...lines]), lineType), editable: !locked }
  ]
  const same = common(items, titleOf)
  if (items.length <= MEASURE_UP_TO) {
    const fields = same === undefined ? [] : (kindOf(items[0])?.fields ?? [])
    for (const f of fields) {
      const values = items.map(e => f.get(e)).map(v => (typeof v === 'number' ? (Number.isFinite(v) ? show(v) : undefined) : v))
      if (values.every(v => v === undefined)) continue
      rows.push({ key: f.key, name: f.name, value: common(values, v => v), editable: !locked && !!f.set })
    }
    if (items.length > 1 && items.every(e => e instanceof AcDbCurve)) {
      const total = items.reduce((n, e) => n + (lengthOf(e as AcDbCurve) ?? 0), 0)
      if (Number.isFinite(total)) rows.push({ key: 'total', name: 'Tổng dài', value: show(total), editable: false })
    }
  }
  const c = color === undefined ? undefined : items[0].color
  const shown = c?.isByLayer ? (layer === undefined ? undefined : db.tables.layerTable.getAt(layer)?.color) : c
  return {
    title: items.length === 1 ? titleOf(items[0]) : same === undefined ? `${items.length} đối tượng` : `${same} (${items.length})`,
    rows,
    swatch: shown?.cssColor
  }
}

/** Ghi một giá trị vào một đối tượng đã mở để sửa. Trả về lý do nếu không ghi được. */
export function assign(e: AcDbEntity, key: string, text: string): string | undefined {
  if (key === 'layer') e.layer = text
  else if (key === 'lineType') e.lineType = text
  else if (key === 'color') {
    const c = AcCmColor.fromString(text)
    if (!c) return 'Màu không hợp lệ.'
    e.color = c
  } else return kindOf(e)?.fields.find(f => f.key === key)?.set?.(e, text) ?? undefined
}
