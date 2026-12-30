import {
  AcApDocManager,
  AcApSettingManager,
  AcApUcsService,
  AcEditor,
  AcEdOsnapResolver,
  AcEdPreviewJig,
  AcEdPromptDistanceOptions,
  AcEdPromptPointOptions,
  AcEdPromptPointResult,
  AcEdPromptStatus,
  type AcTrView2d
} from '@mlightcad/cad-simple-viewer'
import { type AcDbDatabase, AcDbEntity, acdbMaskToOsnapModes, AcDbOsnapMode, acdbOsnapModesToMask, type AcGePoint3dLike } from '@mlightcad/data-model'

import { alongAxis, planeHit, type Ray } from '../solid/aim'
import { ghost } from '../solid/entity'
import { add, cross, dot, type Motion, mul, sub, unit, type Vec } from '../solid/vec'
import { state } from '../state'
import { acrossRound, tangents } from './tracking'

type Flat = { x: number; y: number }
type P = { x: number; y: number; z?: number }
export const toVec = (p: P): Vec => [p.x, p.y, p.z ?? 0]
export const toPoint = (v: Vec) => ({ x: v[0], y: v[1], z: v[2] })
export const currentView = () => AcApDocManager.instance.curView as AcTrView2d

/** Tia nhìn đi qua một điểm của khung vẽ (tính bằng pixel). */
export function rayAt(view: AcTrView2d, p: Flat): Ray {
  const camera = view.internalCamera
  camera.updateMatrixWorld(true)
  const [x, y] = [(p.x / view.width) * 2 - 1, 1 - (p.y / view.height) * 2]
  const at = camera.position.clone().set(x, y, -1).unproject(camera)
  const to = camera.position.clone().set(x, y, 1).unproject(camera)
  return { at: [at.x, at.y, at.z], dir: unit([to.x - at.x, to.y - at.y, to.z - at.z]) }
}
export function projector(view: AcTrView2d) {
  const camera = view.internalCamera
  camera.updateMatrixWorld(true)
  const p = camera.position.clone()
  return (v: Vec): readonly [number, number] => {
    p.set(v[0], v[1], v[2]).project(camera)
    return [((p.x + 1) / 2) * view.width, ((1 - p.y) / 2) * view.height]
  }
}

/** Hệ trục đang dùng (UCS). */
export function ucs(db: AcDbDatabase = AcApDocManager.instance.curDocument.database): Motion {
  const f = AcApUcsService.getActiveFrame(db)
  const [x, y] = [unit(toVec(f.xAxis)), unit(toVec(f.yAxis))]
  return { x, y, z: cross(x, y), t: toVec(f.origin) }
}
export const toUcs = (m: Motion, p: Vec): Vec => {
  const d = sub(p, m.t)
  return [dot(d, m.x), dot(d, m.y), dot(d, m.z)]
}

export const fromUcs = (m: Motion, u: Vec): Vec => add(m.t, add(add(mul(m.x, u[0]), mul(m.y, u[1])), mul(m.z, u[2])))

/** Điểm bắt được gần nhất và chỗ vừa bấm chuột. */
let snap: { x: number; y: number; z?: number } | undefined
let pressed: Flat | undefined
let axis: { at: Vec; dir: Vec } | undefined

/** Kiểu bắt điểm chỉ dùng cho lần bấm kế tiếp (gõ END, MID, PER…), và điểm trước đó để dựng vuông góc, tiếp tuyến. */
export const aim: { once?: AcDbOsnapMode | 'none'; base?: Vec } = {}

/** Báo toạ độ đúng của điểm vừa tính ra (đường gióng, điểm giữa), kể cả cao độ. */
export function landOn(p: Vec, picked = false) {
  snap = toPoint(p)
  if (picked) pressed = currentView().curMousePos
}

