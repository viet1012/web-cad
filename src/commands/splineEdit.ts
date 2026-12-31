import { type AcDbCurve, AcDb3dPolyline, AcDbPolyline, type AcDbSpline, AcGePoint2d, AcGeSpline3d } from '@mlightcad/data-model'

import { curvePoint, type Edge, edgeRange, nurbsPoint } from '../solid/brep.ts'
import { add, cross, dot, gap, len, mul, sub, unit, type Vec } from '../solid/vec.ts'

/** Đường cong NURBS có hai đầu trùng điểm điều khiển đầu và cuối. */
export interface Shape {
  degree: number
  knots: number[]
  points: Vec[]
  weights: number[]
  closed: boolean
}
/** Các điểm mà spline phải đi qua, chỉ có ở spline vẽ bằng điểm và chưa lưu rồi mở lại. */
export interface Fit {
  points: Vec[]
  degree: number
  param: 'Uniform' | 'Chord' | 'SqrtChord'
  closed: boolean
  /** Hướng đi ra từ điểm đầu, và hướng đi tới điểm cuối. */
  start?: Vec
  end?: Vec
}
export const MAX_ORDER = 26

type P = { x: number; y: number; z?: number }
interface Geo {
  degree: number
  knots: number[]
  controlPoints: P[]
  weights?: number[]
  fitPoints?: P[]
  isFitPointSpline: boolean
  knotParameterization?: Fit['param']
  _startTangent?: P
  _endTangent?: P
}
const geoOf = (e: AcDbSpline) => (e as unknown as { _geo: Geo })._geo
const vec = (p: P): Vec => [p.x, p.y, p.z ?? 0]
const xyz = ([x, y, z]: Vec) => ({ x, y, z })

export function shapeOf(e: AcDbSpline): Shape {
  const { degree, knots, controlPoints, weights } = geoOf(e)
  return shaped(degree, knots, controlPoints, weights, e.closed)
}
function shaped(degree: number, knots: readonly number[], controlPoints: readonly P[], weights: readonly number[] | undefined, closed: boolean): Shape {
  // Knot trùng nhau đôi khi lệch ở chữ số cuối sau khi đọc từ file.
  const tol = 1e-9 * Math.max(1, Math.abs(knots[knots.length - 1] - knots[0]))
  const even = [...knots]
  for (let i = 1; i < even.length; i++) if (even[i] - even[i - 1] <= tol) even[i] = even[i - 1]
  const points = controlPoints.map(vec)
  return clamp({ degree, knots: even, points, weights: weights?.length === points.length ? [...weights] : points.map(() => 1), closed })
}
/** Dạng thường của spline tuần hoàn; undefined khi đường đã ở dạng thường, hoặc số liệu không khớp nhau. */
export function tidy(points: readonly P[], knots: readonly number[], weights: readonly number[] | undefined, degree = 3): Shape | undefined {
  const n = points.length
  if (degree < 1 || n < degree + 1 || knots.length !== n + degree + 1 || knots.some((k, i) => !Number.isFinite(k) || k < knots[i - 1])) return undefined
  const [a, b] = [knots[degree], knots[n]]
  const tol = 1e-9 * Math.max(1, Math.abs(knots[knots.length - 1] - knots[0]))
  if (b - a <= tol || (a - knots[0] <= tol && knots[knots.length - 1] - b <= tol)) return undefined
  return shaped(degree, knots, points, weights, false)
}
export function putShape(e: AcDbSpline, s: Shape) {
  e.rebuild(s.points.map(xyz), [...s.knots], [...s.weights], s.degree, s.closed)
}

export function fitOf(e: AcDbSpline): Fit | undefined {
  const g = geoOf(e)
  if (!g.isFitPointSpline || !g.fitPoints) return undefined
  return {
    points: g.fitPoints.map(vec),
    degree: g.degree,
    param: g.knotParameterization ?? 'Chord',
    closed: e.closed,
    start: g._startTangent && unit(vec(g._startTangent)),
    end: g._endTangent && unit(vec(g._endTangent))
  }
}
/** Trả về false khi không dựng được đường qua các điểm này. */
export function putFit(e: AcDbSpline, f: Fit) {
  // Thư viện hiểu tiếp tuyến là đạo hàm theo tham số 0..1, nên độ lớn phải cỡ chiều dài đường.
  const reach = f.points.slice(1).reduce((n, p, i) => n + gap(p, f.points[i]), 0)
  const slope = (v?: Vec) => (v && !f.closed ? xyz(mul(unit(v), reach)) : undefined)
  if (f.closed && f.points.length < 4) return false
  const made = AcGeSpline3d.fromFitPoints(f.points.map(xyz), f.param, f.degree, f.closed, slope(f.start), slope(f.end))
  if (!made) return false
  ;(e as unknown as { _geo: AcGeSpline3d })._geo = made
  return true
}

