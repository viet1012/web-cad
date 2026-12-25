import { acapActiveSpace, type AcApContext, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import { AcDbBlockReference, AcGePoint3d } from '@mlightcad/data-model'

import { state } from '../state'
import { suggestTextHeight } from './draw'
import { replaceEntity } from './geometry'
import { askEntity, askPoint, WriteCommand } from './prompt'
import { createTable, readEntity, type TableData } from './tableModel'

type Resolver = (d: TableData | undefined) => void
export const tableRequest = { initial: undefined as TableData | undefined, resolve: undefined as Resolver | undefined }

function openDialog(initial: TableData): Promise<TableData | undefined> {
  return new Promise(resolve => {
    tableRequest.initial = initial
    tableRequest.resolve = data => {
      state.dialog = null
      tableRequest.resolve = undefined
      resolve(data)
    }
    state.dialog = 'table'
  })
}

export class TableCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const data = await openDialog({
      cells: Array.from({ length: 5 }, () => ['', '', '', '']),
      title: true,
      textHeight: suggestTextHeight(context)
    })
    if (!data) return
    const at = await askPoint('Specify insertion point (top left corner):')
    if (!at) return
    const db = context.doc.database
    const ref = createTable(db, data)
    ref.position = new AcGePoint3d(at)
    acapActiveSpace(db).appendEntity(ref)
    ;(context.view as AcTrView2d).isDirty = true
  }
}

export class TableEditCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    const selected = context.view.selectionSet.ids[0]
    const pre = selected ? db.tables.blockTable.getEntityById(selected) : undefined
    const entity = pre instanceof AcDbBlockReference ? pre : (await askEntity(context, 'Select a table to edit:'))?.entity
    if (!entity) return
    const current = readEntity(db, entity)
    if (!current || !(entity instanceof AcDbBlockReference)) {
      return this.warn('Select a table. Tables with merged cells, blocks, fields or formatted text cannot be edited here.')
    }
    context.view.selectionSet.clear()
    const data = await openDialog(current)
    if (!data) return
    const ref = createTable(db, data)
    ref.position = entity.position.clone()
    ref.rotation = entity.rotation
    ref.scaleFactors = entity.scaleFactors.clone()
    if (!replaceEntity(context, entity, [ref])) this.warn('The table is on a locked layer.')
  }
}
