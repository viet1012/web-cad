import {
  type AcApContext,
  AcApDocManager,
  acapActiveSpace,
  AcApLayerService,
  AcApVisualStyleService,
  type AcTrView2d
} from '@mlightcad/cad-simple-viewer'
import { AcDbCurve, type AcDbEntity, AcGeMatrix3d } from '@mlightcad/data-model'

import { state } from '../state'
import { boxHit, faceHit, frameAlong, insideFace, middleOf, nearestEdge, normalOf } from '../solid/aim'
import { type Brep, edgePoints, facesOf, transformBrep, UnsupportedShape } from '../solid/brep'
import { Engine } from '../solid/engine'
import { brepOf, ghost, isRegion, isSolid, motionOf, plateIn, solidEntity } from '../solid/entity'
import { type Made, type Mass, type Mesh, SolidError, type SolidRequest } from '../solid/kernelOps'
import { box, cone, pyramid, sphere, torus, wedge } from '../solid/primitives'
import { onRound, ontoRound, outwardAt, type Round, roundOf } from '../solid/round'
import { settleSolids } from '../solid/settle'
import { pathFrom, pathStart, type Profile, profilesFrom, regionsFrom, withHoles } from '../solid/profile'
import { add, cross, dot, gap, len, type Motion, move, mul, sub, turn, unit, type Vec } from '../solid/vec'
import { wireframe } from '../solid/wire'
import { ownerOf, replaceEntity } from './geometry'
import { askDistance, askEntity, askInteger, askKeyword, askSelection, selectable, WriteCommand } from './prompt'
import { askLength, askSpot, currentView, lastPress, projector, rayAt, toUcs, ucs } from './space'
import { showAllInSpace } from './zoom'

const engine = new Engine()
const RED = 1

/** Chạy việc nặng ở luồng khác; Esc để dừng. */
export async function compute(request: SolidRequest) {
  const cancel = (e: KeyboardEvent) => e.key === 'Escape' && engine.stop('Cancelled.')
  const slow = setTimeout(() => (state.busy = 'Đang dựng khối 3D (Esc để dừng)'), 400)
  const busy = state.busy
  document.addEventListener('keydown', cancel, true)
  try {
    return await engine.run(request)
  } finally {
    clearTimeout(slow)
    state.busy = busy
    document.removeEventListener('keydown', cancel, true)
  }
}
const build = async (request: SolidRequest): Promise<Made[]> => (await compute(request)).solids ?? []

const lines = (points: Vec[]) => points.slice(1).flatMap((p, i) => [...points[i], ...p])
const away = (v: Vec, m: Motion) => add(add(mul(m.x, v[0]), mul(m.y, v[1])), mul(m.z, v[2]))

let hinted = false

export abstract class SolidCommand extends WriteCommand {
  private marks: AcDbEntity[] = []

  async execute(context: AcApContext) {
    try {
      await settleSolids(context.doc.database)
      await this.work(context)
    } catch (e) {
      if (!(e instanceof SolidError || e instanceof UnsupportedShape)) throw e
      this.warn(e.message)
    } finally {
      this.clearMarks()
    }
  }
  protected abstract work(context: AcApContext): Promise<unknown>

  protected mark(shape: ArrayLike<number>) {
    const g = ghost(shape)
    g.color.colorIndex = RED
    this.marks.push(g)
    currentView().addTransientEntity(g)
  }
  protected clearMarks() {
    for (const m of this.marks.splice(0)) currentView().removeTransientEntity(m.objectId)
  }

  protected add(context: AcApContext, solids: (Brep | Made)[]) {
    acapActiveSpace(context.doc.database).appendEntity(solids.map(s => ('brep' in s ? solidEntity(s.brep, s.mesh) : solidEntity(s))))
    if (!hinted && currentView().isPlanView()) {
      hinted = true
      this.notify('Solid created. To see it in 3D, choose a view such as SE Isometric on the 3D tab, or use 3DORBIT.')
    }
  }

  /** Thay một khối bằng kết quả mới, báo nếu khối nằm trên layer bị khoá. */
  protected replace(context: AcApContext, source: AcDbEntity, made: Made[]) {
    if (replaceEntity(context, source, made.map(m => solidEntity(m.brep, m.mesh)))) return true
    this.warn('The solid is on a locked layer and was not changed.')
    return false
  }

  protected async solids(context: AcApContext, message: string, least = 1): Promise<AcDbEntity[] | undefined> {
    const picked = await askSelection(context, message)
    if (!picked.length) return undefined
    const good = picked.filter(isSolid)
    if (good.length < least) {
      this.warn(least > 1 ? `Select at least ${least} 3D solids.` : 'No 3D solids were selected.')
      return undefined
    }
    return good
  }
  /** Khối 3D, hoặc REGION; hai loại không trộn chung. */
  protected async bodies(context: AcApContext, message: string, least = 1): Promise<AcDbEntity[] | undefined> {
    const picked = await askSelection(context, message)
    if (!picked.length) return undefined
    const [solids, regions] = [picked.filter(isSolid), picked.filter(isRegion)]
    if (solids.length && regions.length) throw new SolidError('Select only regions, or only 3D solids.')
    const good = solids.length ? solids : regions
    if (good.length < least) throw new SolidError(least > 1 ? `Select at least ${least} 3D solids or regions.` : 'No 3D solids or regions were selected.')
    return good
  }
}

