import { acapActiveSpace, type AcApContext, AcApDocManager, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import {
  AcCmColor, AcCmColorMethod, AcDbArc, AcDbAttribute, AcDbBlockReference, AcDbBlockTableRecord, AcDbCircle, type AcDbDatabase, AcDbDimension, AcDbDimStyleTableRecord, type AcDbEntity, AcDbLayerTableRecord,
  AcDbLine, AcDbMText, AcDbPolyline, AcDbSysVarManager, AcDbText, AcDbTextStyleTableRecord, AcGeMatrix3d, AcGePoint3d
} from '@mlightcad/data-model'

import { change } from './geometry'
import { askDistance, askEntity, askKeyword, askPoint, askSelection, askString, WriteCommand } from './prompt'

/** Mọi đối tượng trong bản vẽ, kể cả trong block và thuộc tính của block. */
function* everything(db: AcDbDatabase): Generator<AcDbEntity> {
  for (const b of db.tables.blockTable.newIterator()) {
    for (const e of b.newIterator()) {
      yield e
      if (e instanceof AcDbBlockReference) yield* e.attributeIterator()
    }
  }
}

export class DrawOrderCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to reorder:')
    if (!items.length) return
    const where = await askKeyword('Enter object ordering option', ['Front', 'Back', 'Above', 'Under'] as const, 'Front')
    if (!where) return
    const target = where === 'Above' || where === 'Under' ? await askEntity(context, 'Select reference object:') : undefined
    if ((where === 'Above' || where === 'Under') && !target) return
    const ids = items.map(e => e.objectId).filter(id => id !== target?.entity.objectId)
    const db = context.doc.database
    const table = acapActiveSpace(db).getSortentsTable(true)
    if (!table || !ids.length) return
    db.openObjectForWrite(table.objectId)
    if (where === 'Front') table.moveToTop(ids)
    else if (where === 'Back') table.moveToBottom(ids)
    else if (where === 'Above') table.moveAbove(ids, target!.entity.objectId)
    else table.moveBelow(ids, target!.entity.objectId)
    AcApDocManager.instance.regen()
  }
}

/** Layer của đối tượng được chỉ, để làm layer đích. */
async function askLayer(context: AcApContext, message: string) {
  const pick = await askEntity(context, `${message} (Enter to type its name):`)
  if (pick) return pick.entity.layer
  const name = (await askString('Enter layer name:'))?.trim()
  return name ? context.doc.database.tables.layerTable.getAt(name)?.name ?? '' : undefined
}

export class LayMcurCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const pick = await askEntity(context, 'Select object whose layer will become current:')
    if (!pick) return
    context.doc.database.clayer = pick.entity.layer
    this.notify(`${pick.entity.layer} is now the current layer.`)
  }
}

export class LayMchCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to change:')
    const layer = items.length ? await askLayer(context, 'Select object on the destination layer') : undefined
    if (layer === undefined) return
    if (!layer) return this.warn('That layer does not exist.')
    const done = change(context, items, e => {
      e.layer = layer
    })
    this.notify(`${done} object(s) moved to layer ${layer}.`)
  }
}

export class CopyToLayerCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to copy:')
    const layer = items.length ? await askLayer(context, 'Select object on the destination layer') : undefined
    if (layer === undefined) return
    if (!layer) return this.warn('That layer does not exist.')
    const base = await askPoint('Specify base point (Enter to copy in place):')
    const to = base && (await askPoint('Specify second point:', base))
    if (base && !to) return
    const m = new AcGeMatrix3d()
    if (base && to) m.makeTranslation(to.x - base.x, to.y - base.y, to.z - base.z)
    const made = context.doc.entityService.cloneAndTransform(items, m)
    change(context, made, e => {
      e.layer = layer
    })
    this.notify(`${made.length} object(s) copied to layer ${layer}.`)
  }
}

