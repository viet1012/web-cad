import { AcApDocManager, AcApHideObjectsCmd, type AcApContext } from '@mlightcad/cad-simple-viewer'
import {
  AcDbArc, AcDbBlockReference, AcDbCircle, AcDbCurve, AcDbDimension, type AcDbEntity, AcDbHatch, AcDbLine, AcDbMText, AcDbPolyline, AcDbText, AcGeMatrix3d
} from '@mlightcad/data-model'

import { plateIn } from '../solid/entity'
import { state } from '../state'
import { calculate } from './calc'
import { curveLength, dist, draw } from './geometry'
import { askEntity, askPoint, askSelection, askString, selectable, WriteCommand } from './prompt'
import { measured } from './quickProps'
import { toCsv } from './words'

const num = (v: number) => String(Number(v.toFixed(4)) || 0)
const at = (p: { x: number; y: number; z?: number }) => `X = ${num(p.x)}   Y = ${num(p.y)}   Z = ${num(p.z ?? 0)}`
const degrees = (v: number) => `${num((v * 180) / Math.PI)}°`
const say = (text: string) => AcApDocManager.instance.editor.showMessage(text)
/** Mở khung xem lại dòng lệnh (F2) để đọc kết quả dài. */
function showLog() {
  if (document.querySelector('.ml-cli-msg-panel.ml-cli-hidden')) document.querySelector<HTMLElement>('.ml-cli-up')?.click()
}

function describe(e: AcDbEntity): string[] {
  const out = [`${e.dxfTypeName}   Layer: ${e.layer}   Color: ${e.color.toString()}   Linetype: ${e.lineType}   Handle: ${e.objectId}`]
  const add = (name: string, value: string) => out.push(`    ${name}: ${value}`)
  if (e instanceof AcDbLine) {
    add('From', at(e.startPoint))
    add('To', at(e.endPoint))
    add('Angle', degrees(Math.atan2(e.endPoint.y - e.startPoint.y, e.endPoint.x - e.startPoint.x)))
  } else if (e instanceof AcDbArc || e instanceof AcDbCircle) {
    add('Center', at(e.center))
    add('Radius', num(e.radius))
    if (e instanceof AcDbArc) add('Angles', `${degrees(e.startAngle)} to ${degrees(e.endAngle)}`)
    else add('Diameter', num(e.radius * 2))
  } else if (e instanceof AcDbPolyline) add('Vertices', `${e.numberOfVertices}, ${e.closed ? 'closed' : 'open'}`)
  else if (e instanceof AcDbText) {
    add('Text', e.textString)
    add('Height', `${num(e.height)}   Style: ${e.styleName}   Position: ${at(e.position)}`)
  } else if (e instanceof AcDbMText) {
    add('Text', e.contents)
    add('Height', `${num(e.height)}   Style: ${e.styleName}   Position: ${at(e.location)}`)
  } else if (e instanceof AcDbDimension) {
    add('Measurement', num(measured(e) ?? 0))
    if (e.dimensionText) add('Text', e.dimensionText)
    add('Style', e.dimensionStyleName ?? '')
  } else if (e instanceof AcDbBlockReference) {
    add('Block', e.blockName)
    add('Position', at(e.position))
    add('Scale', `${num(e.scaleFactors.x)}, ${num(e.scaleFactors.y)}, ${num(e.scaleFactors.z)}   Rotation: ${degrees(e.rotation)}`)
    for (const a of e.attributeIterator()) add(a.tag, a.textString)
  } else if (e instanceof AcDbHatch) add('Pattern', `${e.patternName}   Scale: ${num(e.patternScale)}   Angle: ${degrees(e.patternAngle)}`)
  const plate = plateIn(e)
  if (plate) {
    add('Area', num(plate.area))
    add('Perimeter', num(plate.perimeter))
    add('Centroid', plate.center.map(num).join(', '))
  }
  const length = e instanceof AcDbCurve ? curveLength(e) : 0
  if (length > 0) add('Length', num(length))
  const area = e instanceof AcDbHatch || (e instanceof AcDbCurve && e.closed) ? Math.abs(e.area) : 0
  if (area > 0) add('Area', num(area))
  return out
}

const MOST = 100
export class ListCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = await askSelection(context, 'Select objects to list:')
    if (!items.length) return
    items.slice(0, MOST).flatMap(describe).forEach(say)
    if (items.length > MOST) say(`… and ${items.length - MOST} more object(s)`)
    if (items.length > 1) {
      const total = items.reduce((n, e) => n + (e instanceof AcDbCurve ? curveLength(e) || 0 : 0), 0)
      if (total > 0) say(`${items.length} objects   Total length: ${num(total)}`)
    }
    showLog()
  }
}

export class IdCmd extends WriteCommand {
  async execute() {
    const p = await askPoint('Specify point:')
    if (p) say(at(p))
  }
}