/** Biến đường kín thành tấm phẳng để đo, cộng trừ, hoặc đùn thành khối. */
export class RegionCmd extends SolidCommand {
  protected async work(context: AcApContext) {
    const items = await askSelection(context, 'Select closed shapes to turn into regions:')
    if (!items.length) return
    const db = context.doc.database
    const free = items.filter(e => !AcApLayerService.isEntityOnLockedLayer(db, e))
    const { regions, skipped, crossed } = regionsFrom(free)
    const left = [
      items.length > free.length && `${items.length - free.length} on a locked layer`,
      skipped && `${skipped} not part of a closed shape`,
      crossed && `${crossed} shape(s) that cross themselves or are not flat`
    ].filter(Boolean).join(', ')
    if (!regions.length) throw new SolidError(`No region was created${left ? `: ${left}` : ''}. The ends of lines and arcs must touch.`)
    context.doc.entityService.eraseEntities([...new Set(regions.flatMap(r => r.sources.map(s => s.objectId)))])
    acapActiveSpace(db).appendEntity(regions.map(r => solidEntity(r.brep)))
    this.notify(`${regions.length} region(s) created.${left ? ` Skipped: ${left}.` : ''}`)
  }
}

/** Khối cơ bản: dựng trong hệ trục đang dùng (UCS) rồi đưa ra toạ độ chung. */
abstract class PrimitiveCommand extends SolidCommand {
  protected m!: Motion
  protected async work(context: AcApContext) {
    this.m = ucs(context.doc.database)
    const brep = await this.ask()
    if (brep) this.add(context, [this.out(brep)])
  }
  protected abstract ask(): Promise<Brep | undefined>
  protected out = (b: Brep) => transformBrep(b, this.m)
  protected lines = (b: Brep) => wireframe(this.out(b))
  protected at = (p: Vec) => toUcs(this.m, p)

  protected async spot(message: string, words: readonly string[] = [], base?: Vec, preview?: (p: Vec) => Brep | undefined) {
    const r = await askSpot(message, {
      words,
      base: base && move(this.m, base),
      corner: true,
      preview: preview && (p => {
        const b = preview(this.at(p))
        return b && this.lines(b)
      })
    })
    return r?.point ? { point: this.at(r.point), word: undefined } : r
  }
  /** Độ dài nằm trên mặt phẳng XY, hoặc chiều cao nếu có `up`. */
  protected async length(message: string, base: Vec, preview: (v: number) => Brep, { up = false, def = 0, words = [] as readonly string[] } = {}) {
    return askLength(message, {
      base: move(this.m, base),
      along: up ? this.m.z : undefined,
      def,
      words,
      preview: v => (v ? this.lines(preview(v)) : undefined)
    })
  }
  protected async size(message: string, base: Vec, preview: (v: number) => Brep, def = 0): Promise<number | undefined> {
    const v = await this.length(message, base, preview, { def })
    return typeof v === 'number' ? Math.abs(v) : undefined
  }
  protected async height(base: Vec, preview: (v: number) => Brep, def = 0): Promise<number | undefined> {
    const v = await this.length('Specify height:', base, preview, { up: true, def })
    return typeof v === 'number' && v ? v : undefined
  }
}

const memory = { height: 0, radius: 0, top: 0, tube: 0, sides: 4, taper: 0, fillet: 0, chamfer: 0, wall: 0, pull: 0 }
const flatBox = (a: Vec, b: Vec): Brep | undefined => (Math.abs(a[0] - b[0]) > 1e-9 && Math.abs(a[1] - b[1]) > 1e-9 ? box(a, [b[0], b[1], a[2] + 1e-6]) : undefined)

class CornerCmd extends PrimitiveCommand {
  private readonly shape: typeof box
  constructor(shape: typeof box) {
    super()
    this.shape = shape
  }
  protected async ask() {
    const first = await this.spot('Specify first corner:')
    if (!first?.point) return
    const a = first.point
    const second = await this.spot('Specify opposite corner:', ['Cube', 'Length'], a, p => (Math.abs(p[2] - a[2]) > 1e-6 && flatBox(a, p) ? this.shape(a, p) : flatBox(a, p)))
    if (!second) return
    let b: Vec
    if (second.point) b = second.point
    else {
      const x = await this.size('Specify length (along X):', a, v => box(a, add(a, [v, v, v])))
      if (!x) return
      if (second.word === 'Cube') return this.shape(a, add(a, [x, x, x]))
      const y = await this.size('Specify width (along Y):', a, v => box(a, add(a, [x, v, v / 2])))
      if (!y) return
      b = add(a, [x, y, 0])
    }
    if (!flatBox(a, b)) throw new SolidError('The two corners must differ in both X and Y.')
    // Góc thứ hai gõ kèm Z thì đã đủ chiều cao.
    if (Math.abs(b[2] - a[2]) > 1e-6) return this.shape(a, b)
    const h = await this.height(b, v => this.shape(a, [b[0], b[1], a[2] + v]), memory.height)
    if (!h) return
    memory.height = h
    return this.shape(a, [b[0], b[1], a[2] + h])
  }
}
export class BoxCmd extends CornerCmd {
  constructor() {
    super(box)
  }
}
export class WedgeCmd extends CornerCmd {
  constructor() {
    super(wedge)
  }
}

abstract class RoundCmd extends PrimitiveCommand {
  protected async radius(message: string, at: Vec, shape: (r: number) => Brep) {
    const v = await this.length(`${message}:`, at, r => shape(Math.abs(r)), { def: memory.radius, words: ['Diameter'] })
    let r = typeof v === 'number' ? Math.abs(v) : 0
    if (v === 'Diameter') r = ((await this.size('Specify diameter:', at, d => shape(d / 2), memory.radius * 2)) ?? 0) / 2
    if (r) memory.radius = r
    return r
  }
  protected async center(message = 'Specify center point of base:') {
    return (await this.spot(message))?.point
  }
}

export class CylinderCmd extends RoundCmd {
  protected async ask() {
    const c = await this.center()
    if (!c) return
    const r = await this.radius('Specify base radius', c, v => cone(c, v, v / 1e6, v))
    if (!r) return
    const h = await this.height(c, v => cone(c, r, v, r), memory.height)
    if (!h) return
    memory.height = h
    return cone(c, r, h, r)
  }
}

