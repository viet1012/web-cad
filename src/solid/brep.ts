import { add, cross, dot, gap, isMirror, len, type Motion, move, mul, neg, sub, turn, uniformScale, unit, type Vec } from './vec.ts'

/** Knot ghi đầy đủ, hai đầu lặp bậc + 1 lần. */
export interface Nurbs {
  kind: 'nurbs'
  degree: number
  knots: number[]
  points: Vec[]
  weights?: number[]
}
export type Curve =
  | { kind: 'line'; at: Vec; dir: Vec }
  /** p(t) = tâm + major·cos t + (n × major)·ratio·sin t */
  | { kind: 'ellipse'; center: Vec; normal: Vec; major: Vec; ratio: number }
  | Nurbs

export type Surface =
  | { kind: 'plane'; at: Vec; normal: Vec; u: Vec }
  /**
   * Trụ và nón. Tại độ cao h dọc theo normal, bán kính là |major| + h·sin/cos.
   * Pháp tuyến hướng ra xa trục khi cos > 0, ngược lại khi cos < 0.
   */
  | { kind: 'cone'; center: Vec; normal: Vec; major: Vec; ratio: number; sin: number; cos: number }
  /** Bán kính âm nghĩa là pháp tuyến hướng vào trong. */
  | { kind: 'sphere'; center: Vec; radius: number; u: Vec; pole: Vec }
  | { kind: 'torus'; center: Vec; normal: Vec; major: number; minor: number; u: Vec }
  /** points xếp theo v trước, u sau: points[j * số u + i] */
  | { kind: 'nurbs'; du: number; dv: number; ku: number[]; kv: number[]; points: Vec[]; weights?: number[]; flip?: boolean }

export interface Vertex {
  at: Vec
}
export interface Edge {
  from: Vertex
  to: Vertex
  /** Không có đường cong: cạnh suy biến ở đỉnh nón. */
  curve?: Curve
  /** Đi từ from tới to là ngược chiều đường cong. */
  reversed: boolean
}
/** Đường trong toạ độ (u, v) của mặt; chỉ mặt spline mới cần. */
export interface Pcurve {
  degree: number
  knots: number[]
  points: (readonly [number, number])[]
  weights?: number[]
}
export interface Coedge {
  edge: Edge
  reversed: boolean
  pcurve?: Pcurve
}
export interface Face {
  surface: Surface
  /** Pháp tuyến của mặt ngược với pháp tuyến của surface. */
  reversed: boolean
  /** Đi dọc theo vòng, nhìn từ phía pháp tuyến thì phần mặt nằm bên trái. */
  loops: Coedge[][]
}
/** Lớp vỏ đầu tiên là vỏ ngoài, các lớp sau là lỗ rỗng bên trong. */
export type Lump = Face[][]
export interface Brep {
  lumps: Lump[]
  /** Tấm phẳng (REGION), không phải khối đặc. */
  sheet?: boolean
}

export class UnsupportedShape extends Error {}

const TAU = Math.PI * 2

export const facesOf = (b: Brep) => b.lumps.flat(2)
export const edgesOf = (b: Brep) => [...new Set(facesOf(b).flatMap(f => f.loops.flat().map(c => c.edge)))]
export const startOf = (c: Coedge) => (c.reversed ? c.edge.to : c.edge.from)
export const endOf = (c: Coedge) => (c.reversed ? c.edge.from : c.edge.to)

/** Khai triển knot kiểu ACIS/STEP (giá trị, số lần lặp). */
export const spreadKnots = (pairs: readonly (readonly [number, number])[]) => pairs.flatMap(([k, n]) => Array<number>(n).fill(k))
export function packKnots(knots: readonly number[]): [number, number][] {
  const out: [number, number][] = []
  for (const k of knots) {
    const last = out[out.length - 1]
    if (last && last[0] === k) last[1]++
    else out.push([k, 1])
  }
  return out
}

/** De Boor trên toạ độ thuần nhất; dùng chung cho 2D và 3D. */
export function nurbsPoint(degree: number, knots: number[], points: readonly (readonly number[])[], weights: number[] | undefined, t: number): number[] {
  const n = points.length
  const x = Math.min(Math.max(t, knots[degree]), knots[n])
  let k = degree
  while (k < n - 1 && knots[k + 1] <= x) k++
  const d = Array.from({ length: degree + 1 }, (_, i) => {
    const j = k - degree + i
    const w = weights?.[j] ?? 1
    return [...points[j].map(c => c * w), w]
  })
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const lo = knots[k - degree + j]
      const span = knots[k + 1 + j - r] - lo
      const a = span ? (x - lo) / span : 0
      d[j] = d[j].map((c, i) => d[j - 1][i] * (1 - a) + c * a)
    }
  }
  const w = d[degree].pop()!
  return d[degree].map(c => c / w)
}

