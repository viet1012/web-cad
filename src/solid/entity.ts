import {
  AcDb3dSolid,
  AcDbArc,
  AcDbCircle,
  AcDbDwgVersion,
  type AcDbDxfFiler,
  AcDbEllipse,
  type AcDbEntity,
  AcDbLine,
  AcDbOsnapMode,
  acdbPreferMeshWireframe,
  AcDbRegion,
  AcDbSpline,
  AcGeBox3d,
  acgeGetOcsReferenceVector,
  AcGeMatrix3d,
  AcGePoint3d,
  type AcGePoint3dLike,
  AcGeVector3d
} from '@mlightcad/data-model'

import { readAcis } from './acisRead.ts'
import { writeSab, writeSat } from './acisWrite.ts'
import { type Brep, curvePoint, type Edge, edgeRange, edgesOf, facesOf, transformBrep } from './brep.ts'
import type { Mesh } from './kernelOps.ts'
import { isPlate, type Plate, plateOf } from './plate.ts'
import { mul, add, cross, dot, len, type Motion, neg, uniformScale, type Vec } from './vec.ts'
import { wireframe } from './wire.ts'

/** Phần dữ liệu bên trong của khối 3D ở thư viện (data-model 1.17.0). */
interface Inside {
  _acisData: string
  _sabBytes?: Uint8Array
  _version?: number
  _pendingTransform?: AcGeMatrix3d
  _points: AcGePoint3d[]
  _wireframe: Float64Array
  _mesh?: { faces: Vec[][]; triangles: { positions: Vec[]; triangles: [number, number, number][] }[]; diagnostics: unknown[] }
  dxfTypeName: string
}
type Modeler = AcDbEntity & Inside
const base = Object.getPrototypeOf(AcDb3dSolid.prototype) as Omit<Modeler, 'transformBy' | 'dxfOutFields'> & {
  rebuildGeometryCaches(): void
  subWorldDraw(renderer: unknown): unknown
  transformBy(m: AcGeMatrix3d): unknown
  dxfOutFields(f: AcDbDxfFiler): unknown
  subExplode(): AcDbEntity[] | undefined
}
const inside = (e: AcDbEntity) => e as Modeler

/** Khối 3D, tấm phẳng (REGION) hoặc mặt cong, tức mọi thứ lưu bằng ACIS. */
export const isModeler = (e: unknown): e is AcDb3dSolid => Object.prototype.isPrototypeOf.call(base, e as object)
export const isSolid = (e: unknown): e is AcDb3dSolid => e instanceof AcDb3dSolid
export const isRegion = (e: unknown): e is AcDbRegion => e instanceof AcDbRegion

export function motionOf({ elements: e }: AcGeMatrix3d): Motion {
  return { x: [e[0], e[1], e[2]], y: [e[4], e[5], e[6]], z: [e[8], e[9], e[10]], t: [e[12], e[13], e[14]] }
}

const known = new WeakMap<object, { payload: unknown; pending: unknown; brep: Brep }>()

/** Hình khối chính xác, đã tính cả các lần dời và xoay. Ném UnsupportedShape nếu không đọc được. */
export function brepOf(entity: AcDbEntity): Brep {
  const e = inside(entity)
  const payload = e._sabBytes ?? e._acisData
  const pending = e._pendingTransform
  const hit = known.get(e)
  if (hit && hit.payload === payload && hit.pending === pending) return hit.brep
  const stored = readAcis(payload)
  const brep = pending ? transformBrep(stored, motionOf(pending)) : stored
  known.set(e, { payload, pending, brep })
  return brep
}
/** Khối bị kéo méo mà hình chính xác phải nhờ nhân 3D tính. */
export function needsStretch(entity: AcDbEntity): { brep: Brep; motion: Motion; key: object } | undefined {
  if (!isModeler(entity)) return undefined
  const e = inside(entity)
  const pending = e._pendingTransform
  if (!pending || uniformScale(motionOf(pending)) || tryBrep(e)) return undefined
  try {
    const brep = readAcis(e._sabBytes ?? e._acisData)
    return brep.sheet ? undefined : { brep, motion: motionOf(pending), key: pending }
  } catch {
    return undefined
  }
}
export function setStretched(entity: AcDbEntity, brep: Brep) {
  const e = inside(entity)
  e._sabBytes = writeSab(brep)
  e._acisData = ''
  e._pendingTransform = undefined
}
/** Bỏ bản hình khối đang nhớ tạm để trả bộ nhớ. */
export const forget = (e: AcDbEntity) => known.delete(e)
const tryBrep = (e: AcDbEntity) => {
  try {
    return brepOf(e)
  } catch {
    return undefined
  }
}