/** Bắt điểm theo khoảng cách trên màn hình: thư viện so theo X, Y nên không bắt được điểm ở trên cao khi nhìn nghiêng. */
function snapInSpace(view: AcTrView2d, reach: number) {
  const mouse = view.curMousePos
  const project = projector(view)
  const db = AcApDocManager.instance.curDocument.database
  const modes = acdbMaskToOsnapModes(AcApSettingManager.instance.osnapModes)
  let best: { p: P; type: AcDbOsnapMode; rank: number; gap: number } | undefined
  for (const { id } of view.pickFromScreen(mouse, reach)) {
    const entity = db.getObjectById(id)
    if (!(entity instanceof AcDbEntity)) continue
    for (const type of modes) {
      // Các kiểu còn lại cần vị trí con trỏ trên mặt phẳng XY, không dùng được khi nhìn nghiêng.
      if (![AcDbOsnapMode.EndPoint, AcDbOsnapMode.MidPoint, AcDbOsnapMode.Center, AcDbOsnapMode.Quadrant].includes(type)) continue
      const points: P[] = []
      entity.subGetOsnapPoints(type, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, points as AcGePoint3dLike[])
      const rank = type === AcDbOsnapMode.Quadrant ? 1 : 0
      for (const p of points) {
        const [x, y] = project(toVec(p))
        const gap = Math.hypot(x - mouse.x, y - mouse.y)
        if (gap < reach && (!best || rank < best.rank || (rank === best.rank && gap < best.gap))) best = { p, type, rank, gap }
      }
    }
  }
  return best && { x: best.p.x, y: best.p.y, z: best.p.z ?? 0, type: best.type }
}

/** Chân đường vuông góc hoặc tiếp điểm, kẻ từ điểm trước tới đường đang chỉ vào. */
function snapFromBase(view: AcTrView2d, type: AcDbOsnapMode, reach: number) {
  const { base } = aim
  if (!base) return undefined
  const from = toPoint(base)
  const mouse = view.curMousePos
  const project = projector(view)
  const db = AcApDocManager.instance.curDocument.database
  const cursor = view.isPlanView() ? view.screenToWorld(mouse) : undefined
  const gap = (p: P) => {
    const [x, y] = project(toVec(p))
    return Math.hypot(x - mouse.x, y - mouse.y)
  }
  let near = reach * 1.5
  let ends: P[] = []
  for (const { id } of view.pickFromScreen(mouse, reach)) {
    const entity = db.getObjectById(id)
    if (!(entity instanceof AcDbEntity)) continue
    for (const c of entity.subGetIntersectCurves()) {
      if (c.kind !== 'line' && c.kind !== 'circArc') continue
      let points: P[]
      let far: number
      if (c.kind === 'line') {
        far = gap(onSegment(c.line, view, cursor))
        points = type === AcDbOsnapMode.Perpendicular ? [c.line.perpPoint(from)] : []
      } else {
        const round = { center: toVec(c.arc.center), normal: toVec(c.arc.normal), radius: c.arc.radius }
        const at = planeHit(rayAt(view, mouse), round.center, round.normal)
        const nearest = at && acrossRound(round, at)[0]
        if (!nearest) continue
        far = gap(toPoint(nearest))
        points = (type === AcDbOsnapMode.Perpendicular ? acrossRound(round, base) : tangents(round, base)).map(toPoint)
      }
      if (far >= near) continue
      if (points.length) [near, ends] = [far, points]
    }
  }
  const best = ends.sort((a, b) => gap(a) - gap(b))[0]
  return best && { x: best.x, y: best.y, z: best.z ?? 0, type }
}

/** Điểm của đoạn thẳng nằm gần con trỏ nhất. */
function onSegment(line: { startPoint: P; endPoint: P }, view: AcTrView2d, cursor?: Flat): P {
  const [a, b] = [toVec(line.startPoint), toVec(line.endPoint)]
  const d = sub(b, a)
  const size = Math.hypot(...d)
  if (size < 1e-12) return line.startPoint
  const dir = mul(d, 1 / size)
  const t = cursor ? dot(sub([cursor.x, cursor.y, a[2]], a), dir) : alongAxis(rayAt(view, view.curMousePos), a, dir) ?? 0
  return toPoint(add(a, mul(dir, Math.min(size, Math.max(0, t)))))
}

