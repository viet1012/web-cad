import { AcDbArc, AcDbBlockReference, AcDbCircle, AcDbCurve, type AcDbEntity, AcDbLine, AcDbPolyline, AcDbRay, AcDbRegion, AcDbXline } from '@mlightcad/data-model'

import { verticesOf } from './poly.ts'
import type { Piece } from './region.ts'

const flatUp = (n: { x: number; y: number; z: number }) => n.z > 0.9999
const SAMPLES = 96

/** Các đoạn thẳng và cung của một đối tượng, nhìn từ trên xuống. Đường cong khác thì chia nhỏ. */
export function piecesOf(e: AcDbEntity, depth = 0): Piece[] {
  if (e instanceof AcDbBlockReference) {
    // Block lồng quá sâu thì bỏ qua cho khỏi treo máy.
    return depth > 4 ? [] : e.explode().flatMap(part => piecesOf(part, depth + 1))
  }
  if (e instanceof AcDbRegion) return e.explode().flatMap(part => piecesOf(part, depth + 1))
  if (e instanceof AcDbLine) return [{ a: e.startPoint, b: e.endPoint, bulge: 0 }]
  if (e instanceof AcDbRay || e instanceof AcDbXline || !(e instanceof AcDbCurve)) return []
  if (e instanceof AcDbCircle && flatUp(e.normal)) {
    const { center: c, radius: r } = e
    const [a, b] = [{ x: c.x + r, y: c.y }, { x: c.x - r, y: c.y }]
    return [{ a, b, bulge: 1 }, { a: b, b: a, bulge: 1 }]
  }
  if (e instanceof AcDbArc && flatUp(e.normal)) {
    const turn = 2 * Math.PI
    const sweep = (((e.endAngle - e.startAngle) % turn) + turn) % turn || turn
    const at = (angle: number) => ({ x: e.center.x + e.radius * Math.cos(angle), y: e.center.y + e.radius * Math.sin(angle) })
    const bulge = Math.tan(sweep / 8)
    const stops = [0, 0.5, 1].map(t => at(e.startAngle + sweep * t))
    return [{ a: stops[0], b: stops[1], bulge }, { a: stops[1], b: stops[2], bulge }]
  }
  if (e instanceof AcDbPolyline && flatUp(e.normal)) {
    const v = verticesOf(e)
    return v.slice(0, e.closed ? v.length : -1).map((p, i) => ({ a: p, b: v[(i + 1) % v.length], bulge: p.bulge }))
  }
  const total = e.getDistAtParam(e.endParam) ?? 0
  if (!(total > 0)) return []
  const points = Array.from({ length: SAMPLES + 1 }, (_, i) => e.getPointAtDist((total * i) / SAMPLES)).filter(p => !!p)
  return points.slice(1).map((p, i) => ({ a: points[i], b: p, bulge: 0 }))
}
