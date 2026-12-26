import { AcApDocManager, type AcApContext, acapRunDatabaseEdit, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import {
  acdbHostApplicationServices,
  type AcDbDatabase,
  AcDbPlotPaperUnits,
  AcDbPlotType,
  AcDbViewport,
  AcGePoint2d,
  AcGePoint3d
} from '@mlightcad/data-model'

import { markChanged } from '../io/autosave'
import { state } from '../state'
import { printPdf } from '../ui/printer'
import { refreshLayoutTabs } from '../ui/layoutTabs'
import { createLayout, removeLayout, renameLayout } from './layouts'
import { askKeyword, askPoint, askString, WriteCommand } from './prompt'
import { showAll } from './zoom'

export const PAPERS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] } as const
export type Paper = keyof typeof PAPERS

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface PlotOptions {
  paper: Paper
  portrait: boolean
  margin: number
  /** Tỉ lệ 1:n theo kích thước thật; undefined = vừa khổ giấy. */
  scale?: number
  box: Box
  mono: boolean
  keepLayout: boolean
  /** Đưa thẳng tới máy in thay vì tải file PDF về. */
  toPrinter?: boolean
}

/** Số mm trên một đơn vị bản vẽ, theo INSUNITS (0 = coi là mm). */
export function unitToMm(db: AcDbDatabase) {
  return ({ 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100 } as Record<number, number>)[db.insunits] ?? 1
}

export const unitName = (db: AcDbDatabase) =>
  ({ 1: 'inch', 2: 'feet', 4: 'mm', 5: 'cm', 6: 'm', 14: 'dm' } as Record<number, string>)[db.insunits] ?? 'mm (chưa đặt đơn vị)'

export function sheetSize(o: Pick<PlotOptions, 'paper' | 'portrait'>) {
  const [l, s] = PAPERS[o.paper]
  return o.portrait ? { w: s, h: l } : { w: l, h: s }
}

/** Tỉ lệ 1:n nhỏ nhất để vùng in vừa khổ giấy. */
export function fitScale(o: Pick<PlotOptions, 'paper' | 'portrait' | 'margin' | 'box'>, mmPerUnit: number) {
  const { w, h } = sheetSize(o)
  const bw = (o.box.maxX - o.box.minX) * mmPerUnit
  const bh = (o.box.maxY - o.box.minY) * mmPerUnit
  return Math.max(bw / (w - 2 * o.margin), bh / (h - 2 * o.margin))
}

/** Đưa cả tờ giấy vào khung nhìn. */
const fitView = () => setTimeout(() => (AcApDocManager.instance.curView as AcTrView2d).zoomToFitDrawing(0, undefined, () => showAll()), 100)

const manager = () => acdbHostApplicationServices().layoutManager

