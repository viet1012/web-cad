import {
  AcDb2dPolyline,
  AcDb3dPolyline,
  AcDbArc,
  AcDbCircle,
  AcDbEllipse,
  type AcDbEntity,
  AcDbLine,
  AcDbPolyline,
  AcDbSpline
} from '@mlightcad/data-model'

import { type Brep, type Curve, type Edge, edgePoints, facesOf, type Vertex } from './brep.ts'
import { brepOf, isModeler } from './entity.ts'
import { SolidError } from './kernelOps.ts'
import { crossesItself, uprightPlate } from './plate.ts'
import { add, cross, dot, gap, len, mul, neg, sub, unit, type Vec } from './vec.ts'

type P = { x: number; y: number; z?: number }
export const vec = (p: P): Vec => [p.x, p.y, p.z ?? 0]

/** Miếng phẳng khép kín, dùng làm tiết diện. */
export interface Profile {
  brep: Brep
  /** Hướng đùn mặc định, ưu tiên hướng lên trên. */
  normal: Vec
  center: Vec
  sources: AcDbEntity[]
}

export const flip = (e: Edge): Edge => ({ ...e, from: e.to, to: e.from, reversed: !e.reversed })
const straight = (from: Vertex, to: Vertex): Edge => ({ from, to, curve: { kind: 'line', at: from.at, dir: unit(sub(to.at, from.at)) }, reversed: false })

/** Đoạn của polyline; bulge = tan(góc ở tâm / 4), dương là ngược chiều kim đồng hồ quanh n. */
function segment(from: Vertex, to: Vertex, bulge: number, n: Vec): Edge {
  if (Math.abs(bulge) < 1e-12) return straight(from, to)
  const chord = sub(to.at, from.at)
  const center = add(mul(add(from.at, to.at), 0.5), mul(cross(n, chord), (1 - bulge * bulge) / (4 * bulge)))
  return { from, to, curve: { kind: 'ellipse', center, normal: bulge > 0 ? n : neg(n), major: sub(from.at, center), ratio: 1 }, reversed: false }
}

const whole = (curve: Extract<Curve, { kind: 'ellipse' }>): Edge => {
  const v: Vertex = { at: add(curve.center, curve.major) }
  return { from: v, to: v, curve, reversed: false }
}

/** Các cạnh nối tiếp nhau của một đối tượng 2D; undefined nếu đối tượng không phải đường nét. */
export function edgesFrom(e: AcDbEntity): Edge[] | undefined {
  if (e instanceof AcDbLine) {
    const [a, b] = [vec(e.startPoint), vec(e.endPoint)]
    return gap(a, b) > 0 ? [straight({ at: a }, { at: b })] : []
  }
  if (e instanceof AcDbArc) {
    const center = vec(e.center)
    const from = vec(e.startPoint)
    const curve: Curve = { kind: 'ellipse', center, normal: unit(vec(e.normal)), major: sub(from, center), ratio: 1 }
    return e.closed ? [whole(curve)] : [{ from: { at: from }, to: { at: vec(e.endPoint) }, curve, reversed: false }]
  }
  if (e instanceof AcDbCircle) {
    const from = e.getPointAtParam(e.startParam)
    const center = vec(e.center)
    if (!from || !(e.radius > 0)) return []
    return [whole({ kind: 'ellipse', center, normal: unit(vec(e.normal)), major: sub(vec(from), center), ratio: 1 })]
  }
  if (e instanceof AcDbEllipse) {
    const curve: Curve = {
      kind: 'ellipse',
      center: vec(e.center),
      normal: unit(vec(e.normal)),
      major: mul(unit(vec(e.majorAxis)), e.majorAxisRadius),
      ratio: e.minorAxisRadius / e.majorAxisRadius
    }
    if (e.closed) return [whole(curve)]
    const [a, b] = [e.getPointAtParam(e.startParam), e.getPointAtParam(e.endParam)]
    return a && b ? [{ from: { at: vec(a) }, to: { at: vec(b) }, curve, reversed: false }] : []
  }
  if (e instanceof AcDbSpline) {
    const { controlPoints, knots, weights, degree } = (e as unknown as { _geo: { controlPoints: P[]; knots: number[]; weights?: number[]; degree: number } })._geo
    const points = controlPoints.map(vec)
    const rational = weights?.length === points.length && weights.some(w => Math.abs(w - weights[0]) > 1e-12)
    const ends = clamped(knots, degree)
    const curve: Curve = { kind: 'nurbs', degree, knots: ends, points, weights: rational ? [...weights] : undefined }
    if (ends.length !== points.length + degree + 1 || !isClamped(ends, degree)) throw new SolidError('This spline has an unusual form. Redraw it, or use a polyline instead.')
    const from: Vertex = { at: points[0] }
    const to: Vertex = gap(points[0], points[points.length - 1]) < 1e-6 ? from : { at: points[points.length - 1] }
    return [{ from, to, curve, reversed: false }]
  }
  if (e instanceof AcDbPolyline || e instanceof AcDb2dPolyline || e instanceof AcDb3dPolyline) {
    const flat = !(e instanceof AcDb3dPolyline)
    const n = flat ? unit(vec(e.normal)) : ([0, 0, 1] as Vec)
    const count = e.numberOfVertices
    const at = (i: number) => (flat ? e.getPointAtParam(i) : e.getPointAt(i))
    const raw = Array.from({ length: count }, (_, i) => at(i)).map(p => p && vec(p))
    if (raw.some(p => !p)) return undefined
    const bends = Array.from({ length: count }, (_, i) => (flat ? (e.getBulgeAt(i) ?? 0) : 0))
    const vertices = (raw as Vec[]).map((p): Vertex => ({ at: p }))
    const edges: Edge[] = []
    let from = vertices[0]
    const last = e.closed ? count : count - 1
    for (let i = 0; i < last; i++) {
      const to = i + 1 === count ? vertices[0] : vertices[i + 1]
      // Bỏ các đỉnh trùng nhau.
      if (gap(from.at, to.at) < 1e-9) continue
      edges.push(segment(from, to, bends[i], n))
      from = to
    }
    if (edges.length > 1 && gap(edges[0].from.at, edges[edges.length - 1].to.at) < 1e-9) edges[edges.length - 1].to = edges[0].from
    return edges
  }
  return undefined
}

