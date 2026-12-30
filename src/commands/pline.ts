import { AcApHatchCmd, type AcApContext } from '@mlightcad/cad-simple-viewer'
import {
  AcDb3dPolyline, AcDbArc, AcDbCurve, type AcDbEntity, acdbJoinAllEntities, AcDbLine, AcDbPoly3dType, AcDbPolyline, AcDbSolid, AcDbSpline, AcGeCircArc2d,
  AcGeLine2d, AcGeLoop2d, AcGePoint3d
} from '@mlightcad/data-model'

import { piecesOf } from './curves'
import { change, curveLength, dist, draw, replaceEntity } from './geometry'
import { cover, fitted, reversed, setVertices, type Vertex, verticesOf } from './poly'
import { askDistance, askEntity, askKeyword, askPoint, askSelection, selectable, WriteCommand } from './prompt'
import { type Corner, mapRegions, tidy } from './region'

type P = { x: number; y: number; z: number }

/** Đổi đoạn thẳng, cung thành polyline tại chỗ. */
function toPolyline(context: AcApContext, e: AcDbEntity): AcDbPolyline | undefined {
  if (e instanceof AcDbPolyline) return e
  if (!(e instanceof AcDbLine || e instanceof AcDbArc)) return undefined
  const p = new AcDbPolyline()
  const list = piecesOf(e)
  setVertices(p, [...list.map(s => ({ x: s.a.x, y: s.a.y, bulge: s.bulge, w0: 0, w1: 0 })), { ...list.at(-1)!.b, bulge: 0, w0: 0, w1: 0 }], false)
  p.elevation = (e instanceof AcDbLine ? e.startPoint : e.center).z
  return replaceEntity(context, e, [p]) ? p : undefined
}

const nearest = (list: Vertex[], p: P) => list.reduce((best, v, i) => (dist(v as unknown as P, p) < dist(list[best] as unknown as P, p) ? i : best), 0)

export class PeditCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const pick = await askEntity(context, 'Select polyline (a line or arc is turned into one):')
    if (!pick) return
    let p = toPolyline(context, pick.entity)
    if (!p) return this.warn('Select a line, an arc or a polyline that is not on a locked layer.')
    for (;;) {
      const word = await askKeyword('Enter an option (Esc to finish)', [p.closed ? 'Open' : 'Close', 'Join', 'Width', 'Fit', 'Decurve', 'Reverse', 'Add', 'Remove', 'eXit'] as const, 'eXit')
      if (!word || word === 'eXit') return
      if (word === 'Join') {
        const others = (await askSelection(context, 'Select objects to join:')).filter(e => e.objectId !== p!.objectId)
        const { groups } = acdbJoinAllEntities([p, ...others])
        const group = groups.find(g => g.sources.some(s => s.objectId === p!.objectId))
        if (!group || !(group.result instanceof AcDbPolyline)) {
          this.warn('Nothing was joined: the ends must touch.')
          continue
        }
        const { result, sources } = group
        if (!replaceEntity(context, p, [result])) return this.warn('The object is on a locked layer.')
        context.doc.entityService.eraseEntities(sources.filter(s => s.objectId !== p!.objectId).map(s => s.objectId))
        this.notify(`${sources.length - 1} object(s) joined.`)
        p = result
        continue
      }
      const width = word === 'Width' ? await askDistance('Specify new width for all segments:', 0) : undefined
      if (word === 'Width' && (width === undefined || width < 0)) continue
      const at = word === 'Add' ? await askPoint('Specify where to add a vertex:') : word === 'Remove' ? await askPoint('Pick near the vertex to remove:') : undefined
      if ((word === 'Add' || word === 'Remove') && !at) continue
      let why = 'The object is on a locked layer.'
      const done = change(context, [p], w => {
        const list = verticesOf(w)
        switch (word) {
          case 'Close':
          case 'Open':
            w.closed = word === 'Close'
            return true
          case 'Width':
            setVertices(w, list.map(v => ({ ...v, w0: width!, w1: width! })))
            return true
          case 'Fit':
            setVertices(w, fitted(list, w.closed))
            return true
          case 'Decurve':
            setVertices(w, list.map(v => ({ ...v, bulge: 0 })))
            return true
          case 'Reverse':
            setVertices(w, reversed(list, w.closed))
            return true
          case 'Remove':
            why = 'A polyline needs at least two vertices.'
            if (list.length < 3) return false
            // Đoạn nối qua chỗ vừa bỏ là đoạn thẳng.
            list[(nearest(list, at!) + list.length - 1) % list.length].bulge = 0
            list.splice(nearest(list, at!), 1)
            setVertices(w, list)
            return true
          case 'Add':
            why = 'The vertex could not be added there.'
            return addVertex(w, list, at!)
        }
      })
      if (!done) this.warn(why)
    }
  }
}