export class ConeCmd extends RoundCmd {
  protected async ask() {
    const c = await this.center()
    if (!c) return
    const r = await this.radius('Specify base radius', c, v => cone(c, v, v / 1e6, v))
    if (!r) return
    let top = 0
    let h = await this.length('Specify height:', c, v => cone(c, r, v, 0), { up: true, def: memory.height, words: ['Top'] })
    if (h === 'Top') {
      top = (await this.size('Specify top radius:', c, v => cone(c, r, r, v), memory.top)) ?? 0
      if (!top) return
      memory.top = top
      h = await this.height(c, v => cone(c, r, v, top), memory.height)
    }
    if (typeof h !== 'number' || !h) return
    memory.height = h
    return cone(c, r, h, top)
  }
}

export class PyramidCmd extends RoundCmd {
  protected async ask() {
    const first = await this.spot(`Specify center point of base (${memory.sides} sides):`, ['Sides'])
    if (!first) return
    let c = first.point
    if (!c) {
      const n = await askInteger('Enter number of sides (3-32):', 3, 32)
      if (!n) return
      memory.sides = n
      c = await this.center()
      if (!c) return
    }
    const base = c
    const n = memory.sides
    // Đáy nằm ngang: cạnh dưới song song trục X. Bán kính nhập vào là tới giữa cạnh, như AutoCAD.
    const spin = -Math.PI / 2 + Math.PI / n
    const shape = (r: number, h: number, top = 0) => pyramid(base, n, r / Math.cos(Math.PI / n), h, top / Math.cos(Math.PI / n), spin)
    const r = await this.radius('Specify base radius (to the middle of a side)', base, v => shape(v, v / 1e6, v))
    if (!r) return
    let top = 0
    let h = await this.length('Specify height:', base, v => shape(r, v), { up: true, def: memory.height, words: ['Top'] })
    if (h === 'Top') {
      top = (await this.size('Specify top radius:', base, v => shape(r, r, v), memory.top)) ?? 0
      if (!top) return
      memory.top = top
      h = await this.height(base, v => shape(r, v, top), memory.height)
    }
    if (typeof h !== 'number' || !h) return
    memory.height = h
    return shape(r, h, top)
  }
}

export class SphereCmd extends RoundCmd {
  protected async ask() {
    const c = await this.center('Specify center point:')
    if (!c) return
    const r = await this.radius('Specify radius', c, v => sphere(c, v))
    return r ? sphere(c, r) : undefined
  }
}

export class TorusCmd extends RoundCmd {
  protected async ask() {
    const c = await this.center('Specify center point:')
    if (!c) return
    const r = await this.radius('Specify radius (center to middle of tube)', c, v => torus(c, v, v / 10))
    if (!r) return
    const t = await this.size('Specify tube radius:', add(c, [r, 0, 0]), v => torus(c, r, Math.min(v, r * 0.999)), memory.tube)
    if (!t) return
    if (t >= r) throw new SolidError('The tube radius must be smaller than the torus radius.')
    memory.tube = t
    return torus(c, r, t)
  }
}

/** Đường biên của tiết diện, thêm bản dời theo `v` và vài nét nối. */
const swept = (profiles: Profile[], v: Vec) =>
  profiles.flatMap(({ brep }) =>
    facesOf(brep).flatMap(f =>
      f.loops.flat().flatMap(c => {
        const p = edgePoints(c.edge)
        const q = p.map(x => add(x, v))
        return [...lines(p), ...lines(q), ...p[0], ...q[0]]
      })
    )
  )

abstract class ProfileCommand extends SolidCommand {
  protected async profiles(context: AcApContext, message: string) {
    const items = await askSelection(context, message)
    if (!items.length) return undefined
    const { profiles, open, other } = profilesFrom(items)
    if (!profiles.length) throw new SolidError('Select closed shapes: circles, ellipses, closed polylines or splines, or lines and arcs that join end to end.')
    const skipped = open.length + other.length
    if (skipped) this.warn(`${skipped} object(s) skipped because they do not form a closed shape.`)
    return profiles
  }
  /** Xoá đường gốc sau khi dựng, như DELOBJ của AutoCAD. */
  protected consume(context: AcApContext, sources: AcDbEntity[]) {
    context.doc.entityService.eraseEntities([...new Set(sources.map(s => s.objectId))])
  }
}

export class ExtrudeCmd extends ProfileCommand {
  protected async work(context: AcApContext) {
    const profiles = await this.profiles(context, 'Select closed objects to extrude:')
    if (!profiles) return
    const n = profiles[0].normal
    if (profiles.some(p => Math.abs(dot(p.normal, n)) < 1 - 1e-9)) throw new SolidError('Extrude shapes that lie in parallel planes together, one group at a time.')
    const ask = (words: readonly string[]) =>
      askLength('Specify height of extrusion:', { base: profiles[0].center, along: n, def: memory.height, words, preview: v => swept(profiles, mul(n, v)) })
    let taper = 0
    let h = await ask(['Taper'])
    if (h === 'Taper') {
      const degrees = await askDistance('Specify angle of taper (degrees, positive narrows)', memory.taper)
      if (degrees === undefined) return
      if (Math.abs(degrees) >= 89) throw new SolidError('The taper angle must be between -89 and 89 degrees.')
      memory.taper = degrees
      taper = (degrees * Math.PI) / 180
      h = await ask([])
    }
    if (typeof h !== 'number' || !h) return
    const made = await build({ op: 'extrude', profiles: profiles.map(p => p.brep), vector: mul(n, h), taper })
    memory.height = h
    this.consume(context, profiles.flatMap(p => p.sources))
    this.add(context, made)
  }
}