const isClamped = (k: number[], d: number) => k[0] === k[d] && k[k.length - 1] === k[k.length - 1 - d]
/** Hai đầu knot đôi khi lệch nhau ở chữ số cuối sau khi đọc từ file. */
function clamped(knots: number[], degree: number) {
  const out = [...knots]
  const tol = 1e-9 * Math.max(1, Math.abs(out[out.length - 1] - out[0]))
  for (let i = 1; i <= degree; i++) {
    if (Math.abs(out[i] - out[0]) <= tol) out[i] = out[0]
    if (Math.abs(out[out.length - 1 - i] - out[out.length - 1]) <= tol) out[out.length - 1 - i] = out[out.length - 1]
  }
  return out
}

interface Chain {
  edges: Edge[]
  sources: AcDbEntity[]
  closed: boolean
}

/** Nối các đoạn rời có đầu trùng nhau thành từng chuỗi. */
function chains(pieces: { edges: Edge[]; source: AcDbEntity }[], size: number): Chain[] {
  const tol = Math.max(2e-6, size * 1e-7)
  const open: Chain[] = []
  const out: Chain[] = []
  for (const { edges, source } of pieces) {
    const closed = gap(edges[0].from.at, edges[edges.length - 1].to.at) <= tol
    ;(closed ? out : open).push({ edges, sources: [source], closed })
  }
  while (open.length) {
    const chain = open.pop()!
    for (;;) {
      const [head, tail] = [chain.edges[0].from.at, chain.edges[chain.edges.length - 1].to.at]
      if (chain.edges.length > 1 && gap(head, tail) <= tol) break
      const found = open.flatMap((c, i) => {
        const [a, b] = [c.edges[0].from.at, c.edges[c.edges.length - 1].to.at]
        const turned = [...c.edges].reverse().map(flip)
        return gap(tail, a) <= tol ? [{ i, edges: [...chain.edges, ...c.edges] }]
          : gap(tail, b) <= tol ? [{ i, edges: [...chain.edges, ...turned] }]
          : gap(head, b) <= tol ? [{ i, edges: [...c.edges, ...chain.edges] }]
          : gap(head, a) <= tol ? [{ i, edges: [...turned, ...chain.edges] }]
          : []
      })[0]
      if (!found) break
      chain.edges = found.edges
      chain.sources.push(...open.splice(found.i, 1)[0].sources)
    }
    chain.closed = chain.edges.length > 0 && gap(chain.edges[0].from.at, chain.edges[chain.edges.length - 1].to.at) <= tol
    out.push(chain)
  }
  // Các cạnh kề nhau phải dùng chung một đỉnh, và đoạn thẳng phải đi đúng qua hai đỉnh.
  for (const c of out) {
    c.edges = c.edges.map(e => ({ ...e }))
    c.edges.forEach((e, i) => {
      const next = c.edges[i + 1] ?? (c.closed ? c.edges[0] : undefined)
      if (next) e.to = next.from
    })
    c.edges = c.edges.map(e => (e.curve?.kind === 'line' ? straight(e.from, e.to) : e))
  }
  return out
}

