import { type AcApContext, type AcTrView2d, AcEdGripPreviewJig, AcEdPromptPointOptions, AcEdPromptStatus } from '@mlightcad/cad-simple-viewer'
import { AcDbDimension } from '@mlightcad/data-model'

import { crossing, neighbours, placeText, readBreaks, type Side, spanOn, usualGap, writeBreaks } from './dimBlock'
import { change } from './geometry'
import { stretch } from './grips'
import { askDistance, askEntity, askKeyword, askPoint, askSelection, WriteCommand } from './prompt'

/** Bề rộng chỗ ngắt người dùng đã đặt trong lần mở này. */
let size: number | undefined

export class DimBreakCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    const items = (await askSelection(context, 'Select dimensions to break:')).filter((e): e is AcDbDimension => e instanceof AcDbDimension)
    if (!items.length) return this.warn('Select one or more dimensions.')
    for (;;) {
      const how = await askKeyword('Break where other objects cross, or enter an option', ['Auto', 'Select', 'Manual', 'Remove', 'siZe'] as const, 'Auto')
      if (!how) return
      if (how === 'siZe') {
        const v = await askDistance('Enter break size', size ?? usualGap(items[0]))
        if (v !== undefined && v > 0) size = v
        continue
      }
      if (how === 'Remove') {
        const had = items.filter(d => readBreaks(d))
        if (!had.length) return this.warn('The selected dimensions have no breaks.')
        return this.report(change(context, had, d => this.rebuild(d, () => writeBreaks(d, undefined))), 'restored')
      }
      if (how === 'Manual') return this.manual(context, items)
      const chosen = how === 'Select' ? await askSelection(context, 'Select the objects that break the dimension:') : undefined
      if (chosen && !chosen.length) return
      const plan = new Map<string, string[]>()
      for (const d of items) {
        const ids = crossing(d, chosen ?? neighbours(db, d), size ?? usualGap(d))
        if (ids.length) plan.set(d.objectId, ids)
      }
      if (!plan.size) return this.warn('Nothing crosses the selected dimensions.')
      return this.report(change(context, items.filter(d => plan.has(d.objectId)), d => this.rebuild(d, () => {
        const old = readBreaks(d)
        const ids = plan.get(d.objectId)!
        writeBreaks(d, { gap: size ?? usualGap(d), ids: how === 'Auto' ? ids : [...new Set([...(old?.ids ?? []), ...ids])], spans: old?.spans ?? [] })
      })), 'broken')
    }
  }
  private async manual(context: AcApContext, items: AcDbDimension[]) {
    if (items.length > 1) return this.warn('Select a single dimension to pick the break points yourself.')
    const [d] = items
    const a = await askPoint('Specify first break point:')
    const b = a && (await askPoint('Specify second break point:', a))
    if (!b) return
    const span = spanOn(d, a, b, 2 * usualGap(d))
    if (!span) return this.warn('Pick both points on the same line of the dimension.')
    this.report(change(context, [d], w => this.rebuild(w, () => {
      const old = readBreaks(w)
      writeBreaks(w, { gap: old?.gap ?? size ?? usualGap(w), ids: old?.ids ?? [], spans: [...(old?.spans ?? []), span] })
    })), 'broken')
  }
  private rebuild(d: AcDbDimension, edit: () => void) {
    edit()
    d.recomputeDimBlock()
  }
  private report(n: number, what: string) {
    if (n) this.notify(`${n} dimension(s) ${what}.`)
    else this.warn('The dimensions are on a locked layer.')
  }
}

const SIDES = ['Left', 'Right', 'Center', 'Home', 'Angle'] as const
export class DimTeditCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const [ready] = [...context.view.selectionSet.ids].map(id => context.doc.database.tables.blockTable.getEntityById(id))
    const d = ready instanceof AcDbDimension ? ready : (await askEntity(context, 'Select dimension:'))?.entity
    if (!d) return
    if (!(d instanceof AcDbDimension)) return this.warn('Select a dimension.')
    context.view.selectionSet.clear()
    const grip = d.subGetGripPoints().length - 1
    const base = d.textPosition.clone()
    const jig = new AcEdGripPreviewJig(context.view as AcTrView2d, d, grip, base)
    const o = new AcEdPromptPointOptions('Specify new location for dimension text or')
    for (const s of SIDES) o.keywords.add(s, s, s)
    o.useBasePoint = o.useDashedLine = true
    o.basePoint = base
    o.jig = jig
    const r = await context.view.editor.getPoint(o)
    if (r.status === AcEdPromptStatus.OK && r.value) return stretch(context, d, grip, jig.computeOffset(r.value))
    const word = r.status === AcEdPromptStatus.Keyword ? SIDES.find(s => s === r.stringResult) : undefined
    if (!word) return
    let turn = 0
    if (word === 'Angle') {
      const v = await askDistance('Specify angle for dimension text in degrees (0 for the usual direction)', Number(((d.textRotation * 180) / Math.PI).toFixed(4)))
      if (v === undefined) return
      turn = (v * Math.PI) / 180
    } else {
      // Thử trên bản sao trước, để không có thì không để lại một bước Undo trống.
      const why = placeText(d.clone() as AcDbDimension, word as Side)
      if (why) return this.warn(why)
    }
    const done = change(context, [d], w => {
      if (word === 'Angle') w.textRotation = turn
      else placeText(w, word as Side)
      w.recomputeDimBlock()
    })
    if (!done) this.warn('The dimension is on a locked layer.')
  }
}