/** Tạo trang in đúng khổ giấy (mm) có một khung nhìn vào model theo tỉ lệ. */
export function createSheet(db: AcDbDatabase, name: string, o: PlotOptions) {
  const { w, h } = sheetSize(o)
  const mm = unitToMm(db)
  const n = o.scale ?? fitScale(o, mm)
  const { layout, btr } = createLayout(db, name)
  layout.plotPaperUnits = AcDbPlotPaperUnits.kMillimeters
  layout.plotPaperSize = new AcGePoint2d(w, h)
  layout.plotPaperMargins = { left: 0, right: 0, top: 0, bottom: 0 }
  layout.plotOrigin = new AcGePoint2d(0, 0)
  layout.customPrintScale = { numerator: 1, denominator: 1 }
  layout.plotType = AcDbPlotType.kLayout
  layout.canonicalMediaName = `ISO_full_bleed_${o.paper}_(${w.toFixed(2)}_x_${h.toFixed(2)}_MM)`
  layout.plotCfgName = 'DWG To PDF.pc3'
  layout.limits.min.copy({ x: 0, y: 0 })
  layout.limits.max.copy({ x: w, y: h })
  layout.extents.min.copy({ x: 0, y: 0, z: 0 })
  layout.extents.max.copy({ x: w, y: h, z: 0 })

  // Khung nhìn số 1 đại diện cho chính tờ giấy, CAD nào cũng yêu cầu có.
  const sheet = new AcDbViewport()
  sheet.number = 1
  sheet.centerPoint = new AcGePoint3d(w / 2, h / 2, 0)
  sheet.width = w * 1.05
  sheet.height = h * 1.05
  sheet.viewCenter = new AcGePoint3d(w / 2, h / 2, 0)
  sheet.viewHeight = h * 1.05
  sheet.status = 1

  const view = new AcDbViewport()
  view.number = 2
  view.centerPoint = new AcGePoint3d(w / 2, h / 2, 0)
  view.width = w - 2 * o.margin
  view.height = h - 2 * o.margin
  view.viewCenter = new AcGePoint3d((o.box.minX + o.box.maxX) / 2, (o.box.minY + o.box.maxY) / 2, 0)
  view.viewHeight = (view.height * n) / mm
  view.status = 2
  // Viền khung nhìn nằm trên layer không in.
  if (db.tables.layerTable.has('Defpoints')) view.layer = 'Defpoints'
  btr.appendEntity([sheet, view])
  return { layout, scale: n }
}

export async function plot(o: PlotOptions): Promise<void> {
  const context = AcApDocManager.instance.context
  const db = context.doc.database
  const before = manager().findActiveLayout()
  const base = `In ${o.paper} ${o.scale ? `1-${o.scale}` : 'vua kho'}`
  let name = base
  for (let i = 2; manager().layoutExists(name, db); i++) name = `${base} (${i})`
  // Trang chỉ dùng để in rồi bỏ thì không ghi vào Undo.
  if (o.keepLayout) acapRunDatabaseEdit(db, 'PLOT', () => void createSheet(db, name, o))
  else createSheet(db, name, o)
  manager().setCurrentLayout(name, db)
  try {
    const { AcApPdfConvertor } = await import('@mlightcad/cad-pdf-plugin')
    const convertor = new AcApPdfConvertor()
    if (o.toPrinter) Object.assign(convertor, { downloadBytes: (bytes: Uint8Array, name: string) => printPdf(bytes, name, o) })
    await convertor.convert(context, {
      exportLayouts: false,
      colorMode: o.mono ? 'monochrome' : 'color'
    })
  } finally {
    if (o.keepLayout) {
      markChanged()
      fitView()
    } else {
      manager().setCurrentLayout(before, db)
      removeLayout(db, name)
    }
    refreshLayoutTabs()
  }
}

const inPaper = (db: AcDbDatabase) => db.currentSpaceId !== db.tables.blockTable.modelSpace.objectId

/** Vùng in người dùng vừa khoanh, hộp thoại in đọc lại khi mở. */
export const plotWindow = { box: undefined as Box | undefined }

export class PlotCmd extends WriteCommand {
  async execute() {
    state.dialog = 'plot'
  }
}

export class PlotWindowCmd extends WriteCommand {
  async execute() {
    const a = await askPoint('Specify first corner of plot area:')
    const b = a && (await askPoint('Specify opposite corner:', a))
    if (a && b && a.x !== b.x && a.y !== b.y) {
      plotWindow.box = { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) }
    }
    state.dialog = 'plot'
  }
}

