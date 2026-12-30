import {
  AcApDimAlignedCmd, AcApDimDiameterCmd, AcApDimLinearCmd, AcApDimRadiusCmd, type AcApContext, applyCurrentDimStyle, commitDimBlock, definitionPointsFromEntity, rememberCreatedDimension
} from '@mlightcad/cad-simple-viewer'
import {
  AcDbAlignedDimension, AcDbArc, AcDbCircle, type AcDbDatabase, type AcDbEntity, AcDbFcf, AcDbLine, AcDbLinetypeTableRecord, AcDbPolyline, AcDbRotatedDimension, AcGePoint3d
} from '@mlightcad/data-model'

import { change, draw } from './geometry'
import { verticesOf } from './poly'
import { askDistance, askEntity, askKeyword, askPoint, askSelection, askString, WriteCommand } from './prompt'

type P = { x: number; y: number; z: number }
const flatLine = (a: P, b: P) => Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < 1e-6 * Math.hypot(a.x - b.x, a.y - b.y)

/** Dùng lại các lệnh kích thước của thư viện (có hình xem trước), chỉ bỏ bước chọn đối tượng. */
function measured(command: object, ask: string, answer: unknown, context: AcApContext) {
  Object.defineProperty(command, ask, { value: async () => answer })
  return (command as { execute(c: AcApContext): Promise<void> }).execute(context)
}

/** DIM: chỉ vào cái gì thì ghi kích thước hợp với cái đó. */
export class DimCmd extends WriteCommand {
  async execute(context: AcApContext) {
    for (;;) {
      const pick = await askEntity(context, 'Select line, arc or circle to dimension (Enter to pick two points, Esc twice to finish):')
      const e = pick?.entity
      if (e instanceof AcDbCircle) await measured(new AcApDimDiameterCmd(), 'promptCircleOrArc', e, context)
      else if (e instanceof AcDbArc) await measured(new AcApDimRadiusCmd(), 'promptCircleOrArc', e, context)
      else {
        const points = e ? this.pointsOf(e, pick!.point) : await this.twoPoints()
        if (!points && !e) return
        if (!points) {
          this.warn('That object cannot be dimensioned. Press Enter to pick two points.')
          continue
        }
        const straight = flatLine(points.xLine1Point as P, points.xLine2Point as P)
        await measured(straight || !e ? new AcApDimLinearCmd() : new AcApDimAlignedCmd(), 'promptDefinitionPoints', points, context)
      }
    }
  }
  private pointsOf(e: AcDbEntity, near: P) {
    if (!(e instanceof AcDbPolyline)) return definitionPointsFromEntity(e)
    const on = e.getClosestPointTo(near)
    const i = Math.floor((on && e.getParamAtPoint(on)) ?? 0)
    const n = e.numberOfVertices
    const from = Math.min(i, e.closed ? n - 1 : n - 2)
    return { xLine1Point: e.getPoint3dAt(from), xLine2Point: e.getPoint3dAt((from + 1) % n) }
  }
  private async twoPoints() {
    const a = await askPoint('Specify first extension line origin:')
    const b = a && (await askPoint('Specify second extension line origin:', a))
    return b && { xLine1Point: new AcGePoint3d(a), xLine2Point: new AcGePoint3d(b) }
  }
}

function addDimension(context: AcApContext, d: AcDbAlignedDimension) {
  const db = context.doc.database
  applyCurrentDimStyle(d, db)
  commitDimBlock(db, d)
  draw(context, d)
  rememberCreatedDimension(d.objectId)
}

/** Các mốc để ghi kích thước chuỗi, lấy dọc theo một trục; mốc trùng nhau tính một lần, giữ điểm gần đường kích thước nhất. */
export function stations(points: P[], axis: 'x' | 'y', side: number): P[] {
  const other = axis === 'x' ? 'y' : 'x'
  const size = Math.max(...points.map(p => p[axis])) - Math.min(...points.map(p => p[axis]))
  const out: P[] = []
  for (const p of [...points].sort((a, b) => a[axis] - b[axis])) {
    const last = out.at(-1)
    if (!last || p[axis] - last[axis] > size * 1e-6) out.push(p)
    else if (Math.abs(p[other] - side) < Math.abs(last[other] - side)) out[out.length - 1] = p
  }
  return out
}

