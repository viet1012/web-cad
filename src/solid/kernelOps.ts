import type { OpenCascadeInstance, TopoDS_Edge, TopoDS_Shape, TopoDS_Wire } from 'replicad-opencascadejs'

import { type Brep, type Edge, edgePoints, edgesOf, type Face, facesOf, packKnots, startOf, transformBrep, UnsupportedShape } from './brep.ts'
import { type Drawing, type Flat, type Stroke, tidyDrawing } from './flat.ts'
import { cutCircles, splined } from './patch.ts'
import { isPlate, samePlane, uprightPlate } from './plate.ts'
import { cone, sphere } from './primitives.ts'
import { offsetRound, roundOf } from './round.ts'
import { readStep } from './stepRead.ts'
import { writeStep } from './stepWrite.ts'
import { add, anyNormalTo, cross, dot, gap, len, type Motion, move, mul, neg, sub, turn, unit, type Vec } from './vec.ts'

export interface Mesh {
  /** Mỗi mặt một nhóm tam giác riêng để cạnh hiện sắc nét. */
  faces: { points: Vec[]; triangles: [number, number, number][] }[]
}
export interface Mass {
  volume: number
  area: number
  center: Vec
  min: Vec
  max: Vec
}

export type SolidRequest =
  | { op: 'extrude'; profiles: Brep[]; vector: Vec; taper?: number }
  | { op: 'revolve'; profiles: Brep[]; at: Vec; axis: Vec; angle: number }
  | { op: 'sweep'; profile: Brep; path: Edge[] }
  | { op: 'loft'; sections: Brep[]; ruled: boolean }
  | { op: 'union'; bodies: Brep[] }
  | { op: 'subtract'; bodies: Brep[]; tools: Brep[] }
  | { op: 'intersect'; bodies: Brep[] }
  | { op: 'slice'; bodies: Brep[]; at: Vec; normal: Vec }
  /** Cạnh được chỉ bằng một điểm nằm giữa cạnh. */
  | { op: 'fillet'; body: Brep; edges: Vec[]; radius: number }
  | { op: 'chamfer'; body: Brep; edges: Vec[]; distance: number }
  /** Mặt được chỉ bằng một điểm nằm trên mặt. */
  | { op: 'shell'; body: Brep; open: Vec[]; thickness: number }
  | { op: 'presspull'; body: Brep; face: Vec; distance: number }
  /** Co giãn khác nhau theo từng hướng. */
  | { op: 'stretch'; body: Brep; motion: Motion }
  /** Chiếu vuông góc ra bản vẽ 2D. `toward` chỉ từ vật về phía mắt, `right` là hướng ngang trên giấy. */
  | { op: 'project'; bodies: Brep[]; views: { toward: Vec; right: Vec }[] }
  | { op: 'mesh'; bodies: Brep[] }
  | { op: 'mass'; bodies: Brep[] }

export interface Made {
  brep: Brep
  mesh: Mesh
}
export interface SolidReply {
  solids?: Made[]
  meshes?: Mesh[]
  mass?: Mass
  drawings?: Drawing[]
}

/** Lỗi do hình đưa vào, câu chữ hiện thẳng cho người dùng. */
export class SolidError extends Error {}

const FAILED = {
  extrude: 'The profile cannot be extruded this way.',
  revolve: 'The profile cannot be revolved around this axis.',
  sweep: 'The profile cannot be swept along this path. Try a smaller profile or a smoother path.',
  loft: 'These sections cannot be joined into a solid.',
  union: 'These solids cannot be joined.',
  subtract: 'These solids cannot be subtracted.',
  intersect: 'These solids cannot be intersected.',
  slice: 'The solids cannot be sliced here.',
  fillet: 'The radius does not fit these edges. Try a smaller radius.',
  chamfer: 'The distance does not fit these edges. Try a smaller distance.',
  shell: 'The wall thickness does not fit this solid. Try a smaller value.',
  presspull: 'The face cannot be moved by this distance.',
  stretch: 'The solid cannot be stretched this way.',
  project: 'These solids cannot be projected.',
  mesh: 'The solid cannot be displayed.',
  mass: 'The solid cannot be measured.'
} as const

const shift = (d: Vec) => ({ x: [1, 0, 0] as Vec, y: [0, 1, 0] as Vec, z: [0, 0, 1] as Vec, t: d })

