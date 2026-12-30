import { AcApDocManager, type AcTrView2d, AcEdViewMode } from '@mlightcad/cad-simple-viewer'
import { AcDbHatch } from '@mlightcad/data-model'

/** Bấm đúp vào đường, vòng tròn… thì mở bảng Properties, vào mặt cắt thì mở phần sửa mặt cắt, như AutoCAD. Chữ và block thì thư viện đã mở phần sửa riêng. */
export function installDoubleClick(usable: () => boolean) {
  window.addEventListener('dblclick', e => {
    // Thư viện nhận cú bấm này rồi thì nó đã chặn hành vi mặc định.
    if (e.defaultPrevented || !usable()) return
    const app = AcApDocManager.instance
    const view = app.curView as AcTrView2d | undefined
    if (!view || e.target !== view.canvas || view.mode !== AcEdViewMode.SELECTION || app.editor.isActive || !view.isMouseSelectionGesture(e)) return
    const [hit] = view.pick(view.screenToWorld(view.viewportToCanvas({ x: e.clientX, y: e.clientY })), undefined, true)
    if (!hit) return
    if (!view.selectionSet.has(hit.id)) view.selectionSet.add([hit.id])
    app.sendStringToExecute(app.curDocument.database.tables.blockTable.getEntityById(hit.id) instanceof AcDbHatch ? 'hatchedit' : 'properties')
  })
}