export class QdimCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select geometry to dimension:')
    const points = items.flatMap((e): P[] =>
      e instanceof AcDbLine ? [e.startPoint, e.endPoint]
      : e instanceof AcDbPolyline ? verticesOf(e).map((_, i) => e.getPoint3dAt(i))
      : e instanceof AcDbCircle ? [e.center]
      : e instanceof AcDbArc ? [e.startPoint, e.endPoint] : [])
    if (points.length < 2) return this.warn('Select lines, polylines, arcs or circles.')
    const mode = await askKeyword('Enter dimension type', ['Continuous', 'Baseline'] as const, 'Continuous')
    const at = mode && (await askPoint('Specify dimension line position:'))
    if (!at) return
    // Đặt trên hoặc dưới hình thì ghi theo chiều ngang, đặt bên cạnh thì ghi theo chiều dọc.
    const out = (v: number, list: number[]) => Math.max(Math.min(...list) - v, v - Math.max(...list))
    const axis = out(at.y, points.map(p => p.y)) >= out(at.x, points.map(p => p.x)) ? 'x' : 'y'
    const stops = stations(points, axis, axis === 'x' ? at.y : at.x)
    if (stops.length < 2) return this.warn('The points are all in one place in that direction.')
    if (stops.length > 200) return this.warn('Too many points: select fewer objects.')
    const step = this.step(context) * (Math.sign(axis === 'x' ? at.y - points[0].y : at.x - points[0].x) || 1)
    for (let i = 1; i < stops.length; i++) {
      const [a, b] = [mode === 'Baseline' ? stops[0] : stops[i - 1], stops[i]]
      const by = mode === 'Baseline' ? step * (i - 1) : 0
      const line = axis === 'x' ? new AcGePoint3d((a.x + b.x) / 2, at.y + by, 0) : new AcGePoint3d(at.x + by, (a.y + b.y) / 2, 0)
      const d = new AcDbRotatedDimension(a, b, line)
      d.rotation = axis === 'x' ? 0 : Math.PI / 2
      addDimension(context, d)
    }
    this.notify(`${stops.length - 1} dimension(s) created.`)
  }
  /** Khoảng cách giữa hai đường kích thước song song. */
  private step(context: AcApContext) {
    const db = context.doc.database
    const s = db.tables.dimStyleTable.getAt(db.dimstyle || 'Standard') ?? [...db.tables.dimStyleTable.newIterator()][0]
    return Math.max(s?.dimdli ?? 0, 2 * (s?.dimtxt ?? 2.5)) * (s?.dimscale || 1)
  }
}

/** Dàn đều các đường kích thước song song. */
export class DimSpaceCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const base = (await askEntity(context, 'Select base dimension:'))?.entity
    if (!base) return
    if (!(base instanceof AcDbAlignedDimension)) return this.warn('Select a linear or aligned dimension.')
    const items = (await askSelection(context, 'Select dimensions to space:')).filter((e): e is AcDbAlignedDimension => e instanceof AcDbAlignedDimension && e.objectId !== base.objectId)
    if (!items.length) return
    const auto = 2 * base.dimensionStyle.dimtxt * (base.dimensionStyle.dimscale || 1)
    const gap = await askDistance('Enter spacing (0 to line them up)', Number(auto.toFixed(4)))
    if (gap === undefined || gap < 0) return
    const angle = base instanceof AcDbRotatedDimension ? base.rotation : Math.atan2(base.xLine2Point.y - base.xLine1Point.y, base.xLine2Point.x - base.xLine1Point.x)
    const n = { x: -Math.sin(angle), y: Math.cos(angle) }
    const off = (d: AcDbAlignedDimension) => (d.dimLinePoint.x - base.dimLinePoint.x) * n.x + (d.dimLinePoint.y - base.dimLinePoint.y) * n.y
    for (const side of [1, -1]) {
      const row = items.filter(d => (off(d) >= 0 ? 1 : -1) === side).sort((a, b) => Math.abs(off(a)) - Math.abs(off(b)))
      row.forEach((d, i) =>
        change(context, [d], w => {
          const by = side * gap * (i + 1) - off(w)
          const p = w.dimLinePoint
          w.dimLinePoint = new AcGePoint3d(p.x + n.x * by, p.y + n.y * by, p.z)
          w.recomputeDimBlock()
        })
      )
    }
  }
}

/** Nạp kiểu nét tâm nếu bản vẽ chưa có, như tệp acadiso.lin của AutoCAD (đơn vị mm). */
function centerType(db: AcDbDatabase) {
  const t = db.tables.linetypeTable
  if (!t.has('CENTER')) {
    const pattern = [31.75, -6.35, 6.35, -6.35].map(elementLength => ({ elementLength, elementTypeFlag: 0 }))
    t.add(new AcDbLinetypeTableRecord({ name: 'CENTER', description: 'Center ____ _ ____ _ ____ _ ____ _ ____ _ ____', standardFlag: 0, totalPatternLength: 50.8, pattern }))
  }
  return 'CENTER'
}
function centerLines(context: AcApContext, lines: [P, P][], size: number) {
  const db = context.doc.database
  const lineType = centerType(db)
  const layer = db.tables.layerTable.getAt('CENTER')?.name
  draw(context, lines.map(([a, b]) => {
    const l = new AcDbLine(a, b)
    if (layer) l.layer = layer
    l.lineType = lineType
    // Mỗi đường có ít nhất hai nét gạch dài, chi tiết nhỏ vẫn nhìn ra nét tâm.
    l.linetypeScale = Math.min(1, Number((size / 2.5 / 50.8 / (db.ltscale || 1)).toPrecision(2)))
    return l
  }))
}

