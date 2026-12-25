import { acapActiveSpace, type AcApContext, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import {
  AcDbCurve,
  AcDbPoint,
  AcDbPolyline,
  AcDbText,
  AcGePoint2d,
  AcGePoint3d,
  AcGeVector3d
} from '@mlightcad/data-model'

import { curveLength, ownerOf } from './geometry'
import { askDistance, askEntity, askInteger, askPoint, askString, WriteCommand } from './prompt'

let textHeight = 0
let textAngle = 0

const nice = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= v) ?? v
}

/** Cỡ chữ gợi ý: khoảng 20 px trên màn hình, làm tròn. */
export function suggestTextHeight(context: AcApContext) {
  const view = context.view as AcTrView2d
  const a = view.screenToWorld({ x: 0, y: 0 })
  const b = view.screenToWorld({ x: 0, y: 20 })
  return nice(Math.max(Math.abs(a.y - b.y), 1e-6))
}

export class TextCmd extends WriteCommand {
  async execute(context: AcApContext) {
    let at = await askPoint('Specify start point of text:')
    if (!at) return
    const height = await askDistance('Specify height', textHeight || suggestTextHeight(context), at)
    if (!height || height <= 0) return
    const degrees = await askDistance('Specify rotation angle of text (degrees)', textAngle)
    if (degrees === undefined) return
    textHeight = height
    textAngle = degrees
    const rotation = (degrees * Math.PI) / 180
    const db = context.doc.database
    for (;;) {
      const content = await askString('Enter text (press Enter on an empty line to finish):')
      if (!content?.trim()) return
      const text = new AcDbText()
      text.textString = content
      text.height = height
      text.position = new AcGePoint3d(at)
      text.rotation = rotation
      text.styleName = db.textstyle || 'Standard'
      acapActiveSpace(db).appendEntity(text)
      const step = height * (5 / 3)
      at = { x: at.x + Math.sin(rotation) * step, y: at.y - Math.cos(rotation) * step, z: at.z }
    }
  }
}

function pointsOn(context: AcApContext, curve: AcDbCurve, distances: number[]) {
  const points = distances
    .map(d => curve.getPointAtDist(d))
    .filter((p): p is AcGePoint3d => !!p)
    .map(p => {
      const e = new AcDbPoint()
      e.position = p
      return e
    })
  if (points.length) ownerOf(context, curve).appendEntity(points)
  return points.length
}

export class DivideCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const pick = await askEntity(context, 'Select object to divide:')
    if (!pick) return
    if (!(pick.entity instanceof AcDbCurve)) return this.warn('That object cannot be divided.')
    const n = await askInteger('Enter the number of segments (2-32767):', 2, 32767)
    if (!n) return
    const total = curveLength(pick.entity)
    if (!(total > 0)) return this.warn('That object cannot be divided.')
    const from = pick.entity.closed ? 0 : 1
    const list = Array.from({ length: n - from }, (_, i) => ((i + from) * total) / n)
    const count = pointsOn(context, pick.entity, list)
    this.notify(`${count} points added. Use PTTYPE to change how points look.`)
  }
}

export class MeasureCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const pick = await askEntity(context, 'Select object to measure:')
    if (!pick) return
    if (!(pick.entity instanceof AcDbCurve)) return this.warn('That object cannot be measured.')
    const step = await askDistance('Specify length of segment:')
    if (!step || step <= 0) return
    const total = curveLength(pick.entity)
    const n = Math.floor(total / step + 1e-9)
    if (n < 1) return this.warn('The segment is longer than the object.')
    if (n > 32767) return this.warn('Too many points: choose a longer segment.')
    const count = pointsOn(context, pick.entity, Array.from({ length: n }, (_, i) => (i + 1) * step))
    this.notify(`${count} points added. Use PTTYPE to change how points look.`)
  }
}

export class DonutCmd extends WriteCommand {
  private inner = 0.5
  private outer = 1
  async execute(context: AcApContext) {
    const inner = await askDistance('Specify inside diameter', this.inner)
    if (inner === undefined || inner < 0) return
    const outer = await askDistance('Specify outside diameter', Math.max(this.outer, inner))
    if (!outer || outer <= inner) return this.warn('The outside diameter must be larger than the inside diameter.')
    this.inner = inner
    this.outer = outer
    const r = (inner + outer) / 4
    const w = (outer - inner) / 2
    for (;;) {
      const c = await askPoint('Specify center of donut (Esc to finish):')
      if (!c) return
      const p = new AcDbPolyline()
      p.addVertexAt(0, new AcGePoint2d(c.x - r, c.y), 1, w, w)
      p.addVertexAt(1, new AcGePoint2d(c.x + r, c.y), 1, w, w)
      p.closed = true
      p.normal = new AcGeVector3d(0, 0, 1)
      acapActiveSpace(context.doc.database).appendEntity(p)
    }
  }
}