const libraryMesh = (m: Mesh): NonNullable<Inside['_mesh']> => ({
  faces: [],
  triangles: m.faces.map(f => ({ positions: f.points, triangles: f.triangles })),
  diagnostics: []
})
/** Gắn bề mặt để hiện ở chế độ tô bóng. Chỉ là phần hiển thị, không làm bản vẽ thành "đã sửa". */
export const setMesh = (e: AcDbEntity, mesh: Mesh) => {
  inside(e)._mesh = libraryMesh(mesh)
}
export const hasMesh = (e: AcDbEntity) => !!inside(e)._mesh

/** Khối đặc, hoặc REGION nếu là tấm phẳng. */
export function solidEntity(brep: Brep, mesh?: Mesh): AcDb3dSolid | AcDbRegion {
  const e = new (brep.sheet ? AcDbRegion : AcDb3dSolid)({ sabBytes: writeSab(brep) })
  if (mesh) setMesh(e, mesh)
  return e
}

const plates = new WeakMap<Brep, Plate>()
/** Diện tích, chu vi… của REGION; undefined nếu đối tượng không phải tấm phẳng đọc được. */
export function plateIn(e: AcDbEntity): Plate | undefined {
  const b = isRegion(e) ? tryBrep(e) : undefined
  if (!b || !isPlate(b)) return undefined
  if (!plates.has(b)) plates.set(b, plateOf(b))
  return plates.get(b)
}

/** Một cạnh trở lại thành đối tượng 2D. */
function outline(e: Edge): AcDbEntity[] {
  const c = e.curve
  if (!c) return []
  if (c.kind === 'line') return [new AcDbLine(point(e.from.at), point(e.to.at))]
  if (c.kind === 'nurbs') return [new AcDbSpline(c.points.map(point), c.knots, c.weights, c.degree, e.from === e.to)]
  const v = (p: Vec) => new AcGeVector3d(p[0], p[1], p[2])
  // Nhìn từ trên xuống thì luôn đi ngược chiều kim đồng hồ, như đối tượng vẽ bằng lệnh thường.
  const down = c.normal[2] < -1e-9
  const n = down ? neg(c.normal) : c.normal
  const [t0, t1] = down ? edgeRange(e).map(t => -t).reverse() : edgeRange(e)
  const whole = e.from === e.to
  if (Math.abs(c.ratio - 1) > 1e-9) {
    // Bán trục lớn phải là trục dài hơn.
    const long = c.ratio <= 1
    const major = long ? c.major : mul(cross(n, c.major), c.ratio)
    const spin = long ? 0 : Math.PI / 2
    return [new AcDbEllipse(point(c.center), v(n), v(major), len(major), len(major) * (long ? c.ratio : 1 / c.ratio), whole ? 0 : t0 - spin, whole ? Math.PI * 2 : t1 - spin)]
  }
  if (whole) return [new AcDbCircle(point(c.center), len(c.major), v(n))]
  const x = acgeGetOcsReferenceVector(v(n))
  const axis: Vec = [x.x, x.y, x.z]
  const from = Math.atan2(dot(c.major, cross(n, axis)), dot(c.major, axis))
  const turn = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  return [new AcDbArc(point(c.center), len(c.major), turn(from + t0), turn(from + t1), v(n))]
}

/** Hình tạm bằng nét, dùng để xem trước và đánh dấu; không bao giờ được lưu. */
export function ghost(lines: ArrayLike<number>): AcDb3dSolid {
  const e = new AcDb3dSolid({ satText: '' })
  setLines(inside(e), Float64Array.from(lines))
  return e
}

function setLines(e: Inside, lines: Float64Array) {
  e._wireframe = lines
  const box = new AcGeBox3d()
  const p = new AcGePoint3d()
  for (let i = 0; i < lines.length; i += 3) box.expandByPoint(p.set(lines[i], lines[i + 1], lines[i + 2]))
  e._points = lines.length ? [new AcGePoint3d(box.min), new AcGePoint3d(box.max)] : []
}

const CACHES = ['_wireframe', '_points'] as const

function settle(e: Modeler) {
  const value = { configurable: true, enumerable: true, writable: true }
  Object.defineProperty(e, '_wireframe', { ...value, value: new Float64Array() })
  Object.defineProperty(e, '_points', { ...value, value: [] })
}

/** Dựng khung dây và kích thước ở lần đọc đầu tiên. */
function postpone(e: Modeler, build: (e: Modeler) => void) {
  for (const name of CACHES) {
    Object.defineProperty(e, name, {
      configurable: true,
      enumerable: true,
      get() {
        settle(e)
        build(e)
        return e[name]
      },
      set(value) {
        settle(e)
        ;(e as unknown as Record<string, unknown>)[name] = value
      }
    })
  }
}