/** Thêm đỉnh vào đoạn gần điểm chỉ nhất. Đoạn thẳng thì đỉnh nằm đúng điểm chỉ, đoạn cung thì nằm trên cung. */
function addVertex(p: AcDbPolyline, list: Vertex[], at: P) {
  const on = p.getClosestPointTo(at)
  const param = on && p.getParamAtPoint(on)
  if (param === undefined) return false
  const i = Math.min(Math.floor(param), list.length - (p.closed ? 1 : 2))
  const t = param - i
  if (t < 1e-9 || t > 1 - 1e-9) return false
  const v = list[i]
  const mid = v.w0 + (v.w1 - v.w0) * t
  const part = (k: number) => v.bulge && Math.tan(Math.atan(v.bulge) * k)
  const { x, y } = v.bulge ? on! : at
  list.splice(i, 1, { ...v, bulge: part(t), w1: mid }, { x, y, bulge: part(1 - t), w0: mid, w1: v.w1 })
  setVertices(p, list)
  return true
}

export class ReverseCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = (await askSelection(context, 'Select lines and polylines to reverse:')).filter(e => e instanceof AcDbLine || e instanceof AcDbPolyline)
    const done = change(context, items, e => {
      if (e instanceof AcDbPolyline) setVertices(e, reversed(verticesOf(e), e.closed))
      else if (e instanceof AcDbLine) [e.startPoint, e.endPoint] = [e.endPoint.clone(), e.startPoint.clone()]
    })
    if (done) this.notify(`${done} object(s) reversed.`)
  }
}

const loopOf = (loop: Corner[]) => {
  const p = new AcDbPolyline()
  setVertices(p, tidy(loop).map(c => ({ ...c, w0: 0, w1: 0 })), true)
  return p
}

export class BoundaryCmd extends WriteCommand {
  async execute(context: AcApContext) {
    let find: ReturnType<typeof mapRegions> | undefined
    for (;;) {
      const at = await askPoint('Pick a point inside a closed area (Esc to finish):')
      if (!at) return
      find ??= mapRegions(selectable(context).flatMap(e => piecesOf(e)))
      const found = find(at)
      if (!found) {
        this.warn('No closed area was found there. Check for gaps between the lines.')
        continue
      }
      const made = [found.outer, ...found.islands].map(loopOf)
      draw(context, made)
      this.notify(`${made.length} polyline(s) created. Area: ${Number((made[0].area - made.slice(1).reduce((n, p) => n + p.area, 0)).toFixed(4))}`)
    }
  }
}