/** Bộ lệnh dựng khối, chạy trên một bản OpenCascade đã nạp. */
export function solidKernel(oc: OpenCascadeInstance) {
  // Đối tượng của OpenCascade nằm ngoài tầm dọn rác của JavaScript, phải tự xoá sau mỗi lệnh.
  let bin: { delete(): void }[] = []
  const use = <T extends { delete(): void }>(o: T): T => {
    bin.push(o)
    return o
  }
  const progress = () => use(new oc.Message_ProgressRange())
  const pnt = (p: Vec) => use(new oc.gp_Pnt(...(p as [number, number, number])))
  const dir = (v: Vec) => use(new oc.gp_Dir(...(unit(v) as [number, number, number])))
  const kind = oc.TopAbs_ShapeEnum

  const each = (s: TopoDS_Shape, what: (typeof kind)[keyof typeof kind]) => {
    const out: TopoDS_Shape[] = []
    for (const ex = use(new oc.TopExp_Explorer(s, what)); ex.More(); ex.Next()) {
      const found = use(ex.Current())
      if (!out.some(o => o.IsSame(found))) out.push(found)
    }
    return out
  }
  const listOf = (shapes: TopoDS_Shape[]) => {
    const list = use(new oc.NCollection_List_TopoDS_Shape())
    for (const s of shapes) list.Append(s)
    return list
  }
  /** Phép đo nhanh lệch cỡ 1e-4 với mặt spline hữu tỉ; cần so sánh kỹ thì truyền sai số. */
  const volume = (s: TopoDS_Shape, error?: number) => {
    const g = use(new oc.GProp_GProps())
    if (error) oc.BRepGProp.VolumeProperties(s, g, error, false, false)
    else oc.BRepGProp.VolumeProperties(s, g, false, false, false)
    return g.Mass()
  }

  function load(b: Brep): TopoDS_Shape {
    oc.FS.writeFile('/in.stp', writeStep(b))
    const reader = use(new oc.STEPControl_Reader())
    reader.ReadFile('/in.stp')
    reader.TransferRoots(progress())
    const s = use(reader.OneShape())
    if (s.IsNull()) throw new UnsupportedShape('This solid cannot be read by the 3D engine.')
    return s
  }
  function save(s: TopoDS_Shape): Brep {
    const writer = use(new oc.STEPControl_Writer())
    writer.Transfer(s, oc.STEPControl_StepModelType.STEPControl_AsIs, true, progress())
    writer.Write('/out.stp')
    return readStep(oc.FS.readFile('/out.stp', { encoding: 'utf8' }) as string)
  }

  function mesh(s: TopoDS_Shape): Mesh {
    const box = use(new oc.Bnd_Box())
    oc.BRepBndLib.Add(s, box, false)
    const size = Math.hypot(box.GetXMax() - box.GetXMin(), box.GetYMax() - box.GetYMin(), box.GetZMax() - box.GetZMin())
    const m = use(oc.ReplicadMeshExtractor.extract(s, Math.max(size * 5e-4, 1e-6), 0.2, true))
    const memory = oc.wasmMemory.buffer
    const points = new Float32Array(memory, m.getVerticesPtr(), m.getVerticesSize())
    const triangles = new Uint32Array(memory, m.getTrianglesPtr(), m.getTrianglesSize())
    const groups = new Int32Array(memory, m.getFaceGroupsPtr(), m.getFaceGroupsSize())
    const faces: Mesh['faces'] = []
    for (let g = 0; g < groups.length; g += 3) {
      const local = new Map<number, number>()
      const face: Mesh['faces'][0] = { points: [], triangles: [] }
      const at = (i: number) => {
        if (!local.has(i)) {
          local.set(i, face.points.length)
          face.points.push([points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])
        }
        return local.get(i)!
      }
      for (let i = groups[g]; i < groups[g] + groups[g + 1]; i += 3) face.triangles.push([at(triangles[i]), at(triangles[i + 1]), at(triangles[i + 2])])
      faces.push(face)
    }
    return { faces }
  }

  const compound = (shapes: TopoDS_Shape[]) => {
    if (shapes.length === 1) return shapes[0]
    const c = use(new oc.TopoDS_Compound())
    const builder = use(new oc.TopoDS_Builder())
    builder.MakeCompound(c)
    for (const s of shapes) builder.Add(c, s)
    return c as TopoDS_Shape
  }

  /** Gộp mặt đồng phẳng, kiểm tra khối có khép kín và hợp lệ không. */
  function tidy(s: TopoDS_Shape, merge = false): TopoDS_Shape {
    if (s.IsNull()) throw new Error('rỗng')
    let done = s
    if (merge) {
      const unify = use(new oc.ShapeUpgrade_UnifySameDomain(s, true, true, false))
      unify.Build()
      done = use(unify.Shape())
    }
    const solids = each(done, kind.TopAbs_SOLID).map(x => {
      const v = volume(x)
      if (Math.abs(v) < 1e-12) throw new Error('thể tích bằng 0')
      return v < 0 ? use(x.Reversed()) : x
    })
    if (!solids.length) throw new Error('không có khối')
    const valid = (x: TopoDS_Shape) => use(new oc.BRepCheck_Analyzer(x, true, false, false)).IsValid()
    const all = compound(solids)
    if (valid(all)) return all
    // Mặt NURBS trong file có khi khớp cạnh hơi lỏng; chỉnh lại dung sai là đủ, miễn thể tích không đổi.
    const mended = compound(
      solids.map(x => {
        const fix = use(new oc.ShapeFix_Solid(use(oc.TopoDS.Solid(x))))
        fix.Perform(progress())
        return use(fix.Solid())
      })
    )
    if (each(mended, kind.TopAbs_SOLID).length !== solids.length || !valid(mended) || Math.abs(volume(mended) - volume(all)) > 1e-6 * volume(all)) throw new Error('khối không hợp lệ')
    return mended
  }

  function combine(what: 'BRepAlgoAPI_Fuse' | 'BRepAlgoAPI_Cut' | 'BRepAlgoAPI_Common', a: TopoDS_Shape[], b: TopoDS_Shape[]) {
    const op = use(new oc[what]())
    op.SetArguments(listOf(a))
    op.SetTools(listOf(b))
    op.SetNonDestructive(true)
    op.Build(progress())
    if (!op.IsDone()) throw new Error(what)
    return use(op.Shape())
  }
  const fuse = (shapes: TopoDS_Shape[]) => (shapes.length > 1 ? combine('BRepAlgoAPI_Fuse', shapes.slice(0, 1), shapes.slice(1)) : shapes[0])

  /** Cộng, trừ, giao các tấm phẳng. Trả về undefined nếu không còn gì. */
  function plates(op: 'union' | 'subtract' | 'intersect', bodies: Brep[], tools: Brep[] = []): TopoDS_Shape | undefined {
    const all = [...bodies, ...tools]
    if (!all.every(isPlate)) throw new SolidError('Select only regions, or only 3D solids.')
    if (!samePlane(all)) throw new SolidError('The regions must lie in the same plane.')
    const faces = (list: Brep[]) => list.map(b => each(load(b), kind.TopAbs_FACE))
    const [first, ...rest] = faces(bodies)
    const joined =
      op === 'subtract' ? combine('BRepAlgoAPI_Cut', first, faces(tools).flat())
      : op === 'intersect' ? rest.reduce((a, b) => combine('BRepAlgoAPI_Common', each(a, kind.TopAbs_FACE), b), compound(first))
      : combine('BRepAlgoAPI_Fuse', first.slice(0, 1), [...first.slice(1), ...rest.flat()])
    const left = each(joined, kind.TopAbs_FACE)
    if (!left.length) return undefined
    const unify = use(new oc.ShapeUpgrade_UnifySameDomain(compound(left), true, true, false))
    unify.Build()
    const done = compound(each(use(unify.Shape()), kind.TopAbs_FACE))
    if (!use(new oc.BRepCheck_Analyzer(done, true, false, false)).IsValid()) throw new Error('region')
    return done
  }

  const facesIn = (profiles: Brep[]) => profiles.flatMap(p => each(load(p), kind.TopAbs_FACE))
  const wiresOf = (s: TopoDS_Shape) => each(s, kind.TopAbs_WIRE).map(w => use(oc.TopoDS.Wire(w)))

  function closest(shapes: TopoDS_Shape[], p: Vec, limit: number) {
    const v = use(use(new oc.BRepBuilderAPI_MakeVertex(pnt(p))).Vertex())
    let best: TopoDS_Shape | undefined
    let far = limit
    for (const s of shapes) {
      const d = use(new oc.BRepExtrema_DistShapeShape(v, s))
      if (d.IsDone() && d.Value() < far) {
        far = d.Value()
        best = s
      }
    }
    if (!best) throw new SolidError('That edge or face could not be found on the solid.')
    return best
  }

  function pathWire(path: Edge[]): TopoDS_Wire {
    const wire = use(new oc.BRepBuilderAPI_MakeWire())
    for (const e of path) {
      wire.Add(pathEdge(e))
      if (!wire.IsDone()) throw new SolidError('The path must be one connected curve.')
    }
    return use(wire.Wire())
  }
  function pathEdge(e: Edge): TopoDS_Edge {
    const c = e.curve!
    if (c.kind === 'line') return use(use(new oc.BRepBuilderAPI_MakeEdge(pnt(e.from.at), pnt(e.to.at))).Edge())
    if (c.kind === 'ellipse') {
      const big = c.ratio > 1
      const major = big ? mul(cross(c.normal, c.major), c.ratio) : c.major
      const axes = use(new oc.gp_Ax2(pnt(c.center), dir(c.normal), dir(major)))
      const r = len(major)
      const [a, b] = e.reversed ? [e.to, e.from] : [e.from, e.to]
      const round = Math.abs(c.ratio - 1) < 1e-10
      const conic = round ? use(new oc.gp_Circ(axes, r)) : use(new oc.gp_Elips(axes, r, big ? r / c.ratio : r * c.ratio))
      const make = a === b ? new oc.BRepBuilderAPI_MakeEdge(conic as never) : new oc.BRepBuilderAPI_MakeEdge(conic as never, pnt(a.at), pnt(b.at))
      return use(use(make).Edge())
    }
    const poles = use(new oc.NCollection_Array1_gp_Pnt(1, c.points.length))
    c.points.forEach((p, i) => poles.SetValue(i + 1, pnt(p)))
    const pairs = packKnots(c.knots)
    const knots = use(new oc.NCollection_Array1_double(1, pairs.length))
    const mults = use(new oc.NCollection_Array1_int(1, pairs.length))
    pairs.forEach(([k, n], i) => {
      knots.SetValue(i + 1, k)
      mults.SetValue(i + 1, n)
    })
    let spline
    if (c.weights) {
      const weights = use(new oc.NCollection_Array1_double(1, c.weights.length))
      c.weights.forEach((w, i) => weights.SetValue(i + 1, w))
      spline = use(new oc.Geom_BSplineCurve(poles, weights, knots, mults, c.degree, false, true))
    } else spline = use(new oc.Geom_BSplineCurve(poles, knots, mults, c.degree, false))
    return use(use(new oc.BRepBuilderAPI_MakeEdge(spline)).Edge())
  }

  function run(r: SolidRequest): TopoDS_Shape[] {
    switch (r.op) {
      case 'extrude': {
        const v = use(new oc.gp_Vec(...(r.vector as [number, number, number])))
        return r.profiles.flatMap(p =>
          each(load(p), kind.TopAbs_FACE).map(face => {
            const prism = use(new oc.BRepPrimAPI_MakePrism(face, v, false, true))
            const body = use(prism.Shape())
            return tidy(r.taper ? tapered(body, p, r.vector, r.taper) : body)
          })
        )
      }
      case 'revolve': {
        const axis = use(new oc.gp_Ax1(pnt(r.at), dir(r.axis)))
        const full = Math.abs(r.angle) > Math.PI * 2 - 1e-9
        return facesIn(r.profiles).map(f => tidy(use(use(full ? new oc.BRepPrimAPI_MakeRevol(f, axis, false) : new oc.BRepPrimAPI_MakeRevol(f, axis, r.angle, false)).Shape())))
      }
      case 'sweep': {
        const spine = pathWire(r.path)
        const [outer, ...holes] = facesIn([r.profile]).flatMap(wiresOf).map(w => {
          const pipe = use(new oc.BRepOffsetAPI_MakePipeShell(spine))
          pipe.SetMode(false)
          pipe.SetTransitionMode(oc.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner)
          pipe.Add(w, false, false)
          pipe.Build(progress())
          if (!pipe.IsDone() || !pipe.MakeSolid()) throw new Error('pipe')
          return tidy(use(pipe.Shape()))
        })
        return [holes.length ? tidy(combine('BRepAlgoAPI_Cut', [outer], holes)) : outer]
      }
      case 'loft': {
        const [outer, ...holes] = matchedLoops(r.sections).map(sections => {
          const loft = use(new oc.BRepOffsetAPI_ThruSections(true, r.ruled, 1e-6))
          for (const s of sections) loft.AddWire(facesIn([s]).flatMap(wiresOf)[0])
          loft.Build(progress())
          return tidy(use(loft.Shape()))
        })
        if (!holes.length) return [outer]
        const made = tidy(combine('BRepAlgoAPI_Cut', [outer], holes))
        // Lỗ phải nằm gọn trong thân suốt chiều dài, nếu không kết quả bị thủng hoặc đứt.
        const left = volume(outer, 1e-6) - holes.reduce((v, h) => v + volume(h, 1e-6), 0)
        if (each(made, kind.TopAbs_SOLID).length !== 1 || Math.abs(volume(made, 1e-6) - left) > 1e-4 * volume(outer)) {
          throw new SolidError('A hole leaves the solid or meets another hole between the sections.')
        }
        return [made]
      }
      case 'union':
        if (r.bodies[0].sheet) return [plates('union', r.bodies)!]
        return [tidy(fuse(r.bodies.map(load)), true)]
      case 'subtract':
        return r.bodies.flatMap(b => {
          if (b.sheet) return plates('subtract', [b], r.tools) ?? []
          const cut = combine('BRepAlgoAPI_Cut', [load(b)], r.tools.map(load))
          return each(cut, kind.TopAbs_SOLID).length ? [tidy(cut, true)] : []
        })
      case 'intersect': {
        if (r.bodies[0].sheet) {
          const shared = plates('intersect', r.bodies)
          if (!shared) throw new SolidError('These regions do not overlap.')
          return [shared]
        }
        const [first, ...rest] = r.bodies.map(load)
        const common = rest.reduce((a, b) => combine('BRepAlgoAPI_Common', [a], [b]), first)
        if (!each(common, kind.TopAbs_SOLID).length) throw new SolidError('These solids do not overlap.')
        return [tidy(common, true)]
      }
      case 'slice': {
        const n = unit(r.normal)
        return r.bodies.flatMap(b => {
          const s = load(b)
          const half = (way: Vec) => {
            const plane = use(new oc.gp_Pln(pnt(r.at), dir(n)))
            const wall = use(use(new oc.BRepBuilderAPI_MakeFace(plane)).Face())
            const space = use(use(new oc.BRepPrimAPI_MakeHalfSpace(wall, pnt(add(r.at, way)))).Solid())
            const part = combine('BRepAlgoAPI_Common', [s], [space])
            return each(part, kind.TopAbs_SOLID).length ? [tidy(part)] : []
          }
          return [...half(n), ...half(neg(n))]
        })
      }
      case 'fillet':
      case 'chamfer': {
        const s = load(r.body)
        const edges = each(s, kind.TopAbs_EDGE)
        const op = use(r.op === 'fillet' ? new oc.BRepFilletAPI_MakeFillet(s) : new oc.BRepFilletAPI_MakeChamfer(s))
        const size = r.op === 'fillet' ? r.radius : r.distance
        const picked: TopoDS_Shape[] = []
        for (const p of r.edges) {
          const e = closest(edges, p, 1e-3)
          if (picked.some(o => o.IsSame(e))) continue
          picked.push(e)
          op.Add(size, use(oc.TopoDS.Edge(e)))
        }
        op.Build(progress())
        if (!op.IsDone()) throw new Error(r.op)
        return [tidy(use(op.Shape()))]
      }
      case 'shell': {
        const s = load(r.body)
        const faces = each(s, kind.TopAbs_FACE)
        const op = use(new oc.BRepOffsetAPI_MakeThickSolid())
        const mode = oc.BRepOffset_Mode.BRepOffset_Skin
        const join = oc.GeomAbs_JoinType.GeomAbs_Intersection
        op.MakeThickSolidByJoin(s, listOf(r.open.map(p => closest(faces, p, 1e-2))), -r.thickness, 1e-5, mode, false, false, join, false, progress())
        op.Build(progress())
        if (!op.IsDone()) throw new Error('shell')
        const made = tidy(use(op.Shape()))
        if (Math.abs(volume(made)) >= Math.abs(volume(s)) && r.thickness > 0) throw new Error('shell')
        return [made]
      }
      case 'presspull': {
        const s = load(r.body)
        const face = closest(each(s, kind.TopAbs_FACE), r.face, 1e-2)
        const flat = facesOf(save(face))[0]
        if (flat.surface.kind !== 'plane') return [resized(s, face, flat, r.distance)]
        const outward = flat.reversed ? neg(flat.surface.normal) : flat.surface.normal
        const v = mul(outward, r.distance)
        const prism = use(use(new oc.BRepPrimAPI_MakePrism(face, use(new oc.gp_Vec(v[0], v[1], v[2])), true, true)).Shape())
        const tool = tidy(prism)
        return [tidy(r.distance > 0 ? fuse([s, tool]) : combine('BRepAlgoAPI_Cut', [s], [tool]), true)]
      }
      case 'stretch':
        return [stretched(r.body, r.motion)]
      default:
        throw new Error('lệnh lạ')
    }
  }

  /** Đổi bán kính của một mặt trụ, nón hay cầu tròn đủ vòng, ví dụ nới rộng một lỗ. */
  function resized(s: TopoDS_Shape, face: TopoDS_Shape, f: Face, distance: number) {
    const round = roundOf(f.surface, f.reversed)
    if (!round) throw new SolidError('Only flat, cylindrical, conical and spherical faces can be moved.')
    const uv = oc.BRepTools.UVBounds(use(oc.TopoDS.Face(face)))
    if (uv.UMax - uv.UMin < Math.PI * 2 - 1e-6) throw new SolidError('Only round faces that go all the way around can be moved.')
    const points = mesh(face).faces.flatMap(m => m.points)
    const heights = points.map(p => dot(sub(p, round.at), round.axis))
    const span: [number, number] = [Math.min(...heights), Math.max(...heights)]
    const next = offsetRound(round, distance)
    if (!next || (round.kind !== 'sphere' && Math.min(...span.map(h => next.at0 + next.slope * h)) < 0)) {
      throw new SolidError('The radius would become zero or less.')
    }

    // Mỗi đầu của mặt tròn phải dừng ở một mặt phẳng; các mặt phẳng đó giới hạn phần thêm vào hay bớt đi.
    const mine = each(face, kind.TopAbs_EDGE)
    const walls: { at: Vec; normal: Vec }[] = []
    for (const other of each(s, kind.TopAbs_FACE)) {
      if (other.IsSame(face) || !each(other, kind.TopAbs_EDGE).some(e => mine.some(m => m.IsSame(e)))) continue
      const { surface } = facesOf(save(other))[0]
      if (surface.kind !== 'plane') throw new SolidError('This round face meets another round face. Only round faces that end at flat faces can be moved.')
      const sides = points.map(p => dot(sub(p, surface.at), surface.normal))
      const slack = 1e-4 * Math.max(1, round.radius)
      const way = Math.max(...sides) > slack ? 1 : -1
      if (sides.some(d => d * way < -slack) || (round.kind !== 'sphere' && Math.abs(dot(surface.normal, round.axis)) < 0.05)) {
        throw new SolidError('Only round faces that end at flat faces can be moved.')
      }
      walls.push({ at: surface.at, normal: mul(surface.normal, way) })
    }
    const reach = 4 * (span[1] - span[0]) + 40 * (round.radius + Math.abs(distance))
    const [before, after] = [round, next].map(k => {
      const z = round.axis
      const x = anyNormalTo(z)
      const frame = { x, y: cross(z, x), z, t: round.at }
      if (k.kind === 'sphere') return load(sphere(round.at, k.radius))
      const radius = (h: number) => Math.max(0, k.at0 + k.slope * h)
      const tip = k.slope ? -k.at0 / k.slope : 0
      const [low, high] = [k.slope > 0 ? Math.max(tip, span[0] - reach) : span[0] - reach, k.slope < 0 ? Math.min(tip, span[1] + reach) : span[1] + reach]
      const clean = (h: number) => (k.slope && Math.abs(h - tip) < 1e-9 ? 0 : radius(h))
      return load(transformBrep(cone([0, 0, low], clean(low), high - low, clean(high)), frame))
    })
    const grows = next.radius > round.radius
    let tool = combine('BRepAlgoAPI_Cut', [grows ? after : before], [grows ? before : after])
    for (const w of walls) {
      const wall = use(use(new oc.BRepBuilderAPI_MakeFace(use(new oc.gp_Pln(pnt(w.at), dir(w.normal))))).Face())
      const space = use(use(new oc.BRepPrimAPI_MakeHalfSpace(wall, pnt(add(w.at, w.normal)))).Solid())
      tool = combine('BRepAlgoAPI_Common', [tool], [space])
    }
    // Mặt cắt bằng hai mặt phẳng có thể rời thành nhiều phần; chỉ giữ phần chạm vào mặt đang sửa.
    const part = each(tool, kind.TopAbs_SOLID).filter(t => {
      const d = use(new oc.BRepExtrema_DistShapeShape(face, t))
      return d.IsDone() && d.Value() < 1e-5
    })
    if (!part.length) throw new Error('resize')
    const body = tidy(compound(part))
    const old = volume(s)
    const made = tidy(distance > 0 ? fuse([s, body]) : combine('BRepAlgoAPI_Cut', [s], [body]), true)
    const change = volume(made) - old
    if (Math.sign(change) !== Math.sign(distance)) throw new Error('resize')
    return made
  }

  /** Mặt cầu, mặt xuyến được chia mảnh rồi đổi sang spline, vì chúng không còn tròn sau khi co giãn. */
  function stretched(body: Brep, motion: Motion) {
    const det = Math.abs(dot(cross(motion.x, motion.y), motion.z))
    const s = load(body)
    const want = Math.abs(volume(s, 1e-6)) * det
    let ready = body
    if (facesOf(body).some(f => f.surface.kind === 'sphere' || f.surface.kind === 'torus')) {
      const plain = save(s)
      const lines = cutCircles(plain).map(c => {
        const axes = use(new oc.gp_Ax2(pnt(c.center), dir(c.normal)))
        return use(use(new oc.BRepBuilderAPI_MakeEdge(use(new oc.gp_Circ(axes, c.radius)))).Edge()) as TopoDS_Shape
      })
      const lumps = each(s, kind.TopAbs_SOLID).map(solid =>
        each(solid, kind.TopAbs_SHELL).map(shell => {
          const cut = use(new oc.BRepAlgoAPI_Splitter())
          cut.SetArguments(listOf([shell]))
          cut.SetTools(listOf(lines))
          cut.SetNonDestructive(true)
          cut.Build(progress())
          if (!cut.IsDone()) throw new Error('split')
          const builder = use(new oc.TopoDS_Builder())
          const joined = use(new oc.TopoDS_Shell())
          builder.MakeShell(joined)
          for (const f of each(use(cut.Shape()), kind.TopAbs_FACE)) builder.Add(joined, f)
          return facesOf(save(joined)).map(splined)
        })
      )
      ready = { lumps }
    }
    const made = tidy(load(transformBrep(ready, motion)))
    if (Math.abs(volume(made, 1e-6) / want - 1) > 1e-4) throw new Error('stretch volume')
    return made
  }

  /** Nét thấy và nét khuất của các khối theo một hướng nhìn. */
  function projected(shapes: TopoDS_Shape[], toward: Vec, right: Vec): Drawing {
    const algo = use(new oc.HLRBRep_Algo())
    for (const s of shapes) algo.Add(s, 0)
    const axes = use(new oc.gp_Ax2(pnt([0, 0, 0]), dir(toward), dir(right)))
    algo.Projector(use(new oc.HLRAlgo_Projector(axes)))
    algo.Update()
    algo.Hide()
    const found = use(new oc.HLRBRep_HLRToShape(algo))
    // Bỏ qua đường nối của mặt cong và cạnh chuyển tiếp trơn: bản vẽ kỹ thuật không vẽ chúng.
    const strokes = (list: TopoDS_Shape[]) =>
      list.flatMap(s => {
        use(s)
        if (s.IsNull()) return []
        oc.BRepLib.BuildCurves3d(s)
        const out: Stroke[] = []
        for (const ex = use(new oc.TopExp_Explorer(s, kind.TopAbs_EDGE)); ex.More(); ex.Next()) out.push(...stroke(use(oc.TopoDS.Edge(use(ex.Current())))))
        return out
      })
    return tidyDrawing({ visible: strokes([found.VCompound(), found.OutLineVCompound()]), hidden: strokes([found.HCompound(), found.OutLineHCompound()]) })
  }

  function stroke(edge: TopoDS_Edge): Stroke[] {
    const c = use(new oc.BRepAdaptor_Curve(edge))
    const [t0, t1] = [c.FirstParameter(), c.LastParameter()]
    const at = (t: number): Flat => {
      const p = use(c.Value(t))
      return [p.X(), p.Y()]
    }
    const type = c.GetType()
    if (type === 'GeomAbs_Line') return [{ kind: 'line', a: at(t0), b: at(t1) }]
    if (type === 'GeomAbs_Circle' || type === 'GeomAbs_Ellipse') {
      const conic = use(type === 'GeomAbs_Circle' ? c.Circle() : c.Ellipse())
      const place = use(conic.Position())
      const [o, x, z] = [use(place.Location()), use(place.XDirection()), use(place.Direction())]
      const [a, b] = 'Radius' in conic ? [conic.Radius(), conic.Radius()] : [conic.MajorRadius(), conic.MinorRadius()]
      const [from, to] = z.Z() > 0 ? [t0, t1] : [-t1, -t0]
      return [{ kind: 'ellipse', center: [o.X(), o.Y()], major: [x.X() * a, x.Y() * a], ratio: b / a, from, to }]
    }
    const samples = Array.from({ length: 33 }, (_, i) => at(t0 + ((t1 - t0) * i) / 32))
    // Vòng tròn nhìn ngang cạnh chỉ còn là một đoạn thẳng, nhưng thư viện vẫn trả về spline.
    const xs = samples.map(p => p[0])
    const ys = samples.map(p => p[1])
    const wide = Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys)
    const order = [...samples].sort((p, q) => (wide ? p[0] - q[0] : p[1] - q[1]))
    const [a, b] = [order[0], order[order.length - 1]]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (l < 1e-7) return []
    if (samples.every(p => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < 1e-6 * l * Math.max(1, l * 1e-3))) return [{ kind: 'line', a, b }]
    if (type === 'GeomAbs_BSplineCurve') {
      const n = use(new oc.Geom_BSplineCurve(use(c.BSpline())))
      if (n.IsPeriodic()) n.SetNotPeriodic()
      n.Segment(t0, t1)
      const poles = Array.from({ length: n.NbPoles() }, (_, i) => use(n.Pole(i + 1)))
      const knots = Array.from({ length: n.NbKnots() }, (_, i) => Array<number>(n.Multiplicity(i + 1)).fill(n.Knot(i + 1))).flat()
      return [{
        kind: 'spline', degree: n.Degree(), knots, points: poles.map((p): Flat => [p.X(), p.Y()]),
        weights: n.IsRational() ? poles.map((_, i) => n.Weight(i + 1)) : undefined
      }]
    }
    return samples.slice(1).map((p, i) => ({ kind: 'line' as const, a: samples[i], b: p }))
  }

  /** Nghiêng các mặt bên quanh mặt phẳng đáy. Góc dương thì thu nhỏ dần theo hướng đùn. */
  function tapered(body: TopoDS_Shape, profile: Brep, vector: Vec, angle: number) {
    const way = unit(vector)
    const at = startOf(facesOf(profile)[0].loops[0][0]).at
    const draft = use(new oc.BRepOffsetAPI_DraftAngle(body))
    const base = use(new oc.gp_Pln(pnt(at), dir(way)))
    const edges = facesOf(profile).flatMap(f => f.loops.flat())
    const sides = each(body, kind.TopAbs_FACE).filter(f => {
      const flat = facesOf(save(f))[0].surface
      return !(flat.kind === 'plane' && Math.abs(Math.abs(dot(flat.normal, way)) - 1) < 1e-9)
    })
    if (sides.length !== edges.length) throw new Error('taper')
    for (const f of sides) {
      draft.Add(use(oc.TopoDS.Face(f)), dir(way), angle, base, true)
      if (!draft.AddDone()) throw new Error('taper')
    }
    draft.Build(progress())
    if (!draft.IsDone()) throw new Error('taper')
    const done = use(draft.Shape())
    return done
  }

  function measure(bodies: Brep[]): Mass {
    const s = compound(bodies.map(load))
    const v = use(new oc.GProp_GProps())
    const a = use(new oc.GProp_GProps())
    // Với sai số 1e-7, mặt có biên elip còn lệch cỡ 2e-5. Bản Gauss–Kronrod thì chậm gấp hàng trăm lần.
    oc.BRepGProp.VolumeProperties(s, v, 1e-10, false, false)
    oc.BRepGProp.SurfaceProperties(s, a, 1e-10, false)
    const c = use(v.CentreOfMass())
    const box = use(new oc.Bnd_Box())
    oc.BRepBndLib.AddOptimal(s, box, false, false)
    box.SetGap(0)
    return {
      volume: v.Mass(),
      area: a.Mass(),
      center: [c.X(), c.Y(), c.Z()],
      min: [box.GetXMin(), box.GetYMin(), box.GetZMin()],
      max: [box.GetXMax(), box.GetYMax(), box.GetZMax()]
    }
  }

  return function handle(request: SolidRequest): SolidReply {
    // Toạ độ công trình thường rất lớn. Đưa về gần gốc rồi mới tính để không mất độ chính xác.
    const origin = anchor(request)
    const back = shift(origin)
    const r = near(request, neg(origin))
    const home = (m: Mesh): Mesh => ({ faces: m.faces.map(f => ({ ...f, points: f.points.map(p => add(p, origin)) })) })
    try {
      if (r.op === 'mesh') return { meshes: r.bodies.map(b => home(mesh(load(b)))) }
      if (r.op === 'mass') {
        const m = measure(r.bodies)
        return { mass: { ...m, center: add(m.center, origin), min: add(m.min, origin), max: add(m.max, origin) } }
      }
      if (r.op === 'project') {
        const shapes = r.bodies.map(load)
        return { drawings: r.views.map(v => projected(shapes, v.toward, v.right)) }
      }
      return {
        solids: run(r).map(s => {
          const brep = transformBrep(save(s), back)
          return { brep: brep.sheet ? uprightPlate(brep) : brep, mesh: home(mesh(s)) }
        })
      }
    } catch (error) {
      if (error instanceof SolidError) throw error
      if (error instanceof UnsupportedShape) throw new SolidError(error.message)
      // Ngoại lệ C++ không mang câu chữ có ích cho người dùng.
      const detail = error instanceof WebAssembly.RuntimeError ? 'crash' : error instanceof Error ? error.message : String(error)
      throw new SolidError(FAILED[r.op], { cause: detail })
    } finally {
      for (const o of bin.reverse()) {
        try {
          o.delete()
        } catch {
          // Đối tượng đã được một đối tượng khác giữ và xoá giúp.
        }
      }
      bin = []
    }
  }
}