let ask: ((e: AcDbEntity) => void) | undefined
/** Được gọi khi màn hình cần tô bóng một khối chưa có bề mặt. */
export const onMeshWanted = (f: typeof ask) => {
  ask = f
}

const LIGHTS: [Vec, number][] = [[[-0.32, -0.56, 0.76], 0.55], [[0.7, 0.5, 0.2], 0.12], [[0, 0, -1], 0.08]]
const AMBIENT = 0.42

/** Thư viện tô một màu phẳng nên không nhìn ra hình khối: nhân thêm độ sáng theo hướng của từng chỗ trên bề mặt. */
export function shade(drawn: unknown) {
  type Attribute = { count: number; needsUpdate: boolean; clone(): Attribute; getX(i: number): number; getY(i: number): number; getZ(i: number): number; setXYZ(i: number, x: number, y: number, z: number): void }
  type Part = {
    isMesh?: boolean
    material: { vertexColors: boolean }
    geometry: { getAttribute(n: string): Attribute | undefined; setAttribute(n: string, a: Attribute): void; computeVertexNormals(): void }
  }
  const root = drawn as { traverse?(f: (o: Part) => void): void } | undefined
  root?.traverse?.(({ isMesh, geometry, material }) => {
    if (!isMesh) return
    geometry.computeVertexNormals()
    const normal = geometry.getAttribute('normal')!
    let color = geometry.getAttribute('color')
    const own = color
    if (!color) geometry.setAttribute('color', (color = geometry.getAttribute('position')!.clone()))
    for (let i = 0; i < normal.count; i++) {
      const n: Vec = [normal.getX(i), normal.getY(i), normal.getZ(i)]
      const k = LIGHTS.reduce((sum, [l, power]) => sum + power * Math.max(0, n[0] * l[0] + n[1] * l[1] + n[2] * l[2]), AMBIENT)
      if (own) color.setXYZ(i, own.getX(i) * k, own.getY(i) * k, own.getZ(i) * k)
      else color.setXYZ(i, k, k, k)
    }
    color.needsUpdate = true
    material.vertexColors = true
  })
}

const point = (p: Vec) => new AcGePoint3d(p[0], p[1], p[2])
const snaps = new WeakMap<Brep, Map<AcDbOsnapMode, Vec[]>>()

function snapPoints(b: Brep, mode: AcDbOsnapMode): Vec[] {
  let all = snaps.get(b)
  if (!all) {
    all = new Map()
    const edges = edgesOf(b).filter(e => e.curve)
    const round = edges.flatMap(e => (e.curve!.kind === 'ellipse' ? [{ e, c: e.curve! as Extract<typeof e.curve, { kind: 'ellipse' }> }] : []))
    all.set(AcDbOsnapMode.EndPoint, edgesOf(b).filter(e => e.from !== e.to || !e.curve).flatMap(e => [e.from.at, e.to.at]))
    all.set(AcDbOsnapMode.MidPoint, edges.filter(e => e.from !== e.to).map(e => {
      const [t0, t1] = edgeRange(e)
      return curvePoint(e.curve!, (t0 + t1) / 2)
    }))
    all.set(AcDbOsnapMode.Center, [
      ...round.map(({ c }) => c.center),
      ...facesOf(b).flatMap(({ surface: s }) => (s.kind === 'sphere' || s.kind === 'torus' ? [s.center] : []))
    ])
    all.set(AcDbOsnapMode.Quadrant, round.filter(({ e }) => e.from === e.to).flatMap(({ c }) => {
      const minor = mul(cross(c.normal, c.major), c.ratio)
      return [c.major, neg(c.major), minor, neg(minor)].map(v => add(c.center, v))
    }))
    snaps.set(b, all)
  }
  return all.get(mode) ?? []
}

let done = false

/**
 * Sửa phần khối 3D của thư viện:
 *  - khung dây vẽ sai với dữ liệu SAT, thiếu đường sinh, và rung ở toạ độ lớn;
 *  - bề mặt tô bóng hầu như không dựng được;
 *  - khối đã soi gương, phóng to, hoặc khối mới trong bản vẽ đời cũ làm hỏng cả lần lưu;
 *  - không bắt điểm được vào góc và tâm của khối.
 */
