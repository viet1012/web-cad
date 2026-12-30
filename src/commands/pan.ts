import { AcApDocManager, AcEdCorsorType, AcEdViewMode } from '@mlightcad/cad-simple-viewer'

/** Esc thoát chế độ bàn tay (Pan) như AutoCAD. Thư viện chỉ thoát khi bấm nút mũi tên. */
export function installPanEscape(usable: () => boolean) {
  window.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || e.isComposing || !usable()) return
      const { curView: view, editor } = AcApDocManager.instance
      // Đang chạy lệnh thì Esc huỷ lệnh trước, bấm lần nữa mới thoát bàn tay.
      if (view?.mode !== AcEdViewMode.PAN || editor.isActive) return
      view.mode = AcEdViewMode.SELECTION
      view.setCursor(AcEdCorsorType.Crosshair)
    },
    true
  )
}
