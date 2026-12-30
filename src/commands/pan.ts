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

/**
 * Giữ Ctrl và nút giữa thì kéo bản vẽ như AutoCAD. Thư viện coi Ctrl giống Shift nên bản vẽ 2D bị xoay nghiêng;
 * giờ chỉ Shift và nút giữa mới xoay.
 */
export function installCtrlPan() {
  const plain = (e: MouseEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return
    const view = AcApDocManager.instance.curView
    if (!view || !(e.target instanceof Node) || !view.container.contains(e.target)) return
    if (e.button !== 1 && !(e.button === 0 && view.mode === AcEdViewMode.PAN)) return
    // Bộ điều khiển khung nhìn đọc hai phím này ngay trên sự kiện.
    for (const key of ['ctrlKey', 'metaKey'] as const) Object.defineProperty(e, key, { value: false })
  }
  for (const type of ['pointerdown', 'mousedown'] as const) window.addEventListener(type, plain, true)
}
