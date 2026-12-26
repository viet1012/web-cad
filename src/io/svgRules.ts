import { AcDbBlockReference, type AcDbDatabase, AcDbTable, AcGiMTextFlowDirection, type AcGiMTextData } from '@mlightcad/data-model'

/** Phần của hình SVG trong thư viện mà ta cần tới (lớp này không được xuất ra ngoài). */
export interface Shape {
  objectId: string
  layerName: string
  visible: boolean
  renderSvg(): string
}

/**
 * Cho biết hình nào được in ra. `inherited` là layer của block đang chứa nó: đối tượng nằm trên
 * layer 0 bên trong block thì theo layer của block, như AutoCAD.
 */
export function layerRule(db: AcDbDatabase) {
  const off = new Set<string>()
  const frozen = new Set<string>()
  for (const l of db.tables.layerTable.newIterator()) {
    if (l.isFrozen) frozen.add(l.name)
    if (l.isOff || !l.isPlottable) off.add(l.name)
  }
  return (shape: Omit<Shape, 'renderSvg'>, inherited?: string) => {
    // Nét vẽ bên trong một đối tượng không mang tên layer, đi theo đối tượng đó.
    if (!shape.layerName) return { shown: shape.visible, inner: inherited }
    const layer = shape.layerName === '0' && inherited ? inherited : shape.layerName
    const entity = db.getObjectById(shape.objectId)
    const block = entity instanceof AcDbBlockReference && !(entity instanceof AcDbTable)
    // Layer của block bị tắt thì phần nằm trên layer khác vẫn hiện; bị đóng băng thì ẩn cả block.
    const shown = shape.visible && !frozen.has(layer) && (block || !off.has(layer))
    return { shown, inner: block ? layer : inherited }
  }
}

/** Thư viện gắn hướng "dưới lên" cho mọi chữ một dòng, và bộ xuất SVG hiểu thành chữ xếp dọc. */
export const straighten = (text: AcGiMTextData): AcGiMTextData =>
  text.drawingDirection === AcGiMTextFlowDirection.BOTTOM_TO_TOP && !Number.isFinite(text.width)
    ? { ...text, drawingDirection: AcGiMTextFlowDirection.LEFT_TO_RIGHT }
    : text