export class RevolveCmd extends ProfileCommand {
  protected async work(context: AcApContext) {
    const profiles = await this.profiles(context, 'Select closed objects to revolve:')
    if (!profiles) return
    const m = ucs(context.doc.database)
    const first = await askSpot('Specify start point of the axis:', { words: ['Object', 'X', 'Y'] })
    if (!first) return
    let at: Vec
    let axis: Vec
    if (first.point) {
      at = first.point
      const second = await askSpot('Specify end point of the axis:', { base: at, preview: p => [...at, ...p] })
      if (!second?.point) return
      axis = sub(second.point, at)
    } else if (first.word === 'Object') {
      const pick = await askEntity(context, 'Select a line to use as the axis:')
      if (!pick) return
      const path = pathFrom([pick.entity])
      if (path.length !== 1 || path[0].curve?.kind !== 'line') throw new SolidError('The axis must be a straight line.')
      at = path[0].from.at
      axis = sub(path[0].to.at, at)
    } else {
      at = m.t
      axis = first.word === 'X' ? m.x : m.y
    }
    if (len(axis) < 1e-9) throw new SolidError('The two points of the axis must be different.')
    const degrees = await askDistance('Specify angle of revolution (degrees)', 360)
    if (!degrees) return
    const angle = (Math.max(-360, Math.min(360, degrees)) * Math.PI) / 180
    const made = await build({ op: 'revolve', profiles: profiles.map(p => p.brep), at, axis: unit(axis), angle })
    this.consume(context, profiles.flatMap(p => p.sources))
    this.add(context, made)
  }
}

export class SweepCmd extends ProfileCommand {
  protected async work(context: AcApContext) {
    const profiles = await this.profiles(context, 'Select closed objects to sweep:')
    if (!profiles) return
    const guide = await askSelection(context, 'Select the sweep path:')
    if (!guide.length) return
    const path = pathFrom(guide)
    const { at, dir } = pathStart(path)
    const made: Made[] = []
    for (const p of profiles) made.push(...(await build({ op: 'sweep', profile: onPath(p, at, dir), path })))
    this.consume(context, profiles.flatMap(p => p.sources))
    this.add(context, made)
  }
}

/** Đặt tiết diện vuông góc với đường dẫn, tâm nằm ở điểm đầu. Đã đặt đúng chỗ rồi thì giữ nguyên. */
function onPath({ brep, normal, center }: Profile, at: Vec, dir: Vec): Brep {
  const placed = Math.abs(dot(normal, dir)) > 1 - 1e-9 && Math.abs(dot(sub(center, at), dir)) < 1e-6
  if (placed) return brep
  const from = frameAlong(normal, center)
  const to = frameAlong(dir, at)
  // Quay từ hệ trục của tiết diện sang hệ trục của đường dẫn.
  const spin = (v: Vec) => turn(to, [dot(v, from.x), dot(v, from.y), dot(v, from.z)])
  const m = { x: spin([1, 0, 0]), y: spin([0, 1, 0]), z: spin([0, 0, 1]), t: [0, 0, 0] as Vec }
  return transformBrep(brep, { ...m, t: sub(at, turn(m, center)) })
}

export class LoftCmd extends ProfileCommand {
  protected async work(context: AcApContext) {
    const found: Profile[] = []
    for (;;) {
      const next = await askSelection(context, found.length ? `Select section ${found.length + 1} (Enter or Esc when done):` : 'Select closed sections in order, one at a time (select an outline together with its holes):')
      if (!next.length) break
      const profiles = withHoles(profilesFrom(next).profiles)
      if (!profiles.length) this.warn('That is not a closed shape.')
      for (const p of profiles) {
        if (found.some(f => f.sources[0] === p.sources[0])) continue
        found.push(p)
        this.mark(swept([p], [0, 0, 0]))
      }
    }
    if (!found.length) return
    if (found.length < 2) throw new SolidError('A loft needs at least two sections.')
    const kind = await askKeyword('Shape between sections:', ['Smooth', 'Ruled'] as const, 'Smooth')
    if (!kind) return
    const made = await build({ op: 'loft', sections: found.map(f => f.brep), ruled: kind === 'Ruled' || found.length === 2 })
    this.consume(context, found.flatMap(p => p.sources))
    this.add(context, made)
  }
}

export class UnionCmd extends SolidCommand {
  protected async work(context: AcApContext) {
    const items = await this.bodies(context, 'Select solids or regions to join:', 2)
    if (!items) return
    const made = await build({ op: 'union', bodies: items.map(brepOf) })
    if (this.replace(context, items[0], made)) context.doc.entityService.eraseEntities(items.slice(1).map(e => e.objectId))
  }
}

export class IntersectCmd extends SolidCommand {
  protected async work(context: AcApContext) {
    const items = await this.bodies(context, 'Select solids or regions to intersect:', 2)
    if (!items) return
    const made = await build({ op: 'intersect', bodies: items.map(brepOf) })
    if (this.replace(context, items[0], made)) context.doc.entityService.eraseEntities(items.slice(1).map(e => e.objectId))
  }
}

export class SubtractCmd extends SolidCommand {
  protected async work(context: AcApContext) {
    const bodies = await this.bodies(context, 'Select solids or regions to subtract from:')
    if (!bodies) return
    const picked = await this.bodies(context, 'Select solids or regions to subtract:')
    if (!picked) return
    const tools = picked.filter(t => !bodies.includes(t))
    if (!tools.length) throw new SolidError('Select different objects to subtract.')
    if (isRegion(tools[0]) !== isRegion(bodies[0])) throw new SolidError('Select only regions, or only 3D solids.')
    const results: Made[][] = []
    for (const b of bodies) results.push(await build({ op: 'subtract', bodies: [brepOf(b)], tools: tools.map(brepOf) }))
    const gone = results.filter(r => !r.length).length
    let changed = 0
    bodies.forEach((b, i) => (changed += Number(this.replace(context, b, results[i]))))
    if (changed) context.doc.entityService.eraseEntities(tools.map(e => e.objectId))
    if (gone) this.notify(`${gone} object(s) were completely removed.`)
  }
}