/** Vị trí thật trong không gian của một điểm bấm chuột. Thư viện luôn ghi Z = 0. */
export function place(view: AcTrView2d, value: P, mouse: Flat, through?: Vec): Vec {
  const near = (a: P) => Math.hypot(a.x - value.x, a.y - value.y) <= 1e-9 * Math.max(1, Math.abs(value.x), Math.abs(value.y))
  if (snap && near(snap)) return toVec(snap)
  const m = ucs()
  const base = through ?? m.t
  const ray = rayAt(view, mouse)
  const free = near(view.screenToWorld(mouse))
  if (!free || view.isPlanView()) {
    // Đang bị giữ theo phương ngang, dọc: tôn trọng X, Y đó, chỉ tìm Z.
    return planeHit({ at: [value.x, value.y, 0], dir: [0, 0, 1] }, base, m.z) ?? [value.x, value.y, base[2]]
  }
  // Nhìn ngang mặt phẳng làm việc thì chuyển sang mặt phẳng vuông góc với hướng nhìn hơn.
  const facing = [m.z, m.y, m.x].find(n => Math.abs(dot(ray.dir, n)) > 0.1) ?? ray.dir
  return planeHit(ray, base, facing) ?? [value.x, value.y, base[2]]
}

/** Tạm coi như chỉ bật một kiểu bắt điểm, không đụng tới lựa chọn đã lưu của người dùng. */
function onlyMode<T>(mode: AcDbOsnapMode, look: () => T): T {
  const settings = AcApSettingManager.instance
  Object.defineProperty(settings, 'osnapModes', { value: acdbOsnapModesToMask([mode]), configurable: true })
  try {
    return look()
  } finally {
    delete (settings as Partial<typeof settings>).osnapModes
  }
}

let done = false
/** Cho mọi lệnh vẽ dùng đúng toạ độ khi đang nhìn nghiêng, và bắt được các điểm của khối 3D. */
export function installSpaceInput() {
  if (done) return
  done = true
  const listen = (e: Event) => {
    if (e instanceof KeyboardEvent) {
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) pressed = undefined
      return
    }
    const { button, clientX, clientY, target } = e as PointerEvent
    const view = AcApDocManager.instance.curView as AcTrView2d | undefined
    if (button === 0 && view && target instanceof Node && (view.canvas.contains(target) || view.canvas.parentElement?.contains(target))) {
      pressed = view.viewportToCanvas({ x: clientX, y: clientY })
    }
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown']) document.addEventListener(type, listen, true)

  const { resolve } = AcEdOsnapResolver.prototype
  AcEdOsnapResolver.prototype.resolve = function (options) {
    const view = (this as unknown as { _view: AcTrView2d })._view
    const { once } = aim
    snap = undefined
    if (once === 'none' || (!once && !state.osnap)) return undefined
    const look = () => (view.isPlanView() ? resolve.call(this, options) : snapInSpace(view, options.hitRadiusPx ?? 10))
    let found = !once ? look() : once === AcDbOsnapMode.Perpendicular || once === AcDbOsnapMode.Tangent ? snapFromBase(view, once, 10) : onlyMode(once, look)
    if (once && found?.type !== once) found = undefined
    snap = found
    return found as ReturnType<typeof resolve>
  }

  const { getPoint } = AcEditor.prototype
  AcEditor.prototype.getPoint = async function (options) {
    pressed = snap = undefined
    const r = await getPoint.call(this, options)
    const view = currentView()
    // Ở góc nhìn từ trên xuống, các lệnh 2D giữ nguyên cách làm cũ.
    if (r.status !== AcEdPromptStatus.OK || !r.value || !pressed || (view.isPlanView() && !(options as Exact).exact)) return r
    const base = options.useBasePoint && options.basePoint ? toVec(options.basePoint) : undefined
    return new AcEdPromptPointResult(r.status, toPoint(place(view, r.value, pressed, base)))
  }

  const input = Object.getPrototypeOf(AcApDocManager.instance.editor.inputManager) as {
    createDistanceDynamicValue(base: P): (p: Flat) => { value: number; raw: { x: string } }
    formatNumber(v: number, kind: string): string
  }
  const { createDistanceDynamicValue } = input
  input.createDistanceDynamicValue = function (base) {
    const plain = createDistanceDynamicValue.call(this, base)
    const line = axis
    if (!line) return plain
    return p => {
      const view = currentView()
      const from = toVec(base)
      const at = snap ? dot(sub(toVec(snap), from), line.dir) : alongAxis(rayAt(view, view.curMousePos), from, line.dir)
      if (at === undefined || Math.abs(at) < 1e-9) return plain(p)
      return { value: at, raw: { x: this.formatNumber(at, 'distance') } }
    }
  }
}

