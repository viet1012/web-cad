import { AcApDocManager, AcApZoomCmd, AcTrView2d } from '@mlightcad/cad-simple-viewer'

type View = Pick<AcTrView2d, 'getDrawingExtents' | 'zoomTo'> & Partial<Pick<AcTrView2d, 'isPlanView'>>

/**
 * Đưa cả bản vẽ về giữa màn hình.
 * Không dùng zoomToFitDrawing: hàm đó bỏ qua lặng lẽ nếu người dùng từng kéo hay phóng trong lúc file đang tải.
 */
export function showAll(view: View = AcApDocManager.instance.curView as AcTrView2d) {
  if (view.isPlanView?.() === false) return showAllInSpace(view as AcTrView2d)
  const box = view.getDrawingExtents()
  if (box) view.zoomTo(box)
}

type Axis = { x: number; y: number; z: number }

/** Đưa cả bản vẽ vào khung khi đang nhìn nghiêng; có thể kèm đổi hướng nhìn. */
export function showAllInSpace(view: AcTrView2d, look?: { directionFromTarget: Axis; up: Axis }) {
  const layout = view.activeLayoutView
  const box = view.cadScene.box
  if (!layout) return
  const o = look ?? layout.getViewOrientation()
  if (!box || box.isEmpty()) return layout.setViewOrientation(o as never)
  const [d, up] = [o.directionFromTarget, o.up]
  const right = { x: up.y * d.z - up.z * d.y, y: up.z * d.x - up.x * d.z, z: up.x * d.y - up.y * d.x }
  // Bề rộng của hộp bao khi chiếu lên màn hình.
  const size = { x: box.max.x - box.min.x, y: box.max.y - box.min.y, z: box.max.z - box.min.z }
  const across = (a: Axis) => (Math.abs(a.x) * size.x + Math.abs(a.y) * size.y + Math.abs(a.z) * size.z) / (Math.hypot(a.x, a.y, a.z) || 1)
  const center = { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 }
  const camera = view.internalCamera
  const margin = 1.15
  const scale = Math.min((camera.right - camera.left) / (across(right) * margin || 1), (camera.top - camera.bottom) / (across(up) * margin || 1))
  layout.setViewOrientation(o as never, center)
  layout.flyTo(center as never, scale)
  view.isDirty = true
  view.events.viewChanged.dispatch()
}

/** Cho lệnh ZOOM > Extents (và All) của thư viện luôn có tác dụng. */
export function installZoomRepair() {
  const command = AcApZoomCmd.prototype as unknown as {
    rememberViewBeforeZoom(context: { view: View }): void
    zoomToExtents(context: { view: View }): void
  }
  command.zoomToExtents = function (context) {
    this.rememberViewBeforeZoom(context)
    showAll(context.view)
  }
  // Khi vẽ lại toàn bộ, thư viện chỉ nhớ tâm và độ phóng nên đang nhìn nghiêng sẽ bị trả về nhìn từ trên xuống.
  const { clearForRegen } = AcTrView2d.prototype
  AcTrView2d.prototype.clearForRegen = function () {
    const before = this.isPlanView() ? undefined : this.activeLayoutView
    const look = before?.getViewOrientation()
    const target = before?.orbitTarget.clone()
    const zoom = this.internalCamera.zoom
    clearForRegen.call(this)
    const after = this.activeLayoutView
    if (!look || !target || !after) return
    after.setViewOrientation(look, target)
    after.flyTo(target as never, zoom)
  }
}
