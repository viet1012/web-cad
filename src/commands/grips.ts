import {
  AcApDocManager,
  type AcApContext,
  AcEdGripEditSession,
  AcEdGripPreviewJig,
  AcEdGroupGripEditSession,
  AcEdPromptPointOptions,
  AcEdPromptStatus,
  AcEdSelectionTransformPreviewJig,
  type AcTrView2d
} from '@mlightcad/cad-simple-viewer'
import { AcDbAssocArrayActionBody, AcDbDimension, type AcDbEntity, AcGeMatrix3d, AcGePoint3d } from '@mlightcad/data-model'

import { WriteCommand } from './prompt'

type P = { x: number; y: number; z?: number }
/** Phần bên trong của phiên kéo grip mà thư viện không khai báo ra ngoài. */
interface Session {
  _mouseButton: number
  _entity: AcDbEntity
  _target: { gripIndex: number; gripBaseWcs: P; viewportId?: string }
  _entities: AcDbEntity[]
  _baseWcs: P
  _viewportId?: string
  onMouseUp(e: MouseEvent): void
  cancel(): void
}
type Job = { base: P; entity: AcDbEntity; grip: number } | { base: P; entities: AcDbEntity[] }

/** Nhả chuột cách chỗ bấm chưa tới chừng này pixel thì là bấm, không phải kéo. */
const STILL = 4
let pressed: { x: number; y: number } | undefined
let job: Job | undefined

/** Bấm vào grip rồi thả ra: đối tượng đi theo con trỏ tới lần bấm sau, như AutoCAD. Giữ chuột mà kéo thì vẫn như cũ. */
export function installGrips() {
  window.addEventListener('mousedown', e => (pressed = { x: e.clientX, y: e.clientY }), true)
  const follow = (session: { prototype: unknown }, take: (s: Session) => Job | undefined) => {
    const proto = session.prototype as Session
    const { onMouseUp } = proto
    proto.onMouseUp = function (e) {
      const still = pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < STILL
      if (e.button !== this._mouseButton || !still) return onMouseUp.call(this, e)
      const next = take(this)
      this.cancel()
      if (!next) return
      job = next
      AcApDocManager.instance.sendStringToExecute('gripmove')
    }
  }
  // Đối tượng trong khung nhìn của Layout có toạ độ riêng, chỉ kéo được theo cách của thư viện.
  follow(AcEdGripEditSession, ({ _entity: entity, _target: t }) => (t.viewportId ? undefined : { base: t.gripBaseWcs, entity, grip: t.gripIndex }))
  follow(AcEdGroupGripEditSession, ({ _entities: entities, _baseWcs: base, _viewportId }) => (_viewportId ? undefined : { base, entities }))
}

/** Hình xem trước của cả nhóm đang dời. */
class GroupPreview extends AcEdSelectionTransformPreviewJig<AcGePoint3d> {
  private readonly from: AcGePoint3d
  constructor(view: AcTrView2d, entities: AcDbEntity[], from: AcGePoint3d) {
    super(view, entities)
    this.from = from
  }
  protected buildTransforms(to: AcGePoint3d) {
    const matrix = new AcGeMatrix3d().makeTranslation(to.x - this.from.x, to.y - this.from.y, (to.z ?? 0) - this.from.z)
    return this.previewEntries.map(({ entity }) => ({ objectId: entity.objectId, matrix }))
  }
}

/** Hỏi điểm đến như mọi lệnh khác, nhờ vậy có bắt điểm, Ortho, gõ khoảng cách, M2P, FROM. */
export class GripMoveCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const now = job
    job = undefined
    if (!now) return this.warn('Select an object, then click one of its blue grips.')
    const view = context.view as AcTrView2d
    const ids = [...view.selectionSet.ids]
    const base = new AcGePoint3d(now.base.x, now.base.y, now.base.z ?? 0)
    const jig = 'entity' in now ? new AcEdGripPreviewJig(view, now.entity, now.grip, base) : new GroupPreview(view, now.entities, base)
    const o = new AcEdPromptPointOptions('Specify new location:')
    o.useBasePoint = o.useDashedLine = true
    o.basePoint = base
    o.jig = jig
    // Lấy cả cao độ của điểm bắt được.
    ;(o as { exact?: boolean }).exact = true
    const r = await context.view.editor.getPoint(o)
    if (r.status === AcEdPromptStatus.OK && r.value) {
      const to = r.value
      if ('entity' in now) stretch(context, now.entity, now.grip, (jig as AcEdGripPreviewJig).computeOffset(to))
      else context.doc.entityService.translateEntities(now.entities, new AcGePoint3d(to.x - base.x, to.y - base.y, (to.z ?? 0) - base.z))
    }
    const left = ids.filter(id => !view.selectionSet.has(id))
    if (left.length) view.selectionSet.add(left)
  }
}

export function stretch({ doc: { database: db }, view }: AcApContext, target: AcDbEntity, grip: number, by: ReturnType<AcEdGripPreviewJig['computeOffset']>) {
  const entity = db.openEntityForWrite(target)
  if (!entity) return
  entity.subMoveGripPointsAt([grip], by)
  // Kích thước vẽ ra từ một block ẩn, phải dựng lại thì số đo mới đổi theo.
  if (entity instanceof AcDbDimension) entity.recomputeDimBlock()
  if (!AcDbAssocArrayActionBody.isAssociativeArray(entity, db)) return
  const v = view as AcTrView2d
  v.removeEntity(entity)
  v.addEntity(entity)
}
