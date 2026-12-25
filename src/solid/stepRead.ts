import {
  type Brep, type Coedge, type Curve, type Edge, edgePoints, edgeRange, endOf, type Face, type Lump, type Nurbs, nurbsPoint, type Pcurve,
  spreadKnots, startOf, type Surface, UnsupportedShape, type Vertex
} from './brep.ts'
import { add, cross, dot, gap, len, mul, sub, unit, type Vec } from './vec.ts'
import { openConic } from './patch.ts'

type Arg = string | number | { ref: number } | Arg[]
/** Bản ghi ghép có nhiều kiểu; bản ghi thường chỉ có một. */
type Row = Map<string, Arg[]>

function parse(text: string): Map<number, Row> {
  const rows = new Map<number, Row>()
  const data = text.slice(text.indexOf('DATA;') + 5)
  const token = /\s*(?:'((?:[^']|'')*)'|#(\d+)|([-+]?\d+\.?\d*(?:[eE][-+]?\d+)?)|\.([A-Z0-9_]+)\.|([A-Z][A-Z0-9_]*)|([(),;=*$]))/y
  let kind = ''
  let value = ''
  const next = () => {
    const m = token.exec(data)
    if (!m) throw new Error('STEP hỏng.')
    const k = [1, 2, 3, 4, 5, 6].find(i => m[i] !== undefined)!
    kind = ['', 'text', 'ref', 'num', 'enum', 'name', 'mark'][k]
    value = m[k]
  }
  const args = (): Arg[] => {
    const out: Arg[] = []
    for (;;) {
      next()
      if (value === ')' && kind === 'mark') return out
      if (value === ',' && kind === 'mark') continue
      if (value === '(' && kind === 'mark') out.push(args())
      else if (kind === 'ref') out.push({ ref: Number(value) })
      else if (kind === 'num') out.push(Number(value))
      else if (kind === 'name') {
        // Giá trị có kiểu, như LENGTH_MEASURE(1.E-07)
        next()
        out.push(args())
      } else out.push(value)
    }
  }
  for (;;) {
    next()
    if (kind === 'name') return rows
    const id = Number(value)
    next()
    next()
    const row: Row = new Map()
    if (kind === 'name') {
      const type = value
      next()
      row.set(type, args())
    } else {
      for (next(); kind === 'name'; next()) {
        const type = value
        next()
        row.set(type, args())
      }
    }
    rows.set(id, row)
    next()
  }
}