// ---------- phép tính trên toạ độ thuần nhất ----------

type H = number[]
const lift = (s: Shape): H[] => s.points.map((p, i) => [...mul(p, s.weights[i]), s.weights[i]])
const drop = (s: Omit<Shape, 'points' | 'weights'>, h: H[]): Shape => ({ ...s, points: h.map(([x, y, z, w]): Vec => [x / w, y / w, z / w]), weights: h.map(p => p[3]) })
const mix = (a: H, b: H, t: number) => a.map((v, i) => v * (1 - t) + b[i] * t)

export const range = (s: Shape): [number, number] => [s.knots[s.degree], s.knots[s.points.length]]
export const pointAt = (s: Shape, t: number) => nurbsPoint(s.degree, s.knots, s.points, s.weights, t) as unknown as Vec
const times = (s: Shape, t: number) => s.knots.filter(k => k === t).length
const inner = (s: Shape) => {
  const [a, b] = range(s)
  return [...new Set(s.knots.filter(k => k > a && k < b))]
}

/** Thêm một knot (Boehm): thêm một điểm điều khiển mà hình không đổi. */
export function insertKnot(s: Shape, t: number): Shape {
  const { degree: p, knots: u } = s
  const h = lift(s)
  let k = p
  while (k < h.length - 1 && u[k + 1] <= t) k++
  const out = Array.from({ length: h.length + 1 }, (_, i) => (i <= k - p ? h[i] : i > k ? h[i - 1] : mix(h[i - 1], h[i], (t - u[i]) / (u[i + p] - u[i]))))
  return drop({ ...s, knots: [...u.slice(0, k + 1), t, ...u.slice(k + 1)] }, out)
}

/** Chia đường làm hai tại t. */
function cut(s: Shape, t: number): [Shape, Shape] {
  while (times(s, t) < s.degree) s = insertKnot(s, t)
  const m = s.knots.indexOf(t)
  const p = s.degree
  return [
    { ...s, closed: false, points: s.points.slice(0, m), weights: s.weights.slice(0, m), knots: [...s.knots.slice(0, m + p), t] },
    { ...s, closed: false, points: s.points.slice(m - 1), weights: s.weights.slice(m - 1), knots: [t, ...s.knots.slice(m)] }
  ]
}

/** Spline tuần hoàn không bắt đầu ở điểm điều khiển đầu; đưa về dạng thường, hình giữ nguyên. */
function clamp(s: Shape): Shape {
  const { closed } = s
  const [a, b] = range(s)
  if (times(s, a) <= s.degree) s = cut(s, a)[1]
  if (times(s, b) <= s.degree) s = cut(s, b)[0]
  return { ...s, closed }
}

/** Các hàm B-spline khác 0 tại t, bắt đầu từ chỉ số trả về. */
function basis(p: number, u: number[], count: number, t: number): [number, number[]] {
  let k = p
  while (k < count - 1 && u[k + 1] <= t) k++
  const n = [1]
  for (let j = 1; j <= p; j++) {
    let saved = 0
    for (let r = 0; r < j; r++) {
      const [right, left] = [u[k + r + 1] - t, t - u[k + 1 - j + r]]
      const part = n[r] / (right + left)
      n[r] = saved + right * part
      saved = left * part
    }
    n[j] = saved
  }
  return [k - p, n]
}

