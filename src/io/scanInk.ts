import { AcDbCurve, type AcDbDatabase, type AcDbEntity, AcDbHatch, AcDbLine, AcDbMText, AcDbPolyline, AcDbText } from '@mlightcad/data-model'

import { type Box, measure } from '../ai/draw/layout.ts'
import { isRevised } from '../ai/draw/revise.ts'
import { type Circle, fitCircle } from './circle.ts'
import { at, invert, type Matrix, type Point } from './scanAlign.ts'
import { doubtful } from './scanText.ts'

/** Một nét của bản vẽ, đã chia thành các đoạn thẳng. `fill`: tô kín bên trong. */
export interface Shape {
  points: Point[]
  fill: boolean
  /** Ô của một dòng chữ máy đọc chắc. */
  text?: boolean
}

/** Một chỗ trên giấy có nét mà bản vẽ không có gì. */
export interface Gap {
  key: string
  box: Box
  /** Có dạng dấu mộc tròn: pdf2cad cố ý bỏ, nên không tính là thiếu. */
  stamp: boolean
}

/** Độ đậm của nét trên giấy, 0 tới 1. */
export interface Ink {
  w: number
  h: number
  dark: Float32Array
}

export interface Missing {
  /** 1 ở những điểm ảnh có nét mà bản vẽ thiếu, không kể dấu mộc. */
  lost: Uint8Array
  gaps: Gap[]
  /** 1 ở chỗ bản vẽ đã có chữ đọc chắc. */
  text: Uint8Array
  /** Phần nét trên giấy đã có trong bản vẽ, 0 tới 1. */
  kept: number
}

export function curve(e: AcDbCurve): Point[] {
  const { startParam: from, endParam: to } = e
  if (!Number.isFinite(from) || !Number.isFinite(to)) return []
  const steps: number[] = []
  if (e instanceof AcDbPolyline) {
    // Tham số của polyline là số thứ tự đỉnh; chỉ đoạn cong mới phải chia nhỏ.
    for (let i = 0; i < to; i++) {
      const n = e.getBulgeAt(i) ? 12 : 1
      for (let j = 0; j < n; j++) steps.push(i + j / n)
    }
    steps.push(to)
  } else {
    const n = e instanceof AcDbLine ? 1 : 64
    for (let i = 0; i <= n; i++) steps.push(from + ((to - from) * i) / n)
  }
  return steps.flatMap(s => {
    const p = e.getPointAtParam(s)
    return p ? [[p.x, p.y] as Point] : []
  })
}

