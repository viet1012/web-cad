import { type Brep, type Curve, edgePoints, type Face, facesOf, type Surface, UnsupportedShape } from './brep.ts'
import { add, cross, dot, len, mul, sub, type Vec } from './vec.ts'

type Spline = Extract<Surface, { kind: 'nurbs' }>
type Cone = Extract<Surface, { kind: 'cone' }>

const Q = Math.PI / 2
const H = Math.SQRT1_2

/** Cung tròn đơn vị đi qua `n` phần tư đường tròn, viết thành spline bậc hai hữu tỉ (chính xác tuyệt đối). */
function arc(from: number, n: number) {
  const points: { x: number; y: number; w: number }[] = []
  const knots = [from]
  for (let i = 0; i <= n; i++) {
    const t = from + i * Q
    points.push({ x: Math.cos(t), y: Math.sin(t), w: 1 })
    knots.push(t, t)
    if (i < n) points.push({ x: Math.cos(t) - Math.sin(t), y: Math.sin(t) + Math.cos(t), w: H })
  }
  return { points, knots: [...knots, from + n * Q] }
}

/** Nón có đáy elip viết thành spline, đủ dài để phủ hết các điểm cho trước. */
export function coneSpline(s: Cone, points: Vec[]): Spline {
  const hs = points.map(p => dot(sub(p, s.center), s.normal))
  const [lo, hi] = [Math.min(...hs), Math.max(...hs)]
  const minor = mul(cross(s.normal, s.major), s.ratio)
  const r = len(s.major)
  // Mặt bắt đầu đúng chỗ cạnh bắt đầu, nếu không OpenCascade tính tích phân qua đường nối bị lệch.
  const first = sub(points.find((_, i) => 1 + (hs[i] * s.sin) / s.cos / r > 1e-9) ?? add(s.center, s.major), s.center)
  const u = arc(Math.atan2(dot(first, minor) / dot(minor, minor), dot(first, s.major) / dot(s.major, s.major)), 4)
  const at = (h: number) => {
    const k = Math.max(0, 1 + (h * s.sin) / s.cos / r)
    return u.points.map(p => add(add(s.center, mul(s.normal, h)), add(mul(s.major, p.x * k), mul(minor, p.y * k))))
  }
  const w = u.points.map(p => p.w)
  return { kind: 'nurbs', du: 2, dv: 1, ku: u.knots, kv: [lo, lo, hi, hi], points: [...at(lo), ...at(hi)], weights: [...w, ...w], flip: s.cos < 0 }
}

/** Các đường tròn chia mặt cầu, mặt xuyến thành những mảnh mà một miếng spline phủ được. */
export function cutCircles(b: Brep): { center: Vec; normal: Vec; radius: number }[] {
  return facesOf(b).flatMap(({ surface: s }) => {
    if (s.kind === 'sphere') {
      const w = cross(s.pole, s.u)
      return [w, s.u].map(normal => ({ center: s.center, normal, radius: Math.abs(s.radius) }))
    }
    if (s.kind !== 'torus') return []
    const w = cross(s.normal, s.u)
    const r = Math.abs(s.minor)
    const sides = [s.u, w, mul(s.u, -1), mul(w, -1)]
    return [
      ...sides.map(d => ({ center: add(s.center, mul(d, s.major)), normal: cross(s.normal, d), radius: r })),
      { center: s.center, normal: s.normal, radius: s.major + r },
      { center: s.center, normal: s.normal, radius: s.major - r }
    ]
  })
}

const TAU = Math.PI * 2
const turnOf = (y: number, x: number) => (Math.atan2(y, x) + TAU) % TAU
/** Phần tư (hoặc nửa) đường tròn chứa các góc cho trước. */
function sector(angles: number[], size: number) {
  for (let from = 0; from < TAU - 1e-9; from += size) {
    // Góc nằm sát 2π thực ra là ngay trước điểm đầu.
    const ds = angles.map(a => (a - from + TAU + 1e-5) % TAU - 1e-5)
    if (ds.some(d => d > size + 1e-5)) continue
    // Góc nằm đúng trên ranh giới thuộc cả hai bên, nên phải có điểm ở bên trong hoặc chạm đủ hai ranh giới.
    if (ds.some(d => d > 1e-5 && d < size - 1e-5) || (ds.some(d => d <= 1e-5) && ds.some(d => d >= size - 1e-5))) return from
  }
  return undefined
}