function bodiesOf(r: SolidRequest): Brep[] {
  switch (r.op) {
    case 'extrude':
    case 'revolve':
      return r.profiles
    case 'sweep':
      return [r.profile]
    case 'loft':
      return r.sections
    case 'subtract':
      return [...r.bodies, ...r.tools]
    case 'fillet':
    case 'chamfer':
    case 'shell':
    case 'presspull':
    case 'stretch':
      return [r.body]
    default:
      return r.bodies
  }
}

function anchor(r: SolidRequest): Vec {
  for (const b of bodiesOf(r)) {
    const f = facesOf(b)[0]
    const s = f?.surface
    const p = edgesOf(b)[0]?.from.at ?? (s && 'center' in s ? s.center : undefined)
    if (p) return p.map(v => Math.round(v)) as unknown as Vec
  }
  return [0, 0, 0]
}

function near(r: SolidRequest, d: Vec): SolidRequest {
  const m = shift(d)
  const all = (list: Brep[]) => list.map(b => transformBrep(b, m))
  const one = (b: Brep) => transformBrep(b, m)
  const point = (p: Vec) => move(m, p)
  switch (r.op) {
    case 'extrude': return { ...r, profiles: all(r.profiles) }
    case 'revolve': return { ...r, profiles: all(r.profiles), at: point(r.at) }
    case 'sweep': {
      // Đường dẫn mượn cách dời của khối bằng cách gói tạm vào một mặt.
      const face = { surface: { kind: 'plane' as const, at: [0, 0, 0] as Vec, normal: [0, 0, 1] as Vec, u: [1, 0, 0] as Vec }, reversed: false }
      const moved = one({ lumps: [[[{ ...face, loops: [r.path.map(edge => ({ edge, reversed: false }))] }]]] })
      return { ...r, profile: one(r.profile), path: facesOf(moved)[0].loops[0].map(c => c.edge) }
    }
    case 'loft': return { ...r, sections: all(r.sections) }
    case 'subtract': return { ...r, bodies: all(r.bodies), tools: all(r.tools) }
    case 'slice': return { ...r, bodies: all(r.bodies), at: point(r.at) }
    case 'fillet':
    case 'chamfer': return { ...r, body: one(r.body), edges: r.edges.map(point) }
    case 'shell': return { ...r, body: one(r.body), open: r.open.map(point) }
    case 'presspull': return { ...r, body: one(r.body), face: point(r.face) }
    // Đưa vật về gốc trước rồi mới co giãn thì phần dời đổi theo; handle() cộng lại đúng `d`.
    case 'stretch': return { ...r, body: one(r.body), motion: { ...r.motion, t: add(sub(r.motion.t, turn(r.motion, d)), d) } }
    default: return { ...r, bodies: all(r.bodies) }
  }
}

