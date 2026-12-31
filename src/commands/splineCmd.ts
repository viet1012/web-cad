import { type AcApContext, AcApLayerService } from '@mlightcad/cad-simple-viewer'
import { type AcDbEntity, AcDbSpline } from '@mlightcad/data-model'

import { edgesFrom } from '../solid/profile'
import type { Vec } from '../solid/vec'
import { change, ownerOf, replaceEntity } from './geometry'
import { guides, redraw } from './overlay'
import { askEntity, askInteger, askKeyword, askPoint, askSelection, askString, WriteCommand } from './prompt'
import {
  addFit, addPoint, close, deletePoint, elevate, type Fit, fitOf, fromEdges, isLoop, join, MAX_ORDER, movePoint, nearest, open, putFit, putShape, reverse, reverseFit, setWeight, type Shape, shapeOf, toPolyline
} from './splineEdit'

type P = { x: number; y: number; z: number }
interface Step {
  shape: Shape
  fit?: Fit
  /** Các đường đã nhập vào spline ở bước này. */
  joined?: AcDbEntity[]
}
const LOCKED = 'The object is on a locked layer.'

/** Đường nét bất kỳ thành NURBS; undefined nếu không phải đường nét. */
function curveOf(e: AcDbEntity): Shape | undefined {
  if (e instanceof AcDbSpline) return shapeOf(e)
  const edges = edgesFrom(e)
  return edges?.length ? fromEdges(edges) : undefined
}

export class SplinEditCmd extends WriteCommand {
  private e!: AcDbSpline
  private context!: AcApContext
  private steps: Step[] = []

  async execute(context: AcApContext) {
    const pick = await askEntity(context, 'Select spline:')
    if (!pick) return
    if (!(pick.entity instanceof AcDbSpline)) return this.warn('Select a spline. Use PEDIT for polylines, lines and arcs.')
    if (AcApLayerService.isEntityOnLockedLayer(context.doc.database, pick.entity)) return this.warn(LOCKED)
    Object.assign(this, { e: pick.entity, context, steps: [] })
    try {
      await this.menu()
    } finally {
      this.show()
    }
  }

  private get shape() {
    return shapeOf(this.e)
  }
  /** Con trỏ nằm ở cao độ 0; spline ở cao độ khác thì giữ cao độ của nó. */
  private spot = (p: P): Vec => [p.x, p.y, p.z || this.shape.points[0][2]]
  private show(points: Vec[] = [], linked = false) {
    guides.vertices = points.length ? { points, linked } : undefined
    redraw()
  }
  private put(edit: Shape | Fit | undefined, why: string) {
    if (!edit) return this.warn(why)
    const { e } = this
    const before: Step = { shape: this.shape, fit: fitOf(e) }
    let ok = true
    const done = change(this.context, [e], w => (ok = 'knots' in edit ? (putShape(w, edit), true) : putFit(w, edit)))
    if (done) this.steps.push(before)
    else this.warn(ok ? LOCKED : why)
  }

  private async menu() {
    for (;;) {
      const { closed } = this.shape
      const word = await askKeyword('Enter an option (Edit = control points, Fit = points the curve passes through)', [closed ? 'Open' : 'Close', 'Join', 'Fit', 'Edit', 'Polyline', 'Reverse', 'Undo', 'eXit'] as const, 'eXit')
      if (!word || word === 'eXit') return
      if (word === 'Close') this.put(close(this.shape), '')
      else if (word === 'Open') this.put(open(this.shape), 'This spline has only one segment, so there is nothing to remove.')
      else if (word === 'Reverse') this.put(fitOf(this.e) ? reverseFit(fitOf(this.e)!) : reverse(this.shape), '')
      else if (word === 'Join') await this.join()
      else if (word === 'Fit') await this.fit()
      else if (word === 'Edit') await this.edit()
      else if (word === 'Undo') this.undo()
      else if (await this.polyline()) return
    }
  }

  private undo() {
    const step = this.steps.pop()
    if (!step) return this.warn('There is nothing to undo.')
    change(this.context, [this.e], w => (step.fit && putFit(w, step.fit)) || putShape(w, step.shape))
    if (step.joined) ownerOf(this.context, this.e).appendEntity(step.joined)
  }

  private async join() {
    if (this.shape.closed || isLoop(this.shape)) return this.warn('The spline is closed. Open it first.')
    const db = this.context.doc.database
    const items = (await askSelection(this.context, 'Select curves that touch the ends of the spline:')).filter(o => o.objectId !== this.e.objectId && !AcApLayerService.isEntityOnLockedLayer(db, o))
    const curves = items.flatMap(entity => {
      const shape = curveOf(entity)
      return shape ? [{ entity, shape }] : []
    })
    const { shape, used } = join(this.shape, curves.map(c => c.shape))
    if (!used.length) return this.warn('Nothing was joined: the ends must touch.')
    const taken = used.map(i => curves[i].entity)
    const count = this.steps.length
    this.put(shape, '')
    if (this.steps.length === count) return
    this.steps[count].joined = taken.map(t => t.clone() as AcDbEntity)
    this.context.doc.entityService.eraseEntities(taken.map(t => t.objectId))
    this.notify(`${taken.length} object(s) joined.`)
  }