/** HATCH chỉ vào giữa: nhận cả vùng tạo bởi các nét cắt nhau. Thư viện chỉ nhận những hình đã khép kín sẵn. */
export function installHatchPick() {
  type Loops = AcGeLoop2d[]
  interface Hatch {
    collectLoopsFromAllBoundaries(c: AcApContext): Loops
    resolveLoopsForPickPoint(at: P, loops: Loops, infos: unknown): Loops
    getActiveSettings(): { islandDetectionEnabled: boolean }
    find?: ReturnType<typeof mapRegions>
  }
  const proto = AcApHatchCmd.prototype as unknown as Hatch
  const { collectLoopsFromAllBoundaries, resolveLoopsForPickPoint } = proto
  proto.collectLoopsFromAllBoundaries = function (context) {
    this.find = undefined
    try {
      this.find = mapRegions(selectable(context).flatMap(e => piecesOf(e)))
    } catch (error) {
      console.error(error)
    }
    return collectLoopsFromAllBoundaries.call(this, context)
  }
  proto.resolveLoopsForPickPoint = function (at, loops, infos) {
    const found = this.find?.(at)
    if (!found) return resolveLoopsForPickPoint.call(this, at, loops, infos)
    const islands = this.getActiveSettings().islandDetectionEnabled ? found.islands : []
    return [found.outer, ...islands].map(l => {
      const list = tidy(l)
      return new AcGeLoop2d(list.map((p, i) => {
        const q = list[(i + 1) % list.length]
        return p.bulge ? new AcGeCircArc2d(p, q, p.bulge) : new AcGeLine2d(p, q)
      }))
    })
  }
}

export class Poly3dCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const points: P[] = []
    for (;;) {
      const p = await askPoint(points.length ? 'Specify next point (Enter to finish):' : 'Specify first point:', points.at(-1))
      if (!p) break
      points.push(p)
    }
    if (points.length > 1) draw(context, new AcDb3dPolyline(AcDbPoly3dType.SimplePoly, points))
  }
}

/** Mặt tô đặc ba hoặc bốn cạnh. Thứ tự điểm như AutoCAD: điểm thứ ba nằm đối diện điểm thứ hai. */
export class SolidCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const points: P[] = []
    for (const word of ['first', 'second', 'third', 'fourth']) {
      const p = await askPoint(word === 'fourth' ? 'Specify fourth point (Enter for a triangle):' : `Specify ${word} point:`, points.at(-1))
      if (!p && points.length < 3) return
      points.push(p ?? points[2])
    }
    const s = new AcDbSolid()
    points.forEach((p, i) => s.setPointAt(i, new AcGePoint3d(p)))
    draw(context, s)
  }
}

/** Mảng che màu nền, hình chữ nhật. */
export class WipeoutCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const a = await askPoint('Specify first corner of the area to cover:')
    const b = a && (await askPoint('Specify opposite corner:', a))
    if (!b) return
    if (a.x === b.x || a.y === b.y) return this.warn('The two corners must be different.')
    draw(context, cover(a, b))
  }
}

/** Đường cong trơn nối hai đầu hở. */
export class BlendCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const ends: { at: P; dir: { x: number; y: number; z: number } }[] = []
    for (const word of ['first', 'second']) {
      const pick = await askEntity(context, `Select ${word} object near the end to connect:`)
      if (!pick) return
      const e = pick.entity
      if (!(e instanceof AcDbCurve) || e.closed) return this.warn('Select an open line, arc, polyline or spline.')
      const total = curveLength(e)
      const [s, f] = [e.getPointAtDist(0), e.getPointAtDist(total)]
      if (!s || !f || !(total > 0)) return this.warn('That object has no open end.')
      const atStart = dist(pick.point, s) < dist(pick.point, f)
      const at = atStart ? s : f
      const back = e.getPointAtDist(atStart ? total * 1e-4 : total * (1 - 1e-4))!
      const size = Math.hypot(at.x - back.x, at.y - back.y, at.z - back.z)
      ends.push({ at, dir: { x: (at.x - back.x) / size, y: (at.y - back.y) / size, z: (at.z - back.z) / size } })
      if (word === 'first') this.source = e
    }
    const [a, b] = ends
    const reach = Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y, a.at.z - b.at.z) / 3
    if (!(reach > 0)) return this.warn('The two ends already touch.')
    const out = ({ at, dir }: (typeof ends)[number]) => new AcGePoint3d(at.x + dir.x * reach, at.y + dir.y * reach, at.z + dir.z * reach)
    const s = new AcDbSpline([a.at, out(a), out(b), b.at], [0, 0, 0, 0, 1, 1, 1, 1], undefined, 3)
    s.layer = this.source!.layer
    draw(context, s)
  }
  private source?: AcDbCurve
}