export function curvePoint(c: Curve, t: number): Vec {
  if (c.kind === 'line') return add(c.at, mul(c.dir, t))
  if (c.kind === 'nurbs') return nurbsPoint(c.degree, c.knots, c.points, c.weights, t) as unknown as Vec
  const minor = mul(cross(c.normal, c.major), c.ratio)
  return add(c.center, add(mul(c.major, Math.cos(t)), mul(minor, Math.sin(t))))
}

function nearestParam(c: Nurbs, p: Vec): number {
  const lo = c.knots[c.degree]
  const hi = c.knots[c.points.length]
  const far = (t: number) => {
    const d = sub(curvePoint(c, t), p)
    return dot(d, d)
  }
  const steps = Math.max(32, c.points.length * 8)
  let best = 0
  for (let i = 1; i <= steps; i++) if (far(lo + ((hi - lo) * i) / steps) < far(lo + ((hi - lo) * best) / steps)) best = i
  let a = lo + ((hi - lo) * Math.max(0, best - 1)) / steps
  let b = lo + ((hi - lo) * Math.min(steps, best + 1)) / steps
  for (let i = 0; i < 80; i++) {
    const m1 = a + (b - a) * 0.382
    const m2 = a + (b - a) * 0.618
    if (far(m1) < far(m2)) b = m2
    else a = m1
  }
  // Điểm đầu, cuối phải ra đúng giá trị knot để không lệch vì làm tròn.
  return [lo, hi, (a + b) / 2].reduce((x, y) => (far(y) < far(x) - 1e-18 ? y : x))
}

function paramAt(c: Exclude<Curve, Nurbs>, p: Vec): number {
  if (c.kind === 'line') return dot(sub(p, c.at), c.dir) / dot(c.dir, c.dir)
  const d = sub(p, c.center)
  const r2 = dot(c.major, c.major)
  return Math.atan2(dot(d, cross(c.normal, c.major)) / (r2 * c.ratio), dot(d, c.major) / r2)
}

/** Khoảng tham số theo chiều của đường cong, luôn tăng. */
export function edgeRange(e: Edge): [number, number] {
  const c = e.curve
  if (!c) return [0, 0]
  const [a, b] = e.reversed ? [e.to, e.from] : [e.from, e.to]
  if (c.kind === 'line') return [paramAt(c, a.at), paramAt(c, b.at)]
  if (c.kind === 'ellipse') {
    const t0 = paramAt(c, a.at)
    if (a === b) return [t0, t0 + TAU]
    let t1 = paramAt(c, b.at)
    while (t1 <= t0 + 1e-12) t1 += TAU
    return [t0, t1]
  }
  const lo = c.knots[c.degree]
  const hi = c.knots[c.points.length]
  // Hầu hết cạnh dùng trọn đường cong, khỏi phải dò.
  if (gap(c.points[0], a.at) < 1e-6 && gap(c.points[c.points.length - 1], b.at) < 1e-6) return [lo, hi]
  const t0 = nearestParam(c, a.at)
  const t1 = nearestParam(c, b.at)
  // Đường kín có đầu trùng cuối nên điểm nối ứng với cả hai giá trị.
  if (t1 > t0) return [t0, t1]
  return t0 === hi ? [lo, t1] : [t0, hi]
}

/** Các điểm dọc theo cạnh, đi từ from tới to. */
export function edgePoints(e: Edge, turnStep = Math.PI / 24): Vec[] {
  const c = e.curve
  if (!c) return []
  if (c.kind === 'line') return [e.from.at, e.to.at]
  const [t0, t1] = edgeRange(e)
  const n = c.kind === 'ellipse' ? Math.max(2, Math.ceil((t1 - t0) / turnStep)) : Math.max(8, Math.min(200, packKnots(c.knots).length * 6))
  const out = Array.from({ length: n + 1 }, (_, i) => curvePoint(c, t0 + ((t1 - t0) * i) / n))
  if (e.reversed) out.reverse()
  out[0] = e.from.at
  out[n] = e.to.at
  return out
}

