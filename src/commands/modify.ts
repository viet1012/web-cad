import { type AcApContext } from '@mlightcad/cad-simple-viewer'
import {
  AcDbArc,
  AcDbBlockReference,
  AcDbCircle,
  AcDbCurve,
  AcDbDimension,
  type AcDbEntity,
  AcDbHatch,
  AcDbLine,
  AcDbMText,
  AcDbPoint,
  AcDbPolyline,
  AcDbText,
  AcGeMatrix3d
} from '@mlightcad/data-model'

import { breakCurve, dist, replaceEntity } from './geometry'
import { askDistance, askEntity, askKeyword, askPoint, askSelection, WriteCommand } from './prompt'

export class BreakCmd extends WriteCommand {
  constructor(private readonly atPoint = false) {
    super()
  }
  async execute(context: AcApContext) {
    const pick = await askEntity(context, 'Select object to break:')
    if (!pick) return
    if (!(pick.entity instanceof AcDbCurve)) return this.warn('That object cannot be broken.')
    const first = await askPoint(this.atPoint ? 'Specify break point:' : 'Specify first break point:')
    if (!first) return
    const second = this.atPoint ? first : await askPoint('Specify second break point:', first)
    if (!second) return
    const parts = breakCurve(pick.entity, first, second)
    if (!parts) {
      return this.warn(
        this.atPoint ? 'A closed object, or its end point, cannot be broken at a single point.' : 'That object cannot be broken there.'
      )
    }
    if (!replaceEntity(context, pick.entity, parts)) this.warn('The object is on a locked layer.')
  }
}

export class LengthenCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const mode = await askKeyword('Lengthen by', ['Delta', 'Total', 'Percent'] as const, 'Delta')
    if (!mode) return
    const value = await askDistance(
      { Delta: 'Enter delta length (negative to shorten):', Total: 'Specify total length:', Percent: 'Enter percentage of current length:' }[mode]
    )
    if (value === undefined) return
    for (;;) {
      const pick = await askEntity(context, 'Select the end to change (Esc to finish):')
      if (!pick) return
      const e = pick.entity
      if (!(e instanceof AcDbLine || e instanceof AcDbArc || (e instanceof AcDbPolyline && !e.closed))) {
        this.warn('Only lines, arcs and open polylines can be lengthened.')
        continue
      }
      const length = e.getDistAtParam(e.endParam) ?? 0
      const wanted = mode === 'Delta' ? length + value : mode === 'Total' ? value : (length * value) / 100
      if (!this.apply(context, e, pick.point, length, wanted)) this.warn('That length is not possible for this object.')
    }
  }

  private apply(context: AcApContext, e: AcDbLine | AcDbArc | AcDbPolyline, near: { x: number; y: number; z: number }, length: number, wanted: number) {
    if (!(wanted > 1e-9) || !(length > 0)) return false
    const delta = wanted - length
    const start = e.getPointAtDist(0)!
    const end = e.getPointAtDist(length)!
    const atStart = dist(near, start) < dist(near, end)
    if (e instanceof AcDbArc && wanted >= 2 * Math.PI * e.radius) return false
    if (delta < 0) {
      const cut = e.getPointAtDist(atStart ? -delta : wanted)
      if (!cut) return false
      const param = e.getParamAtPoint(cut)
      const parts = param === undefined ? [] : e.getSplitCurves([param])
      return parts.length === 2 && replaceEntity(context, e, [parts[atStart ? 1 : 0]])
    }
    return context.doc.entityService.runEntityEdit(() => {
      const w = context.doc.database.openEntityForWrite(e) as typeof e | undefined
      if (!w) return false
      if (w instanceof AcDbArc) {
        const turn = delta / w.radius
        if (atStart) w.startAngle -= turn
        else w.endAngle += turn
        return true
      }
      if (w instanceof AcDbLine) {
        const k = delta / length
        const s = w.startPoint.clone()
        const f = w.endPoint.clone()
        const v = { x: (f.x - s.x) * k, y: (f.y - s.y) * k, z: (f.z - s.z) * k }
        if (atStart) w.startPoint = s.set(s.x - v.x, s.y - v.y, s.z - v.z)
        else w.endPoint = f.set(f.x + v.x, f.y + v.y, f.z + v.z)
        return true
      }
      const n = w.numberOfVertices
      const i = atStart ? 0 : n - 1
      const j = atStart ? 1 : n - 2
      if (n < 2 || w.getBulgeAt(atStart ? 0 : n - 2) !== 0) return false
      const p = w.getPoint2dAt(i)
      const q = w.getPoint2dAt(j)
      const seg = Math.hypot(p.x - q.x, p.y - q.y)
      if (!(seg > 0)) return false
      p.set(p.x + ((p.x - q.x) * delta) / seg, p.y + ((p.y - q.y) * delta) / seg)
      w.setPointAt(i, p)
      return true
    })
  }
}

