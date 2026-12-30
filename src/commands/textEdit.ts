import { type AcApContext, AcApDocManager } from '@mlightcad/cad-simple-viewer'
import {
  AcDbBlockReference, AcDbDimension, type AcDbEntity, AcDbMText, AcDbText, AcDbTextHorizontalMode as H, AcDbTextVerticalMode as V, AcGeMatrix3d, AcGiMTextAttachmentPoint as M
} from '@mlightcad/data-model'

import { change } from './geometry'
import { askDistance, askEntity, askInteger, askKeyword, askSelection, askString, WriteCommand } from './prompt'
import { CASES, changeCase } from './words'

type Words = AcDbText | AcDbMText
const isWords = (e: AcDbEntity): e is Words => e instanceof AcDbText || e instanceof AcDbMText
const read = (e: Words) => (e instanceof AcDbText ? e.textString : e.contents)
function write(e: Words, text: string) {
  if (e instanceof AcDbText) e.textString = text
  else e.contents = text
}
const words = async (context: AcApContext, message: string) => (await askSelection(context, message)).filter(isWords)
const middle = (e: AcDbEntity) => {
  const { min, max } = e.geometricExtents
  return { x0: min.x, x1: max.x, y0: min.y, y1: max.y, x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 }
}
const shift = (e: AcDbEntity, x: number, y: number) => e.transformBy(new AcGeMatrix3d().makeTranslation(x, y, 0))

/** Sửa chữ, chữ nhiều dòng, chữ của kích thước, hay thuộc tính của block. */
export class TextEditCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const view = context.view as unknown as { editTextEntity(e: AcDbText): Promise<void>; editMTextEntity(e: AcDbMText): Promise<void> }
    for (;;) {
      const pick = await askEntity(context, 'Select text or dimension to edit (Esc to finish):')
      if (!pick) return
      const e = pick.entity
      if (e instanceof AcDbMText) await view.editMTextEntity(e)
      else if (e instanceof AcDbText) await view.editTextEntity(e)
      else if (e instanceof AcDbDimension) {
        const text = await askString(`Enter dimension text, <> is the measured value (now ${e.dimensionText || '<>'}):`)
        if (text === undefined) continue
        change(context, [e], w => {
          w.dimensionText = text.trim()
          w.recomputeDimBlock()
        })
      } else if (e instanceof AcDbBlockReference && e.attributeIterator().count) {
        // Bảng sửa thuộc tính là một lệnh riêng, chạy sau khi lệnh này kết thúc.
        context.view.selectionSet.add([e.objectId])
        AcApDocManager.instance.sendStringToExecute('attedit')
        return
      } else this.warn('That object has no text to edit.')
    }
  }
}

export class TextCaseCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await words(context, 'Select text objects:')
    const to = items.length ? await askKeyword('Select case', CASES, 'Upper') : undefined
    if (!to) return
    const done = change(context, items, e => write(e, changeCase(read(e), to)))
    this.notify(`${done} text object(s) changed.`)
  }
}

/** Đổi cỡ nhiều chữ một lúc, mỗi chữ giữ nguyên chỗ đứng. */
export class ScaleTextCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await words(context, 'Select text objects to resize:')
    if (!items.length) return
    const mode = await askKeyword('Resize by', ['Height', 'Factor'] as const, 'Height')
    const v = mode && (await askDistance(mode === 'Height' ? 'Specify new text height:' : 'Specify scale factor:', mode === 'Height' ? items[0].height : 1))
    if (!v) return
    if (v < 0) return this.warn('The value must be greater than 0.')
    const done = change(context, items, e => {
      const k = mode === 'Height' ? v / e.height : v
      e.height *= k
      if (e instanceof AcDbMText) e.width *= k
    })
    this.notify(`${done} text object(s) resized.`)
  }
}

const PLACES = {
  Left: [H.LEFT, V.BASELINE, M.TopLeft], Center: [H.CENTER, V.BASELINE, M.TopCenter], Right: [H.RIGHT, V.BASELINE, M.TopRight], Middle: [H.MIDDLE, V.BASELINE, M.MiddleCenter],
  TL: [H.LEFT, V.TOP, M.TopLeft], TC: [H.CENTER, V.TOP, M.TopCenter], TR: [H.RIGHT, V.TOP, M.TopRight],
  ML: [H.LEFT, V.MIDDLE, M.MiddleLeft], MC: [H.CENTER, V.MIDDLE, M.MiddleCenter], MR: [H.RIGHT, V.MIDDLE, M.MiddleRight],
  BL: [H.LEFT, V.BOTTOM, M.BottomLeft], BC: [H.CENTER, V.BOTTOM, M.BottomCenter], BR: [H.RIGHT, V.BOTTOM, M.BottomRight]
} as const

/** Đổi điểm căn của chữ mà chữ không xê dịch. */
export class JustifyTextCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await words(context, 'Select text objects:')
    const to = items.length ? await askKeyword('Enter a justification option', Object.keys(PLACES) as (keyof typeof PLACES)[], 'Left') : undefined
    if (!to) return
    const [horizontal, vertical, attach] = PLACES[to]
    const done = change(context, items, e => {
      const before = middle(e)
      if (e instanceof AcDbText) {
        const at = e.position.clone()
        e.horizontalMode = horizontal
        e.verticalMode = vertical
        if (to !== 'Left') e.alignmentPoint = at
        e.hasAlignmentPoint = to !== 'Left'
      } else e.attachmentPoint = attach
      const now = middle(e)
      shift(e, before.x - now.x, before.y - now.y)
    })
    this.notify(`${done} text object(s) changed.`)
  }
}

export class TextAlignCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await words(context, 'Select text objects to align:')
    if (!items.length) return
    const how = await askKeyword('Align', ['Left', 'Center', 'Right', 'Row'] as const, 'Left')
    const pick = how && (await askEntity(context, 'Select text to align to:'))
    if (!pick || !isWords(pick.entity)) return
    const to = middle(pick.entity)
    const done = change(context, items, e => {
      const m = middle(e)
      if (how === 'Row') shift(e, 0, to.y - m.y)
      else shift(e, how === 'Left' ? to.x0 - m.x0 : how === 'Right' ? to.x1 - m.x1 : to.x - m.x, 0)
    })
    this.notify(`${done} text object(s) aligned.`)
  }
}

/** Đánh số thứ tự vào chữ, theo hàng từ trên xuống rồi từ trái sang phải. */
export class TextCountCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await words(context, 'Select text objects to number:')
    if (!items.length) return
    const first = await askInteger('Enter the first number:', -99999, 99999)
    if (first === undefined) return
    const step = await askInteger('Enter the increment:', -9999, 9999)
    const where = step === undefined ? undefined : await askKeyword('Place the number', ['Prefix', 'Suffix', 'Overwrite'] as const, 'Prefix')
    if (!where) return
    const places = new Map(items.map(e => [e, middle(e)]))
    const half = Math.min(...items.map(e => e.height)) / 2
    items.sort((a, b) => {
      const [p, q] = [places.get(a)!, places.get(b)!]
      return Math.abs(p.y - q.y) > half ? q.y - p.y : p.x - q.x
    })
    let n = first
    const done = change(context, items, e => {
      const text = read(e)
      write(e, where === 'Overwrite' ? String(n) : where === 'Prefix' ? `${n} ${text}` : `${text} ${n}`)
      n += step!
    })
    this.notify(`${done} text object(s) numbered.`)
  }
}
