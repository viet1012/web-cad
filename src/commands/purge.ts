import { type AcApContext } from '@mlightcad/cad-simple-viewer'
import { AcDbBlockReference, type AcDbDatabase, AcDbDimension } from '@mlightcad/data-model'
import { ElMessageBox } from 'element-plus'

import { WriteCommand } from './prompt'

export interface Unused {
  blocks: string[]
  layers: string[]
  linetypes: string[]
}

/** Tìm block, layer, kiểu nét không còn dùng. Nghi ngờ thì giữ lại. */
export function findUnused(db: AcDbDatabase): Unused {
  const t = db.tables
  const up = (s: string) => s.toUpperCase()
  const records = [...t.blockTable.newIterator()]
  const byName = new Map(records.map(b => [up(b.name), b]))
  const purgeable = (name: string) => !name.startsWith('*') && !name.startsWith('_')

  // Đi từ các block không xoá được (model, layout, ẩn danh) lần ra mọi block đang dùng.
  const used = new Set<string>()
  const queue = records.filter(b => !purgeable(b.name) || b.isXref)
  queue.forEach(b => used.add(up(b.name)))
  const visit = (name?: string | null) => {
    const b = name ? byName.get(up(name)) : undefined
    if (b && !used.has(up(b.name))) {
      used.add(up(b.name))
      queue.push(b)
    }
  }
  while (queue.length) {
    for (const e of queue.pop()!.newIterator()) {
      if (e instanceof AcDbBlockReference) visit(e.blockName)
      else if (e instanceof AcDbDimension) visit(e.dimBlockId)
    }
  }
  // Block được nhắc tới qua thuộc tính lạ (mũi tên, kiểu leader...) thì giữ nguyên.
  const styleText = JSON.stringify(
    [...t.dimStyleTable.newIterator()].map(s => [s.dimblk, s.dimblk1, s.dimblk2, s.dimldrblk]) 
  ).toUpperCase()
  const leaderIds = [...db.objects.mleaderStyle.newIterator()].flatMap(s => [s.arrowheadId, s.blockContentId])
  const blocks = records
    .filter(b => !used.has(up(b.name)) && !styleText.includes(up(b.name)) && !styleText.includes(`"${up(b.objectId)}"`) && !leaderIds.includes(b.objectId))
    .map(b => b.name)

  const gone = new Set(blocks.map(up))
  const layers = new Set([up('0'), 'DEFPOINTS', up(db.clayer)])
  const lines = new Set(['BYLAYER', 'BYBLOCK', 'CONTINUOUS', up(db.celtype)])
  for (const b of records) {
    if (gone.has(up(b.name))) continue
    for (const e of b.newIterator()) {
      layers.add(up(e.layer))
      lines.add(up(e.lineType))
      if (e instanceof AcDbBlockReference) {
        for (const a of e.attributeIterator()) {
          layers.add(up(a.layer))
          lines.add(up(a.lineType))
        }
      }
    }
  }
  const unusedLayers = [...t.layerTable.newIterator()].filter(l => !layers.has(up(l.name)) && !l.name.includes('|')).map(l => l.name)
  const goneLayers = new Set(unusedLayers.map(up))
  for (const l of t.layerTable.newIterator()) if (!goneLayers.has(up(l.name))) lines.add(up(l.linetype))
  for (const s of db.objects.mlineStyle.newIterator()) for (const e of s.elements) lines.add(up(e.lineType))
  const linetypes = [...t.linetypeTable.newIterator()]
    .filter(l => !lines.has(up(l.name)) && !l.name.includes('|'))
    .map(l => l.name)
  return { blocks, layers: unusedLayers, linetypes }
}

export class PurgeCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    const u = findUnused(db)
    const total = u.blocks.length + u.layers.length + u.linetypes.length
    if (!total) return this.notify('Nothing to purge.')
    const show = (title: string, names: string[]) =>
      names.length ? `${title} (${names.length}): ${names.slice(0, 12).join(', ')}${names.length > 12 ? '…' : ''}` : ''
    const text = [show('Block', u.blocks), show('Layer', u.layers), show('Kiểu nét', u.linetypes)].filter(Boolean).join('\n')
    const ok = await ElMessageBox.confirm(text, 'Xoá các mục không dùng tới?', {
      confirmButtonText: `Xoá ${total} mục`,
      cancelButtonText: 'Huỷ',
      customStyle: { whiteSpace: 'pre-line' }
    }).catch(() => false)
    if (!ok) return
    u.blocks.forEach(n => db.tables.blockTable.remove(n))
    u.layers.forEach(n => db.tables.layerTable.remove(n))
    u.linetypes.forEach(n => db.tables.linetypeTable.remove(n))
    this.notify(`${total} unused item(s) purged.`)
  }
}