const corners = ({ x0, y0, x1, y1 }: Box): Point[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

/** Chữ thì lấy cả ô chữ: nội dung đúng hay sai là việc của phần soát chữ. */
function textArea(e: AcDbText | AcDbMText): Point[] {
  const [item] = measure([e])
  if (!item) return []
  const pad = 0.15 * e.height
  const { x0, y0, x1, y1 } = item
  return corners({ x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad })
}

function shapesOf(e: AcDbEntity): Shape[] {
  if (e instanceof AcDbText || e instanceof AcDbMText) return [{ points: textArea(e), fill: true, text: !(e instanceof AcDbText && doubtful(e)) }]
  if (e instanceof AcDbHatch) return e.loops.map(l => ({ points: l.getPoints(32).map((p): Point => [p.x, p.y]), fill: true }))
  if (e instanceof AcDbCurve) return [{ points: curve(e), fill: false }]
  // Kích thước, block, bảng…: gồm nhiều nét và chữ, lấy cả vùng.
  const [item] = measure([e])
  return item ? [{ points: corners(item), fill: true }] : []
}

/** Mọi nét của tờ gốc trong bản vẽ, bỏ qua tờ đã sửa đặt bên cạnh. */
export function shapes(db: AcDbDatabase): Shape[] {
  const out: Shape[] = []
  for (const e of db.tables.blockTable.modelSpace.newIterator()) if (!isRevised(e)) out.push(...shapesOf(e).filter(s => s.points.length > 1))
  return out
}

/** Vẽ các nét thành ảnh 0/1, nét rộng một điểm. */
function plot(list: Shape[], m: Matrix, w: number, h: number) {
  const map = new Uint8Array(w * h)
  for (const { points, fill } of list) {
    const p = points.map(q => at(m, q))
    for (let i = 1; i < p.length; i++) {
      const [[ax, ay], [bx, by]] = [p[i - 1], p[i]]
      // Đối tượng vẽ thêm nằm xa tờ giấy thì khỏi chia nhỏ.
      if (Math.max(ax, bx) < 0 || Math.max(ay, by) < 0 || Math.min(ax, bx) >= w || Math.min(ay, by) >= h) continue
      const n = Math.min(4 * (w + h), Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))
      for (let s = 0; s <= n; s++) {
        const [x, y] = [Math.floor(ax + ((bx - ax) * s) / (n || 1)), Math.floor(ay + ((by - ay) * s) / (n || 1))]
        if (x >= 0 && y >= 0 && x < w && y < h) map[y * w + x] = 1
      }
    }
    if (!fill) continue
    const ys = p.map(q => q[1])
    for (let y = Math.max(0, Math.ceil(Math.min(...ys))); y <= Math.min(h - 1, Math.max(...ys)); y++) {
      const cuts: number[] = []
      for (let i = 0; i < p.length; i++) {
        const [[ax, ay], [bx, by]] = [p[i], p[(i + 1) % p.length]]
        if (ay <= y !== by <= y) cuts.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
      }
      cuts.sort((a, b) => a - b)
      for (let i = 1; i < cuts.length; i += 2) map.fill(1, y * w + Math.max(0, Math.ceil(cuts[i - 1])), Math.max(y * w, y * w + Math.min(w - 1, Math.floor(cuts[i])) + 1))
    }
  }
  return map
}

/** Đánh dấu mọi điểm cách nét không quá `r` điểm, đều về mọi hướng để gạch chéo không che lấn đường ngang. */
function widen(map: Uint8Array, w: number, h: number, r: number) {
  // Khoảng cách gần đúng: đi thẳng một điểm tính 3, đi chéo tính 4.
  const far = 250
  const d = new Uint8Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = map[i] ? 0 : far
  for (let y = 0; y < h; y++)
    for (let x = 0, i = y * w; x < w; x++, i++) {
      if (!d[i]) continue
      let v = d[i]
      if (x) v = Math.min(v, d[i - 1] + 3)
      if (y) v = Math.min(v, d[i - w] + 3, x ? d[i - w - 1] + 4 : far, x < w - 1 ? d[i - w + 1] + 4 : far)
      d[i] = v
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1, i = y * w + x; x >= 0; x--, i--) {
      if (!d[i]) continue
      let v = d[i]
      if (x < w - 1) v = Math.min(v, d[i + 1] + 3)
      if (y < h - 1) v = Math.min(v, d[i + w] + 3, x < w - 1 ? d[i + w + 1] + 4 : far, x ? d[i + w - 1] + 4 : far)
      d[i] = v
    }
  for (let i = 0; i < d.length; i++) d[i] = d[i] <= 3 * r ? 1 : 0
  return d
}

/** Nét lệch chỗ ít hơn chừng này (mm trên giấy) thì vẫn là nét đó: ảnh khớp chưa tới 0,2 mm và nét đậm dày tới 0,7 mm. */
const NEAR = 0.6
/** Vết ngắn hơn chừng này là hạt bẩn. */
const SPECK = 1.6