/** Nâng bậc: nhiều điểm điều khiển hơn, hình giữ nguyên. */
export function elevate(s: Shape, degree: number): Shape {
  const more = degree - s.degree
  if (more <= 0) return s
  const knots = [...new Set(s.knots)].flatMap(k => Array<number>(times(s, k) + more).fill(k))
  const count = knots.length - degree - 1
  const h = lift(s)
  // Đường cũ nằm trọn trong không gian mới, nên nội suy tại các điểm Greville cho lại đúng nó.
  const rows = Array.from({ length: count }, (_, i) => {
    let t = 0
    for (let j = 1; j <= degree; j++) t += knots[i + j]
    t = i === 0 ? knots[0] : i === count - 1 ? knots[knots.length - 1] : t / degree
    const row = new Float64Array(2 * degree + 1)
    const [first, values] = basis(degree, knots, count, t)
    values.forEach((v, j) => {
      const at = first + j - i + degree
      if (at >= 0 && at <= 2 * degree) row[at] = v
    })
    const [from, old] = basis(s.degree, s.knots, h.length, t)
    return { row, rhs: [0, 1, 2, 3].map(c => old.reduce((n, v, j) => n + v * h[from + j][c], 0)) }
  })
  // Ma trận dải, dương toàn phần: khử Gauss không cần đổi hàng.
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j <= Math.min(count - 1, i + degree); j++) {
      const f = rows[j].row[i - j + degree] / rows[i].row[degree]
      if (!f) continue
      for (let c = i; c <= Math.min(count - 1, i + degree); c++) rows[j].row[c - j + degree] -= f * rows[i].row[c - i + degree]
      rows[i].rhs.forEach((v, c) => (rows[j].rhs[c] -= f * v))
    }
  }
  const out: H[] = Array(count)
  for (let i = count - 1; i >= 0; i--) {
    out[i] = rows[i].rhs.map((v, c) => {
      for (let j = i + 1; j <= Math.min(count - 1, i + degree); j++) v -= rows[i].row[j - i + degree] * out[j][c]
      return v / rows[i].row[degree]
    })
  }
  const made = drop({ degree, knots, closed: s.closed }, out)
  made.points[0] = s.points[0]
  made.points[count - 1] = s.points[s.points.length - 1]
  return made
}

export function reverse(s: Shape): Shape {
  const [a, b] = range(s)
  return { ...s, points: [...s.points].reverse(), weights: [...s.weights].reverse(), knots: s.knots.map(k => a + b - k).reverse() }
}

/** Nối b vào sau a; điểm cuối của a phải trùng điểm đầu của b. */
export function append(a: Shape, b: Shape): Shape {
  const degree = Math.max(a.degree, b.degree)
  ;[a, b] = [elevate(a, degree), elevate(b, degree)]
  const end = range(a)[1]
  const start = range(b)[0]
  const k = a.weights[a.weights.length - 1] / b.weights[0]
  return {
    degree,
    closed: false,
    points: [...a.points, ...b.points.slice(1)],
    weights: [...a.weights, ...b.weights.slice(1).map(w => w * k)],
    knots: [...a.knots.slice(0, -1), ...b.knots.slice(degree + 1).map(u => u - start + end)]
  }
}

const sizeOf = (points: Vec[]) => Math.hypot(...[0, 1, 2].map(i => Math.max(...points.map(p => p[i])) - Math.min(...points.map(p => p[i]))))
const touch = (s: Shape) => Math.max(2e-6, sizeOf(s.points) * 1e-7)
const ends = (s: Shape) => [s.points[0], s.points[s.points.length - 1]] as const
export const isLoop = (s: Shape) => gap(...ends(s)) <= touch(s)

function sealed(s: Shape): Shape {
  return { ...s, closed: true, points: [...s.points.slice(0, -1), s.points[0]] }
}

/** Nối điểm cuối về điểm đầu bằng một đoạn trơn, tiếp tuyến ở cả hai đầu. */
export function close(s: Shape): Shape {
  if (isLoop(s)) return sealed(s)
  if (s.degree === 2) s = elevate(s, 3)
  const [from, to] = [ends(s)[1], ends(s)[0]]
  const p = s.degree
  const chord = sub(to, from)
  const w = s.weights[s.weights.length - 1]
  if (p === 1) return sealed(append(s, { degree: 1, closed: false, points: [from, to], weights: [w, w], knots: [0, 0, len(chord), len(chord)] }))
  const far = [...s.points].reverse().find(q => gap(q, from) > touch(s)) ?? to
  const near = s.points.find(q => gap(q, to) > touch(s)) ?? from
  const [out, into] = [unit(sub(from, far)), unit(sub(near, to))]
  // Độ dài tay đòn như cung tròn: đi thẳng thì 1/3, vòng lại nửa đường tròn thì 2/3; dài hơn nữa thì đường phình quá to.
  const turn = Math.max(0, (dot(out, unit(chord)) + dot(into, unit(chord))) / 2)
  const arm = ((len(chord) * 2) / 3) / (1 + turn)
  const span = len(chord) || 1
  const bridge: Shape = {
    degree: 3,
    closed: false,
    points: [from, add(from, mul(out, arm)), sub(to, mul(into, arm)), to],
    weights: [w, w, w, w],
    knots: [0, 0, 0, 0, span, span, span, span]
  }
  return sealed(append(s, bridge))
}

/** Bỏ đoạn cuối của đường kín. undefined khi cả đường chỉ có một đoạn. */
export function open(s: Shape): Shape | undefined {
  const last = inner(s).pop()
  return last === undefined ? undefined : cut(s, last)[0]
}