export class SliceCmd extends SolidCommand {
  protected async work(context: AcApContext) {
    const items = await this.solids(context, 'Select solids to slice:')
    if (!items) return
    const m = ucs(context.doc.database)
    const first = await askSpot('Specify first point of the slicing plane:', { words: ['XY', 'YZ', 'ZX', 'Points'] })
    if (!first) return
    let at: Vec
    let normal: Vec
    if (first.point) {
      at = first.point
      const second = await askSpot('Specify second point (the plane is perpendicular to the XY plane):', { base: at, preview: p => [...at, ...p] })
      if (!second?.point) return
      normal = cross(sub(second.point, at), m.z)
    } else if (first.word === 'Points') {
      const p: Vec[] = []
      for (const n of ['first', 'second', 'third']) {
        const r = await askSpot(`Specify ${n} point on the plane:`, { base: p[p.length - 1] })
        if (!r?.point) return
        p.push(r.point)
      }
      at = p[0]
      normal = cross(sub(p[1], p[0]), sub(p[2], p[0]))
    } else {
      const r = await askSpot(`Specify a point on the ${first.word} plane:`)
      if (!r?.point) return
      at = r.point
      normal = first.word === 'XY' ? m.z : first.word === 'YZ' ? m.x : m.y
    }
    if (len(normal) < 1e-9) throw new SolidError('These points do not define a plane.')
    const n = unit(normal)
    const side = await askSpot('Specify a point on the side to keep, or press Enter to keep both sides:', { empty: true, words: ['Both'] })
    if (!side) return
    const keep = side.point && dot(sub(side.point, at), n)
    if (keep !== undefined && Math.abs(keep) < 1e-9) throw new SolidError('Pick a point that is not on the slicing plane.')
    let cut = 0
    const jobs: [AcDbEntity, Made[]][] = []
    for (const e of items) {
      const made = await build({ op: 'slice', bodies: [brepOf(e)], at, normal: n })
      if (made.length < 2) continue
      // Kết quả luôn theo thứ tự: phía pháp tuyến trước, phía ngược lại sau.
      jobs.push([e, keep === undefined ? made : [made[keep > 0 ? 0 : 1]]])
    }
    for (const [e, made] of jobs) cut += Number(this.replace(context, e, made))
    this.notify(cut ? `${cut} solid(s) sliced.` : 'The plane does not cross the selected solids.')
  }
}

abstract class PickCommand extends SolidCommand {
  /** Chỉ các cạnh của cùng một khối. */
  protected async edges(context: AcApContext, message: string) {
    let target: AcDbEntity | undefined
    let brep: Brep | undefined
    const points: Vec[] = []
    for (;;) {
      const pick = await askEntity(context, points.length ? 'Select another edge of the same solid (Enter or Esc when done):' : message)
      if (!pick) break
      if (!isSolid(pick.entity)) {
        this.warn('That object is not a 3D solid.')
        continue
      }
      if (target && pick.entity !== target) {
        this.warn('Select edges of one solid at a time.')
        continue
      }
      target = pick.entity
      brep ??= brepOf(target)
      const press = lastPress()
      const view = currentView()
      const edge = press && nearestEdge(brep, projector(view), rayAt(view, press), [press.x, press.y], 14)
      if (!edge) {
        this.warn('Click closer to an edge.')
        continue
      }
      points.push(middleOf(edge))
      this.mark(lines(edgePoints(edge)))
    }
    return target && brep && points.length ? { target, brep, points } : undefined
  }

  private readonly meshes = new Map<AcDbEntity, Mesh>()

  protected override clearMarks() {
    super.clearMarks()
    this.meshes.clear()
  }

  /**
   * Mặt nằm ngay dưới con trỏ, phía gần mắt nhất.
   * Thư viện chỉ nhận biết đường nét, nên phải tự dò để bấm được vào giữa mặt.
   */
  protected async faceAt(context: AcApContext, press: { x: number; y: number }) {
    const ray = rayAt(currentView(), press)
    const near = selectable(context)
      .filter(isSolid)
      .flatMap(target => {
        const { min, max } = target.geometricExtents
        const from = boxHit(ray, [min.x, min.y, min.z], [max.x, max.y, max.z])
        return from === undefined ? [] : [{ target, from }]
      })
      .sort((a, b) => a.from - b.from)
    let best: { target: AcDbEntity; mesh: Mesh; face: number; far: number } | undefined
    for (const { target, from } of near) {
      if (best && best.far < from) break
      const mesh = this.meshes.get(target) ?? (await compute({ op: 'mesh', bodies: [brepOf(target)] })).meshes![0]
      this.meshes.set(target, mesh)
      const hit = faceHit(ray, mesh)
      if (hit && (!best || hit.far < best.far)) best = { target, mesh, ...hit }
    }
    if (!best) return undefined
    const face = best.mesh.faces[best.face]
    const edge = outline(face)
    this.mark(edge)
    return { target: best.target, brep: brepOf(best.target), point: insideFace(face), normal: normalOf(face), edge, points: face.points }
  }

  /** Hỏi một mặt; bấm trượt thì hỏi lại. Enter hoặc Esc trả về undefined. */
  protected async face(context: AcApContext, message: string, known?: AcDbEntity) {
    for (;;) {
      const at = await askSpot(message, { empty: true })
      if (!at?.point) return undefined
      const press = lastPress()
      const found = press && (await this.faceAt(context, press))
      if (!found) this.warn('Click inside a face of a solid.')
      else if (known && found.target !== known) this.warn('Select faces of one solid at a time.')
      else return found
    }
  }
}

