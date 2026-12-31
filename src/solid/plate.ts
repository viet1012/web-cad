/** Tính toán trên tấm phẳng (REGION): diện tích, chu vi, trọng tâm, mô men quán tính. Không dùng nhân 3D nên có kết quả ngay. */
import { type Brep, type Coedge, type Curve, curvePoint, edgePoints, edgeRange, type Face, facesOf, type Nurbs, nurbsPoint, packKnots } from './brep.ts'
import { add, anyNormalTo, cross, dot, gap, len, mul, neg, sub, type Vec } from './vec.ts'

export interface Plate {
  area: number
  perimeter: number
  center: Vec
  normal: Vec
  /** Quanh trọng tâm. Tấm nằm ngang thì theo hai trục X, Y của bản vẽ. */
  ix: number
  iy: number
  ixy: number
  flat: boolean
}

export const isPlate = (b: Brep) => !!b.sheet && facesOf(b).length > 0 && facesOf(b).every(f => f.surface.kind === 'plane')
export function normalOfFace(f: Face): Vec {
  const n = f.surface.kind === 'plane' ? f.surface.normal : ([0, 0, 1] as Vec)
  return f.reversed ? neg(n) : n
}

/** Gauss–Legendre 8 điểm: đúng tuyệt đối tới bậc 15. */
const GAUSS = [[0.1834346424956498, 0.362683783378362], [0.525532409916329, 0.3137066458778873], [0.7966664774136267, 0.2223810344533745], [0.9602898564975363, 0.1012285362903763]]
  .flatMap(([x, w]) => [[-x, w], [x, w]])

function slope(c: Curve, t: number): Vec {
  if (c.kind === 'line') return c.dir
  if (c.kind === 'ellipse') return add(mul(c.major, -Math.sin(t)), mul(cross(c.normal, c.major), c.ratio * Math.cos(t)))
  return nurbsSlope(c, t)
}
function nurbsSlope(c: Nurbs, t: number): Vec {
  const w = (i: number) => c.weights?.[i] ?? 1
  const full = c.points.map((p, i) => [...mul(p, w(i)), w(i)])
  const rate = full.slice(1).map((p, i) => {
    const span = c.knots[i + c.degree + 1] - c.knots[i + 1]
    return p.map((v, k) => (span ? ((v - full[i][k]) * c.degree) / span : 0))
  })
  const [x, y, z, h] = nurbsPoint(c.degree, c.knots, full, undefined, t)
  const [dx, dy, dz, dh] = nurbsPoint(c.degree - 1, c.knots.slice(1, -1), rate, undefined, t)
  return [(dx - (x / h) * dh) / h, (dy - (y / h) * dh) / h, (dz - (z / h) * dh) / h]
}

/** Đi dọc theo một cạnh, trả về từng mẩu nhỏ: điểm và đoạn dời, đã nhân trọng số. */
function walk({ edge, reversed }: Coedge, visit: (p: Vec, d: Vec) => void) {
  const c = edge.curve
  if (!c) return
  const [t0, t1] = edgeRange(edge)
  const inner = c.kind === 'nurbs' ? packKnots(c.knots).map(([k]) => k).filter(k => k > t0 && k < t1) : []
  const stops = [t0, ...inner, t1]
  // Cung và đường cong hữu tỉ chia nhỏ thêm cho tới khi sai số không còn đáng kể.
  const cuts = c.kind === 'line' ? 1 : c.kind === 'ellipse' ? Math.max(1, Math.ceil((t1 - t0) / (Math.PI / 4))) : 4
  const way = edge.reversed !== reversed ? -1 : 1
  for (let i = 1; i < stops.length; i++) {
    const step = (stops[i] - stops[i - 1]) / cuts
    for (let j = 0; j < cuts; j++) {
      const middle = stops[i - 1] + (j + 0.5) * step
      for (const [x, w] of GAUSS) {
        const t = middle + (x * step) / 2
        visit(curvePoint(c, t), mul(slope(c, t), (way * w * step) / 2))
      }
    }
  }
}