type Exact = { exact?: boolean; free?: boolean }

/** Hình xem trước chạy theo con trỏ. */
class Preview<T> extends AcEdPreviewJig<T> {
  private shape?: ReturnType<typeof ghost>
  private readonly draw: (value: T) => ArrayLike<number> | undefined
  constructor(draw: (value: T) => ArrayLike<number> | undefined) {
    super(currentView())
    this.draw = draw
  }
  override get entity() {
    return this.shape ?? null
  }
  update(value: T) {
    let lines: ArrayLike<number> | undefined
    try {
      lines = this.draw(value)
    } catch {
      // Giá trị đang gõ dở chưa dựng được hình.
    }
    const last = this.shape
    if (last) currentView().removeTransientEntity(last.objectId)
    this.shape = lines?.length ? ghost(lines) : undefined
  }
}

export interface PointAsk {
  base?: Vec
  words?: readonly string[]
  /** Enter bỏ trống được chấp nhận. */
  empty?: boolean
  /** Hỏi góc đối diện của hình chữ nhật: không khoá ngang, dọc. */
  corner?: boolean
  preview?: (p: Vec) => ArrayLike<number> | undefined
}
export type PointAnswer = { point: Vec; word?: undefined } | { word: string; point?: undefined }

/** Hỏi một điểm trong không gian. Esc trả về undefined; Enter bỏ trống trả về word = ''. */
export async function askSpot(message: string, { base, words = [], empty, corner, preview }: PointAsk = {}): Promise<PointAnswer | undefined> {
  const o = new AcEdPromptPointOptions(message)
  ;(o as Exact).exact = true
  ;(o as Exact).free = corner
  if (base) {
    o.useBasePoint = o.useDashedLine = true
    o.basePoint = toPoint(base) as never
  }
  o.allowNone = !!empty
  for (const w of words) o.keywords.add(w, w, w)
  if (preview) {
    const jig = new Preview<P>(p => preview(place(currentView(), p, currentView().curMousePos, base)))
    o.jig = jig as never
  }
  const r = await AcApDocManager.instance.editor.getPoint(o)
  if (r.status === AcEdPromptStatus.OK && r.value) return { point: toVec(r.value) }
  if (r.status === AcEdPromptStatus.Keyword) return { word: words.find(w => w === r.stringResult) ?? '' }
  return r.status === AcEdPromptStatus.None ? { word: '' } : undefined
}

export interface LengthAsk {
  def?: number
  base?: Vec
  /** Rê chuột dọc theo hướng này để chọn chiều cao. */
  along?: Vec
  words?: readonly string[]
  preview?: (v: number) => ArrayLike<number> | undefined
}
export async function askLength(message: string, { def, base, along, words = [], preview }: LengthAsk = {}): Promise<number | string | undefined> {
  const o = new AcEdPromptDistanceOptions(message)
  o.allowZero = false
  o.allowNegative = true
  if (def) {
    o.defaultValue = def
    o.useDefaultValue = o.allowNone = true
  }
  if (base) {
    o.useBasePoint = true
    o.basePoint = toPoint(base) as never
  }
  for (const w of words) o.keywords.add(w, w, w)
  if (preview) o.jig = new Preview<number>(preview) as never
  axis = base && along ? { at: base, dir: along } : undefined
  snap = undefined
  try {
    const r = await AcApDocManager.instance.editor.getDistance(o)
    if (r.status === AcEdPromptStatus.OK && r.value !== undefined) return r.value
    if (r.status === AcEdPromptStatus.Keyword) return words.find(w => w === r.stringResult)
    return r.status === AcEdPromptStatus.None ? def : undefined
  } finally {
    axis = undefined
  }
}

/** Chỗ bấm chuột gần nhất, dùng để biết người dùng chỉ vào cạnh hay mặt nào. */
export const lastPress = () => pressed

