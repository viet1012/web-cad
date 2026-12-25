import { acapActiveSpace, type AcApContext, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import {
  AcCmColor, AcCmColorMethod, AcDbArc, AcDbCircle, type AcDbDatabase, AcDbEllipse, type AcDbEntity, AcDbLayerTableRecord, AcDbLine, AcDbLinetypeTableRecord,
  AcDbSpline
} from '@mlightcad/data-model'

import { brepOf } from '../solid/entity'
import { type Drawing, drawingBox, type Flat, type Stroke, strokeLine } from '../solid/flat'
import { add, cross, neg, unit, type Vec } from '../solid/vec'
import { askKeyword } from './prompt'
import { compute, SolidCommand } from './solids'
import { askSpot, ucs } from './space'

const VISIBLE = '3D-Visible'
const HIDDEN = '3D-Hidden'

interface Sheet {
  at: Flat
  drawing: Drawing
}

/** Chiếu khối 3D thành hình vẽ 2D gồm nét thấy và nét khuất. */
export class FlatshotCmd extends SolidCommand {
  private last = { views: 'Third' as 'Third' | 'First' | 'Current', hidden: 'Yes' as 'Yes' | 'No' }

  protected async work(context: AcApContext) {
    const items = await this.solids(context, 'Select solids to draw in 2D:')
    if (!items) return
    const layout = await askKeyword('Views to draw: front, top, side and isometric in Third or First angle, or the Current view', ['Third', 'First', 'Current'] as const, this.last.views)
    if (!layout) return
    const hidden = await askKeyword('Show hidden lines?', ['Yes', 'No'] as const, this.last.hidden)
    if (!hidden) return
    this.last = { views: layout, hidden }
    const views = layout === 'Current' ? [current(context.view as AcTrView2d)] : standard(ucs(context.doc.database), layout === 'First')
    const drawings = (await compute({ op: 'project', bodies: items.map(brepOf), views })).drawings!
    if (hidden === 'No') for (const d of drawings) d.hidden = []
    const sheets = layout === 'Current' ? arrange([[drawings[0]]]) : arrange(layout === 'First' ? [[drawings[1], drawings[3]], [drawings[0], drawings[2]]] : [[drawings[0], drawings[2]], [drawings[1], drawings[3]]])

    const lines = sheets.flatMap(({ at, drawing }) =>
      [...drawing.visible, ...drawing.hidden].flatMap(s => {
        const p = strokeLine(s).map(([x, y]) => [x + at[0], y + at[1], 0])
        return p.slice(1).flatMap((q, i) => [...p[i], ...q])
      })
    )
    const spot = await askSpot('Specify insertion point (lower left corner):', { preview: p => lines.map((c, i) => c + (i % 3 === 2 ? 0 : p[i % 3])) })
    if (!spot?.point) return
    const [x, y] = spot.point

    const { database } = context.doc
    const box = drawingBox(drawings[0])
    const size = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1])
    prepareLayers(database)
    const made: AcDbEntity[] = []
    for (const { at, drawing } of sheets) {
      const move = ([a, b]: Flat): Flat => [a + at[0] + x, b + at[1] + y]
      for (const s of drawing.visible) made.push(Object.assign(entityFor(s, move), { layer: VISIBLE }))
      for (const s of drawing.hidden) made.push(Object.assign(entityFor(s, move), { layer: HIDDEN, linetypeScale: dashScale(size, database.ltscale) }))
    }
    acapActiveSpace(database).appendEntity(made)
    this.notify(`${made.length} objects drawn on layers ${VISIBLE} and ${HIDDEN}.`)
  }
}