/** Biên của lưới một mặt: các cạnh tam giác chỉ dùng một lần. */
function outline({ points, triangles }: Mesh['faces'][0]) {
  const used = new Map<string, [number, number] | null>()
  for (const [a, b, c] of triangles) {
    for (const [i, j] of [[a, b], [b, c], [c, a]] as [number, number][]) {
      const back = `${j}-${i}`
      if (used.has(back)) used.set(back, null)
      else used.set(`${i}-${j}`, [i, j])
    }
  }
  return [...used.values()].flatMap(e => (e ? [...points[e[0]], ...points[e[1]]] : []))
}

export class FilletEdgeCmd extends PickCommand {
  protected async work(context: AcApContext) {
    const pick = await this.edges(context, 'Select an edge to round:')
    if (!pick) return
    const r = await askDistance('Specify fillet radius', memory.fillet || undefined)
    if (!r || r <= 0) return
    const made = await build({ op: 'fillet', body: pick.brep, edges: pick.points, radius: r })
    memory.fillet = r
    this.replace(context, pick.target, made)
  }
}

export class ChamferEdgeCmd extends PickCommand {
  protected async work(context: AcApContext) {
    const pick = await this.edges(context, 'Select an edge to bevel:')
    if (!pick) return
    const d = await askDistance('Specify chamfer distance', memory.chamfer || undefined)
    if (!d || d <= 0) return
    const made = await build({ op: 'chamfer', body: pick.brep, edges: pick.points, distance: d })
    memory.chamfer = d
    this.replace(context, pick.target, made)
  }
}

export class ShellCmd extends PickCommand {
  protected async work(context: AcApContext) {
    const first = await this.face(context, 'Select a face to open:')
    if (!first) return
    const open = [first.point]
    for (;;) {
      const next = await this.face(context, 'Select another face to open (Enter or Esc when done):', first.target)
      if (!next) break
      open.push(next.point)
    }
    const t = await askDistance('Specify wall thickness', memory.wall || undefined)
    if (!t || t <= 0) return
    const made = await build({ op: 'shell', body: first.brep, open, thickness: t })
    memory.wall = t
    this.replace(context, first.target, made)
  }
}

interface FacePick {
  target: AcDbEntity
  brep: Brep
  point: Vec
  normal: Vec
  edge: number[]
  points: Vec[]
  profile?: undefined
}
/** Mặt vừa bấm có phải mặt trụ, nón hay cầu không. */
function roundAt(brep: Brep, { points, point, normal }: FacePick): Round | undefined {
  // Viền của mặt đáy phẳng cũng nằm trọn trên mặt trụ hay mặt cầu.
  if (points.every(p => Math.abs(dot(sub(p, point), normal)) < 1e-6 * Math.max(1, gap(p, point)))) return undefined
  return facesOf(brep)
    .map(f => roundOf(f.surface, f.reversed))
    .find(r => r && points.every(p => onRound(r, p, 1e-4 * Math.max(1, r.radius))) && dot(outwardAt(r, point), normal) > 0)
}

export class PressPullCmd extends PickCommand {
  protected async work(context: AcApContext) {
    const press = await this.pickOrProfile(context)
    if (!press) return
    if (press.profile) {
      const p = press.profile
      const h = await askLength('Specify height of extrusion:', { base: p.center, along: p.normal, def: memory.height, preview: v => swept([p], mul(p.normal, v)) })
      if (typeof h !== 'number' || !h) return
      memory.height = h
      return this.add(context, await build({ op: 'extrude', profiles: [p.brep], vector: mul(p.normal, h) }))
    }
    const { target, brep, point, edge } = press
    const round = roundAt(brep, press)
    if (round) return this.resize(context, press, round)
    const { normal } = press
    const d = await askLength('Specify distance (positive pulls out, negative pushes in):', {
      base: point,
      along: normal,
      def: memory.pull,
      preview: v => {
        const moved = edge.map((c, i) => c + normal[i % 3] * v)
        return [...edge, ...moved]
      }
    })
    if (typeof d !== 'number' || !d) return
    const made = await build({ op: 'presspull', body: brep, face: point, distance: d })
    memory.pull = d
    this.replace(context, target, made)
  }

  /** Mặt trụ, nón, cầu: đổi bán kính. */
  private async resize(context: AcApContext, { target, brep, point: near, edge }: FacePick, round: Round) {
    const point = ontoRound(round, near)
    const normal = outwardAt(round, point)
    const sign = round.convex ? 1 : -1
    // Đường viền phóng ra hay thu vào theo hướng vuông góc với mặt tại từng điểm.
    const preview = (v: number) => {
      const moved: number[] = []
      for (let i = 0; i < edge.length; i += 3) {
        const p: Vec = [edge[i], edge[i + 1], edge[i + 2]]
        moved.push(...add(p, mul(outwardAt(round, p), v)))
      }
      return moved
    }
    let d = await askLength('Specify distance (positive adds material, negative removes it):', {
      base: point, along: normal, def: memory.pull, words: round.kind === 'cone' ? [] : ['Diameter'], preview
    })
    if (d === 'Diameter') {
      const size = await askLength('Specify new diameter:', { base: point, def: Number((round.radius * 2).toPrecision(12)), preview: v => preview((v / 2 - round.radius) * sign) })
      if (typeof size !== 'number') return
      if (size <= 0) throw new SolidError('The diameter must be greater than zero.')
      d = (size / 2 - round.radius) * sign
    } else if (typeof d === 'number') memory.pull = d
    if (typeof d !== 'number' || Math.abs(d) < 1e-9) return
    this.replace(context, target, await build({ op: 'presspull', body: brep, face: point, distance: d }))
  }