/** Tách từng tiết diện thành vòng ngoài và các lỗ, rồi ghép lỗ của tiết diện này với lỗ gần nhất ở tiết diện kế tiếp. */
function matchedLoops(sections: Brep[]): Brep[][] {
  const parts = sections.map(b => {
    const f = facesOf(b)[0]
    return f.loops.map((loop, i) => {
      const points = loop.flatMap(c => edgePoints(c.edge))
      // Lỗ đi ngược chiều vòng ngoài, nên phải đảo lại để thành một miếng riêng.
      const own = i ? [...loop].reverse().map(c => ({ ...c, reversed: !c.reversed })) : loop
      return { center: mul(points.reduce(add), 1 / points.length), sheet: { ...b, lumps: [[[{ ...f, loops: [own] }]]] } as Brep }
    })
  })
  if (parts.some(p => p.length !== parts[0].length)) throw new SolidError('Every section must have the same number of holes.')
  const lines = parts[0].map(p => [p])
  for (const next of parts.slice(1)) {
    const left = next.slice(1)
    lines[0].push(next[0])
    for (const line of lines.slice(1)) {
      const last = line[line.length - 1]
      const before = sub(last.center, lines[0][lines[0].length - 2].center)
      const far = left.map(h => gap(sub(h.center, next[0].center), before))
      line.push(left.splice(far.indexOf(Math.min(...far)), 1)[0])
    }
  }
  return lines.map(l => l.map(p => p.sheet))
}