/** Dấu tâm cho đường tròn và cung. */
export class CenterMarkCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = (await askSelection(context, 'Select circles and arcs:')).filter((e): e is AcDbCircle | AcDbArc => e instanceof AcDbCircle || e instanceof AcDbArc)
    if (!items.length) return this.warn('Select circles or arcs.')
    for (const { center: c, radius: r } of items) {
      const e = r * 1.2
      centerLines(context, [[{ x: c.x - e, y: c.y, z: c.z }, { x: c.x + e, y: c.y, z: c.z }], [{ x: c.x, y: c.y - e, z: c.z }, { x: c.x, y: c.y + e, z: c.z }]], 2 * e)
    }
  }
}

/** Đường tâm nằm giữa hai đường thẳng: song song thì ở giữa, cắt nhau thì chia đôi góc. */
export function between(a: [P, P], b: [P, P]): [P, P] | undefined {
  const dir = ([p, q]: [P, P]) => {
    const l = Math.hypot(q.x - p.x, q.y - p.y)
    return { x: (q.x - p.x) / l, y: (q.y - p.y) / l }
  }
  const u = dir(a)
  let v = dir(b)
  if (u.x * v.x + u.y * v.y < 0) v = { x: -v.x, y: -v.y }
  const size = Math.hypot(u.x + v.x, u.y + v.y)
  const d = { x: (u.x + v.x) / size, y: (u.y + v.y) / size }
  const cross = u.x * v.y - u.y * v.x
  const at = Math.abs(cross) < 1e-9
    ? { x: (a[0].x + a[1].x + b[0].x + b[1].x) / 4, y: (a[0].y + a[1].y + b[0].y + b[1].y) / 4 }
    : (() => {
        const t = ((b[0].x - a[0].x) * v.y - (b[0].y - a[0].y) * v.x) / cross
        return { x: a[0].x + u.x * t, y: a[0].y + u.y * t }
      })()
  const reach = [...a, ...b].map(p => (p.x - at.x) * d.x + (p.y - at.y) * d.y)
  const [lo, hi] = [Math.min(...reach), Math.max(...reach)]
  const extra = (hi - lo) * 0.05
  const point = (t: number) => ({ x: at.x + d.x * t, y: at.y + d.y * t, z: a[0].z })
  return Number.isFinite(lo) && hi > lo ? [point(lo - extra), point(hi + extra)] : undefined
}
export class CenterLineCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const ends: [P, P][] = []
    for (const word of ['first', 'second']) {
      const pick = await askEntity(context, `Select ${word} line:`)
      if (!pick) return
      const { entity: e, point } = pick
      if (e instanceof AcDbLine) ends.push([e.startPoint, e.endPoint])
      else if (e instanceof AcDbPolyline) {
        const on = e.getClosestPointTo(point)
        const n = e.numberOfVertices
        const i = Math.min(Math.floor((on && e.getParamAtPoint(on)) ?? 0), e.closed ? n - 1 : n - 2)
        ends.push([e.getPoint3dAt(i), e.getPoint3dAt((i + 1) % n)])
      } else return this.warn('Select a line or a straight polyline segment.')
    }
    const line = between(ends[0], ends[1])
    if (!line) return this.warn('No center line can be drawn between those lines.')
    centerLines(context, [line], Math.hypot(line[1].x - line[0].x, line[1].y - line[0].y))
  }
}

/** Ký hiệu trong phông GDT của AutoCAD. */
const SYMBOLS = {
  Position: 'j', Concentricity: 'r', Symmetry: 'i', Parallelism: 'f', PErpendicularity: 'b', Angularity: 'a', CYlindricity: 'g', Flatness: 'c', cIrcularity: 'e', STraightness: 'u',
  Runout: 'h', Total: 't', SUrface: 'd', Line: 'k'
} as const

/** Nội dung khung dung sai hình học. Trị số viết "D0.05M" nghĩa là Ø0.05 kèm điều kiện vật liệu tối đa. */
export function toleranceText(symbol: keyof typeof SYMBOLS, value: string, datums: string[]) {
  const gdt = (c: string) => `{\\Fgdt;${c}}`
  const [, round, size, state] = /^([dDøØ]?)\s*([^\sMmLl]+)\s*([MmLl]?)$/.exec(value.trim()) ?? [, '', value.trim(), '']
  const zone = `${round && gdt('n')}${size}${state && gdt(state.toLowerCase() === 'm' ? 'm' : 'l')}`
  return [gdt(SYMBOLS[symbol]), zone, ...datums].join('%%v')
}
export class ToleranceCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const symbol = await askKeyword('Enter tolerance symbol', Object.keys(SYMBOLS) as (keyof typeof SYMBOLS)[], 'Position')
    if (!symbol) return
    const value = (await askString('Enter tolerance value (D0.05 for a round zone, add M or L for material condition):'))?.trim()
    if (!value) return
    const datums = await askString('Enter datum letters separated by spaces (Enter for none):')
    const at = datums === undefined ? undefined : await askPoint('Enter tolerance location:')
    if (!at) return
    const db = context.doc.database
    const e = new AcDbFcf()
    e.database = db
    e.text = toleranceText(symbol, value, datums!.toUpperCase().split(/[\s,]+/).filter(Boolean).slice(0, 3))
    e.dimensionStyle = db.dimstyle || 'Standard'
    e.location = new AcGePoint3d(at)
    draw(context, e)
  }
}