/** Đổi mặt cầu, mặt xuyến (đã chia mảnh) sang spline mà không làm đổi hình. */
export function splined(f: Face): Face {
  const s = f.surface
  if (s.kind !== 'sphere' && s.kind !== 'torus') return f
  const z = s.kind === 'sphere' ? s.pole : s.normal
  const w = cross(z, s.u)
  const points = f.loops.flat().flatMap(c => edgePoints(c.edge)).map(p => sub(p, s.center))
  const [major, minor] = s.kind === 'sphere' ? [0, Math.abs(s.radius)] : [s.major, Math.abs(s.minor)]
  const flip = s.kind === 'sphere' ? s.radius < 0 : s.minor < 0
  const around = points.filter(p => Math.hypot(dot(p, s.u), dot(p, w)) > 1e-6 * (major + minor)).map(p => turnOf(dot(p, w), dot(p, s.u)))
  const u0 = sector(around, Q)
  const v0 = s.kind === 'sphere' ? -Q : sector(points.map(p => turnOf(dot(p, z), Math.hypot(dot(p, s.u), dot(p, w)) - major)), Math.PI)
  if (u0 === undefined || v0 === undefined) throw new UnsupportedShape('This round face cannot be stretched.')
  const [u, v] = [arc(u0, 1), arc(v0, 2)]
  const grid: Vec[] = []
  const weights: number[] = []
  for (const q of v.points) {
    for (const p of u.points) {
      const r = major + minor * q.x
      grid.push(add(s.center, add(add(mul(s.u, p.x * r), mul(w, p.y * r)), mul(z, minor * q.y))))
      weights.push(p.w * q.w)
    }
  }
  return { ...f, surface: { kind: 'nurbs', du: 2, dv: 2, ku: u.knots, kv: v.knots, points: grid, weights, flip } }
}

type OpenConic = { at: Vec; x: Vec; y: Vec } & ({ a: number; b: number } | { focal: number })
/** Đoạn hypebol a·cosh t, b·sinh t hoặc parabol f·t², 2f·t giữa hai điểm, viết đúng tuyệt đối dưới dạng NURBS bậc hai. */
export function openConic(c: OpenConic, p: Vec, q: Vec): Extract<Curve, { kind: 'nurbs' }> {
  const hyper = 'a' in c
  const at = (u: number, v: number) => add(c.at, add(mul(c.x, u), mul(c.y, v)))
  const param = (s: Vec) => (hyper ? Math.asinh(dot(sub(s, c.at), c.y) / c.b) : dot(sub(s, c.at), c.y) / (2 * c.focal))
  const point = (t: number) => (hyper ? at(c.a * Math.cosh(t), c.b * Math.sinh(t)) : at(c.focal * t * t, 2 * c.focal * t))
  const [[t0, first], [t1, last]] = ([[param(p), p], [param(q), q]] as [number, Vec][]).sort((a, b) => a[0] - b[0])
  // Chia nhỏ để trọng số không quá chênh lệch.
  const count = hyper ? Math.max(1, Math.ceil((t1 - t0) / 2)) : 1
  const step = (t1 - t0) / count
  const points: Vec[] = [first]
  const weights = [1]
  const knots = [t0, t0, t0]
  for (let i = 0; i < count; i++) {
    const [a, b] = [t0 + i * step, t0 + (i + 1) * step]
    const m = (a + b) / 2
    const w = hyper ? Math.cosh(step / 2) : 1
    points.push(hyper ? at((c.a * Math.cosh(m)) / w, (c.b * Math.sinh(m)) / w) : at(c.focal * a * b, c.focal * (a + b)), i + 1 === count ? last : point(b))
    weights.push(w, 1)
    knots.push(b, b)
  }
  knots.push(knots[knots.length - 1])
  return { kind: 'nurbs', degree: 2, knots, points, weights: hyper ? weights : undefined }
}