export function plateOf(b: Brep): Plate {
  const faces = facesOf(b)
  const n = normalOfFace(faces[0])
  const normal = n[2] < -1e-9 ? neg(n) : n
  const flat = Math.abs(normal[2]) > 1 - 1e-9
  const u: Vec = flat ? [1, 0, 0] : anyNormalTo(normal)
  const v = cross(normal, u)
  const base = faces[0].loops[0][0].edge.from.at
  let [area, perimeter, sx, sy, xx, yy, xy] = [0, 0, 0, 0, 0, 0, 0]
  for (const f of faces) {
    const side = Math.sign(dot(normalOfFace(f), normal)) || 1
    for (const c of f.loops.flat()) {
      walk(c, (p, d) => {
        const q = sub(p, base)
        const [x, y, dx, dy] = [dot(q, u), dot(q, v), dot(d, u) * side, dot(d, v) * side]
        // Định lý Green: tích phân trên biên thay cho tích phân trên mặt.
        area += (x * dy - y * dx) / 2
        sx += (x * x * dy) / 2
        sy -= (y * y * dx) / 2
        xx += (x ** 3 * dy) / 3
        yy -= (y ** 3 * dx) / 3
        xy += (x * x * y * dy) / 2
        perimeter += len(d)
      })
    }
  }
  const [cx, cy] = [sx / area, sy / area]
  return {
    area, perimeter, normal, flat,
    center: add(base, add(mul(u, cx), mul(v, cy))),
    ix: yy - area * cy * cy, iy: xx - area * cx * cx, ixy: xy - area * cx * cy
  }
}

const loopArea = (loop: Coedge[], n: Vec) => {
  const base = loop[0].edge.from.at
  let sum = 0
  for (const c of loop) walk(c, (p, d) => (sum += dot(cross(sub(p, base), d), n) / 2))
  return sum
}

/** Đưa về dạng chuẩn: pháp tuyến hướng lên, vòng ngoài đứng trước các lỗ. */
export function uprightPlate(b: Brep): Brep {
  const upright = (f: Face): Face => {
    if (f.surface.kind !== 'plane') return f
    const n = normalOfFace(f)
    const down = n[2] < -1e-9 || (Math.abs(n[2]) <= 1e-9 && (n[1] > 1e-9 || (Math.abs(n[1]) <= 1e-9 && n[0] < 0)))
    const loops = down ? f.loops.map(l => [...l].reverse().map(c => ({ ...c, reversed: !c.reversed }))) : f.loops
    const normal = down ? neg(n) : n
    return { surface: { ...f.surface, normal }, reversed: false, loops: [...loops].sort((p, q) => Math.abs(loopArea(q, normal)) - Math.abs(loopArea(p, normal))) }
  }
  return { ...b, lumps: b.lumps.map(l => l.map(s => s.map(upright))) }
}

/** Các tấm có nằm trên cùng một mặt phẳng không. */
export function samePlane(list: Brep[]): boolean {
  const faces = list.flatMap(facesOf)
  const n = normalOfFace(faces[0])
  const base = faces[0].loops[0][0].edge.from.at
  return faces.every(f => {
    if (Math.abs(dot(normalOfFace(f), n)) < 1 - 1e-9) return false
    return f.loops.flat().every(({ edge: e }) => Math.abs(dot(sub(e.from.at, base), n)) <= 1e-6 * Math.max(1, gap(e.from.at, base)))
  })
}

/** Đường biên tự cắt chính nó (hình số 8) thì không có phần bên trong rõ ràng. */
export function crossesItself(b: Brep): boolean {
  return facesOf(b).some(f => {
    const n = normalOfFace(f)
    const u = anyNormalTo(n)
    const v = cross(n, u)
    return f.loops.some(loop => {
      const points = loop.flatMap(c => {
        const p = edgePoints(c.edge, Math.PI / 36)
        return (c.reversed ? p.reverse() : p).slice(0, -1)
      })
      const flat = points.map(p => [dot(sub(p, points[0]), u), dot(sub(p, points[0]), v)] as const)
      const m = flat.length
      const side = (a: number, b: number, c: number) => (flat[b][0] - flat[a][0]) * (flat[c][1] - flat[a][1]) - (flat[b][1] - flat[a][1]) * (flat[c][0] - flat[a][0])
      for (let i = 0; i < m; i++) {
        const i1 = (i + 1) % m
        for (let j = i + 2; j < m; j++) {
          const j1 = (j + 1) % m
          if (j1 === i) continue
          if (side(i, i1, j) * side(i, i1, j1) < 0 && side(j, j1, i) * side(j, j1, i1) < 0) return true
        }
      }
      return false
    })
  })
}