export function installSolids() {
  if (done) return
  done = true
  const { rebuildGeometryCaches, dxfOutFields, subWorldDraw } = base

  const build = (e: Modeler) => {
    const brep = tryBrep(e)
    const lines = brep && wireframe(brep)
    // Không giữ lại: bản vẽ lớn có hàng nghìn khối.
    known.delete(e)
    if (lines?.length) setLines(e, lines)
    else rebuildGeometryCaches.call(e as never)
  }

  // Phần lớn khối trong bản vẽ lớn nằm ở block không ai dùng, nên chỉ dựng khung dây khi có người cần tới.
  base.rebuildGeometryCaches = function (this: Modeler) {
    // SURFACE có thêm lưới riêng do thư viện vẽ.
    if (this.dxfTypeName === 'SURFACE' || !(this._sabBytes?.length || this._acisData)) {
      settle(this)
      return rebuildGeometryCaches.call(this as never)
    }
    this._pendingTransform = undefined
    this._mesh = undefined
    postpone(this, build)
  }

  base.transformBy = function (this: Modeler, matrix: AcGeMatrix3d) {
    if (matrix.equals(AcGeMatrix3d.IDENTITY)) return this
    // Phải dựng xong khung dây ở chỗ cũ rồi mới dời.
    void this._wireframe
    this._pendingTransform = matrix.clone().multiply(this._pendingTransform ?? AcGeMatrix3d.IDENTITY)
    const p = new AcGePoint3d()
    const moved = (x: number, y: number, z: number) => p.set(x, y, z).applyMatrix4(matrix)
    const w = this._wireframe
    if (w.length) {
      const lines = new Float64Array(w.length)
      for (let i = 0; i < w.length; i += 3) {
        moved(w[i], w[i + 1], w[i + 2])
        lines[i] = p.x
        lines[i + 1] = p.y
        lines[i + 2] = p.z
      }
      setLines(this, lines)
    } else this._points.forEach(q => q.applyMatrix4(matrix))
    if (this._mesh) {
      const at = (v: Vec): Vec => (moved(v[0], v[1], v[2]), [p.x, p.y, p.z])
      this._mesh = {
        ...this._mesh,
        faces: this._mesh.faces.map(f => f.map(at)),
        triangles: this._mesh.triangles.map(f => ({ ...f, positions: f.positions.map(at) }))
      }
    }
    return this
  }

  base.subWorldDraw = function (this: Modeler, renderer: { triangleMesh?: unknown; lineSegments(a: unknown, n: number, i: unknown): unknown }) {
    void this._wireframe
    const shaded = !!renderer.triangleMesh && !acdbPreferMeshWireframe(renderer)
    if (shaded && this._mesh) {
      const drawn = subWorldDraw.call(this as never, renderer)
      shade(drawn)
      return drawn
    }
    if (shaded && this.dxfTypeName !== 'SURFACE' && (this._sabBytes?.length || this._acisData)) ask?.(this)
    const count = this._wireframe.length / 3
    if (count < 2) return subWorldDraw.call(this as never, renderer)
    // Chỉ số 16 bit của thư viện chỉ đếm được 65.536 điểm.
    const order = count > 65536 ? new Uint32Array(count) : new Uint16Array(count)
    for (let i = 0; i < count; i++) order[i] = i
    return renderer.lineSegments(this._wireframe, 3, order)
  } as typeof base.subWorldDraw

  base.subGetOsnapPoints = function (this: Modeler, mode: AcDbOsnapMode, _pick: AcGePoint3dLike, _last: AcGePoint3dLike, out: AcGePoint3dLike[]) {
    const brep = tryBrep(this)
    if (brep) out.push(...snapPoints(brep, mode).map(point))
  }

  // EXPLODE: REGION trở lại thành các đường biên.
  base.subExplode = function (this: Modeler) {
    const brep = isRegion(this) ? tryBrep(this) : undefined
    return brep && edgesOf(brep).flatMap(outline).map(e => e.setPropertiesFrom(this))
  }

  base.dxfOutFields = function (this: Modeler, filer: AcDbDxfFiler) {
    // Từ DWG 2013 (31) trở đi mới có chỗ chứa dạng nhị phân.
    const old = (filer.version ?? AcDbDwgVersion.latest).value < 31
    const binary = !!this._sabBytes?.length && !this._acisData
    if (!this._pendingTransform && !(binary && old)) return dxfOutFields.call(this as never, filer)
    const brep = tryBrep(this)
    if (!brep) return dxfOutFields.call(this as never, filer)
    const { _acisData, _sabBytes, _version, _pendingTransform } = this
    this._pendingTransform = undefined
    if (binary && !old) this._sabBytes = writeSab(brep)
    else {
      this._acisData = writeSat(brep)
      this._sabBytes = undefined
      this._version = _version ?? 1
    }
    try {
      return dxfOutFields.call(this as never, filer)
    } finally {
      Object.assign(this, { _acisData, _sabBytes, _version, _pendingTransform })
    }
  }
}
