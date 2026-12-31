import { type AcApContext, AcApLayerService } from '@mlightcad/cad-simple-viewer'
import type { AcDbLayerTableRecord } from '@mlightcad/data-model'
import { shallowReactive } from 'vue'

import { autocadStates, capture, dropState, type LayerState, type Part, restore, savedStates, storeState } from '../io/layerStates'
import { state } from '../state'
import { WriteCommand } from './prompt'

export interface Restoring {
  state: LayerState
  parts: Part[]
  hideNew: boolean
}
/** Hộp thoại gọi các việc này trong lúc lệnh còn chạy, nên cả lần mở là một bước Undo. */
export const layerStates = shallowReactive({
  list: [] as LayerState[],
  /** Bộ do AutoCAD tạo, chỉ xem tên. */
  foreign: [] as string[],
  save: (_name: string, _note: string) => {},
  rename: (_from: LayerState, _to: string, _note: string) => {},
  remove: (_: LayerState) => {},
  close: undefined as ((restoring?: Restoring) => void) | undefined
})

export class LayerStateCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    const edit = (work: () => void) => {
      context.doc.entityService.runEntityEdit(work)
      layerStates.list = savedStates(db)
    }
    layerStates.list = savedStates(db)
    layerStates.foreign = autocadStates(db)
    layerStates.save = (name, note) => edit(() => storeState(db, capture(db, name, note)))
    layerStates.remove = s => edit(() => dropState(db, s.name))
    layerStates.rename = (from, name, note) => edit(() => {
      dropState(db, from.name)
      storeState(db, { ...from, name, note })
    })
    const chosen = await new Promise<Restoring | undefined>(resolve => {
      layerStates.close = restoring => {
        layerStates.close = undefined
        state.dialog = null
        resolve(restoring)
      }
      state.dialog = 'layerstate'
    })
    if (chosen) this.restore(context, chosen)
  }

  private restore(context: AcApContext, { state: s, parts, hideNew }: Restoring) {
    const db = context.doc.database
    const touched: AcDbLayerTableRecord[] = []
    const done = context.doc.entityService.runEntityEdit(() => {
      const r = restore(db, s, parts, hideNew, l => {
        AcApLayerService.openLayerForWrite(db, l)
        touched.push(l)
      })
      // Layer trùng mã với đối tượng khác thì thư viện không tự báo để vẽ lại.
      const sync = (AcApLayerService as unknown as { syncLayerModifiedEvent(d: typeof db, l: AcDbLayerTableRecord, c: object): void }).syncLayerModifiedEvent
      for (const l of touched) sync(db, l, { isOff: l.isOff, standardFlags: l.standardFlags, color: l.color, linetype: l.linetype, lineWeight: l.lineWeight, isPlottable: l.isPlottable, transparency: l.transparency })
      return r
    })
    context.view.selectionSet.clear()
    this.notify(`Layer state "${s.name}" restored: ${done.changed} layer(s) changed.`)
    const notes = [
      done.missing.length && `no longer in the drawing: ${done.missing.join(', ')}`,
      done.linetypes.length && `linetypes not loaded: ${done.linetypes.join(', ')}`,
      done.kept && `"${done.kept}" is the current layer, so it was not frozen`
    ].filter(Boolean)
    if (notes.length) this.warn(`Some layers could not be fully restored: ${notes.join('; ')}.`)
  }
}