export class CalcCmd extends WriteCommand {
  private last = 0
  async execute() {
    for (;;) {
      const text = await askString('Enter expression, for example (12+8)*pi/4 or ans*2 (Enter to finish):')
      if (!text?.trim()) return
      try {
        this.last = calculate(text, { ans: this.last })
        say(`${text.trim()} = ${Number(this.last.toPrecision(12))}`)
      } catch (error) {
        this.warn((error as Error).message)
      }
    }
  }
}

const blocksIn = (items: AcDbEntity[]) => items.filter((e): e is AcDbBlockReference => e instanceof AcDbBlockReference && !e.blockName.startsWith('*'))

/** Đếm block theo tên. */
export class CountCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const count = new Map<string, number>()
    for (const b of blocksIn(await askSelection(context, 'Select blocks to count, or All:'))) count.set(b.blockName, (count.get(b.blockName) ?? 0) + 1)
    if (!count.size) return this.warn('No blocks were selected.')
    for (const [name, n] of [...count].sort((a, b) => a[0].localeCompare(b[0]))) say(`${name}: ${n}`)
    say(`Total: ${[...count.values()].reduce((a, b) => a + b, 0)} block(s)`)
    showLog()
  }
}

/** Thống kê block và thuộc tính ra bảng CSV, các dòng giống nhau gộp lại và ghi số lượng. */
export function blockTable(items: AcDbEntity[]): (string | number)[][] {
  const rows = blocksIn(items).map(b => ({ name: b.blockName, values: new Map([...b.attributeIterator()].map(a => [a.tag, a.textString])) }))
  const tags = [...new Set(rows.flatMap(r => [...r.values.keys()]))]
  const count = new Map<string, { cells: string[]; n: number }>()
  for (const r of rows) {
    const cells = [r.name, ...tags.map(t => r.values.get(t) ?? '')]
    const key = JSON.stringify(cells)
    count.set(key, { cells, n: (count.get(key)?.n ?? 0) + 1 })
  }
  const body = [...count.values()].sort((a, b) => a.cells.join('\t').localeCompare(b.cells.join('\t'), 'vi', { numeric: true }))
  return body.length ? [['Count', 'Name', ...tags], ...body.map(({ cells, n }) => [n, ...cells])] : []
}
export class DataExtractionCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const rows = blockTable(await askSelection(context, 'Select blocks to extract, or All:'))
    if (!rows.length) return this.warn('No blocks were selected.')
    const { baseName, download } = await import('../io/save')
    download(toCsv(rows), `${baseName(state.fileName)}-blocks.csv`)
    this.notify(`${rows.length - 1} row(s) exported to CSV.`)
  }
}

export class SelectAllCmd extends WriteCommand {
  async execute(context: AcApContext) {
    context.view.selectionSet.clear()
    context.view.selectionSet.add(selectable(context).map(e => e.objectId))
  }
}

const kindOf = (e: AcDbEntity) => [e.dxfTypeName, e.layer.toUpperCase(), e instanceof AcDbBlockReference ? e.blockName.toUpperCase() : ''].join('|')
/** Chọn mọi đối tượng cùng loại, cùng layer (block thì cùng tên). */
export class SelectSimilarCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const kinds = new Set((await askSelection(context, 'Select sample objects:')).map(kindOf))
    if (!kinds.size) return
    const found = selectable(context).filter(e => kinds.has(kindOf(e)))
    context.view.selectionSet.add(found.map(e => e.objectId))
    this.notify(`${found.length} object(s) selected.`)
  }
}

export class IsolateCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const keep = new Set((await askSelection(context, 'Select objects to isolate:')).map(e => e.objectId))
    if (!keep.size) return
    context.view.selectionSet.add(selectable(context).filter(e => !keep.has(e.objectId)).map(e => e.objectId))
    if (context.view.selectionSet.count) await new AcApHideObjectsCmd().execute(context)
    say('Use UNISOLATEOBJECTS to show everything again.')
  }
}

/** Chép một đối tượng nằm trong block ra ngoài. */
export class NcopyCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const pick = await askEntity(context, 'Select an object inside a block:')
    if (!pick) return
    let parts: AcDbEntity[] = [pick.entity]
    while (parts.some(e => e instanceof AcDbBlockReference)) parts = parts.flatMap(e => (e instanceof AcDbBlockReference ? e.explode() : [e]))
    const far = (e: AcDbEntity) => {
      const p = e instanceof AcDbCurve ? e.getClosestPointTo(pick.point) : e.geometricExtents.clampPoint(pick.point as never, pick.point as never)
      return p ? dist(p, pick.point) : Infinity
    }
    const found = parts.map(e => ({ e, d: far(e) })).sort((a, b) => a.d - b.d)[0]?.e
    if (!found) return this.warn('Nothing to copy there.')
    const base = await askPoint('Specify base point (Enter to copy in place):')
    const to = base && (await askPoint('Specify second point:', base))
    if (base && !to) return
    const [copy] = pick.entity === found ? context.doc.entityService.cloneAndTransform([found], new AcGeMatrix3d()) : [found]
    if (pick.entity !== found) draw(context, copy)
    if (base && to) context.doc.entityService.translateEntities([copy], { x: to.x - base.x, y: to.y - base.y, z: to.z - base.z })
  }
}