function movedCurve(c: Curve, m: Motion, s: number | undefined, mirror: boolean): Curve {
  if (c.kind === 'line') return { kind: 'line', at: move(m, c.at), dir: unit(turn(m, c.dir)) }
  if (c.kind === 'nurbs') return { ...c, points: c.points.map(p => move(m, p)) }
  if (!s) {
    // Elip bị kéo méo vẫn là elip: tìm lại hai trục vuông góc.
    const a = turn(m, c.major)
    const b = turn(m, mul(cross(c.normal, c.major), c.ratio))
    const t = Math.atan2(2 * dot(a, b), dot(a, a) - dot(b, b)) / 2
    const major = add(mul(a, Math.cos(t)), mul(b, Math.sin(t)))
    const minor = sub(mul(b, Math.cos(t)), mul(a, Math.sin(t)))
    return { kind: 'ellipse', center: move(m, c.center), normal: unit(cross(major, minor)), major, ratio: len(minor) / len(major) }
  }
  // Soi gương đổi chiều quay, nên đảo pháp tuyến để tham số vẫn chạy như cũ.
  const n = mul(turn(m, c.normal), 1 / s)
  return { ...c, center: move(m, c.center), normal: mirror ? neg(n) : n, major: turn(m, c.major) }
}

type Cone = Extract<Surface, { kind: 'cone' }>

/** Hai bán kính liên hợp bất kỳ của một elip đổi thành hai bán trục vuông góc, bán trục lớn đứng trước. */
function axesOf(a: Vec, b: Vec): [Vec, Vec] {
  const t = Math.atan2(2 * dot(a, b), dot(a, a) - dot(b, b)) / 2
  const p = add(mul(a, Math.cos(t)), mul(b, Math.sin(t)))
  const q = sub(mul(b, Math.cos(t)), mul(a, Math.sin(t)))
  return len(p) >= len(q) ? [p, q] : [q, p]
}

/** Trụ bị kéo méo vẫn là trụ, chỉ có đáy thành elip. */
function stretchedCylinder(f: Cone, m: Motion): Surface {
  const n = unit(turn(m, f.normal))
  const across = (v: Vec) => {
    const w = turn(m, v)
    return sub(w, mul(n, dot(w, n)))
  }
  const [p, q] = axesOf(across(f.major), across(mul(cross(f.normal, f.major), f.ratio)))
  return { ...f, center: move(m, f.center), normal: n, major: p, ratio: ratioOf(p, q) }
}
const ratioOf = (p: Vec, q: Vec) => {
  const r = len(q) / len(p)
  return Math.abs(r - 1) < 1e-12 ? 1 : r
}

/**
 * Nón bị kéo méo vẫn là nón đáy elip, nhưng trục đổi hướng.
 * Tìm trục mới từ dạng toàn phương x'Qx = 0 của mặt nón có đỉnh ở gốc.
 */
function stretchedCone(f: Cone, m: Motion): Surface {
  const k = f.sin / f.cos
  const r = len(f.major)
  const e1 = mul(f.major, 1 / r)
  const e2 = cross(f.normal, e1)
  const tip = move(m, sub(f.center, mul(f.normal, r / k)))
  const det = dot(cross(m.x, m.y), m.z)
  // Hàng của ma trận nghịch đảo.
  const inverse = [cross(m.y, m.z), cross(m.z, m.x), cross(m.x, m.y)].map(v => mul(v, 1 / det))
  const back = (v: Vec): Vec => add(add(mul(inverse[0], v[0]), mul(inverse[1], v[1])), mul(inverse[2], v[2]))
  const [a, b, c] = [back(mul(e1, 1 / k)), back(mul(e2, 1 / (k * f.ratio))), back(f.normal)]
  const q = [0, 1, 2].map(i => [0, 1, 2].map(j => a[i] * a[j] + b[i] * b[j] - c[i] * c[j]))
  const found = principal(q).sort((x, y) => x.value - y.value)
  const [n, wide, narrow] = found
  if (!(n.value < 0 && wide.value > 0)) throw new UnsupportedShape('This cone cannot be stretched.')
  // Trục luôn đi từ đỉnh vào phía đang có nón.
  const middle = sub(move(m, f.center), tip)
  const axis = dot(middle, n.vector) < 0 ? neg(n.vector) : n.vector
  const h = dot(middle, axis)
  const [t1, t2] = [Math.sqrt(-n.value / wide.value), Math.sqrt(-n.value / narrow.value)]
  const way = Math.sign(k)
  const cos = Math.sign(f.cos) / Math.hypot(1, t1)
  return {
    kind: 'cone', center: add(tip, mul(axis, h)), normal: mul(axis, way), major: mul(wide.vector, h * t1),
    ratio: Math.abs(t2 / t1 - 1) < 1e-12 ? 1 : t2 / t1, cos, sin: way * t1 * cos
  }
}