export function readStep(text: string): Brep {
  const rows = parse(text)
  const row = (a: Arg) => rows.get((a as { ref: number }).ref)!
  const only = (a: Arg, type: string) => {
    const args = row(a).get(type)
    if (!args) throw new UnsupportedShape(`Chưa chuyển được kiểu hình ${[...row(a).keys()].join('+')}.`)
    return args
  }
  const memo = <T>(make: (a: Arg) => T) => {
    const known = new Map<number, T>()
    return (a: Arg) => {
      const id = (a as { ref: number }).ref
      if (!known.has(id)) known.set(id, make(a))
      return known.get(id)!
    }
  }
  const nums = (a: Arg) => a as number[]
  const point = (a: Arg) => nums(only(a, 'CARTESIAN_POINT')[1]) as unknown as Vec
  const dir = (a: Arg) => unit(nums(only(a, 'DIRECTION')[1]) as unknown as Vec)
  const place = (a: Arg) => {
    const [, at, z, x] = only(a, 'AXIS2_PLACEMENT_3D')
    const axis = dir(z)
    const rough = dir(x)
    return { at: point(at), z: axis, x: unit(sub(rough, mul(axis, dot(rough, axis)))) }
  }
  const knotsOf = (mult: Arg, knots: Arg) => spreadKnots(nums(knots).map((k, i) => [k, nums(mult)[i]] as const))

  const spline = <P>(r: Row, read: (a: Arg) => P) => {
    const plain = r.get('B_SPLINE_CURVE_WITH_KNOTS')!
    const base = r.get('B_SPLINE_CURVE')
    const [degree, points] = base ?? plain.slice(1)
    const [mult, knots] = base ? plain : plain.slice(6)
    return {
      degree: degree as number,
      knots: knotsOf(mult, knots),
      points: (points as Arg[]).map(read),
      weights: r.has('RATIONAL_B_SPLINE_CURVE') ? nums(r.get('RATIONAL_B_SPLINE_CURVE')![0]) : undefined
    }
  }

  const curve = memo((a): Curve => {
    const r = row(a)
    for (const wrap of ['SURFACE_CURVE', 'SEAM_CURVE']) if (r.has(wrap)) return curve(r.get(wrap)![1])
    if (r.has('LINE')) {
      const [, at, v] = r.get('LINE')!
      return { kind: 'line', at: point(at), dir: dir(only(v, 'VECTOR')[1]) }
    }
    if (r.has('CIRCLE') || r.has('ELLIPSE')) {
      const [, at, a1, a2] = r.get('CIRCLE') ?? r.get('ELLIPSE')!
      const p = place(at)
      return { kind: 'ellipse', center: p.at, normal: p.z, major: mul(p.x, a1 as number), ratio: r.has('CIRCLE') ? 1 : (a2 as number) / (a1 as number) }
    }
    if (r.has('B_SPLINE_CURVE_WITH_KNOTS')) return { kind: 'nurbs', ...spline(r, point) }
    throw new UnsupportedShape(`Chưa chuyển được đường ${[...r.keys()].join('+')}.`)
  })
  const vertex = memo((a): Vertex => ({ at: point(only(a, 'VERTEX_POINT')[1]) }))
  const bare = (a: Arg): Arg => {
    const r = row(a)
    const wrap = r.get('SURFACE_CURVE') ?? r.get('SEAM_CURVE')
    return wrap ? bare(wrap[1]) : a
  }
  /** Cắt mặt nón song song với trục hay đường sinh thì ra hypebol, parabol. */
  function conic(a: Arg, from: Vec, to: Vec): Curve | undefined {
    const r = row(bare(a))
    const hit = r.get('HYPERBOLA') ?? r.get('PARABOLA')
    if (!hit) return undefined
    const { at, x, z } = place(hit[1])
    const shape = { at, x, y: cross(z, x) }
    return openConic(r.has('HYPERBOLA') ? { ...shape, a: hit[2] as number, b: hit[3] as number } : { ...shape, focal: hit[2] as number }, from, to)
  }
  const edge = memo((a): Edge => {
    const [, from, to, c, same] = only(a, 'EDGE_CURVE')
    const ends = { from: vertex(from), to: vertex(to), reversed: same !== 'T' }
    return { ...ends, curve: conic(c, ends.from.at, ends.to.at) ?? curve(c) }
  })

  /** Các pcurve STEP ghi kèm cạnh, trên đúng mặt đang xét. */
  function pcurveOn(edgeRef: Arg, on: Arg): Pcurve | undefined {
    const c = row(only(edgeRef, 'EDGE_CURVE')[3]).get('SURFACE_CURVE')
    // Đường đã đổi dạng thì tham số không còn khớp với pcurve đi kèm.
    if (!c || row(bare(c[1])).has('HYPERBOLA') || row(bare(c[1])).has('PARABOLA')) return undefined
    const hit = (c[2] as Arg[]).find(p => ((row(p).get('PCURVE')?.[1] ?? {}) as { ref?: number }).ref === (on as { ref: number }).ref)
    if (!hit) return undefined
    const shape = row((only(only(hit, 'PCURVE')[2], 'DEFINITIONAL_REPRESENTATION')[1] as Arg[])[0])
    const uv = (a: Arg) => nums(only(a, 'CARTESIAN_POINT')[1]) as unknown as readonly [number, number]
    if (shape.has('B_SPLINE_CURVE_WITH_KNOTS')) return spline(shape, uv)
    if (!shape.has('LINE')) return undefined
    const e = edge(edgeRef)
    const [, at, v] = shape.get('LINE')!
    const [, d, size] = only(v, 'VECTOR')
    const p = uv(at)
    const dd = nums(only(d, 'DIRECTION')[1])
    const range = edgeRange(e)
    const k = (size as number) / (Math.hypot(dd[0], dd[1]) || 1)
    const pt = (t: number) => [p[0] + dd[0] * k * t, p[1] + dd[1] * k * t] as const
    return { degree: 1, knots: [range[0], range[0], range[1], range[1]], points: range.map(pt) }
  }

  function surfaceOf(a: Arg, points: () => Vec[]): Surface {
    const r = row(a)
    const [type, args] = [...r][0]
    switch (type) {
      case 'PLANE': {
        const p = place(args[1])
        return { kind: 'plane', at: p.at, normal: p.z, u: p.x }
      }
      case 'CYLINDRICAL_SURFACE': {
        const p = place(args[1])
        return { kind: 'cone', center: p.at, normal: p.z, major: mul(p.x, args[2] as number), ratio: 1, sin: 0, cos: 1 }
      }
      case 'CONICAL_SURFACE': {
        const p = place(args[1])
        const angle = args[3] as number
        const r0 = args[2] as number
        const base = { kind: 'cone' as const, normal: p.z, ratio: 1, sin: Math.sin(angle), cos: Math.cos(angle) }
        if (r0 > 1e-9) return { ...base, center: p.at, major: mul(p.x, r0) }
        // Gốc nằm ngay đỉnh nón: dời lên để có bán kính khác 0.
        const h = Math.max(...points().map(q => dot(sub(q, p.at), p.z)))
        return { ...base, center: add(p.at, mul(p.z, h)), major: mul(p.x, r0 + h * Math.tan(angle)) }
      }
      case 'SPHERICAL_SURFACE': {
        const p = place(args[1])
        return { kind: 'sphere', center: p.at, radius: args[2] as number, u: p.x, pole: p.z }
      }
      case 'TOROIDAL_SURFACE': {
        const p = place(args[1])
        return { kind: 'torus', center: p.at, normal: p.z, major: args[2] as number, minor: args[3] as number, u: p.x }
      }
      case 'SURFACE_OF_LINEAR_EXTRUSION':
        return extruded(curve(args[1]), dir(only(args[2], 'VECTOR')[1]), points())
      case 'SURFACE_OF_REVOLUTION': {
        const [, at, z] = only(args[2], 'AXIS1_PLACEMENT')
        return revolved(curve(args[1]), point(at), dir(z))
      }
    }
    if (r.has('B_SPLINE_SURFACE_WITH_KNOTS')) {
      const plain = r.get('B_SPLINE_SURFACE_WITH_KNOTS')!
      const base = r.get('B_SPLINE_SURFACE')
      const [du, dv, grid] = base ?? plain.slice(1)
      const [mu, mv, ku, kv] = base ? plain : plain.slice(8)
      const cells = grid as Arg[][]
      // STEP xếp theo u trước, ACIS xếp theo v trước.
      const flat = <T>(g: Arg[][], read: (x: Arg) => T) => g[0].flatMap((_, j) => g.map(line => read(line[j])))
      const weights = r.get('RATIONAL_B_SPLINE_SURFACE')?.[0] as Arg[][] | undefined
      return {
        kind: 'nurbs', du: du as number, dv: dv as number, ku: knotsOf(mu, ku), kv: knotsOf(mv, kv),
        points: flat(cells, point), weights: weights && flat(weights, x => x as number)
      }
    }
    throw new UnsupportedShape(`Chưa chuyển được mặt ${[...r.keys()].join('+')}.`)
  }

  const faceOf = memo((a): Face => {
    const [, bounds, on, same] = only(a, 'ADVANCED_FACE')
    const uses: { c: Coedge; ref: Arg }[][] = []
    let lone: Vertex | undefined
    for (const b of bounds as Arg[]) {
      const [, loop, forward] = row(b).get('FACE_BOUND') ?? only(b, 'FACE_OUTER_BOUND')
      const r = row(loop)
      if (r.has('VERTEX_LOOP')) {
        lone = vertex(r.get('VERTEX_LOOP')![1])
        continue
      }
      const list = (only(loop, 'EDGE_LOOP')[1] as Arg[]).map(o => {
        const [, , , e, same] = only(o, 'ORIENTED_EDGE')
        return { ref: e, c: { edge: edge(e), reversed: (same === 'T') !== (forward === 'T') } as Coedge }
      })
      uses.push(forward === 'T' ? list : list.reverse())
    }
    const all = uses.flat()
    const surface = surfaceOf(on, () => all.flatMap(u => edgePoints(u.c.edge)))
    // Mặt khép kín của OpenCascade có đường nối, đi qua hai lần ngược chiều nhau. ACIS không dùng đường nối.
    const seams = new Set(all.filter(u => all.some(v => v !== u && v.c.edge === u.c.edge)).map(u => u.c.edge))
    const kept = uses.map(list => list.filter(u => !seams.has(u.c.edge)))
    if (surface.kind === 'nurbs') {
      const turned = row(on).has('SURFACE_OF_REVOLUTION')
      for (const u of kept.flat()) {
        const p = pcurveOn(u.ref, on)
        u.c.pcurve = p && turned ? byQuarter(p) : p
      }
    }
    const loops = kept.flatMap(list => rings(list.map(u => u.c)))

    if (surface.kind === 'cone' && surface.sin) {
      // Đỉnh nón chỉ còn chạm vào đường nối đã bỏ, phải giữ lại bằng một vòng suy biến.
      const used = new Set(loops.flat().flatMap(c => [c.edge.from, c.edge.to]))
      const tips = new Set([...seams].flatMap(e => [e.from, e.to]).concat(lone ?? []))
      for (const v of tips) {
        const h = dot(sub(v.at, surface.center), surface.normal)
        const r = len(surface.major) + (h * surface.sin) / surface.cos
        if (!used.has(v) && Math.abs(r) < 1e-6 * Math.max(1, len(surface.major))) loops.push([{ edge: { from: v, to: v, reversed: false }, reversed: false }])
      }
    }
    if (!loops.length && surface.kind !== 'sphere' && surface.kind !== 'torus') throw new UnsupportedShape('Chưa ghi được mặt cong khép kín không có biên.')
    return { surface, reversed: same !== 'T', loops }
  })

  const shell = (a: Arg): Face[] => {
    const r = row(a)
    if (r.has('ORIENTED_CLOSED_SHELL')) {
      const [, , inner, same] = r.get('ORIENTED_CLOSED_SHELL')!
      const faces = shell(inner)
      return same === 'T' ? faces : faces.map(flipped)
    }
    return ((r.get('CLOSED_SHELL') ?? only(a, 'OPEN_SHELL'))[1] as Arg[]).map(faceOf)
  }

  const lumps: Lump[] = []
  for (const r of rows.values()) {
    const solid = r.get('MANIFOLD_SOLID_BREP')
    if (solid) lumps.push([shell(solid[1])])
    const hollow = r.get('BREP_WITH_VOIDS')
    if (hollow) lumps.push([shell(hollow[1]), ...(hollow[2] as Arg[]).map(shell)])
  }
  if (lumps.length) return { lumps }
  for (const r of rows.values()) {
    const sheet = r.get('SHELL_BASED_SURFACE_MODEL')
    if (sheet) lumps.push(...(sheet[1] as Arg[]).map(s => [shell(s)]))
  }
  return { lumps, sheet: true }
}