/** Đánh dấu các điểm ảnh có nét, trừ những hạt rời nhỏ hơn `size` điểm: giấy bẩn hay máy scan nhiễu có thể có hàng nghìn hạt. */
function solid({ w, h, dark }: Ink, size: number) {
  const map = new Uint8Array(w * h)
  const queue: number[] = []
  for (let start = 0; start < map.length; start++) {
    if (dark[start] < 0.5 || map[start]) continue
    queue.length = 0
    queue.push(start)
    map[start] = 1
    let [x0, y0, x1, y1] = [w, h, 0, 0]
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = [queue[i] % w, Math.floor(queue[i] / w)]
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++)
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const next = v * w + u
          if (dark[next] < 0.5 || map[next]) continue
          map[next] = 1
          queue.push(next)
        }
    }
    if (Math.max(x1 - x0, y1 - y0) + 1 < size) for (const i of queue) map[i] = 2
  }
  return map
}

/** Dấu mộc tròn: có vành và có chữ bên trong. Vành có thể mờ hay bị nét khác đè mất một phần. Đơn vị là điểm ảnh. */
function stampIn(ink: Uint8Array, lost: Uint8Array, w: number, [x0, y0, x1, y1]: number[], paper: number): Circle | undefined {
  const [wide, tall] = [(x1 - x0) / paper, (y1 - y0) / paper]
  if (Math.min(wide, tall) < 8 || Math.max(wide, tall) > 60 || wide > 1.5 * tall || tall > 1.5 * wide) return
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2]
  // Trên mỗi tia từ giữa vùng, điểm xa nhất là vành.
  let rim: Point[] = []
  for (let i = 0; i < 180; i++) {
    const [c, s] = [Math.cos((i * Math.PI) / 90), Math.sin((i * Math.PI) / 90)]
    for (let d = Math.hypot(x1 - x0, y1 - y0) / 2; d > 2 * paper; d -= 0.7) {
      const [x, y] = [Math.round(mx + d * c), Math.round(my + d * s)]
      if (x < x0 || y < y0 || x >= x1 || y >= y1 || !lost[y * w + x]) continue
      rim.push([x, y])
      break
    }
  }
  let c: Circle | undefined
  for (let i = 0; i < 12 && rim.length >= 60; i++) {
    c = fitCircle(rim)
    if (!c) return
    const { x, y, r } = c
    const off = rim.map(q => Math.abs(Math.hypot(q[0] - x, q[1] - y) - r))
    const near = Math.max(0.5 * paper, [...off].sort((a, b) => a - b)[Math.floor(0.85 * off.length)])
    if (off.every(o => o <= near)) break
    rim = rim.filter((_, k) => off[k] <= near)
  }
  if (!c || rim.length < 60 || c.r < 4 * paper || c.r > 30 * paper) return
  const round = (r: number, map: Uint8Array) => {
    let hits = 0
    for (let i = 0; i < 180; i++)
      for (let d = -0.6 * paper; d <= 0.6 * paper; d++) {
        const [x, y] = [Math.round(c.x + (r + d) * Math.cos((i * Math.PI) / 90)), Math.round(c.y + (r + d) * Math.sin((i * Math.PI) / 90))]
        if (x < 0 || y < 0 || x >= w || map[y * w + x] !== 1) continue
        hits++
        break
      }
    return hits / 180
  }
  if (round(c.r, ink) < 0.6 || round(c.r, lost) < 0.45) return
  let [inside, all] = [0, 0]
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < Math.min(w, x1); x++) {
      if (!lost[y * w + x]) continue
      all++
      if (Math.hypot(x - c.x, y - c.y) < 0.8 * c.r) inside++
    }
  return inside > 0.2 * all ? c : undefined
}