  private async pickOrProfile(context: AcApContext): Promise<{ profile: Profile } | FacePick | undefined> {
    for (;;) {
      const at = await askSpot('Select a flat face of a solid, or a closed 2D shape:', { empty: true })
      if (!at?.point) return undefined
      const press = lastPress()
      if (press) {
        // Đường khép kín vẽ nằm trên một mặt thì được chọn trước mặt đó.
        const { blockTable } = context.doc.database.tables
        for (const { id } of currentView().pickFromScreen(press)) {
          const curve = blockTable.getEntityById(id)
          const profile = curve instanceof AcDbCurve ? profilesFrom([curve]).profiles[0] : undefined
          if (profile) return { profile }
        }
        const face = await this.faceAt(context, press)
        if (face) return face
      }
      this.warn('Click inside a flat face of a solid, or on a closed 2D shape.')
    }
  }
}

const matrix = (m: Motion) => new AcGeMatrix3d().set(m.x[0], m.y[0], m.z[0], m.t[0], m.x[1], m.y[1], m.z[1], m.t[1], m.x[2], m.y[2], m.z[2], m.t[2], 0, 0, 0, 1)
/** Phép biến hình tuyến tính `f` đặt gốc tại điểm `at`. */
function about(at: Vec, f: (v: Vec) => Vec): AcGeMatrix3d {
  const m = { x: f([1, 0, 0]), y: f([0, 1, 0]), z: f([0, 0, 1]), t: [0, 0, 0] as Vec }
  return matrix({ ...m, t: sub(at, away(at, m)) })
}

abstract class SpaceEditCommand extends SolidCommand {
  protected apply(context: AcApContext, items: AcDbEntity[], m: AcGeMatrix3d) {
    context.doc.entityService.transformEntities(items, m, { regenerateDimensions: true })
  }
  protected shapes(items: AcDbEntity[]) {
    return items.slice(0, 50).flatMap(e => (isSolid(e) ? [...wireframe(brepOf(e))] : []))
  }
}

export class Move3dCmd extends SpaceEditCommand {
  protected async work(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to move:')
    if (!items.length) return
    const from = await askSpot('Specify base point:')
    if (!from?.point) return
    const a = from.point
    const shape = this.shapes(items)
    const to = await askSpot('Specify second point (for example @0,0,50 to move up):', { base: a, preview: p => [...a, ...p, ...shape.map((c, i) => c + p[i % 3] - a[i % 3])] })
    if (!to?.point) return
    const d = sub(to.point, a)
    this.apply(context, items, new AcGeMatrix3d().makeTranslation(d[0], d[1], d[2]))
  }
}

export class Rotate3dCmd extends SpaceEditCommand {
  protected async work(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to rotate:')
    if (!items.length) return
    const m = ucs(context.doc.database)
    const base = await askSpot('Specify base point:')
    if (!base?.point) return
    const at = base.point
    const end = await askSpot('Specify a second point on the rotation axis, or choose an axis:', { base: at, words: ['X', 'Y', 'Z'], preview: p => [...at, ...p] })
    if (!end) return
    const axis = end.point ? sub(end.point, at) : { X: m.x, Y: m.y, Z: m.z }[end.word as 'X']
    if (!axis || len(axis) < 1e-9) throw new SolidError('The two points of the axis must be different.')
    const degrees = await askDistance('Specify rotation angle (degrees)', 90)
    if (!degrees) return
    const n = unit(axis)
    const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
    this.apply(context, items, about(at, v => add(add(mul(v, c), mul(cross(n, v), s)), mul(n, dot(n, v) * (1 - c)))))
  }
}

/** Phóng to, thu nhỏ theo ba hướng riêng biệt của hệ trục đang dùng. */
export class Scale3dCmd extends SpaceEditCommand {
  protected async work(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to scale:')
    if (!items.length) return
    const m = ucs(context.doc.database)
    const base = await askSpot('Specify base point:')
    if (!base?.point) return
    const k: number[] = []
    for (const axis of ['X', 'Y', 'Z']) {
      const v = await askDistance(`Specify ${axis} scale factor`, k.length ? k[k.length - 1] : 1)
      if (v === undefined) return
      if (v <= 0) throw new SolidError('Scale factors must be greater than zero.')
      k.push(v)
    }
    const way = about(base.point, v => add(add(mul(m.x, k[0] * dot(v, m.x)), mul(m.y, k[1] * dot(v, m.y))), mul(m.z, k[2] * dot(v, m.z))))
    if (k.every(v => Math.abs(v - k[0]) < 1e-12)) return this.apply(context, items, way)
    const solids = items.filter(isSolid)
    if (solids.length < items.length) this.warn('Only 3D solids can be scaled by different factors. Other objects were not changed.')
    const motion = motionOf(way)
    for (const e of solids) {
      const brep = brepOf(e)
      // Mặt cầu, mặt xuyến không còn tròn nên phải dựng lại; các mặt khác chỉ cần biến hình.
      if (facesOf(brep).some(f => f.surface.kind === 'sphere' || f.surface.kind === 'torus')) this.replace(context, e, await build({ op: 'stretch', body: brep, motion }))
      else this.apply(context, [e], way)
    }
  }
}

export class Mirror3dCmd extends SpaceEditCommand {
  protected async work(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to mirror:')
    if (!items.length) return
    const m = ucs(context.doc.database)
    const plane = await askKeyword('Mirror across which plane?', ['XY', 'YZ', 'ZX', 'Points'] as const, 'YZ')
    if (!plane) return
    const p: Vec[] = []
    for (const n of plane === 'Points' ? ['first', 'second', 'third'] : ['a']) {
      const r = await askSpot(`Specify ${n} point on the mirror plane:`, { base: p[p.length - 1] })
      if (!r?.point) return
      p.push(r.point)
    }
    const normal = { XY: m.z, YZ: m.x, ZX: m.y, 'Points': p[2] ? cross(sub(p[1], p[0]), sub(p[2], p[0])) : m.z }[plane]
    if (len(normal) < 1e-9) throw new SolidError('These points do not define a plane.')
    const erase = await askKeyword('Erase source objects?', ['Yes', 'No'] as const, 'No')
    if (!erase) return
    const n = unit(normal)
    const flip = about(p[0], v => sub(v, mul(n, 2 * dot(v, n))))
    if (erase === 'Yes') return this.apply(context, items, flip)
    for (const e of items) {
      const copy = e.clone() as AcDbEntity
      copy.transformBy(flip)
      ownerOf(context, e).appendEntity(copy)
    }
  }
}