const flipped = (f: Face): Face => ({
  ...f,
  reversed: !f.reversed,
  loops: f.loops.map(l => [...l].reverse().map(c => ({ ...c, reversed: !c.reversed })))
})

/** Ghép các cạnh còn lại thành những vòng kín, theo thứ tự đi ban đầu. */
function rings(list: Coedge[]): Coedge[][] {
  const left = [...list]
  const out: Coedge[][] = []
  while (left.length) {
    const ring = [left.shift()!]
    let at = 0
    while (endOf(ring[ring.length - 1]) !== startOf(ring[0])) {
      const end = endOf(ring[ring.length - 1])
      let next = left.findIndex((c, i) => i >= at && startOf(c) === end)
      if (next < 0) next = left.findIndex(c => startOf(c) === end)
      if (next < 0) throw new UnsupportedShape('Khối có vòng cạnh bị hở.')
      ring.push(left.splice(next, 1)[0])
      at = next
    }
    out.push(ring)
  }
  return out
}

/** Mặt do một đường quét thẳng theo hướng d. Tham số u, v giữ như của STEP để pcurve vẫn dùng được. */
function extruded(c: Curve, d: Vec, points: Vec[]): Surface {
  if (c.kind === 'line') return { kind: 'plane', at: c.at, normal: unit(cross(c.dir, d)), u: c.dir }
  if (c.kind === 'ellipse' && len(cross(c.normal, d)) < 1e-9) {
    const same = dot(c.normal, d) > 0
    // Pháp tuyến STEP là tiếp tuyến × d; quét ngược chiều quay của elip thì hướng vào trong.
    return { kind: 'cone', center: c.center, normal: c.normal, major: c.major, ratio: c.ratio, sin: 0, cos: same ? 1 : -1 }
  }
  if (c.kind !== 'nurbs') throw new UnsupportedShape('Chưa ghi được mặt trụ xiên có đáy tròn.')
  // Đường gốc luôn phẳng, nên độ cao dọc theo d tính được từ mặt phẳng chứa nó.
  const n = planeOf(c) ?? d
  const k = dot(n, d)
  if (Math.abs(k) < 1e-9) throw new UnsupportedShape('Hướng đùn nằm trong mặt phẳng của hình.')
  const vs = points.map(p => dot(sub(p, c.points[0]), n) / k)
  const lo = Math.min(...vs)
  const hi = Math.max(...vs)
  return {
    kind: 'nurbs', du: c.degree, dv: 1, ku: c.knots, kv: [lo, lo, hi, hi],
    points: [lo, hi].flatMap(v => c.points.map(p => add(p, mul(d, v)))),
    weights: c.weights && [...c.weights, ...c.weights]
  }
}

