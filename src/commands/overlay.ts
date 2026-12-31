import { AcApDocManager, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import { AcDbSysVarManager } from '@mlightcad/data-model'
import { watch } from 'vue'

import { planeHit } from '../solid/aim'
import { add, mul, type Vec } from '../solid/vec'
import { state } from '../state'
import { currentView, projector, rayAt, toUcs, ucs } from './space'
import { gridStep, type Path } from './tracking'

/** Những gì cần vẽ đè lên bản vẽ trong lúc chỉ điểm. */
export const guides = {
  /** Các điểm đang được truy bắt. */
  held: [] as Vec[],
  paths: [] as Path[],
  point: undefined as Vec | undefined,
  label: '',
  /** Điểm đầu và điểm cuối của phép tìm điểm giữa. */
  mid: undefined as [Vec, Vec?] | undefined,
  /** Điểm gốc của FROM, điểm đầu của point filters, và con trỏ. */
  link: undefined as [Vec, Vec?] | undefined,
  /** Các điểm của spline đang sửa; linked = nối chúng bằng nét đứt. */
  vertices: undefined as { points: Vec[]; linked: boolean } | undefined
}

let canvas: HTMLCanvasElement | undefined
let queued = false

export function redraw() {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    paint()
  })
}

function paint() {
  const view = currentView() as AcTrView2d | undefined
  if (!view) return
  const { held, paths, mid, link, vertices } = guides
  const empty = !state.grid && !held.length && !paths.length && !mid && !link && !vertices
  if (empty && !canvas) return
  canvas ??= Object.assign(document.createElement('canvas'), { className: 'draft-overlay' })
  if (canvas.previousSibling !== view.canvas) view.canvas.after(canvas)
  const scale = window.devicePixelRatio || 1
  const { width, height } = view
  const [wide, tall] = [Math.round(width * scale), Math.round(height * scale)]
  if (canvas.width !== wide || canvas.height !== tall) Object.assign(canvas, { width: wide, height: tall })
  Object.assign(canvas.style, { left: `${view.canvas.offsetLeft}px`, top: `${view.canvas.offsetTop}px`, width: `${width}px`, height: `${height}px` })
  const g = canvas.getContext('2d')
  if (!g) return
  g.setTransform(scale, 0, 0, scale, 0, 0)
  g.clearRect(0, 0, width, height)
  if (empty) return
  if (state.grid) paintGrid(g, view)

  const project = projector(view)
  g.strokeStyle = g.fillStyle = '#ffa940'
  g.lineWidth = 1.5
  if (vertices) {
    const spots = vertices.points.map(p => project(p))
    g.lineWidth = 1
    if (vertices.linked) {
      g.setLineDash([3, 4])
      spots.slice(1).forEach((p, i) => line(g, ...spots[i], ...p))
      g.setLineDash([])
    }
    for (const [x, y] of spots) g.strokeRect(x - 4, y - 4, 8, 8)
    g.lineWidth = 1.5
  }
  for (const p of held) cross(g, project(p), 5)
  if (guides.point) {
    g.lineWidth = 1
    g.setLineDash([2, 4])
    for (const { origin } of paths) {
      const [x, y] = project(origin)
      const [a, b] = project(guides.point)
      const size = Math.hypot(a - x, b - y)
      if (size < 1) continue
      const far = (width + height + size) / size
      line(g, x, y, x + (a - x) * far, y + (b - y) * far)
    }
    g.setLineDash([])
    const at = project(guides.point)
    if (paths.length > 1) saltire(g, at, 6)
    if (guides.label) label(g, guides.label, at, width)
  }
  if (link) {
    const from = project(link[0])
    saltire(g, from, 5)
    if (link[1]) {
      g.setLineDash([4, 4])
      line(g, ...from, ...project(link[1]))
      g.setLineDash([])
    }
  }
  if (mid) {
    const from = project(mid[0])
    saltire(g, from, 5)
    if (mid[1]) {
      const to = project(mid[1])
      g.setLineDash([4, 4])
      line(g, from[0], from[1], to[0], to[1])
      g.setLineDash([])
      cross(g, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], 7)
    }
  }
}