/** Chuyển mọi đối tượng từ các layer này sang layer kia. */
function moveLayers(context: AcApContext, from: Set<string>, to: string) {
  const db = context.doc.database
  let n = 0
  context.doc.entityService.runEntityEdit(() => {
    for (const e of [...everything(db)]) {
      if (!from.has(e.layer.toUpperCase())) continue
      // Thuộc tính đi theo block chứa nó, không mở riêng được.
      const w = e instanceof AcDbAttribute ? e : db.openEntityForWrite(e)
      if (!w) continue
      w.layer = to
      n++
    }
  })
  return n
}

export class LayMrgCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    const names = [...new Set((await askSelection(context, 'Select objects on the layers to merge:')).map(e => e.layer))].filter(n => n !== '0')
    if (!names.length) return this.warn('Select objects on a layer other than 0.')
    const to = await askLayer(context, `Merge ${names.join(', ')}. Select object on the target layer`)
    if (to === undefined) return
    if (!to) return this.warn('That layer does not exist.')
    const gone = names.filter(n => n.toUpperCase() !== to.toUpperCase())
    if (!gone.length) return this.warn('The target layer must be a different layer.')
    if ((await askKeyword(`Delete ${gone.join(', ')} and move everything to ${to}?`, ['Yes', 'No'] as const, 'No')) !== 'Yes') return
    if (gone.some(n => n.toUpperCase() === db.clayer.toUpperCase())) db.clayer = to
    const n = moveLayers(context, new Set(gone.map(g => g.toUpperCase())), to)
    gone.forEach(g => db.tables.layerTable.remove(g))
    this.notify(`${n} object(s) moved, ${gone.length} layer(s) deleted.`)
  }
}

export class SetByLayerCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const done = change(context, await askSelection(context, 'Select objects to set to ByLayer:'), e => {
      e.color = new AcCmColor(AcCmColorMethod.ByLayer)
      e.lineType = 'ByLayer'
      e.lineWeight = -1
    })
    if (done) this.notify(`${done} object(s) set to ByLayer.`)
  }
}

/** Bảng block tra theo tên, nhưng thư viện không cập nhật khi tên đổi, kể cả lúc hoàn tác. */
function reindex(db: AcDbDatabase) {
  const table = db.tables.blockTable as unknown as { _recordsByName: Map<string, AcDbBlockTableRecord>; normalizeName(name: string): string }
  const names = table._recordsByName
  for (const [key, record] of [...names]) {
    const now = table.normalizeName(record.name)
    if (key === now || names.has(now)) continue
    names.delete(key)
    names.set(now, record)
  }
}
export function installBlockNames() {
  const proto = AcDbBlockTableRecord.prototype
  const { restoreFrom } = proto
  proto.restoreFrom = function (...args) {
    restoreFrom.apply(this, args)
    reindex(this.database)
  }
}