/** Các hướng nhìn đứng, bằng, cạnh và phối cảnh, tính theo hệ trục đang dùng. */
function standard({ x, y, z }: { x: Vec; y: Vec; z: Vec }, first: boolean) {
  return [
    { toward: neg(y), right: x },
    { toward: z, right: x },
    // Góc chiếu thứ nhất đặt hình nhìn từ trái ở bên phải; góc thứ ba đặt hình nhìn từ phải ở đó.
    first ? { toward: neg(x), right: neg(y) } : { toward: x, right: y },
    { toward: unit(add(add(x, neg(y)), z)), right: unit(add(x, y)) }
  ]
}

function current(view: AcTrView2d) {
  const { directionFromTarget: d, up } = view.activeLayoutView!.getViewOrientation()
  const toward: Vec = unit([d.x, d.y, d.z])
  return { toward, right: unit(cross([up.x, up.y, up.z], toward)) }
}

/** Xếp hình thành hàng và cột từ dưới lên; hình cùng hàng, cùng cột được dóng thẳng với nhau. */
function arrange(rows: Drawing[][]): Sheet[] {
  const boxes = rows.map(r => r.map(drawingBox))
  const size = (k: 0 | 1, list: ReturnType<typeof drawingBox>[]) => Math.max(...list.map(b => b.max[k] - b.min[k]))
  const cols = rows[0].map((_, i) => size(0, boxes.map(r => r[i])))
  const highs = boxes.map(r => size(1, r))
  const space = rows.length > 1 ? 0.3 * Math.max(...cols, ...highs) : 0
  const start = (sizes: number[], n: number) => sizes.slice(0, n).reduce((a, b) => a + b + space, 0)
  return rows.flatMap((r, j) => r.map((drawing, i) => ({ drawing, at: [start(cols, i) - boxes[j][i].min[0], start(highs, j) - boxes[j][i].min[1]] as Flat })))
}

const FULL = Math.PI * 2 - 1e-9
const Z = { x: 0, y: 0, z: 1 }
function entityFor(s: Stroke, move: (p: Flat) => Flat): AcDbEntity {
  const point = (p: Flat) => {
    const [x, y] = move(p)
    return { x, y, z: 0 }
  }
  if (s.kind === 'line') return new AcDbLine(point(s.a), point(s.b))
  if (s.kind === 'spline') return new AcDbSpline(s.points.map(point), s.knots, s.weights, s.degree)
  const r = Math.hypot(...s.major)
  const whole = s.to - s.from >= FULL
  if (s.ratio === 1) {
    const turn = Math.atan2(s.major[1], s.major[0])
    return whole ? new AcDbCircle(point(s.center), r) : new AcDbArc(point(s.center), r, turn + s.from, turn + s.to)
  }
  const [from, to] = whole ? [0, Math.PI * 2] : [s.from, s.to]
  return new AcDbEllipse(point(s.center), Z, { x: s.major[0] / r, y: s.major[1] / r, z: 0 }, r, r * s.ratio, from, to)
}

const DASH = 6.35
/** Chọn độ dài nét đứt hợp với cỡ hình, để chi tiết nhỏ không bị vẽ thành nét liền. */
const dashScale = (size: number, ltscale: number) => Number((size / 40 / DASH / (ltscale || 1)).toPrecision(2))

function prepareLayers(db: AcDbDatabase) {
  const { layerTable, linetypeTable } = db.tables
  if (!linetypeTable.has('HIDDEN')) {
    linetypeTable.add(
      new AcDbLinetypeTableRecord({
        name: 'HIDDEN', description: 'Hidden __ __ __ __ __ __ __ __ __ __ __ __ __ __', standardFlag: 0, totalPatternLength: DASH * 1.5,
        pattern: [DASH, -DASH / 2].map(elementLength => ({ elementLength, elementTypeFlag: 0 }))
      })
    )
  }
  for (const [name, color, linetype] of [[VISIBLE, 7, 'Continuous'], [HIDDEN, 8, 'HIDDEN']] as const) {
    if (!layerTable.has(name)) layerTable.add(new AcDbLayerTableRecord({ name, isOff: false, isPlottable: true, color: new AcCmColor(AcCmColorMethod.ByACI, color), linetype }))
  }
}