function planeOf(c: Nurbs): Vec | undefined {
  let best: Vec = [0, 0, 0]
  for (let i = 1; i + 1 < c.points.length; i++) {
    const n = cross(sub(c.points[i], c.points[0]), sub(c.points[i + 1], c.points[0]))
    if (len(n) > len(best)) best = n
  }
  return len(best) > 1e-9 * gap(c.points[0], c.points[c.points.length - 1]) ** 2 + 1e-14 ? unit(best) : undefined
}

/** Mặt tròn xoay của một đường spline: u quay trọn vòng, v chạy theo đường. */
function revolved(c: Curve, at: Vec, axis: Vec): Surface {
  const n = toNurbs(c)
  const h = Math.SQRT1_2
  const points: Vec[] = []
  const weights: number[] = []
  n.points.forEach((p, j) => {
    const foot = add(at, mul(axis, dot(sub(p, at), axis)))
    const x = sub(p, foot)
    const y = cross(axis, x)
    const w = n.weights?.[j] ?? 1
    const ring: [number, number, number][] = [[1, 0, 1], [1, 1, h], [0, 1, 1], [-1, 1, h], [-1, 0, 1], [-1, -1, h], [0, -1, 1], [1, -1, h], [1, 0, 1]]
    for (const [a, b, k] of ring) {
      points.push(add(foot, add(mul(x, a), mul(y, b))))
      weights.push(w * k)
    }
  })
  const q = Math.PI / 2
  return { kind: 'nurbs', du: 2, dv: n.degree, ku: [0, 0, 0, q, q, 2 * q, 2 * q, 3 * q, 3 * q, 4 * q, 4 * q, 4 * q], kv: n.knots, points, weights }
}