const KINDS = ['Layer', 'Block', 'Textstyle', 'Dimstyle'] as const
/** Đổi tên và cập nhật mọi chỗ đang dùng tên cũ. Trả về lý do nếu không đổi được. */
export function rename(context: AcApContext, kind: (typeof KINDS)[number], old: string, name: string): string | undefined {
  const db = context.doc.database
  const t = db.tables
  const table = { Layer: t.layerTable, Block: t.blockTable, Textstyle: t.textStyleTable, Dimstyle: t.dimStyleTable }[kind]
  const record = table.getAt(old)
  if (!record || old.startsWith('*')) return `${old} does not exist.`
  if (record.name === '0' && kind === 'Layer') return 'Layer 0 cannot be renamed.'
  if (record.name === 'Standard' && kind !== 'Block') return 'Standard cannot be renamed.'
  if (/[<>/\\":;?*|,=`]/.test(name)) return 'The name contains a character that is not allowed.'
  if (table.has(name)) return `${name} already exists.`
  const was = record.name.toUpperCase()
  const same = (s?: string | null) => s?.toUpperCase() === was
  const edit = (use: (e: AcDbEntity) => boolean, set: (e: AcDbEntity) => void) => {
    for (const e of [...everything(db)]) {
      if (!use(e)) continue
      const w = e instanceof AcDbAttribute ? e : db.openEntityForWrite(e)
      if (w) set(w)
    }
  }
  context.doc.entityService.runEntityEdit(() => {
    if (kind === 'Block') {
      const block = t.blockTable.getAt(old)!
      const users = [...everything(db)].filter((e): e is AcDbBlockReference => e instanceof AcDbBlockReference && same(e.blockName))
      db.openObjectForWrite(block.objectId)
      block.name = name
      reindex(db)
      for (const e of users) (db.openEntityForWrite(e) as AcDbBlockReference | undefined ?? e).blockName = name
      return
    }
    const attrs = { ...(record as { attrs: { attributes: object } }).attrs.attributes, name } as Record<string, unknown>
    // Mã và chủ sở hữu của bản ghi mới do bản vẽ cấp.
    for (const key of ['objectId', 'ownerId', 'extensionDictionary']) delete attrs[key]
    if (kind === 'Layer') {
      t.layerTable.add(new AcDbLayerTableRecord(attrs))
      edit(e => same(e.layer), e => (e.layer = name))
      if (same(db.clayer)) db.clayer = name
    } else if (kind === 'Textstyle') {
      t.textStyleTable.add(new AcDbTextStyleTableRecord(attrs as never))
      edit(e => (e instanceof AcDbText || e instanceof AcDbMText) && same(e.styleName), e => ((e as AcDbText).styleName = name))
      for (const s of t.dimStyleTable.newIterator()) if (same(s.dimtxsty)) s.dimtxsty = name
      if (same(db.textstyle)) db.textstyle = name
    } else {
      t.dimStyleTable.add(new AcDbDimStyleTableRecord(attrs))
      edit(e => e instanceof AcDbDimension && same(e.dimensionStyleName), e => ((e as AcDbDimension).dimensionStyleName = name))
      if (same(db.dimstyle)) db.dimstyle = name
    }
    table.remove(old)
  })
  return undefined
}
export class RenameCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const kind = await askKeyword('Enter what to rename', KINDS, 'Layer')
    if (!kind) return
    const old = (await askString(`Enter old ${kind.toLowerCase()} name:`))?.trim()
    const name = old && (await askString(`Enter new ${kind.toLowerCase()} name:`))?.trim()
    if (!old || !name) return
    const why = rename(context, kind, old, name)
    if (why) this.warn(why)
    else this.notify(`${old} was renamed to ${name}.`)
  }
}

/** Ghi các đối tượng được chọn ra một file riêng. */
export class WblockCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to write to a new file:')
    if (!items.length) return
    const name = (await askString('Enter file name:'))?.trim()
    const format = name && (await askKeyword('Enter file format', ['DWG', 'DXF'] as const, 'DWG'))
    if (!name || !format) return
    const [{ exportAtOnce }, { baseName, download }, { cleanDxf, dxfToDwg }, { settleSolids }] = await Promise.all([
      import('../io/exportDxf'), import('../io/save'), import('../io/cadWorker'), import('../solid/settle')
    ])
    const db = context.doc.database
    await settleSolids(db)
    const dxf = exportAtOnce(db.wblock(items.map(e => e.objectId)))
    download(format === 'DWG' ? await dxfToDwg(dxf, 'AC1027') : await cleanDxf(dxf), `${baseName(name)}.${format.toLowerCase()}`)
    this.notify(`${items.length} object(s) written to ${baseName(name)}.${format.toLowerCase()}.`)
  }
}

