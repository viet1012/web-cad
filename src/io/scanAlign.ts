/**
 * Khớp ảnh trang gốc với bản vẽ mà pdf2cad dựng từ trang đó. pdf2cad có xoay trang, nắn trang scan bị nghiêng và co giãn
 * riêng hai chiều theo số kích thước, nhưng chỉ báo lại góc xoay và tỷ lệ chung; hai phần kia tìm bằng cách dò.
 */

/** Điểm (x, y) thành (a·x + c·y + e, b·x + d·y + f), cùng thứ tự với matrix() của SVG. */
export type Matrix = [number, number, number, number, number, number]
export type Point = [number, number]

/** Ảnh xám, 0 là đen. */
export interface Gray {
  w: number
  h: number
  data: ArrayLike<number>
}

export interface Fit {
  /** Từ toạ độ bản vẽ sang điểm ảnh. */
  matrix: Matrix
  /** Nét của bản vẽ có nằm đúng trên nét của ảnh hay không. */
  sure: boolean
}

export const at = ([a, b, c, d, e, f]: Matrix, [x, y]: Point): Point => [a * x + c * y + e, b * x + d * y + f]
/** Làm `first` trước rồi tới `next`. */
export const chain = (first: Matrix, next: Matrix): Matrix => {
  const [a, b, c, d, e, f] = next
  const [p, q, r, s, t, u] = first
  return [a * p + c * q, b * p + d * q, a * r + c * s, b * r + d * s, a * t + c * u + e, b * t + d * u + f]
}
export const invert = ([a, b, c, d, e, f]: Matrix): Matrix => {
  const det = a * d - b * c
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/**
 * `mm`: mỗi điểm ảnh dài bao nhiêu trên bản vẽ. `turns`: số lần trang được xoay 90° ngược chiều kim đồng hồ.
 * `stretch`: phần co giãn riêng của chiều ngang (chiều dọc là nghịch đảo). `tilt`: góc nghiêng của trang scan, radian.
 */
export function pageMatrix(w: number, h: number, mm: number, turns: number, stretch = 1, tilt = 0): Matrix {
  const [sx, sy] = [1 / (mm * stretch), stretch / mm]
  // Trang đã xoay, gốc ở góc dưới trái, sang trang lúc chưa xoay, gốc ở góc trên trái.
  const upright: Matrix[] = [
    [1, 0, 0, -1, 0, h],
    [0, 1, 1, 0, 0, 0],
    [-1, 0, 0, 1, w, 0],
    [0, -1, -1, 0, w, h]
  ]
  const [cos, sin, x, y] = [Math.cos(tilt), Math.sin(tilt), w / 2, h / 2]
  const lean: Matrix = [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y]
  return chain(chain([sx, 0, 0, sy, 0, 0], upright[((turns % 4) + 4) % 4]), lean)
}

/** Độ đậm của nét so với nền giấy, 0 tới 1. */
export function ink({ w, h, data }: Gray) {
  const counts = new Uint32Array(256)
  for (let i = 0; i < data.length; i++) counts[data[i]]++
  let paper = 255
  for (let left = data.length / 2; paper > 0 && (left -= counts[paper]) > 0; ) paper--
  const out = new Float32Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, (paper - data[i] - 20) / 50))
  return out
}

/** Làm nhoè để dò thô vẫn thấy nét ở gần. Chạy hai lượt để giữa nét luôn đậm nhất, nhờ vậy dò ra đúng giữa nét. */
function blur(from: Float32Array, w: number, h: number, r: number) {
  const pass = (src: Float32Array, n: number, lines: number, step: number, jump: number) => {
    const out = new Float32Array(src.length)
    for (let l = 0; l < lines; l++) {
      let sum = 0
      for (let i = -r; i < n; i++) {
        if (i + r < n) sum += src[l * jump + (i + r) * step]
        if (i - r - 1 >= 0) sum -= src[l * jump + (i - r - 1) * step]
        if (i >= 0) out[l * jump + i * step] = sum
      }
    }
    return out
  }
  let out = from
  for (let i = 0; i < 2; i++) out = pass(pass(out, w, h, 1, w), h, w, w, 1)
  // Chia sao cho giữa một nét mảnh vẫn là 1.
  const full = (2 * r + 1) ** 3
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i] / full)
  return out
}

/** `lines`: các đoạn thẳng dài trên bản vẽ. `image`: ảnh đã thu nhỏ còn khoảng 1400 điểm mỗi chiều. */
export function align(image: Gray, lines: [Point, Point][], mm: number, turns: number): Fit {
  const { w, h } = image
  const plain: Fit = { matrix: pageMatrix(w, h, mm, turns), sure: false }
  const total = lines.reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0)
  if (!total) return plain
  const points: Point[] = []
  for (const [a, b] of lines) {
    const n = Math.max(2, Math.round((1500 * Math.hypot(b[0] - a[0], b[1] - a[1])) / total))
    for (let i = 0; i < n; i++) points.push([a[0] + ((b[0] - a[0]) * (i + 0.5)) / n, a[1] + ((b[1] - a[1]) * (i + 0.5)) / n])
  }
  const dark = ink(image)
  const score = (map: Float32Array, m: Matrix, skip = 1) => {
    let sum = 0
    for (let i = 0; i < points.length; i += skip) {
      const [x, y] = points[i]
      const px = Math.floor(m[0] * x + m[2] * y + m[4])
      const py = Math.floor(m[1] * x + m[3] * y + m[5])
      if (px >= 0 && py >= 0 && px < w && py < h) sum += map[py * w + px]
    }
    return (sum * skip) / points.length
  }
  let best = { stretch: 1, tilt: 0, value: -1 }
  const search = (map: Float32Array, reach: number, step: number, reachTilt: number, stepTilt: number, skip = 1) => {
    const from = best
    best = { ...from, value: -1 }
    for (let i = -reach; i <= reach; i++)
      for (let j = -reachTilt; j <= reachTilt; j++) {
        const [stretch, tilt] = [from.stretch + i * step, from.tilt + j * stepTilt]
        // Hai chỗ khớp như nhau thì lấy chỗ ít phải chỉnh hơn.
        const value = score(map, pageMatrix(w, h, mm, turns, stretch, tilt), skip) - 1e-4 * (Math.abs(i) + Math.abs(j))
        if (value > best.value) best = { stretch, tilt, value }
      }
  }
  const degree = Math.PI / 180
  search(blur(dark, w, h, 3), 30, 0.002, 22, 0.1 * degree, 3)
  const sharp = blur(dark, w, h, 1)
  search(sharp, 5, 0.0005, 5, 0.025 * degree)
  const near = Float32Array.from(sharp, v => (v > 0.3 ? 1 : 0))
  const matrix = pageMatrix(w, h, mm, turns, best.stretch, best.tilt)
  return score(near, matrix) >= 0.6 ? { matrix, sure: true } : plain
}