const sizeOf = (edges: Edge[]) => {
  const p = edges.flatMap(e => edgePoints(e))
  return p.reduce((m, q) => Math.max(m, gap(p[0], q)), 0)
}

function sheetFrom({ edges, sources }: Chain): Profile {
  const points = edges.flatMap(e => edgePoints(e, Math.PI / 90).slice(0, -1))
  const base = points[0]
  // Diện tích có hướng: hướng của véc-tơ này làm cho vòng chạy ngược chiều kim đồng hồ.
  let area: Vec = [0, 0, 0]
  let weighted: Vec = [0, 0, 0]
  points.forEach((p, i) => (area = add(area, cross(sub(p, base), sub(points[(i + 1) % points.length], base)))))
  const size = sizeOf(edges)
  if (len(area) < 1e-9 * size * size) throw new SolidError('A closed shape with an area is needed.')
  const n = unit(area)
  if (points.some(p => Math.abs(dot(sub(p, base), n)) > Math.max(1e-5, size * 1e-6))) throw new SolidError('The shape must lie in one plane.')
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]
    weighted = add(weighted, mul(add(sub(p, base), sub(q, base)), dot(cross(sub(p, base), sub(q, base)), n) / 3))
  })
  const u = unit(sub(points[1], base))
  return {
    brep: { sheet: true, lumps: [[[{ surface: { kind: 'plane', at: base, normal: n, u }, reversed: false, loops: [edges.map(edge => ({ edge, reversed: false }))] }]]] },
    normal: upward(n),
    center: add(base, mul(weighted, 1 / len(area))),
    sources
  }
}

const upward = (n: Vec): Vec => (n[2] < -1e-9 || (Math.abs(n[2]) <= 1e-9 && (n[1] > 1e-9 || (Math.abs(n[1]) <= 1e-9 && n[0] < 0))) ? neg(n) : n)

/** Mỗi đường kín (hoặc nhóm đường nối kín) thành một tiết diện; REGION giữ nguyên các lỗ. */
export function profilesFrom(entities: AcDbEntity[]): { profiles: Profile[]; open: AcDbEntity[]; other: AcDbEntity[] } {
  const profiles: Profile[] = []
  const other: AcDbEntity[] = []
  const pieces: { edges: Edge[]; source: AcDbEntity }[] = []
  for (const e of entities) {
    if (isModeler(e)) {
      const b = brepOf(e)
      if (!b.sheet || facesOf(b).some(f => f.surface.kind !== 'plane')) {
        other.push(e)
        continue
      }
      for (const f of facesOf(b)) {
        const s = f.surface as Extract<typeof f.surface, { kind: 'plane' }>
        const outer = f.loops.map(l => l.flatMap(c => edgePoints(c.edge))).sort((a, b) => spread(b) - spread(a))[0]
        const center = mul(outer.reduce((sum, p) => add(sum, sub(p, outer[0])), [0, 0, 0] as Vec), 1 / outer.length)
        profiles.push({ brep: { sheet: true, lumps: [[[f]]] }, normal: upward(s.normal), center: add(outer[0], center), sources: [e] })
      }
      continue
    }
    const edges = edgesFrom(e)
    if (!edges) other.push(e)
    else if (edges.length) pieces.push({ edges, source: e })
  }
  const all = chains(pieces, sizeOf(pieces.flatMap(p => p.edges)))
  profiles.push(...all.filter(c => c.closed).map(sheetFrom))
  return { profiles, open: all.filter(c => !c.closed).flatMap(c => c.sources), other }
}

/** Mỗi đường kín thành một REGION riêng, như AutoCAD; lỗ thì làm bằng SUBTRACT. */
export function regionsFrom(entities: AcDbEntity[]): { regions: { brep: Brep; sources: AcDbEntity[] }[]; skipped: number; crossed: number } {
  const pieces = entities.flatMap(source => {
    const edges = isModeler(source) ? undefined : edgesFrom(source)
    return edges?.length ? [{ edges, source }] : []
  })
  const all = chains(pieces, sizeOf(pieces.flatMap(p => p.edges)))
  const closed = all.filter(c => c.closed)
  // Một đường hỏng không được kéo theo các đường khác.
  const regions = closed.flatMap(c => {
    try {
      const { brep, sources } = sheetFrom(c)
      return crossesItself(brep) ? [] : [{ brep: uprightPlate(brep), sources }]
    } catch (error) {
      if (error instanceof SolidError) return []
      throw error
    }
  })
  return { regions, skipped: entities.length - closed.reduce((n, c) => n + c.sources.length, 0), crossed: closed.length - regions.length }
}