  private async edit() {
    for (;;) {
      const s = this.shape
      this.show(s.points, true)
      const word = await askKeyword('Edit control points', ['Add', 'Delete', 'Move', 'Weight', 'Order', 'eXit'] as const, 'eXit')
      if (!word || word === 'eXit') return this.show()
      if (word === 'Order') {
        const least = s.degree + 2
        if (least > MAX_ORDER) this.warn(`The order is already ${MAX_ORDER}, the highest allowed.`)
        else {
          const order = await askInteger(`Enter new order (now ${s.degree + 1}, up to ${MAX_ORDER}):`, least, MAX_ORDER)
          if (order) this.put(elevate(s, order - 1), '')
        }
        continue
      }
      const at = await askPoint(word === 'Add' ? 'Pick a point on the spline where a control point is needed:' : 'Pick near a control point:')
      if (!at) continue
      const i = nearest(s.points, this.spot(at))
      if (word === 'Add') this.put(addPoint(s, this.spot(at)), 'A control point cannot be added at an end or at a corner. Pick a point further along the spline.')
      else if (word === 'Delete') this.put(deletePoint(s, i), `This spline needs at least ${s.points.length} control points.`)
      else if (word === 'Move') {
        const [x, y, z] = s.points[i]
        const to = await askPoint('Specify new location:', { x, y, z })
        if (to) this.put(movePoint(s, i, [to.x, to.y, to.z || z]), '')
      } else {
        const now = Number(s.weights[i].toFixed(4))
        const text = await askString(`Enter new weight, larger pulls the curve closer (now ${now}):`)
        if (!text) continue
        const weight = Number(text.replace(',', '.'))
        if (weight > 0 && Number.isFinite(weight)) this.put(setWeight(s, i, weight), '')
        else this.warn('Enter a number greater than 0.')
      }
    }
  }

  private async fit() {
    for (;;) {
      const f = fitOf(this.e)
      if (!f) {
        this.show()
        return this.warn('This spline has no fit points. They are lost when a drawing is saved and opened again. Use Edit to change the control points.')
      }
      this.show(f.points)
      const word = await askKeyword('Edit fit points', ['Add', 'Delete', 'Move', 'Tangents', 'Purge', 'eXit'] as const, 'eXit')
      if (!word || word === 'eXit') return this.show()
      if (word === 'Purge') {
        this.put(this.shape, '')
        return this.show()
      }
      if (word === 'Tangents') {
        if (f.closed) this.warn('A closed spline has no end tangents.')
        else await this.tangents(f)
        continue
      }
      const at = await askPoint(word === 'Add' ? 'Specify new fit point:' : 'Pick near a fit point:')
      if (!at) continue
      const i = nearest(f.points, this.spot(at))
      const why = f.closed ? 'A closed spline needs at least four fit points.' : 'A spline needs at least two different fit points.'
      if (word === 'Add') this.put(addFit(f, this.spot(at)), why)
      else if (word === 'Delete') this.put({ ...f, points: f.points.filter((_, j) => j !== i) }, why)
      else {
        const [x, y, z] = f.points[i]
        const to = await askPoint('Specify new location:', { x, y, z })
        if (to) this.put({ ...f, points: f.points.map((p, j): Vec => (j === i ? [to.x, to.y, to.z || z] : p)) }, why)
      }
    }
  }

  private async tangents(f: Fit) {
    const which = await askKeyword('Which tangent (None = let the curve choose)', ['Start', 'End', 'None'] as const, 'Start')
    if (!which) return
    if (which === 'None') return this.put({ ...f, start: undefined, end: undefined }, '')
    const [x, y, z] = f.points[which === 'Start' ? 0 : f.points.length - 1]
    const to = await askPoint(which === 'Start' ? 'Specify the direction in which the curve starts:' : 'Specify the direction in which the curve ends:', { x, y, z })
    if (!to) return
    const way: Vec = [to.x - x, to.y - y, (to.z || z) - z]
    if (!Math.hypot(...way)) return this.warn('The two points must be different.')
    this.put({ ...f, [which === 'Start' ? 'start' : 'end']: way }, 'The curve cannot follow that direction.')
  }

  /** true khi spline đã được thay bằng polyline. */
  private async polyline() {
    const text = await askString('Specify precision, 1 to 99 straight parts in each segment (Enter = 10):')
    if (text === undefined) return false
    const n = text.trim() ? Number(text) : 10
    if (!Number.isInteger(n) || n < 1 || n > 99) {
      this.warn('Enter a whole number from 1 to 99.')
      return false
    }
    if (replaceEntity(this.context, this.e, [toPolyline(this.shape, n)])) return true
    this.warn(LOCKED)
    return false
  }
}
