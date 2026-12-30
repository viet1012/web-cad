import { AcApDocManager, type AcTrView2d, eventBus } from '@mlightcad/cad-simple-viewer'
import type { AcDbDatabase } from '@mlightcad/data-model'
import { reactive, watch } from 'vue'

import { at, chain, type Gray, ink, invert, type Matrix } from '../io/scanAlign'
import { type Gap, type Ink, missing, shapes } from '../io/scanInk'
import type { Scan } from '../io/scans'

/** Ảnh tờ gốc đặt trùng chỗ dưới bản vẽ. Nét bản vẽ đã có thì mờ, nét bản vẽ thiếu thì màu cam, chữ đã đọc chắc thì ẩn cho khỏi chồng hai lớp chữ. */
export const underlay = reactive({
  /** Có ảnh gốc của bản vẽ đang mở. */
  ready: false,
  on: localStorage.getItem('scad-underlay') !== 'off',
  gaps: [] as Gap[],
  kept: 1
})

const app = () => AcApDocManager.instance
const view = () => app().curView as AcTrView2d | undefined
const database = () => app().curDocument?.database as AcDbDatabase | undefined

/** Đủ nét cho ảnh scan 200 dpi khổ A4, 300 dpi cho phần lớn máy scan. */
const LONG_SIDE = 3000
const FAINT = [150, 162, 172, 0.45]
const LOST = [255, 147, 38, 1]

interface Sheet {
  image: Ink
  /** Từ bản vẽ sang điểm ảnh. */
  matrix: Matrix
  sure: boolean
  paper: number
}
let sheet: Sheet | undefined
let box: HTMLDivElement | undefined
let canvas: HTMLCanvasElement | undefined
let timer = 0

/** Thu ảnh về cỡ cần dùng, chỉ giữ độ xám. */
export async function grayOf(image: Blob, width: number, height: number, longSide: number): Promise<Gray> {
  const ratio = Math.min(1, longSide / Math.max(width, height))
  const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)]
  const bitmap = await createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
  const sketch = document.createElement('canvas')
  Object.assign(sketch, { width: w, height: h })
  const g = sketch.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data } = g.getImageData(0, 0, w, h)
  const gray = new Uint8Array(w * h)
  for (let i = 0; i < gray.length; i++) gray[i] = (data[4 * i] * 3 + data[4 * i + 1] * 6 + data[4 * i + 2]) / 10
  return { w, h, data: gray }
}

/** Đổi sang ảnh gốc của bản vẽ khác; bỏ trống là không còn ảnh. */
export async function setSheet(scan: Scan | undefined, still: () => boolean) {
  sheet = undefined
  Object.assign(underlay, { ready: false, gaps: [], kept: 1 })
  place()
  if (!scan) return
  const { picture, matrix, sure } = scan
  const image = await grayOf(picture.image, picture.width, picture.height, LONG_SIDE)
  if (!still()) return
  sheet = {
    image: { w: image.w, h: image.h, dark: ink(image) },
    sure,
    matrix: chain(matrix, [image.w / picture.width, 0, 0, image.h / picture.height, 0, 0]),
    // Ảnh cũ không ghi dpi thì coi như khổ A4.
    paper: picture.dpi ? (picture.dpi / 25.4) * (image.w / picture.width) : Math.max(image.w, image.h) / 297
  }
  underlay.ready = true
  update()
}

/** Dò lại chỗ thiếu rồi tô lại ảnh. */
export function update() {
  const db = database()
  if (!sheet || !db) return
  const { image, matrix, paper, sure } = sheet
  const { dark } = image
  const { lost, gaps, text, kept } = missing(image, shapes(db), matrix, paper)
  // Ảnh chưa khớp thì mọi nét đều lệch, đừng báo thiếu.
  Object.assign(underlay, sure ? { gaps, kept } : { gaps: [], kept: 1 })
  canvas ??= document.createElement('canvas')
  Object.assign(canvas, { width: image.w, height: image.h })
  const g = canvas.getContext('2d')!
  const out = g.createImageData(image.w, image.h)
  for (let i = 0; i < dark.length; i++) {
    if (!dark[i] || (sure && text[i] && !lost[i])) continue
    const [r, green, b, a] = sure && lost[i] ? LOST : FAINT
    out.data[4 * i] = r
    out.data[4 * i + 1] = green
    out.data[4 * i + 2] = b
    out.data[4 * i + 3] = 255 * a * dark[i]
  }
  g.putImageData(out, 0, 0)
  place()
}

/** Đặt ảnh đúng chỗ của nó trên màn hình. */
function place() {
  const v = view()
  if (!sheet || !canvas || !v || !underlay.on || !v.isPlanView()) {
    box?.remove()
    return
  }
  box ??= Object.assign(document.createElement('div'), { className: 'draft-overlay scan-underlay' })
  if (canvas.parentElement !== box) box.append(canvas)
  if (box.previousSibling !== v.canvas) v.canvas.after(box)
  Object.assign(box.style, { left: `${v.canvas.offsetLeft}px`, top: `${v.canvas.offsetTop}px`, width: `${v.width}px`, height: `${v.height}px` })
  const back = invert(sheet.matrix)
  const [o, x, y] = [[0, 0], [1000, 0], [0, 1000]].map(p => {
    const [wx, wy] = at(back, p as [number, number])
    return v.worldToScreen({ x: wx, y: wy })
  })
  canvas.style.transform = `matrix(${[(x.x - o.x) / 1000, (x.y - o.y) / 1000, (y.x - o.x) / 1000, (y.y - o.y) / 1000, o.x, o.y].join(',')})`
}

/** Trả về false khi bản vẽ không có ảnh gốc. */
export function toggleUnderlay() {
  if (!underlay.ready) return false
  underlay.on = !underlay.on
  return true
}

export function installUnderlay() {
  const seen = new WeakSet<object>()
  const attach = () => {
    const v = view()
    if (v && !seen.has(v)) {
      seen.add(v)
      v.events.viewChanged.addEventListener(place)
      v.events.viewResize.addEventListener(place)
    }
    place()
  }
  eventBus.on('undo-stack-changed', () => {
    clearTimeout(timer)
    if (sheet) timer = window.setTimeout(update, 600)
  })
  app().events.documentActivated.addEventListener(attach)
  app().editor.events.commandEnded.addEventListener(attach)
  watch(() => underlay.on, on => {
    localStorage.setItem('scad-underlay', on ? 'on' : 'off')
    place()
  })
  attach()
}