/** Góc quay (STEP) đổi sang tham số của cung tròn bậc hai hữu tỉ mà revolved() dùng. */
function quarterParam(angle: number) {
  const q = Math.PI / 2
  const base = Math.floor(angle / q + 1e-12) * q
  const goal = angle - base
  let lo = 0
  let hi = 1
  for (let i = 0; i < 60; i++) {
    const t = (lo + hi) / 2
    const cross = Math.SQRT2 * t * (1 - t)
    if (Math.atan2(t * t + cross, (1 - t) ** 2 + cross) < goal) lo = t
    else hi = t
  }
  return base + ((lo + hi) / 2) * q
}

function byQuarter(p: Pcurve): Pcurve {
  const us = p.points.map(q => q[0])
  if (Math.max(...us) - Math.min(...us) < 1e-9) return { ...p, points: p.points.map(q => [quarterParam(q[0]), q[1]] as const) }
  // Không còn là đường thẳng, nên nối các mẫu bằng cung bậc ba trơn (Hermite).
  const t0 = p.knots[0]
  const t1 = p.knots[p.knots.length - 1]
  const n = 32
  const h = (t1 - t0) / n
  const at = (t: number) => {
    const [u, v] = nurbsPoint(p.degree, p.knots, p.points, p.weights, t)
    return [quarterParam(u), v]
  }
  const points: [number, number][] = []
  const knots: number[] = []
  for (let i = 0; i <= n; i++) {
    const t = t0 + h * i
    const here = at(t)
    const a = at(Math.max(t0, t - h * 1e-3))
    const b = at(Math.min(t1, t + h * 1e-3))
    const span = Math.min(t1, t + h * 1e-3) - Math.max(t0, t - h * 1e-3)
    const slope = [0, 1].map(k => ((b[k] - a[k]) / span) * (h / 3))
    if (i) points.push([here[0] - slope[0], here[1] - slope[1]])
    if (!i || i === n) points.push([here[0], here[1]])
    if (i < n) points.push([here[0] + slope[0], here[1] + slope[1]])
    knots.push(...Array<number>(i && i < n ? 2 : 4).fill(t))
  }
  return { degree: 3, knots, points }
}

function toNurbs(c: Curve): Nurbs {
  if (c.kind === 'nurbs') return c
  throw new UnsupportedShape('Chưa ghi được mặt tròn xoay của đường này.')
}

/** Dùng trong kiểm thử: điểm trên mặt spline. */
export function surfacePoint(s: Extract<Surface, { kind: 'nurbs' }>, u: number, v: number): Vec {
  const nu = s.ku.length - s.du - 1
  const nv = s.kv.length - s.dv - 1
  const rowsV = Array.from({ length: nv }, (_, j) => {
    const line = s.points.slice(j * nu, (j + 1) * nu)
    const w = s.weights?.slice(j * nu, (j + 1) * nu)
    const p = nurbsPoint(s.du, s.ku, line, w, u)
    const k = w ? nurbsPoint(s.du, s.ku, w.map(x => [x]), undefined, u)[0] : 1
    return { p, k }
  })
  return nurbsPoint(s.dv, s.kv, rowsV.map(r => r.p), s.weights && rowsV.map(r => r.k), v) as unknown as Vec
}
