import { type Brep, type Curve, type Edge, edgePoints, type Face, facesOf, type Nurbs, packKnots, startOf, type Surface, UnsupportedShape, type Vertex } from './brep.ts'
import { coneSpline } from './patch.ts'
import { add, cross, len, mul, neg, unit, type Vec } from './vec.ts'

const real = (n: number) => {
  if (!Number.isFinite(n)) throw new UnsupportedShape('Khối có số đo không hợp lệ.')
  const s = String(n)
  return /[.]/.test(s) ? s.replace('e', 'E') : /e/.test(s) ? s.replace('e', '.E') : s + '.'
}
const list = (items: readonly (string | number)[]) => `(${items.join(',')})`
const bool = (b: boolean) => (b ? '.T.' : '.F.')

/** Ghi khối ra STEP để giao cho OpenCascade. */
export function writeStep(brep: Brep): string {
  const lines: string[] = []
  const put = (text: string) => `#${lines.push(text)}`
  const point = (p: Vec) => put(`CARTESIAN_POINT('',${list(p.map(real))})`)
  const dir = (v: Vec) => put(`DIRECTION('',${list(unit(v).map(real))})`)
  const place = (at: Vec, z: Vec, x: Vec) => put(`AXIS2_PLACEMENT_3D('',${point(at)},${dir(z)},${dir(x)})`)
  const vector = (v: Vec) => put(`VECTOR('',${dir(v)},1.)`)
  const memo = <K extends object>(make: (k: K) => string) => {
    const known = new Map<K, string>()
    return (k: K) => {
      if (!known.has(k)) known.set(k, make(k))
      return known.get(k)!
    }
  }
  const spline = (knots: number[]) => {
    const pairs = packKnots(knots)
    return [list(pairs.map(p => p[1])), list(pairs.map(p => real(p[0])))]
  }

  function nurbs(c: Nurbs) {
    const points = list(c.points.map(point))
    const [mult, knots] = spline(c.knots)
    if (!c.weights) return put(`B_SPLINE_CURVE_WITH_KNOTS('',${c.degree},${points},.UNSPECIFIED.,.F.,.F.,${mult},${knots},.UNSPECIFIED.)`)
    return put(
      `(BOUNDED_CURVE()B_SPLINE_CURVE(${c.degree},${points},.UNSPECIFIED.,.F.,.F.)B_SPLINE_CURVE_WITH_KNOTS(${mult},${knots},.UNSPECIFIED.)` +
        `CURVE()GEOMETRIC_REPRESENTATION_ITEM()RATIONAL_B_SPLINE_CURVE(${list(c.weights.map(real))})REPRESENTATION_ITEM(''))`
    )
  }

  function ellipse(center: Vec, normal: Vec, major: Vec, ratio: number) {
    // OpenCascade đòi bán trục thứ nhất không nhỏ hơn bán trục thứ hai.
    if (ratio > 1) return ellipse(center, normal, mul(cross(normal, major), ratio), 1 / ratio)
    const at = place(center, normal, major)
    const r = len(major)
    return Math.abs(ratio - 1) < 1e-10 ? put(`CIRCLE('',${at},${real(r)})`) : put(`ELLIPSE('',${at},${real(r)},${real(r * ratio)})`)
  }

  const curve = memo((c: Curve): string => {
    if (c.kind === 'line') return put(`LINE('',${point(c.at)},${vector(c.dir)})`)
    if (c.kind === 'nurbs') return nurbs(c)
    return ellipse(c.center, c.normal, c.major, c.ratio)
  })

  /** Mã của mặt và việc pháp tuyến STEP có cùng chiều với pháp tuyến ACIS không. */
  function surface(s: Surface, points: () => Vec[]): [string, boolean] {
    switch (s.kind) {
      case 'plane':
        return [put(`PLANE('',${place(s.at, s.normal, s.u)})`), true]
      case 'cone': {
        const r = len(s.major)
        const outward = s.cos > 0
        const slope = Math.abs(s.sin) < 1e-11 ? 0 : s.sin / s.cos
        if (Math.abs(s.ratio - 1) > 1e-10) {
          if (slope) return surface(coneSpline(s, points()), points)
          return [put(`SURFACE_OF_LINEAR_EXTRUSION('',${ellipse(s.center, s.normal, s.major, s.ratio)},${vector(s.normal)})`), outward]
        }
        if (!slope) return [put(`CYLINDRICAL_SURFACE('',${place(s.center, s.normal, s.major)},${real(r)})`), outward]
        // STEP chỉ nhận góc dương, nên nón thu nhỏ theo trục thì quay ngược trục.
        const axis = slope > 0 ? s.normal : neg(s.normal)
        return [put(`CONICAL_SURFACE('',${place(s.center, axis, s.major)},${real(r)},${real(Math.atan(Math.abs(slope)))})`), outward]
      }
      case 'sphere':
        return [put(`SPHERICAL_SURFACE('',${place(s.center, s.pole, s.u)},${real(Math.abs(s.radius))})`), s.radius > 0]
      case 'torus':
        if (s.major <= 0) throw new UnsupportedShape('Chưa hỗ trợ mặt xuyến tự cắt.')
        return [put(`TOROIDAL_SURFACE('',${place(s.center, s.normal, s.u)},${real(s.major)},${real(Math.abs(s.minor))})`), s.minor > 0]
      case 'nurbs': {
        const nu = s.ku.length - s.du - 1
        const nv = s.kv.length - s.dv - 1
        const grid = <T>(items: T[], show: (t: T) => string) =>
          list(Array.from({ length: nu }, (_, i) => list(Array.from({ length: nv }, (_, j) => show(items[j * nu + i])))))
        const points = grid(s.points, point)
        const [mu, ku] = spline(s.ku)
        const [mv, kv] = spline(s.kv)
        const id = s.weights
          ? put(
              `(BOUNDED_SURFACE()B_SPLINE_SURFACE(${s.du},${s.dv},${points},.UNSPECIFIED.,.F.,.F.,.F.)B_SPLINE_SURFACE_WITH_KNOTS(${mu},${mv},${ku},${kv},.UNSPECIFIED.)` +
                `GEOMETRIC_REPRESENTATION_ITEM()RATIONAL_B_SPLINE_SURFACE(${grid(s.weights, real)})REPRESENTATION_ITEM('')SURFACE())`
            )
          : put(`B_SPLINE_SURFACE_WITH_KNOTS('',${s.du},${s.dv},${points},.UNSPECIFIED.,.F.,.F.,.F.,${mu},${mv},${ku},${kv},.UNSPECIFIED.)`)
        return [id, !s.flip]
      }
    }
  }

  const vertex = memo((v: Vertex) => put(`VERTEX_POINT('',${point(v.at)})`))
  const edge = memo((e: Edge) => put(`EDGE_CURVE('',${vertex(e.from)},${vertex(e.to)},${curve(e.curve!)},${bool(!e.reversed)})`))

  function face(f: Face) {
    const [on, same] = surface(f.surface, () => f.loops.flat().flatMap(c => (c.edge.curve ? edgePoints(c.edge) : [c.edge.from.at])))
    const bounds = f.loops.map((loop, i) => {
      const real = loop.filter(c => c.edge.curve)
      const id = real.length
        ? put(`EDGE_LOOP('',${list(real.map(c => put(`ORIENTED_EDGE('',*,*,${edge(c.edge)},${bool(!c.reversed)})`)))})`)
        : put(`VERTEX_LOOP('',${vertex(startOf(loop[0]))})`)
      return put(`${i ? 'FACE_BOUND' : 'FACE_OUTER_BOUND'}('',${id},.T.)`)
    })
    if (!bounds.length) {
      // Mặt cầu, mặt xuyến trọn vẹn không có biên; STEP ghi bằng một điểm bất kỳ trên mặt.
      const s = f.surface
      const at =
        s.kind === 'sphere' ? add(s.center, mul(s.pole, Math.abs(s.radius))) : s.kind === 'torus' ? add(s.center, mul(s.u, s.major + Math.abs(s.minor))) : undefined
      if (!at) throw new UnsupportedShape('Khối có mặt không có đường biên.')
      bounds.push(put(`FACE_BOUND('',${put(`VERTEX_LOOP('',${put(`VERTEX_POINT('',${point(at)})`)})`)},.T.)`))
    }
    return put(`ADVANCED_FACE('',${list(bounds)},${on},${bool(same !== f.reversed)})`)
  }

  const product = [
    `APPLICATION_CONTEXT('core data for automotive mechanical design processes')`,
    `APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#1)`,
    `PRODUCT_CONTEXT('',#1,'mechanical')`,
    `PRODUCT('solid','solid','',(#3))`,
    `PRODUCT_DEFINITION_FORMATION('','',#4)`,
    `PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design')`,
    `PRODUCT_DEFINITION('design','',#5,#6)`,
    `PRODUCT_DEFINITION_SHAPE('','',#7)`,
    `(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))`,
    `(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))`,
    `(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())`,
    `UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),#9,'distance_accuracy_value','')`,
    `(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#12))GLOBAL_UNIT_ASSIGNED_CONTEXT((#9,#10,#11))REPRESENTATION_CONTEXT('',''))`
  ]
  product.forEach(put)

  let shape: string
  if (brep.sheet) {
    const shells = brep.lumps.flat().map(faces => put(`OPEN_SHELL('',${list(faces.map(face))})`))
    shape = put(`MANIFOLD_SURFACE_SHAPE_REPRESENTATION('',(${put(`SHELL_BASED_SURFACE_MODEL('',${list(shells)})`)}),#13)`)
  } else {
    const solids = brep.lumps.map(([outer, ...voids]) => {
      const shell = (faces: Face[]) => put(`CLOSED_SHELL('',${list(faces.map(face))})`)
      const out = shell(outer)
      if (!voids.length) return put(`MANIFOLD_SOLID_BREP('',${out})`)
      return put(`BREP_WITH_VOIDS('',${out},${list(voids.map(v => put(`ORIENTED_CLOSED_SHELL('',*,${shell(v)},.T.)`)))})`)
    })
    shape = put(`ADVANCED_BREP_SHAPE_REPRESENTATION('',${list(solids)},#13)`)
  }
  put(`SHAPE_DEFINITION_REPRESENTATION(#8,${shape})`)

  if (!facesOf(brep).length) throw new UnsupportedShape('Khối không có mặt nào.')
  const data = lines.map((l, i) => `#${i + 1}=${l};`).join('\n')
  return (
    `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\n` +
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n${data}\nENDSEC;\nEND-ISO-10303-21;\n`
  )
}