/** Tìm nét có trên giấy mà không có trong bản vẽ. `paper`: số điểm ảnh trên 1 mm giấy. */
export function missing(sheet: Ink, list: Shape[], m: Matrix, paper: number): Missing {
  const { w, h } = sheet
  const ink = solid(sheet, 0.7 * paper)
  const reach = Math.max(2, NEAR * paper)
  const near = widen(plot(list, m, w, h), w, h, reach)
  const text = widen(plot(list.filter(s => s.text), m, w, h), w, h, reach)
  const lost = new Uint8Array(w * h)

  // Gom theo ô 0,8 mm rồi nối các ô kề nhau, để một dãy gạch đứt thành một chỗ.
  const cell = Math.max(2, Math.round(0.8 * paper))
  const [cw, ch] = [Math.ceil(w / cell), Math.ceil(h / cell)]
  const count = new Uint32Array(cw * ch)
  // Mép giấy hay có viền đen của máy scan.
  const edge = Math.round(2 * paper)
  let all = 0
  for (let y = edge; y < h - edge; y++)
    for (let x = edge; x < w - edge; x++) {
      const i = y * w + x
      if (ink[i] !== 1) continue
      all++
      if (near[i]) continue
      lost[i] = 1
      count[Math.floor(y / cell) * cw + Math.floor(x / cell)]++
    }

  const seen = new Uint8Array(cw * ch)
  const back = invert(m)
  const gaps: Gap[] = []
  let gone = 0
  const stamps: Circle[] = []
  const found: { area: number[]; sum: number }[] = []
  for (let start = 0; start < count.length; start++) {
    if (!count[start] || seen[start]) continue
    seen[start] = 1
    const group = [start]
    let [x0, y0, x1, y1, sum] = [cw, ch, 0, 0, 0]
    for (let i = 0; i < group.length; i++) {
      const [x, y] = [group[i] % cw, Math.floor(group[i] / cw)]
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
      sum += count[group[i]]
      for (let v = Math.max(0, y - 2); v <= Math.min(ch - 1, y + 2); v++)
        for (let u = Math.max(0, x - 2); u <= Math.min(cw - 1, x + 2); u++) {
          const next = v * cw + u
          if (count[next] && !seen[next]) {
            seen[next] = 1
            group.push(next)
          }
        }
    }
    const small = Math.hypot(x1 - x0 + 1, y1 - y0 + 1) * cell < (SPECK + 0.8) * paper || sum < SPECK * paper * 0.15 * paper
    if (small) {
      for (const g of group)
        for (let y = (Math.floor(g / cw)) * cell; y < Math.min(h, (Math.floor(g / cw) + 1) * cell); y++) lost.fill(0, y * w + (g % cw) * cell, y * w + Math.min(w, ((g % cw) + 1) * cell))
      continue
    }
    const area = [x0 * cell, y0 * cell, (x1 + 1) * cell, Math.min(h, (y1 + 1) * cell)]
    const stamp = stampIn(ink, lost, w, area, paper)
    if (stamp) stamps.push(stamp)
    found.push({ area, sum })
    const p = corners({ x0: x0 * cell, y0: y0 * cell, x1: (x1 + 1) * cell, y1: (y1 + 1) * cell }).map(c => at(back, c))
    const [xs, ys] = [p.map(c => c[0]), p.map(c => c[1])]
    gaps.push({ key: `gap${start}`, box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, stamp: false })
  }
  // Chữ giữa dấu mộc có thể tách thành vùng riêng.
  found.forEach(({ area: [x0, y0, x1, y1], sum }, i) => {
    gaps[i].stamp = stamps.some(c => [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].every(([x, y]) => Math.hypot(x - c.x, y - c.y) < 1.8 * c.r) && Math.hypot((x0 + x1) / 2 - c.x, (y0 + y1) / 2 - c.y) < c.r)
    if (!gaps[i].stamp) {
      gone += sum
      return
    }
    all -= sum
    for (let y = y0; y < y1; y++) lost.fill(0, y * w + x0, y * w + Math.min(w, x1))
  })
  const size = ({ box: b }: Gap) => Math.hypot(b.x1 - b.x0, b.y1 - b.y0)
  gaps.sort((a, b) => +a.stamp - +b.stamp || size(b) - size(a))
  return { lost, gaps, text, kept: all ? 1 - gone / all : 1 }
}