function arcs(e: Edge): Shape {
  const c = e.curve as Extract<Edge['curve'], { kind: 'ellipse' }>
  const [t0, t1] = edgeRange(e)
  const n = Math.max(1, Math.ceil((t1 - t0) / (Math.PI / 2) - 1e-9))
  const half = (t1 - t0) / n / 2
  const minor = mul(cross(c.normal, c.major), c.ratio)
  const [points, weights, knots]: [Vec[], number[], number[]] = [[curvePoint(c, t0)], [1], [0, 0, 0]]
  for (let i = 0; i < n; i++) {
    const m = t0 + half * (2 * i + 1)
    points.push(add(c.center, mul(add(mul(c.major, Math.cos(m)), mul(minor, Math.sin(m))), 1 / Math.cos(half))), curvePoint(c, m + half))
    weights.push(Math.cos(half), 1)
    knots.push(i + 1, i + 1)
  }
  knots.push(n)
  return { degree: 2, points, weights, knots, closed: false }
}

/** Đổi các cạnh nối tiếp (đường thẳng, cung, elip, polyline, spline) thành một NURBS. */
export function fromEdges(edges: Edge[]): Shape {
  const parts = edges.map((e): Shape => {
    const c = e.curve
    if (!c || c.kind === 'line') return { degree: 1, points: [e.from.at, e.to.at], weights: [1, 1], knots: [0, 0, gap(e.from.at, e.to.at), gap(e.from.at, e.to.at)], closed: false }
    const s: Shape = c.kind === 'ellipse' ? arcs(e) : { degree: c.degree, points: [...c.points], weights: c.weights ? [...c.weights] : c.points.map(() => 1), knots: [...c.knots], closed: false }
    return e.reversed ? reverse(s) : s
  })
  return parts.reduce(append)
}

/** Nối các đường chạm đầu với s. Trả về đường mới và chỉ số các đường đã nối. */
export function join(s: Shape, others: Shape[]): { shape: Shape; used: number[] } {
  const left = others.map((shape, i) => ({ shape, i }))
  const used: number[] = []
  let shape: Shape = { ...s, closed: false }
  while (!isLoop(shape)) {
    const [head, tail] = ends(shape)
    const tol = touch(shape)
    const at = left.findIndex(o => ends(o.shape).some(p => gap(p, tail) <= tol || gap(p, head) <= tol) && !isLoop(o.shape))
    if (at < 0) break
    const [{ shape: next, i }] = left.splice(at, 1)
    const [a, b] = ends(next)
    shape = gap(tail, a) <= tol ? append(shape, next) : gap(tail, b) <= tol ? append(shape, reverse(next)) : gap(head, b) <= tol ? append(next, shape) : append(reverse(next), shape)
    used.push(i)
  }
  return { shape: used.length && isLoop(shape) ? sealed(shape) : used.length ? shape : s, used }
}

// ---------- điểm điều khiển ----------

/** Tham số của điểm trên đường gần p nhất. */
export function closest(s: Shape, p: Vec): number {
  const spots = [range(s)[0], ...inner(s), range(s)[1]]
  const n = Math.max(8, s.degree * 4)
  const list = spots.slice(1).flatMap((b, i) => Array.from({ length: n }, (_, j) => spots[i] + ((b - spots[i]) * j) / n)).concat(spots[spots.length - 1])
  const far = (t: number) => gap(pointAt(s, t), p)
  const d = list.map(far)
  // Hai nhánh nằm gần nhau thì mẫu thưa có thể chọn nhầm, nên dò kỹ vài chỗ gần nhất.
  const lows = d.map((_, i) => i).filter(i => !(d[i - 1] < d[i]) && !(d[i + 1] < d[i])).sort((i, j) => d[i] - d[j]).slice(0, 5)
  const tuned = lows.map(i => {
    let [a, b] = [list[Math.max(0, i - 1)], list[Math.min(list.length - 1, i + 1)]]
    for (let k = 0; k < 60; k++) {
      const [x, y] = [a + (b - a) * 0.382, a + (b - a) * 0.618]
      if (far(x) < far(y)) b = y
      else a = x
    }
    const mid = (a + b) / 2
    return far(mid) < d[i] ? mid : list[i]
  })
  return tuned.reduce((x, y) => (far(y) < far(x) ? y : x))
}

export const nearest = (points: Vec[], p: Vec) => points.reduce((best, q, i) => (gap(q, p) < gap(points[best], p) ? i : best), 0)

