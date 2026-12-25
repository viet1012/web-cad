import { nurbsPoint } from './brep.ts'

/** Nét của hình chiếu, nằm trên mặt phẳng giấy. Góc tính bằng radian, đi ngược chiều kim đồng hồ. */
export type Flat = readonly [number, number]
export type Stroke =
  | { kind: 'line'; a: Flat; b: Flat }
  | { kind: 'ellipse'; center: Flat; major: Flat; ratio: number; from: number; to: number }
  | { kind: 'spline'; degree: number; knots: number[]; points: Flat[]; weights?: number[] }
export interface Drawing {
  visible: Stroke[]
  hidden: Stroke[]
}

type Span = [number, number]
const TAU = Math.PI * 2

function union(spans: Span[], tol: number): Span[] {
  const out: Span[] = []
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1]
    if (last && a <= last[1] + tol) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}
/** `cut` phải là các khoảng đã gộp và xếp tăng dần. */
function minus(spans: Span[], cut: Span[], tol: number): Span[] {
  return spans.flatMap(([a, b]) => {
    const out: Span[] = []
    for (const [c, d] of cut) {
      if (d <= a || c >= b) continue
      if (c - a > tol) out.push([a, c])
      a = Math.max(a, d)
    }
    if (b - a > tol) out.push([a, b])
    return out
  })
}

interface Group<T> {
  of: T
  key: number[]
  shown: Span[]
  hidden: Span[]
}
/** Gom các nét cùng nằm trên một đường. So với cả ô bên cạnh để số làm tròn không tách đôi một nhóm. */
function grouper<T>(tol: number[]) {
  const cells = new Map<string, Group<T>[]>()
  const all: Group<T>[] = []
  return {
    all,
    find(key: number[], of: T): Group<T> {
      const cell = key.map((k, i) => Math.round(k / (tol[i] * 4)))
      const search = (i: number, at: number[]): Group<T> | undefined => {
        if (i === cell.length) return cells.get(at.join())?.find(g => g.key.every((k, j) => Math.abs(k - key[j]) <= tol[j]))
        for (const d of [0, -1, 1]) {
          const hit = search(i + 1, [...at, cell[i] + d])
          if (hit) return hit
        }
        return undefined
      }
      const known = search(0, [])
      if (known) return known
      const g: Group<T> = { of, key, shown: [], hidden: [] }
      all.push(g)
      const name = cell.join()
      cells.set(name, [...(cells.get(name) ?? []), g])
      return g
    }
  }
}

/**
 * Dọn hình chiếu: nối các đoạn liền nhau, bỏ nét trùng, và bỏ nét khuất nằm ngay dưới nét thấy.
 */