/** Gộp các đường kín nằm gọn trong một đường khác cùng mặt phẳng thành lỗ của đường đó. */
export function withHoles(profiles: Profile[]): Profile[] {
  const items = profiles.map(p => {
    const [f] = facesOf(p.brep)
    const { normal } = f.surface as Extract<typeof f.surface, { kind: 'plane' }>
    const loop = f.loops[0].flatMap(c => {
      const line = edgePoints(c.edge, Math.PI / 90)
      return (c.reversed ? line.reverse() : line).slice(0, -1)
    })
    return { p, f, normal, loop, area: loop.reduce((sum, q, i) => sum + dot(cross(sub(q, loop[0]), sub(loop[(i + 1) % loop.length], loop[0])), normal), 0) }
  })
  type Item = (typeof items)[0]
  const holds = (a: Item, b: Item) => {
    if (a === b || Math.abs(a.area) <= Math.abs(b.area)) return false
    const tol = Math.max(1e-5, spread(a.loop) * 1e-6)
    return b.loop.every(q => Math.abs(dot(sub(q, a.loop[0]), a.normal)) <= tol && encloses(a.loop, a.normal, q))
  }
  const around = items.map(b => items.filter(a => holds(a, b)))
  // Đường nằm trong một lỗ lại là phần đặc riêng.
  return items.flatMap((a, i) => {
    if (around[i].length % 2) return []
    const inner = items.filter((_, j) => around[j].length === around[i].length + 1 && around[j].includes(a))
    if (!inner.length) return [a.p]
    const loops = inner.map(b => {
      const [own] = b.f.loops
      // Lỗ chạy ngược chiều vòng ngoài.
      const same = b.area * dot(a.normal, b.normal) > 0 === a.area > 0
      return same ? [...own].reverse().map(c => ({ ...c, reversed: !c.reversed })) : own
    })
    const face = { ...a.f, loops: [...a.f.loops, ...loops] }
    return [{ ...a.p, brep: { sheet: true, lumps: [[[face]]] }, sources: [...a.p.sources, ...inner.flatMap(b => b.p.sources)] }]
  })
}

function encloses(loop: Vec[], normal: Vec, p: Vec) {
  const u = unit(cross(normal, Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
  const v = cross(normal, u)
  const flat = loop.map(q => [dot(sub(q, p), u), dot(sub(q, p), v)])
  let inside = false
  flat.forEach(([x, y], i) => {
    const [a, b] = flat[(i + 1) % flat.length]
    if (y > 0 !== b > 0 && x - (y * (a - x)) / (b - y) > 0) inside = !inside
  })
  return inside
}
const spread = (p: Vec[]) => p.reduce((m, q) => Math.max(m, gap(p[0], q)), 0)

/** Đường dẫn liền một mạch cho SWEEP. */
export function pathFrom(entities: AcDbEntity[]): Edge[] {
  const pieces = entities.flatMap(e => {
    const edges = edgesFrom(e)
    return edges?.length ? [{ edges, source: e }] : []
  })
  if (pieces.length !== entities.length) throw new SolidError('The path must be a line, arc, polyline, circle or spline.')
  const all = chains(pieces, sizeOf(pieces.flatMap(p => p.edges)))
  if (all.length !== 1) throw new SolidError('The path must be one connected curve.')
  return all[0].edges
}

/** Hướng đi tại điểm đầu của đường dẫn. */
export function pathStart(path: Edge[]): { at: Vec; dir: Vec } {
  const [a, b] = edgePoints(path[0], Math.PI / 2000)
  const e = path[0]
  const c = e.curve!
  if (c.kind === 'ellipse') {
    // Tiếp tuyến chính xác của elip tại góc t.
    const d = sub(a, c.center)
    const minor = mul(cross(c.normal, c.major), c.ratio)
    const r2 = dot(c.major, c.major)
    const [cos, sin] = [dot(d, c.major) / r2, dot(d, minor) / (r2 * c.ratio * c.ratio)]
    const t = sub(mul(minor, cos), mul(c.major, sin))
    return { at: a, dir: unit(e.reversed ? neg(t) : t) }
  }
  if (c.kind === 'nurbs') {
    const p = c.points
    const near = (list: Vec[]) => list.find(q => gap(q, list[0]) > 1e-9) ?? b
    return { at: a, dir: e.reversed ? unit(sub(near([...p].reverse()), p[p.length - 1])) : unit(sub(near(p), p[0])) }
  }
  return { at: a, dir: unit(sub(b, a)) }
}

