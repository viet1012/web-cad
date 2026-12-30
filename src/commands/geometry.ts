import { AcDbBlockTableRecord, AcDbCurve, type AcDbEntity, type AcGePoint3dLike } from '@mlightcad/data-model'
import { type AcApContext, acapActiveSpace, AcApEntityService, AcApLayerService } from '@mlightcad/cad-simple-viewer'

export const dist = (a: AcGePoint3dLike, b: AcGePoint3dLike) => Math.hypot(a.x - b.x, a.y - b.y)

export function ownerOf(context: AcApContext, entity: AcDbEntity): AcDbBlockTableRecord {
  const owner = context.doc.database.getObjectById(entity.ownerId)
  return owner instanceof AcDbBlockTableRecord ? owner : acapActiveSpace(context.doc.database)
}

/** Thay một đối tượng bằng các đối tượng mới, giữ layer, màu, nét. */
export function replaceEntity(context: AcApContext, source: AcDbEntity, parts: AcDbEntity[]) {
  const space = ownerOf(context, source)
  for (const p of parts) AcApEntityService.copyDisplayTraits(source, p)
  if (context.doc.entityService.eraseEntities([source.objectId]) !== 1) return false
  if (parts.length) space.appendEntity(parts)
  return true
}

export function curveLength(curve: AcDbCurve) {
  return curve.getDistAtParam(curve.endParam) ?? 0
}

/** Cắt bỏ đoạn giữa hai điểm (hoặc tách tại một điểm). Trả về các phần còn lại. */
export function breakCurve(curve: AcDbCurve, p1: AcGePoint3dLike, p2: AcGePoint3dLike): AcDbCurve[] | undefined {
  const a = curve.getClosestPointTo(p1)
  const b = curve.getClosestPointTo(p2)
  if (!a || !b) return undefined
  const total = curveLength(curve)
  const pa = curve.getParamAtPoint(a)
  const pb = curve.getParamAtPoint(b)
  if (pa === undefined || pb === undefined || !(total > 0)) return undefined
  const da = curve.getDistAtParam(pa) ?? 0
  const db = curve.getDistAtParam(pb) ?? 0
  const eps = total * 1e-9

  if (Math.abs(da - db) <= eps) {
    if (curve.closed || da <= eps || da >= total - eps) return undefined
    const parts = curve.getSplitCurves([pa])
    return parts.length === 2 ? parts : undefined
  }

  const lo = Math.min(da, db)
  const hi = Math.max(da, db)
  const params = [pa, pb]
    .filter(p => {
      const d = curve.getDistAtParam(p) ?? 0
      return curve.closed || (d > eps && d < total - eps)
    })
    .sort((x, y) => x - y)
  if (params.length === 0) return []
  const parts = curve.getSplitCurves(params)
  if (parts.length === 0) return undefined

  // Vị trí giữa của mỗi phần cho biết phần đó có nằm trong đoạn cần bỏ không.
  const middle = (part: AcDbCurve) => {
    const m = part.getPointAtDist(curveLength(part) / 2)
    const param = m && curve.getParamAtPoint(m)
    return param === undefined ? undefined : curve.getDistAtParam(param)
  }
  // Đường kín: bỏ phần đi từ điểm 1 tới điểm 2 theo chiều vẽ, giống AutoCAD.
  const removed = (d: number) => (curve.closed && da > db ? d > hi || d < lo : d > lo && d < hi)
  return parts.filter(p => {
    const d = middle(p)
    return d !== undefined && !removed(d)
  })
}

/** Sửa từng đối tượng, bỏ qua đối tượng trên layer bị khoá. Trả về số đối tượng đã sửa. */
export function change<T extends AcDbEntity>(context: AcApContext, entities: T[], edit: (e: T) => boolean | void) {
  const db = context.doc.database
  return context.doc.entityService.runEntityEdit(() => {
    let n = 0
    for (const e of entities) {
      if (AcApLayerService.isEntityOnLockedLayer(db, e)) continue
      const w = db.openEntityForWrite(e) as T | undefined
      if (w && edit(w) !== false) n++
    }
    return n
  })
}

/** Thêm vào không gian đang mở. */
export function draw(context: AcApContext, entities: AcDbEntity | AcDbEntity[]) {
  acapActiveSpace(context.doc.database).appendEntity(entities)
}