export function tidyDrawing({ visible, hidden }: Drawing): Drawing {
  const ends = [...visible, ...hidden].flatMap(boundsOf)
  if (!ends.length) return { visible: [], hidden: [] }
  const size = Math.max(1e-6, ...[0, 1].map(k => ends.reduce((m, p) => Math.max(m, p[k]), -Infinity) - ends.reduce((m, p) => Math.min(m, p[k]), Infinity)))
  const tol = Math.max(size * 1e-7, 1e-7)
  const lines = grouper<{ dir: Flat; off: number }>([1e-7, tol * 4])
  const rounds = grouper<{ center: Flat; r: number; ratio: number; tilt: number }>([tol * 4, tol * 4, tol * 4, 1e-6, 1e-6])
  const splines: { shown: Stroke[]; hidden: Stroke[] } = { shown: [], hidden: [] }

  const put = (s: Stroke, seen: boolean) => {
    if (s.kind === 'line') {
      let [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]]
      const l = Math.hypot(dx, dy)
      if (l <= tol) return
      // Hướng quy về nửa mặt phẳng phải để hai đoạn ngược chiều vẫn vào cùng nhóm.
      const k = (dx < -1e-9 * l || (Math.abs(dx) <= 1e-9 * l && dy < 0) ? -1 : 1) / l
      ;[dx, dy] = [dx * k, dy * k]
      const off = dx * s.a[1] - dy * s.a[0]
      const g = lines.find([dy, off], { dir: [dx, dy], off })
      const at = [s.a, s.b].map(p => p[0] * g.of.dir[0] + p[1] * g.of.dir[1]).sort((x, y) => x - y) as Span
      ;(seen ? g.shown : g.hidden).push(at)
      return
    }
    if (s.kind === 'spline') {
      ;(seen ? splines.shown : splines.hidden).push(s)
      return
    }
    let r = Math.hypot(...s.major)
    let { ratio } = s
    let tilt = Math.atan2(s.major[1], s.major[0])
    let shift = 0
    if (ratio > 1) {
      ;[r, ratio, tilt, shift] = [r * ratio, 1 / ratio, tilt + Math.PI / 2, -Math.PI / 2]
    }
    if (Math.abs(ratio - 1) < 1e-9) [ratio, shift, tilt] = [1, shift + tilt, 0]
    else {
      const turned = ((tilt % Math.PI) + Math.PI) % Math.PI
      const flat = turned > Math.PI - 1e-7 ? 0 : turned
      if (Math.cos(tilt - flat) < 0) shift += Math.PI
      tilt = flat
    }
    const g = rounds.find([s.center[0], s.center[1], r, ratio, tilt], { center: s.center, r, ratio, tilt })
    const spans = seen ? g.shown : g.hidden
    const sweep = Math.min(s.to - s.from, TAU)
    if (sweep * r <= tol) return
    const a = (((s.from + shift) % TAU) + TAU) % TAU
    if (a + sweep > TAU) spans.push([a, TAU], [0, a + sweep - TAU])
    else spans.push([a, a + sweep])
  }
  visible.forEach(s => put(s, true))
  hidden.forEach(s => put(s, false))

  const out: Drawing = { visible: [], hidden: [] }
  for (const g of lines.all) {
    const { dir, off } = g.of
    const at = (t: number): Flat => [dir[0] * t - dir[1] * off, dir[1] * t + dir[0] * off]
    const shown = union(g.shown, tol * 4)
    const rest = minus(union(g.hidden, tol * 4), shown, tol * 8)
    out.visible.push(...shown.map(([a, b]) => ({ kind: 'line' as const, a: at(a), b: at(b) })))
    out.hidden.push(...rest.map(([a, b]) => ({ kind: 'line' as const, a: at(a), b: at(b) })))
  }
  for (const g of rounds.all) {
    const { center, r, ratio, tilt } = g.of
    const gapAt = (tol * 8) / r
    const major: Flat = [r * Math.cos(tilt), r * Math.sin(tilt)]
    // Cung chạy qua góc 0 đã bị tách đôi, nay nối lại.
    const whole = (spans: Span[]) => {
      const last = spans[spans.length - 1]
      if (spans.length > 1 && spans[0][0] <= gapAt && last[1] >= TAU - gapAt) return [...spans.slice(1, -1), [last[0], spans[0][1] + TAU] as Span]
      return spans.map(([a, b]) => (a <= gapAt && b >= TAU - gapAt ? ([0, TAU] as Span) : ([a, b] as Span)))
    }
    const shown = union(g.shown, gapAt)
    const rest = minus(union(g.hidden, gapAt), shown, gapAt)
    const draw = ([from, to]: Span) => ({ kind: 'ellipse' as const, center, major, ratio, from, to })
    out.visible.push(...whole(shown).map(draw))
    out.hidden.push(...whole(rest).map(draw))
  }
  const near = (p: Flat, q: Flat) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= Math.max(tol * 20, size * 1e-5)
  const same = (a: Stroke, b: Stroke) => {
    const [p, q] = [samples(a), samples(b)]
    return p.every((x, i) => near(x, q[i])) || p.every((x, i) => near(x, q[q.length - 1 - i]))
  }
  for (const s of splines.shown) if (!out.visible.some(o => o.kind === 'spline' && same(o, s))) out.visible.push(s)
  for (const s of splines.hidden) {
    if (![...out.visible, ...out.hidden].some(o => o.kind === 'spline' && same(o, s))) out.hidden.push(s)
  }
  return out
}

/** Điểm trên nét, k chạy từ 0 tới 1. */
export function strokePoint(s: Stroke, k: number): Flat {
  if (s.kind === 'line') return [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k]
  if (s.kind === 'ellipse') {
    const t = s.from + (s.to - s.from) * k
    const [c, n] = [Math.cos(t), Math.sin(t) * s.ratio]
    return [s.center[0] + s.major[0] * c - s.major[1] * n, s.center[1] + s.major[1] * c + s.major[0] * n]
  }
  const { degree, knots, points, weights } = s
  const [lo, hi] = [knots[degree], knots[points.length]]
  const p = nurbsPoint(degree, knots, points, weights, lo + (hi - lo) * k)
  return [p[0], p[1]]
}
const samples = (s: Stroke) => [0, 0.25, 0.5, 0.75, 1].map(k => strokePoint(s, k))
const boundsOf = (s: Stroke) => (s.kind === 'line' ? [s.a, s.b] : Array.from({ length: 17 }, (_, i) => strokePoint(s, i / 16)))

export function strokeLine(s: Stroke): Flat[] {
  const n = s.kind === 'line' ? 1 : s.kind === 'ellipse' ? Math.max(2, Math.ceil((s.to - s.from) / 0.13)) : 48
  return Array.from({ length: n + 1 }, (_, i) => strokePoint(s, i / n))
}
export function drawingBox(d: Drawing): { min: Flat; max: Flat } {
  const points = [...d.visible, ...d.hidden].flatMap(strokeLine)
  const end = (k: 0 | 1, pick: 'min' | 'max') => points.reduce((m, p) => Math[pick](m, p[k]), pick === 'min' ? Infinity : -Infinity)
  return { min: [end(0, 'min'), end(1, 'min')], max: [end(0, 'max'), end(1, 'max')] }
}