/** Trị riêng và vectơ riêng của ma trận đối xứng 3x3, theo phép quay Jacobi. */
function principal(q: number[][]): { value: number; vector: Vec }[] {
  const a = q.map(r => [...r])
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let pass = 0; pass < 60; pass++) {
    const [i, j] = ([[0, 1], [0, 2], [1, 2]] as const).reduce((x, y) => (Math.abs(a[y[0]][y[1]]) > Math.abs(a[x[0]][x[1]]) ? y : x))
    if (Math.abs(a[i][j]) < 1e-17 * Math.max(Math.abs(a[0][0]), Math.abs(a[1][1]), Math.abs(a[2][2]))) break
    const t = Math.atan2(2 * a[i][j], a[i][i] - a[j][j]) / 2
    const [c, s] = [Math.cos(t), Math.sin(t)]
    for (const r of [a, v]) for (const row of r) [row[i], row[j]] = [row[i] * c + row[j] * s, row[j] * c - row[i] * s]
    for (let l = 0; l < 3; l++) [a[i][l], a[j][l]] = [a[i][l] * c + a[j][l] * s, a[j][l] * c - a[i][l] * s]
  }
  return [0, 1, 2].map(i => ({ value: a[i][i], vector: unit([v[0][i], v[1][i], v[2][i]]) }))
}

function movedSurface(f: Surface, m: Motion, s: number | undefined, mirror: boolean): Surface {
  const dir = (v: Vec) => unit(turn(m, v))
  if (!s && f.kind === 'plane') {
    const u = turn(m, f.u)
    const n = unit(cross(u, turn(m, cross(f.normal, f.u))))
    return { kind: 'plane', at: move(m, f.at), normal: mirror ? neg(n) : n, u: unit(u) }
  }
  if (!s && f.kind === 'cone') return f.sin ? stretchedCone(f, m) : stretchedCylinder(f, m)
  if (!s && f.kind !== 'nurbs') throw new UnsupportedShape('Solids with sphere or ring faces need 3DSCALE to be stretched in one direction.')
  if (!s) s = 1
  switch (f.kind) {
    case 'plane':
      return { kind: 'plane', at: move(m, f.at), normal: dir(f.normal), u: dir(f.u) }
    case 'cone':
      return { ...f, center: move(m, f.center), normal: dir(f.normal), major: turn(m, f.major) }
    case 'sphere':
      return { ...f, center: move(m, f.center), radius: f.radius * s, u: dir(f.u), pole: dir(f.pole) }
    case 'torus':
      return { ...f, center: move(m, f.center), normal: dir(f.normal), major: f.major * s, minor: f.minor * s, u: dir(f.u) }
    case 'nurbs':
      return { ...f, points: f.points.map(p => move(m, p)), flip: mirror ? !f.flip : f.flip }
  }
}

/** Dời, xoay, phóng, soi gương. Tỉ lệ các trục khác nhau thì mặt cầu, mặt xuyến phải đổi sang spline trước (xem patch.ts). */
export function transformBrep(b: Brep, m: Motion): Brep {
  const s = uniformScale(m)
  const mirror = isMirror(m)
  const vertices = new Map<Vertex, Vertex>()
  const edges = new Map<Edge, Edge>()
  const vertex = (v: Vertex) => {
    if (!vertices.has(v)) vertices.set(v, { at: move(m, v.at) })
    return vertices.get(v)!
  }
  const edge = (e: Edge) => {
    if (!edges.has(e)) edges.set(e, { from: vertex(e.from), to: vertex(e.to), curve: e.curve && movedCurve(e.curve, m, s, mirror), reversed: e.reversed })
    return edges.get(e)!
  }
  const coedge = (c: Coedge): Coedge => ({ edge: edge(c.edge), reversed: mirror ? !c.reversed : c.reversed, pcurve: c.pcurve })
  return {
    sheet: b.sheet,
    lumps: b.lumps.map(l =>
      l.map(shell =>
        shell.map(f => ({
          surface: movedSurface(f.surface, m, s, mirror),
          reversed: f.reversed,
          // Ảnh trong gương đi ngược chiều, nên cả thứ tự lẫn chiều từng cạnh đều đảo.
          loops: f.loops.map(loop => (mirror ? [...loop].reverse() : loop).map(coedge))
        }))
      )
    )
  }
}