/** Phá block mà giữ nguyên chữ của thuộc tính, không trả về tên thẻ như EXPLODE. */
export class BurstCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    const items = (await askSelection(context, 'Select blocks to burst:')).filter((e): e is AcDbBlockReference => e instanceof AcDbBlockReference)
    let n = 0
    for (const b of items) {
      const parts = b.explode().filter(e => !/^ATTDEF$/i.test(e.dxfTypeName) && !(e instanceof AcDbAttribute))
      const texts = [...b.attributeIterator()].filter(a => a.textString.trim() && !a.isInvisible).map(textOf)
      if (context.doc.entityService.eraseEntities([b.objectId]) !== 1) continue
      const made = [...parts, ...texts]
      // Thứ nằm ở layer 0 trong block thì theo layer của block.
      for (const e of made) if (e.layer === '0') e.layer = b.layer
      acapActiveSpace(db).appendEntity(made)
      n++
    }
    if (n) this.notify(`${n} block(s) burst.`)
    else this.warn('No blocks were selected, or they are on a locked layer.')
  }
}
function textOf(a: AcDbAttribute) {
  const t = new AcDbText()
  for (const key of [
    'textString', 'height', 'rotation', 'oblique', 'widthFactor', 'styleName', 'horizontalMode', 'verticalMode', 'layer', 'lineType', 'lineWeight', 'linetypeScale'
  ] as const) (t as unknown as Record<string, unknown>)[key] = a[key]
  t.color = a.color.clone()
  t.position = a.position.clone()
  if (a.hasAlignmentPoint) t.alignmentPoint = a.alignmentPoint.clone()
  return t
}

/** Đưa mọi thứ về cao độ 0, để bắt điểm và đo không bị lệch vì cao độ ẩn. */
export class FlattenCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to move to elevation 0, or All:')
    const ground = (p: AcGePoint3d) => new AcGePoint3d(p.x, p.y, 0)
    const done = change(context, items, e => {
      if (e instanceof AcDbLine) {
        if (!e.startPoint.z && !e.endPoint.z) return false
        e.startPoint = ground(e.startPoint)
        e.endPoint = ground(e.endPoint)
      } else if (e instanceof AcDbPolyline) {
        if (!e.elevation) return false
        e.elevation = 0
      } else if (e instanceof AcDbArc || e instanceof AcDbCircle) {
        if (!e.center.z) return false
        e.center = ground(e.center)
      } else {
        const { min, max } = e.geometricExtents
        // Khối 3D và những thứ thật sự có chiều cao thì để nguyên.
        if (!min.z || !Number.isFinite(min.z) || max.z - min.z > 1e-9) return false
        e.transformBy(new AcGeMatrix3d().makeTranslation(0, 0, -min.z))
      }
    })
    this.notify(done ? `${done} object(s) moved to elevation 0.` : 'Everything is already at elevation 0.')
  }
}

/** Phải khai báo thì thư viện mới ghi nhận và hoàn tác được. */
export function installNumberVars() {
  for (const [name, defaultValue] of [['LTSCALE', 1], ['PDSIZE', 0], ['PDMODE', 0]] as const) {
    const vars = AcDbSysVarManager.instance()
    if (!vars.getDescriptor(name)) vars.registerVar({ name, type: 'number', isDbVar: true, defaultValue })
  }
}

/** Biến hệ thống dạng số mà thư viện chưa cho gõ. */
export class NumberVarCmd extends WriteCommand {
  constructor(private readonly key: 'ltscale' | 'pdsize' | 'pdmode', private readonly text: string) {
    super()
  }
  async execute(context: AcApContext) {
    const db = context.doc.database
    const v = await askDistance(this.text, db[this.key])
    if (v === undefined || v === db[this.key]) return
    if (this.key === 'ltscale' && !(v > 0)) return this.warn('The value must be greater than 0.')
    if (this.key === 'pdmode' && ![0, 1, 2, 3, 4].some(n => [0, 32, 64, 96].some(k => n + k === v))) return this.warn('PDMODE must be 0 to 4, plus 32, 64 or 96.')
    db[this.key] = v
    ;(context.view as AcTrView2d).isDirty = true
    AcApDocManager.instance.regen()
  }
}