/** Đường kín có điểm đầu trùng điểm cuối, sửa cái này thì sửa luôn cái kia. */
const twins = (s: Shape, i: number) => (s.closed && (i === 0 || i === s.points.length - 1) ? [0, s.points.length - 1] : [i])

/** Thêm một điểm điều khiển gần p. undefined khi p ở đúng đầu đường hoặc góc gãy. */
export function addPoint(s: Shape, p: Vec): Shape | undefined {
  const t = closest(s, p)
  const [a, b] = range(s)
  const near = s.knots.find(k => Math.abs(k - t) <= (b - a) * 1e-9) ?? t
  return near === a || near === b || times(s, near) >= s.degree ? undefined : insertKnot(s, near)
}
export function movePoint(s: Shape, i: number, to: Vec): Shape {
  const all = twins(s, i)
  return { ...s, points: s.points.map((p, j) => (all.includes(j) ? to : p)) }
}
export function setWeight(s: Shape, i: number, w: number): Shape {
  const all = twins(s, i)
  return { ...s, weights: s.weights.map((v, j) => (all.includes(j) ? w : v)) }
}
/** undefined khi bớt nữa thì không đủ điểm cho bậc này. */
export function deletePoint(s: Shape, i: number): Shape | undefined {
  const n = s.points.length
  const p = s.degree
  if (n - 1 < Math.max(p + 1, s.closed ? 4 : 2)) return undefined
  const k = Math.min(Math.max(i + Math.floor((p + 1) / 2), p + 1), n - 1)
  const without = <T>(list: T[], at: number) => list.filter((_, j) => j !== at)
  const out = { ...s, points: without(s.points, i), weights: without(s.weights, i), knots: without(s.knots, k) }
  if (!s.closed) return out
  if (i === 0) return { ...out, points: [...out.points.slice(0, -1), out.points[0]], weights: [...out.weights.slice(0, -1), out.weights[0]] }
  return { ...out, points: [out.points[out.points.length - 1], ...out.points.slice(1)], weights: [out.weights[out.weights.length - 1], ...out.weights.slice(1)] }
}

/** Chèn điểm vào chỗ làm đường đi dài thêm ít nhất; ở ngoài hai đầu thì kéo dài thêm. */
export function addFit(f: Fit, p: Vec): Fit {
  const { points: q, closed } = f
  let [at, least] = [q.length, Infinity]
  for (let i = 0; i <= q.length; i++) {
    const [a, b] = closed ? [q[(i + q.length - 1) % q.length], q[i % q.length]] : [q[i - 1], q[i]]
    const extra = (a ? gap(a, p) : 0) + (b ? gap(p, b) : 0) - (a && b ? gap(a, b) : 0)
    if (extra < least) [at, least] = [i, extra]
  }
  return { ...f, points: [...q.slice(0, at), p, ...q.slice(at)] }
}
export function reverseFit(f: Fit): Fit {
  return { ...f, points: [...f.points].reverse(), start: f.end && mul(f.end, -1), end: f.start && mul(f.start, -1) }
}

// ---------- đổi thành polyline ----------

/** Mỗi đoạn cong chia làm `precision` phần; đoạn thẳng chỉ giữ hai đầu. */
export function vertices(s: Shape, precision: number): Vec[] {
  const spots = [range(s)[0], ...inner(s), range(s)[1]]
  const n = s.degree === 1 ? 1 : Math.max(1, precision)
  const all = spots.slice(1).flatMap((b, i) => Array.from({ length: n }, (_, j) => pointAt(s, spots[i] + ((b - spots[i]) * j) / n)))
  all.push(ends(s)[1])
  const tol = sizeOf(s.points) * 1e-9
  const out: Vec[] = []
  for (const p of all) {
    if (out.length && gap(out[out.length - 1], p) <= tol) continue
    const [a, b] = out.slice(-2)
    if (b && len(cross(sub(b, a), sub(p, b))) <= tol * gap(b, p) && dot(sub(b, a), sub(p, b)) > 0) out.pop()
    out.push(p)
  }
  return out
}

export function toPolyline(s: Shape, precision: number): AcDbCurve {
  const list = vertices(s, precision)
  const loop = s.closed && list.length > 3
  if (loop) list.pop()
  const z = list[0][2]
  if (list.some(p => Math.abs(p[2] - z) > 1e-9 * Math.max(1, sizeOf(s.points)))) return new AcDb3dPolyline(0, list.map(xyz), loop)
  const p = new AcDbPolyline()
  list.forEach(([x, y], i) => p.addVertexAt(i, new AcGePoint2d(x, y)))
  p.elevation = z
  p.closed = loop
  return p
}