export class MatchPropCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const source = await askEntity(context, 'Select source object:')
    if (!source) return
    for (;;) {
      const targets = await askSelection(context, 'Select destination objects (Esc to finish):')
      if (!targets.length) return
      const done = context.doc.entityService.runEntityEdit(() => {
        let n = 0
        for (const t of targets) {
          if (t.objectId === source.entity.objectId) continue
          const w = context.doc.database.openEntityForWrite(t)
          if (!w) continue
          match(source.entity, w)
          n++
        }
        return n
      })
      this.notify(`${done} object(s) matched.`)
    }
  }
}

function match(s: AcDbEntity, t: AcDbEntity) {
  t.layer = s.layer
  t.color = s.color.clone()
  t.lineType = s.lineType
  t.lineWeight = s.lineWeight
  t.linetypeScale = s.linetypeScale
  t.transparency = s.transparency
  if ((s instanceof AcDbText || s instanceof AcDbMText) && (t instanceof AcDbText || t instanceof AcDbMText)) {
    t.height = s.height
    t.styleName = s.styleName
  } else if (s instanceof AcDbDimension && t instanceof AcDbDimension) {
    t.dimensionStyleName = s.dimensionStyleName
  } else if (s instanceof AcDbHatch && t instanceof AcDbHatch) {
    t.patternName = s.patternName
    t.patternScale = s.patternScale
    t.patternAngle = s.patternAngle
    t.definitionLines.splice(0, t.definitionLines.length, ...s.definitionLines)
    t.isSolidFill = s.isSolidFill
  }
}

export class AlignCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to align:')
    if (!items.length) return
    const s1 = await askPoint('Specify first source point:')
    if (!s1) return
    const d1 = await askPoint('Specify first destination point:', s1)
    if (!d1) return
    const s2 = await askPoint('Specify second source point:')
    if (!s2) return
    const d2 = await askPoint('Specify second destination point:', s2)
    if (!d2) return
    const ls = dist(s1, s2)
    const ld = dist(d1, d2)
    if (!(ls > 0) || !(ld > 0)) return this.warn('The two points must be different.')
    const scale = await askKeyword('Scale objects to fit the alignment points?', ['Yes', 'No'] as const, 'No')
    if (!scale) return
    const angle = Math.atan2(d2.y - d1.y, d2.x - d1.x) - Math.atan2(s2.y - s1.y, s2.x - s1.x)
    const k = scale === 'Yes' ? ld / ls : 1
    const m = new AcGeMatrix3d()
      .makeTranslation(d1.x, d1.y, d1.z)
      .multiply(new AcGeMatrix3d().makeRotationZ(angle))
      .multiply(new AcGeMatrix3d().makeScale(k, k, k))
      .multiply(new AcGeMatrix3d().makeTranslation(-s1.x, -s1.y, -s1.z))
    context.doc.entityService.transformEntities(items, m, { regenerateDimensions: true })
  }
}

const r = (n: number) => {
  const v = Math.round(n * 1e6) / 1e6
  return Object.is(v, -0) ? 0 : v
}
const pt = (p: { x: number; y: number; z?: number }) => `${r(p.x)},${r(p.y)},${r(p.z ?? 0)}`

/** Khoá hình học: hai đối tượng cùng khoá là trùng khít nhau. */
export function geometryKey(e: AcDbEntity): string | undefined {
  const head = `${e.layer}|${e.color.toString()}|${e.lineType}|`
  if (e instanceof AcDbLine) return `${head}L|${[pt(e.startPoint), pt(e.endPoint)].sort().join('|')}`
  if (e instanceof AcDbArc) return `${head}A|${pt(e.center)}|${r(e.radius)}|${r(e.startAngle)}|${r(e.endAngle)}`
  if (e instanceof AcDbCircle) return `${head}C|${pt(e.center)}|${r(e.radius)}`
  if (e instanceof AcDbPoint) return `${head}P|${pt(e.position)}`
  if (e instanceof AcDbPolyline) {
    const v = Array.from({ length: e.numberOfVertices }, (_, i) => `${pt(e.getPoint2dAt(i))}:${r(e.getBulgeAt(i))}:${r(e.getStartWidthAt(i))}:${r(e.getEndWidthAt(i))}`)
    return `${head}PL|${e.closed}|${v.join(';')}`
  }
  if (e instanceof AcDbText) return `${head}T|${pt(e.position)}|${r(e.height)}|${r(e.rotation)}|${e.styleName}|${e.textString}`
  if (e instanceof AcDbBlockReference && e.constructor === AcDbBlockReference && ![...e.attributeIterator()].length) {
    return `${head}I|${e.blockName}|${pt(e.position)}|${r(e.rotation)}|${pt(e.scaleFactors)}`
  }
  return undefined
}

export class OverkillCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to check for duplicates:')
    if (!items.length) return
    const seen = new Set<string>()
    const extra = items.filter(e => {
      const key = geometryKey(e)
      if (!key) return false
      if (seen.has(key)) return true
      seen.add(key)
      return false
    })
    const n = extra.length ? context.doc.entityService.eraseEntities(extra.map(e => e.objectId)) : 0
    this.notify(n ? `${n} duplicate object(s) deleted.` : 'No duplicates found.')
  }
}