function line(g: CanvasRenderingContext2D, x: number, y: number, a: number, b: number) {
  g.beginPath()
  g.moveTo(x, y)
  g.lineTo(a, b)
  g.stroke()
}
function cross(g: CanvasRenderingContext2D, [x, y]: readonly [number, number], r: number) {
  line(g, x - r, y, x + r, y)
  line(g, x, y - r, x, y + r)
}
function saltire(g: CanvasRenderingContext2D, [x, y]: readonly [number, number], r: number) {
  line(g, x - r, y - r, x + r, y + r)
  line(g, x - r, y + r, x + r, y - r)
}
/** Nhãn đặt phía trên con trỏ, vì ô nhập của thư viện nằm phía dưới. */
function label(g: CanvasRenderingContext2D, text: string, [x, y]: readonly [number, number], width: number) {
  g.font = '12px system-ui, "Segoe UI", sans-serif'
  const wide = g.measureText(text).width + 12
  const left = Math.min(x + 14, width - wide - 4)
  const top = Math.max(y - 34, 4)
  g.fillStyle = 'rgba(30, 32, 36, 0.92)'
  g.fillRect(left, top, wide, 20)
  g.fillStyle = '#ffd591'
  g.textBaseline = 'middle'
  g.fillText(text, left + 6, top + 10.5)
}

function paintGrid(g: CanvasRenderingContext2D, view: AcTrView2d) {
  const m = ucs()
  const { width, height } = view
  const corners = ([[0, 0], [width, 0], [width, height], [0, height]] as const).map(([x, y]) => planeHit(rayAt(view, { x, y }), m.t, m.z))
  // Nhìn ngang mặt phẳng làm việc thì lưới dồn thành một đường.
  if (corners.some(c => !c)) return
  const project = projector(view)
  const spots = corners.map(c => toUcs(m, c!))
  const at = (x: number, y: number) => project(add(m.t, add(mul(m.x, x), mul(m.y, y))))
  const [minX, maxX] = [Math.min(...spots.map(p => p[0])), Math.max(...spots.map(p => p[0]))]
  const [minY, maxY] = [Math.min(...spots.map(p => p[1])), Math.max(...spots.map(p => p[1]))]
  const [o, x1, y1] = [at(minX, minY), at(maxX, minY), at(minX, maxY)]
  const pixels = Math.min(Math.hypot(x1[0] - o[0], x1[1] - o[1]) / (maxX - minX), Math.hypot(y1[0] - o[0], y1[1] - o[1]) / (maxY - minY))
  const step = gridStep(state.spacing, pixels)
  if (!step || (maxX - minX + maxY - minY) / step > 2000) return
  const strokes: [string, (i: number) => boolean][] = [
    ['rgba(140, 145, 155, 0.16)', i => i % 5 !== 0],
    ['rgba(140, 145, 155, 0.34)', i => i % 5 === 0 && i !== 0]
  ]
  g.lineWidth = 1
  const along = (min: number, max: number, use: (i: number) => boolean, ends: (v: number) => [readonly [number, number], readonly [number, number]]) => {
    for (let i = Math.ceil(min / step); i * step <= max; i++) {
      if (!use(i)) continue
      const [a, b] = ends(i * step)
      g.moveTo(a[0], a[1])
      g.lineTo(b[0], b[1])
    }
  }
  const upright = (v: number): [readonly [number, number], readonly [number, number]] => [at(v, minY), at(v, maxY)]
  const level = (v: number): [readonly [number, number], readonly [number, number]] => [at(minX, v), at(maxX, v)]
  for (const [color, use] of strokes) {
    g.strokeStyle = color
    g.beginPath()
    along(minX, maxX, use, upright)
    along(minY, maxY, use, level)
    g.stroke()
  }
  // Trục X đỏ, trục Y xanh lá, như AutoCAD.
  for (const [color, min, max, ends] of [['rgba(200, 70, 70, 0.6)', minY, maxY, level], ['rgba(70, 170, 80, 0.6)', minX, maxX, upright]] as const) {
    if (min > 0 || max < 0) continue
    const [a, b] = ends(0)
    g.strokeStyle = color
    line(g, a[0], a[1], b[0], b[1])
  }
}

let done = false
export function installOverlay() {
  if (done) return
  done = true
  const seen = new WeakSet<object>()
  const follow = () => {
    const view = currentView() as AcTrView2d | undefined
    if (view && !seen.has(view)) {
      seen.add(view)
      view.events.viewChanged.addEventListener(redraw)
      view.events.viewResize.addEventListener(redraw)
    }
    redraw()
  }
  const app = AcApDocManager.instance
  app.events.documentActivated.addEventListener(follow)
  // Đổi layout, đổi hệ trục hay hướng nhìn đều đi qua một lệnh.
  app.editor.events.commandEnded.addEventListener(follow)
  AcDbSysVarManager.instance().events.sysVarChanged.addEventListener(redraw)
  watch(() => [state.grid, state.spacing], redraw)
  follow()
}