export class MviewCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const db = context.doc.database
    if (!inPaper(db)) return this.warn('MVIEW works in a layout. Switch to a layout tab first.')
    const a = await askPoint('Specify first corner of viewport:')
    if (!a) return
    const b = await askPoint('Specify opposite corner:', a)
    if (!b) return
    const w = Math.abs(a.x - b.x)
    const h = Math.abs(a.y - b.y)
    if (!(w > 0) || !(h > 0)) return this.warn('The two corners must be different.')
    const input = await askString('Enter viewport scale 1:n (Enter = fit drawing):')
    if (input === undefined) return
    const box = modelBox(db)
    const mm = unitToMm(db)
    const typed = Number(input.replace(/^1\s*[:/]\s*/, ''))
    if (input.trim() && !(typed > 0)) return this.warn('Enter a number, for example 50 or 1:50.')
    const n = typed || Math.max(((box.maxX - box.minX) * mm) / w, ((box.maxY - box.minY) * mm) / h) * 1.02
    const vp = new AcDbViewport()
    const owner = db.tables.blockTable.getIdAt(db.currentSpaceId)!
    vp.number = [...owner.newIterator()].filter(e => e instanceof AcDbViewport).length + 1
    vp.centerPoint = new AcGePoint3d((a.x + b.x) / 2, (a.y + b.y) / 2, 0)
    vp.width = w
    vp.height = h
    vp.viewCenter = new AcGePoint3d((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, 0)
    vp.viewHeight = (h * n) / mm
    vp.status = 2
    owner.appendEntity(vp)
  }
}

export function modelBox(db: AcDbDatabase): Box {
  const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const e of db.tables.blockTable.modelSpace.newIterator()) {
    // Wipeout chỉ che nét nằm dưới, và thư viện tính sai kích thước của nó.
    if (!e.visibility || ['Xline', 'Ray', 'Wipeout'].includes(e.type)) continue
    const layer = db.tables.layerTable.getAt(e.layer)
    if (layer && (layer.isOff || layer.isFrozen)) continue
    let g
    try {
      g = e.geometricExtents
    } catch {
      continue
    }
    if (!g || g.isEmpty() || ![g.min.x, g.min.y, g.max.x, g.max.y].every(Number.isFinite)) continue
    box.minX = Math.min(box.minX, g.min.x)
    box.minY = Math.min(box.minY, g.min.y)
    box.maxX = Math.max(box.maxX, g.max.x)
    box.maxY = Math.max(box.maxY, g.max.y)
  }
  return Number.isFinite(box.minX) ? box : { minX: 0, minY: 0, maxX: 100, maxY: 100 }
}

/** Tự ghi bước Undo quanh từng thay đổi, để chốt xong rồi mới chuyển tab. */
export class LayoutCmd extends WriteCommand {
  constructor() {
    super()
    this.recordsUndoStack = false
  }
  async execute(context: AcApContext) {
    const db = context.doc.database
    const what = await askKeyword('Layout option', ['New', 'Rename', 'Delete'] as const, 'New')
    if (!what) return
    const current = manager().findActiveLayout()
    if (what === 'New') {
      const name = (await askString('Enter new layout name:'))?.trim()
      if (!name) return
      if (manager().layoutExists(name, db)) return this.warn('A layout with that name already exists.')
      const sheet: PlotOptions = { paper: 'A3', portrait: false, margin: 10, box: modelBox(db), mono: false, keepLayout: true }
      acapRunDatabaseEdit(db, 'LAYOUT', () => void createSheet(db, name, sheet))
      markChanged()
      manager().setCurrentLayout(name, db)
      fitView()
      return
    }
    if (current === 'Model') return this.warn('Switch to the layout you want to change first.')
    if (what === 'Rename') {
      const name = (await askString(`Enter new name for "${current}":`))?.trim()
      if (!name) return
      if (manager().layoutExists(name, db)) return this.warn('A layout with that name already exists.')
      acapRunDatabaseEdit(db, 'LAYOUT', () => void renameLayout(db, current, name))
      markChanged()
      return
    }
    if (db.objects.layout.numEntries <= 2) return this.warn('A drawing needs at least one layout.')
    manager().setCurrentLayout('Model', db)
    let removed = false
    acapRunDatabaseEdit(db, 'LAYOUT', () => {
      removed = removeLayout(db, current)
    })
    if (!removed) return this.warn('The layout could not be deleted.')
    markChanged()
  }
}
