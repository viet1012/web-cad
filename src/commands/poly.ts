import { type AcDbPolyline, AcDbWipeout, AcGePoint2d, type AcGePoint2dLike, AcGePoint3d } from '@mlightcad/data-model'

type Flat = { x: number; y: number }
const gap = (a: Flat, b: Flat) => Math.hypot(a.x - b.x, a.y - b.y)

export interface Vertex {
  x: number
  y: number
  bulge: number
  w0: number
  w1: number
}
export const verticesOf = (p: AcDbPolyline): Vertex[] =>
  Array.from({ length: p.numberOfVertices }, (_, i) => {
    const { x, y } = p.getPoint2dAt(i)
    return { x, y, bulge: p.getBulgeAt(i), w0: p.getStartWidthAt(i), w1: p.getEndWidthAt(i) }
  })
export function setVertices(p: AcDbPolyline, list: Vertex[], closed = p.closed) {
  p.reset(false, 0)
  list.forEach((v, i) => p.addVertexAt(i, new AcGePoint2d(v.x, v.y), v.bulge, v.w0, v.w1))
  p.closed = closed
}
/** Đổi chiều: đỉnh đi ngược lại, cung lật chiều. */
export function reversed(list: Vertex[], closed: boolean): Vertex[] {
  const n = list.length
  return list.map((_, i) => {
    const { x, y } = list[n - 1 - i]
    // Đoạn đi ra từ đỉnh này trước đây là đoạn đi vào nó.
    const { bulge, w0, w1 } = list[(2 * n - 2 - i) % n]
    return closed || i < n - 1 ? { x, y, bulge: -bulge, w0: w1, w1: w0 } : { x, y, bulge: 0, w0: 0, w1: 0 }
  })
}
/** Cung đi qua các đỉnh, nối nhau trơn (PEDIT Fit). Hướng tại mỗi đỉnh lấy theo đường tròn qua ba đỉnh liền nhau. */
export function fitted(list: Vertex[], closed: boolean): Vertex[] {
  const n = list.length
  if (n < 3) return list
  const at = (i: number) => list[(i + n) % n]
  const angle = (a: Vertex, b: Vertex) => Math.atan2(b.y - a.y, b.x - a.x)
  const norm = (v: number) => Math.atan2(Math.sin(v), Math.cos(v))
  const inner = (i: number) => {
    const [a, b] = [angle(at(i - 1), at(i)), angle(at(i), at(i + 1))]
    const [l0, l1] = [gap(at(i - 1), at(i)), gap(at(i), at(i + 1))]
    return a + (norm(b - a) * l0) / (l0 + l1)
  }
  const dir = list.map((_, i) => (closed || (i > 0 && i < n - 1) ? inner(i) : NaN))
  if (!closed) {
    dir[0] = 2 * angle(at(0), at(1)) - dir[1]
    dir[n - 1] = 2 * angle(at(n - 2), at(n - 1)) - dir[n - 2]
  }
  const out: Vertex[] = []
  const last = closed ? n : n - 1
  for (let i = 0; i < last; i++) {
    const [p, q] = [at(i), at(i + 1)]
    const chord = angle(p, q)
    const size = Math.hypot(q.x - p.x, q.y - p.y)
    const [u, v] = [norm(chord - dir[i]), norm(dir[(i + 1) % n] - chord)]
    // Hướng hai đầu đối xứng qua dây cung thì một cung là đủ.
    if (Math.abs(u - v) < 1e-9) out.push({ ...p, bulge: Math.tan(u / 2) })
    else {
      const join = biarc(p, q, dir[i], dir[(i + 1) % n], size)
      out.push({ ...p, bulge: join.b0 }, { x: join.x, y: join.y, bulge: join.b1, w0: p.w1, w1: p.w1 })
    }
  }
  if (!closed) out.push({ ...at(n - 1), bulge: 0 })
  return out
}
/** Hai cung nối hai điểm với hướng cho trước, hai đầu cách đều điểm nối. */
function biarc(p: Flat, q: Flat, a: number, b: number, size: number) {
  const [t0, t1] = [{ x: Math.cos(a), y: Math.sin(a) }, { x: Math.cos(b), y: Math.sin(b) }]
  const v = { x: q.x - p.x, y: q.y - p.y }
  const s = { x: t0.x + t1.x, y: t0.y + t1.y }
  const A = 2 * (1 - (t0.x * t1.x + t0.y * t1.y))
  const B = 2 * (v.x * s.x + v.y * s.y)
  const d = A < 1e-12 ? (size * size) / Math.max(B, 1e-12) : (-B + Math.sqrt(B * B + 4 * A * size * size)) / (2 * A)
  const x = (p.x + t0.x * d + q.x - t1.x * d) / 2
  const y = (p.y + t0.y * d + q.y - t1.y * d) / 2
  const norm = (n: number) => Math.atan2(Math.sin(n), Math.cos(n))
  return { x, y, b0: Math.tan(norm(Math.atan2(y - p.y, x - p.x) - a) / 2), b1: Math.tan(norm(b - Math.atan2(q.y - y, q.x - x)) / 2) }
}

/** Khung che chữ nhật giữa hai góc. */
export function cover(a: AcGePoint2dLike, b: AcGePoint2dLike) {
  const [w, h] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)]
  const e = new AcDbWipeout()
  e.position = new AcGePoint3d(Math.min(a.x, b.x), Math.min(a.y, b.y), 0)
  e.width = w
  e.height = h
  e.imageSize = new AcGePoint2d(1, 1)
  e.clipBoundaryType = 2
  e.clipBoundary = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5]].map(([x, y]) => new AcGePoint2d(x, y))
  e.isClipped = e.isShownClipped = e.isImageShown = true
  return e
}
