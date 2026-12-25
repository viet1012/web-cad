import type { AcTrView2d } from '@mlightcad/cad-simple-viewer'
import { Color } from 'three'

interface Hooks {
  /** Card đồ hoạ bị ngắt quá lâu mà chưa nối lại được. */
  onLost?(): void
  onRestored?(): void
  /** Trình duyệt đang vẽ bằng CPU. */
  onSoftware?(): void
}

const guarded = new WeakSet<object>()
const GIVE_UP = 5000

/** Tự vẽ lại khung vẽ khi card đồ hoạ nối lại, khi quay lại tab và khi kéo sang màn hình có độ nét khác. */
export function guardGraphics(view: AcTrView2d, hooks: Hooks = {}) {
  const renderer = view.renderer.internalRenderer
  if (guarded.has(renderer)) return
  guarded.add(renderer)
  const canvas = renderer.domElement
  const gl = renderer.getContext()

  const redraw = () => {
    if (!gl.isContextLost()) view.isDirty = true
  }

  let waiting = 0
  let told = false
  let background: { color: Color; alpha: number } | undefined
  const wait = () => {
    clearTimeout(waiting)
    waiting = window.setTimeout(() => {
      // Tab đang ẩn thì trình duyệt chưa nối lại là bình thường.
      if (gl.isContextLost() && !document.hidden) {
        told = true
        hooks.onLost?.()
      }
    }, GIVE_UP)
  }
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault()
    background = { color: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha() }
    wait()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    clearTimeout(waiting)
    // three.js trả màu nền về mặc định khi nối lại.
    if (background) renderer.setClearColor(background.color, background.alpha)
    // three.js dựng lại tài nguyên trong cùng sự kiện này, nên vẽ ở nhịp sau.
    requestAnimationFrame(redraw)
    if (told) hooks.onRestored?.()
    told = false
  })

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !canvas.isConnected) return
    if (gl.isContextLost()) wait()
    redraw()
  })
  window.addEventListener('focus', redraw)

  // Mỗi màn hình có độ nét riêng; thư viện chỉ đọc giá trị này một lần lúc khởi động.
  const watchDensity = () => {
    matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
      'change',
      () => {
        watchDensity()
        if (!canvas.isConnected) return
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
        ;(view as unknown as { onWindowResize(): void }).onWindowResize()
      },
      { once: true }
    )
  }
  watchDensity()

  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
  if (/swiftshader|llvmpipe|basic render|software/i.test(name)) hooks.onSoftware?.()
}