const round = (v: number) => (Math.abs(v) >= 1e7 || (v && Math.abs(v) < 1e-4) ? v.toExponential(6) : String(Math.round(v * 1e4) / 1e4))
const spot = (v: Vec) => v.map(c => round(Math.abs(c) < 1e-6 ? 0 : c)).join(', ')

export class MassPropCmd extends SolidCommand {
  constructor() {
    super()
    this.recordsUndoStack = false
  }
  protected async work(context: AcApContext) {
    const items = await this.bodies(context, 'Select solids or regions to measure:')
    if (!items) return
    if (isRegion(items[0])) return this.plates(items)
    const m = (await compute({ op: 'mass', bodies: items.map(brepOf) })).mass as Mass
    this.notify(
      [
        `Solids: ${items.length}`,
        `Volume: ${round(m.volume)}`,
        `Surface area: ${round(m.area)}`,
        `Centroid: ${spot(m.center)}`,
        `Bounding box: ${spot(m.min)} to ${spot(m.max)}`,
        `Size: ${spot(sub(m.max, m.min))}`
      ].join('   |   ')
    )
  }
  private plates(items: AcDbEntity[]) {
    const all = items.map(plateIn).filter(p => !!p)
    if (!all.length) throw new SolidError('These regions cannot be measured.')
    const area = all.reduce((n, p) => n + p.area, 0)
    const center = all.reduce<Vec>((c, p) => add(c, mul(p.center, p.area / area)), [0, 0, 0])
    const facts = [`Regions: ${all.length}`, `Area: ${round(area)}`, `Perimeter: ${round(all.reduce((n, p) => n + p.perimeter, 0))}`, `Centroid: ${spot(center)}`]
    // Mô men quán tính chỉ có nghĩa rõ ràng khi mọi vùng cùng nằm ngang.
    if (all.every(p => p.flat && p.normal[2] > 0)) {
      const sum = (own: (p: (typeof all)[0]) => number, i: 0 | 1, j: 0 | 1) => all.reduce((n, p) => n + own(p) + p.area * (p.center[i] - center[i]) * (p.center[j] - center[j]), 0)
      const [ix, iy, ixy] = [sum(p => p.ix, 1, 1), sum(p => p.iy, 0, 0), sum(p => p.ixy, 0, 1)]
      facts.push(`Moments of inertia about the centroid: X ${round(ix)}, Y ${round(iy)}, XY ${round(Math.abs(ixy) < 1e-9 * (ix + iy) ? 0 : ixy)}`, `Radii of gyration: X ${round(Math.sqrt(ix / area))}, Y ${round(Math.sqrt(iy / area))}`)
    }
    this.notify(facts.join('   |   '))
  }
}

const S = Math.SQRT1_2
const up = (x: number, y: number, z: number) => ({ x, y, z })
const LOOKS = {
  Top: [up(0, 0, 1), up(0, 1, 0)],
  Bottom: [up(0, 0, -1), up(0, 1, 0)],
  Front: [up(0, -1, 0), up(0, 0, 1)],
  Back: [up(0, 1, 0), up(0, 0, 1)],
  Left: [up(-1, 0, 0), up(0, 0, 1)],
  Right: [up(1, 0, 0), up(0, 0, 1)],
  SW: [up(-S, -S, Math.SQRT1_2), up(0, 0, 1)],
  SE: [up(S, -S, Math.SQRT1_2), up(0, 0, 1)],
  NE: [up(S, S, Math.SQRT1_2), up(0, 0, 1)],
  NW: [up(-S, S, Math.SQRT1_2), up(0, 0, 1)]
} as const
export type Look = keyof typeof LOOKS

/** Đổi sang một hướng nhìn có sẵn và đưa cả bản vẽ vào khung. */
export class LookCmd extends WriteCommand {
  private readonly look?: Look
  constructor(look?: Look) {
    super()
    this.look = look
    this.recordsUndoStack = false
  }
  async execute(context: AcApContext) {
    const view = context.view as AcTrView2d
    if (!view.canOrbit) return this.warn('3D views are available in model space only. Switch to the Model tab first.')
    const look = this.look ?? (await askKeyword('Choose a view:', Object.keys(LOOKS) as Look[], 'SE'))
    if (!look) return
    const [directionFromTarget, top] = LOOKS[look]
    showAllInSpace(view, { directionFromTarget: { ...directionFromTarget }, up: tilt(directionFromTarget, top) })
  }
}
/** Hướng lên của màn hình phải vuông góc với hướng nhìn. */
function tilt(d: { x: number; y: number; z: number }, u: { x: number; y: number; z: number }) {
  const [a, b]: Vec[] = [unit([d.x, d.y, d.z]), [u.x, u.y, u.z]]
  const v = unit(sub(b, mul(a, dot(a, b))))
  return up(v[0], v[1], v[2])
}

export class ShadeCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const { database } = context.doc
    const shaded = AcApVisualStyleService.currentKind(database) === 'Realistic'
    AcApVisualStyleService.applyKind(database, shaded ? '2dWireframe' : 'Realistic')
    AcApDocManager.instance.regen()
    this.notify(shaded ? 'Wireframe display.' : 'Shaded display.')
  }
}

