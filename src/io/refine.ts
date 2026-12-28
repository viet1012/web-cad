import { AcDbArc, AcDbCircle, AcDbCurve, type AcDbDatabase, AcDbEllipse, AcDbLine, AcDbPolyline, AcDbSpline, AcDbText } from '@mlightcad/data-model'

import { isRevised } from '../ai/draw/revise.ts'
import { type Circle, fitCircle } from './circle.ts'
import type { Point } from './scanAlign.ts'
import { curve } from './scanInk.ts'

/**
 * Dọn nét sau khi chuyển từ ảnh scan. Đường tròn nét đứt hay bị tách thành nhiều đoạn thẳng rời,
 * và một nét có khi bị vẽ hai lần chồng lên nhau.
 */

/** Một nét rời của bản vẽ. */
export interface Stroke {
  id: string
  layer: string
  /** Các điểm dọc theo nét, gồm cả hai đầu. */
  points: Point[]
}

/** Nét scan lệch chừng một, hai điểm ảnh; nét từ PDF xuất thẳng từ phần mềm CAD thì chính xác. Đơn vị mm trên giấy. */
const SCANNED = 0.3
const EXACT = 0.04

/** Bản xuất từ CAD thì các nét nối đầu nhau trùng khít, bản scan thì mỗi nét được dò riêng nên hiếm khi trùng. */
export function toleranceOf(strokes: Stroke[]) {
  const count = new Map<string, number>()
  const ends = strokes.flatMap(s => [s.points[0], s.points.at(-1)!]).map(p => p.map(v => v.toFixed(3)).join())
  for (const e of ends) count.set(e, (count.get(e) ?? 0) + 1)
  return ends.length > 100 && ends.filter(e => count.get(e)! > 1).length > 0.55 * ends.length ? EXACT : SCANNED
}

export interface Ring {
  x: number
  y: number
  r: number
  /** Góc đầu và góc cuối (radian), ngược chiều kim đồng hồ. Không có là cả vòng. */
  from?: number
  to?: number
  /** Chiều dài một chu kỳ gạch và khoảng hở; không có là nét liền. */
  dash?: number
  layer: string
  ids: string[]
}

const TURN = 2 * Math.PI
const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]
const mod = (a: number) => ((a % TURN) + TURN) % TURN
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
const length = ({ points: p }: Stroke) => p.reduce((sum, q, i) => (i ? sum + dist(p[i - 1], q) : 0), 0)

/** Chia nhỏ để đo được cả phần giữa của đoạn thẳng. */
function sample(points: Point[], step: number): Point[] {
  return points.flatMap((p, i) => {
    if (!i) return [p]
    const a = points[i - 1]
    const n = Math.max(1, Math.ceil(dist(a, p) / step))
    return Array.from({ length: n }, (_, k): Point => [a[0] + ((p[0] - a[0]) * (k + 1)) / n, a[1] + ((p[1] - a[1]) * (k + 1)) / n])
  })
}

/** Tìm nhanh các nét ở gần: chia bản vẽ thành ô vuông. Bản vẽ lắp có thể có vài chục nghìn nét. */
class Grid<T> {
  private cells = new Map<string, Set<T>>()
  private size: number
  constructor(size: number) {
    this.size = size
  }
  add(points: Point[], item: T) {
    for (const [x, y] of sample(points, this.size / 2)) {
      const key = `${Math.floor(x / this.size)},${Math.floor(y / this.size)}`
      const cell = this.cells.get(key)
      if (cell) cell.add(item)
      else this.cells.set(key, new Set([item]))
    }
  }
  /** Mọi nét cách các điểm này không quá một ô. */
  near(points: Point[]) {
    const out = new Set<T>()
    const done = new Set<string>()
    for (const [x, y] of sample(points, this.size / 2))
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const key = `${Math.floor(x / this.size) + i},${Math.floor(y / this.size) + j}`
          if (done.has(key)) continue
          done.add(key)
          for (const item of this.cells.get(key) ?? []) out.add(item)
        }
    return out
  }
}

interface Piece extends Stroke {
  dots: Point[]
  mid: Point
  /** Hướng của nét. */
  dir: Point
  long: number
}

/** Cả nét nằm trên đường tròn và chạy dọc theo nó. */
function on(p: Piece, c: Circle, near: number) {
  if (Math.abs(Math.hypot(p.mid[0] - c.x, p.mid[1] - c.y) - c.r) > near) return false
  if (Math.abs(p.dir[0] * (p.mid[0] - c.x) + p.dir[1] * (p.mid[1] - c.y)) > 0.35 * c.r) return false
  return p.dots.every(d => Math.abs(Math.hypot(d[0] - c.x, d[1] - c.y) - c.r) <= near)
}

/** Phần đường tròn đã có nét: các khoảng góc rời nhau, xếp tăng dần. */
function spans(parts: Piece[], c: Circle): [number, number][] {
  const list = parts.map(({ dots }) => {
    const from = Math.atan2(dots[0][1] - c.y, dots[0][0] - c.x)
    let [now, low, high] = [from, from, from]
    for (const d of dots) {
      now += mod(Math.atan2(d[1] - c.y, d[0] - c.x) - now + Math.PI) - Math.PI
      ;[low, high] = [Math.min(low, now), Math.max(high, now)]
    }
    const start = mod(low)
    return [start, start + Math.min(TURN, high - low)] as [number, number]
  })
  list.sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const s of list) {
    const last = out.at(-1)
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1])
    else out.push([...s])
  }
  // Khoảng cuối vắt qua góc 0.
  while (out.length > 1 && out.at(-1)![1] - TURN >= out[0][0]) {
    const [first] = out.splice(0, 1)
    out.at(-1)![1] = Math.max(out.at(-1)![1], first[1] + TURN)
  }
  return out
}

/** Các đoạn liền nhau, chỉ hở những khoảng ngắn như nét đứt. */
function chainOf(list: [number, number][], hole: number) {
  const n = list.length
  const gaps = list.map(([, end], i) => (i + 1 < n ? list[i + 1][0] : list[0][0] + TURN) - end)
  if (gaps.every(g => g <= hole)) return { full: true, parts: list, gaps }
  let best: { parts: [number, number][]; gaps: number[]; sum: number } | undefined
  for (let i = 0; i < n; i++) {
    if (gaps[(i + n - 1) % n] <= hole) continue
    const [parts, inner] = [[list[i]], [] as number[]]
    for (let k = i; gaps[k % n] <= hole; k++) {
      inner.push(gaps[k % n])
      const next = list[(k + 1) % n]
      parts.push(k + 1 >= n ? [next[0] + TURN, next[1] + TURN] : next)
    }
    const sum = parts.reduce((s, p) => s + p[1] - p[0], 0)
    if (!best || sum > best.sum) best = { parts, gaps: inner, sum }
  }
  return best && { full: false, parts: best.parts, gaps: best.gaps }
}

/** Tìm các nét rời cùng nằm trên một đường tròn. `unit`: 1 mm giấy dài bao nhiêu trên bản vẽ. */
export function rings(strokes: Stroke[], unit = 1, known: Circle[] = [], tolerance = SCANNED): Ring[] {
  /** Nét ngắn hơn thì không rõ hướng. */
  const least = tolerance === EXACT ? 0.2 * unit : 0.8 * unit
  const left = strokes.flatMap((s): Piece[] => {
    const long = length(s)
    const [a, b] = [s.points[0], s.points.at(-1)!]
    const span = dist(a, b)
    if (long < least / 2 || span < 0.3 * least) return []
    const dots = sample(s.points, unit)
    return [{ ...s, dots, long, mid: s.points.length === 2 ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : dots[dots.length >> 1], dir: [(b[0] - a[0]) / span, (b[1] - a[1]) / span] }]
  })
  const nearOf = (r: number) => Math.min(tolerance * unit, 0.05 * r)

  /** Nét này nối tiếp thẳng hàng với một nét ngoài cung: nó thuộc một đường thẳng, không phải cung. */
  const straight = (p: Piece, parts: Piece[]) =>
    left.some(q => {
      if (parts.includes(q) || q.points.length > 2 || Math.abs(p.dir[0] * q.dir[1] - p.dir[1] * q.dir[0]) > 0.06) return false
      const spots = [q.points[0], q.points[1]].map(d => [d[0] - p.mid[0], d[1] - p.mid[1]])
      return spots.every(([x, y]) => Math.abs(x * p.dir[1] - y * p.dir[0]) < tolerance * unit) && Math.min(...spots.map(([x, y]) => Math.hypot(x, y))) < p.long / 2 + 3.5 * unit
    })

  const mids = new Grid<Piece>(4 * unit)
  for (const p of left) mids.add([p.mid], p)
  /** Các nét có thể nằm trên đường tròn này. */
  const along = (c: Circle) => {
    if (c.r > 60 * unit) return left
    const n = Math.ceil((TURN * c.r) / (3 * unit))
    return [...mids.near(Array.from({ length: n + 1 }, (_, i): Point => [c.x + c.r * Math.cos((i * TURN) / n), c.y + c.r * Math.sin((i * TURN) / n)]))]
  }

  function grow(seed: Circle): Ring | undefined {
    let c = seed
    let parts: Piece[] = []
    for (let i = 0; i < 6; i++) {
      const next = along(c).filter(p => on(p, c, nearOf(c.r) * (i ? 1 : 1.6)))
      if (next.length < 3) return
      const better = fitCircle(next.flatMap(p => p.dots))
      if (!better || better.r < 1.2 * unit || better.r > 400 * unit) return
      c = better
      if (i > 1 && next.length === parts.length) break
      parts = next
    }
    const strict = along(c).filter(p => on(p, c, nearOf(c.r)))
    // Nét vẽ hai lần thì bản thứ hai hay lệch hơn một chút.
    parts = along(c).filter(p => on(p, c, 1.5 * nearOf(c.r)))
    if (strict.length < 3 || strict.length < 0.6 * parts.length || known.some(k => Math.hypot(k.x - c.x, k.y - c.y) + Math.abs(k.r - c.r) < 2 * tolerance * unit)) return
    const chain = chainOf(spans(parts, c), Math.min(0.6, (3.5 * unit) / c.r))
    if (!chain) return
    const [from, to] = [chain.parts[0][0], chain.parts.at(-1)![1]]
    const covered = chain.parts.reduce((s, p) => s + p[1] - p[0], 0)
    const whole = chain.full ? TURN : to - from
    if (covered < 0.6 * whole || whole < 0.6 || whole * c.r < 4 * unit) return
    // Nét ngoài chuỗi là của hình khác.
    parts = parts.filter(p => chain.full || mod(Math.atan2(p.mid[1] - c.y, p.mid[0] - c.x) - from) <= whole)
    // Cung ngắn chỉ có vài đoạn thì dễ là góc vát hay nét chữ.
    if (parts.length < 3 || (whole < 1.2 && parts.length < 4)) return
    if (!chain.full && parts.some(p => straight(p, parts))) return
    const off = Math.sqrt(strict.flatMap(p => p.dots).reduce((s, d, _, all) => s + (Math.hypot(d[0] - c.x, d[1] - c.y) - c.r) ** 2 / all.length, 0))
    if (off > 0.6 * nearOf(c.r)) return
    const holes = chain.gaps.filter(g => g * c.r > 0.35 * unit)
    // Nét đứt thật thì các gạch dài xấp xỉ nhau; nét liền bị mờ vài chỗ thì không.
    const long = chain.parts.map(p => p[1] - p[0])
    const dashed = holes.length >= 5 && covered < 0.93 * whole && Math.max(...long) < 5 * median(long)
    const weight: Record<string, number> = {}
    for (const p of parts) weight[p.layer] = (weight[p.layer] ?? 0) + p.long
    return {
      ...c,
      ...(chain.full ? {} : { from: mod(from), to: mod(to) }),
      dash: dashed ? (whole * c.r) / (holes.length + (chain.full ? 0 : 1)) : undefined,
      layer: Object.entries(weight).sort((a, b) => b[1] - a[1])[0][0],
      ids: parts.map(p => p.id)
    }
  }

  const seeds = left.filter(p => p.long >= least)
  const around = new Grid<Piece>(40 * unit)
  for (const p of seeds) around.add([p.mid], p)
  const found: Ring[] = []
  const tried = new Set<string>()
  // Nét chính xác thì vòng tìm được đầu tiên đã đúng, khỏi thử lại từ các nét khác của nó.
  const solved = new Set<string>()
  for (const a of seeds) {
    if (solved.has(a.id)) continue
    const close = [...around.near([a.mid])]
      .filter(b => b !== a)
      .map(b => ({ b, d: dist(a.mid, b.mid) }))
      .sort((p, q) => p.d - q.d)
      .slice(0, 40)
    for (const { b } of close) {
      // Hai pháp tuyến gặp nhau ở tâm.
      const cross = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0]
      if (Math.abs(cross) < 0.12) continue
      const [dx, dy] = [b.mid[0] - a.mid[0], b.mid[1] - a.mid[1]]
      const t = -(dx * b.dir[0] + dy * b.dir[1]) / cross
      const c = { x: a.mid[0] + a.dir[1] * t, y: a.mid[1] - a.dir[0] * t, r: Math.abs(t) }
      const r2 = Math.hypot(b.mid[0] - c.x, b.mid[1] - c.y)
      if (c.r < 1.2 * unit || Math.abs(r2 - c.r) > 0.05 * c.r + tolerance * unit) continue
      c.r = (c.r + r2) / 2
      const key = [c.x, c.y, c.r].map(v => Math.round((v / unit) * (tolerance === EXACT ? 8 : 2))).join()
      if (tried.has(key)) continue
      tried.add(key)
      const ring = grow(c)
      if (!ring) continue
      found.push(ring)
      if (tolerance !== EXACT || ring.ids.length < 8) continue
      for (const id of ring.ids) solved.add(id)
      if (solved.has(a.id)) break
    }
  }
  // Vòng gom được nhiều nét nhất được chọn trước, mỗi nét chỉ thuộc một vòng.
  const out: Ring[] = []
  const long = new Map(left.map(p => [p.id, p.long]))
  const sum = (r: Ring) => r.ids.reduce((s, id) => s + long.get(id)!, 0)
  found.sort((a, b) => sum(b) - sum(a))
  const used = new Set<string>()
  for (const ring of found) {
    if (ring.ids.some(id => used.has(id))) continue
    ring.ids.forEach(id => used.add(id))
    out.push(ring)
  }
  return out
}

/** Nét đậm đè lên nét mảnh thì giữ nét đậm; gạch nằm trên nét liền là đọc nhầm. */
const WEIGHT: Record<string, number> = { OUTLINE: 2, HIDDEN: 0, CENTER: 0 }
const weight = (layer: string) => WEIGHT[layer] ?? 1

export interface Merged {
  /** Nét thừa. */
  drop: string[]
  /** Nét được kéo dài để gồm cả nét thừa. */
  grow: { id: string; points: [Point, Point] }[]
}

/** Tìm các đoạn thẳng nằm đè lên nhau. */
export function overlaps(lines: Stroke[], unit = 1, tolerance = SCANNED): Merged {
  const list = lines.map(l => ({ id: l.id, layer: l.layer, a: l.points[0], b: l.points[1], long: length(l), changed: false, gone: false })).sort((p, q) => q.long - p.long)
  const near = tolerance * unit
  const grid = new Grid<(typeof list)[0]>(5 * unit)
  for (const l of list) grid.add([l.a, l.b], l)
  for (let again = true; again;) {
    again = false
    for (const p of list) {
      if (p.gone || p.long < 2 * unit) continue
      const u: Point = [(p.b[0] - p.a[0]) / p.long, (p.b[1] - p.a[1]) / p.long]
      for (const q of grid.near([p.a, p.b])) {
        if (q === p || q.gone || q.long > p.long) continue
        const spot = (c: Point) => ({ along: (c[0] - p.a[0]) * u[0] + (c[1] - p.a[1]) * u[1], off: (c[1] - p.a[1]) * u[0] - (c[0] - p.a[0]) * u[1] })
        const [s, e] = [spot(q.a), spot(q.b)]
        // Nét ngắn hơn bề rộng nét thì không biết hướng, để yên.
        if (Math.abs(s.off) > near || Math.abs(e.off) > near || q.long < 2 * near) continue
        // Nét mũi tên cũng nằm sát đường kích thước, nhưng chéo.
        if (Math.abs(s.off - e.off) > 0.06 * q.long) continue
        const [low, high] = [Math.min(s.along, e.along), Math.max(s.along, e.along)]
        if (low >= -near && high <= p.long + near) {
          if (weight(q.layer) <= weight(p.layer)) q.gone = again = true
        } else if (q.layer === p.layer && weight(p.layer) && Math.min(high, p.long) - Math.max(low, 0) > 0.3 * q.long) {
          // Phần chồng phải dài, nét nối đuôi nhau có thể cố ý vẽ rời.
          const [first, last] = s.along < e.along ? [q.a, q.b] : [q.b, q.a]
          ;[p.a, p.b] = [low < 0 ? first : p.a, high > p.long ? last : p.b]
          p.long = dist(p.a, p.b)
          grid.add([p.a, p.b], p)
          p.changed = q.gone = again = true
          break
        }
      }
    }
  }
  return { drop: list.filter(l => l.gone).map(l => l.id), grow: list.filter(l => l.changed && !l.gone).map(l => ({ id: l.id, points: [l.a, l.b] })) }
}

export interface Dashes {
  kind: 'CENTER' | 'HIDDEN'
  a: Point
  b: Point
  /** Chiều dài một chu kỳ của kiểu nét. */
  period: number
  ids: string[]
}

/** Khoảng cách từ một điểm tới đoạn thẳng. */
function toSegment(p: Point, [a, b]: Point[]) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return dist(p, [a[0] + t * dx, a[1] + t * dy])
}
/** Layer của những nét đứt mà pdf2cad đã tự gộp. */
const MADE = /^(CENTER|HIDDEN)$/

/** Tìm các dãy gạch thẳng hàng: đường tâm và nét khuất bị tách thành từng gạch rời. */
export function dashes(lines: Stroke[], unit = 1, tolerance = SCANNED): Dashes[] {
  const list = lines
    .map(l => ({ id: l.id, layer: l.layer, a: l.points[0], b: l.points[1], long: length(l) }))
    .filter(l => l.long > 0.3 * unit && (l.long < 25 * unit || MADE.test(l.layer)))
    .sort((p, q) => q.long - p.long)
  const used = new Set<string>()
  const grid = new Grid<(typeof list)[0]>(5 * unit)
  for (const l of list) grid.add([l.a, l.b], l)
  const all = new Grid<Stroke>(2 * unit)
  for (const l of lines) all.add(l.points, l)
  const out: Dashes[] = []
  for (const seed of list) {
    if (used.has(seed.id) || seed.long < 1.5 * unit) continue
    let [a, b] = [seed.a, seed.b]
    const parts = [seed]
    const ids = new Set([seed.id])
    for (;;) {
      const long = dist(a, b)
      const u: Point = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
      let best: { q: typeof seed; gap: number; low: Point; high: Point; after: boolean } | undefined
      for (const q of new Set([...grid.near([a, a]), ...grid.near([b, b])])) {
        if (ids.has(q.id) || used.has(q.id)) continue
        const spot = (c: Point) => ({ c, along: (c[0] - a[0]) * u[0] + (c[1] - a[1]) * u[1], off: (c[1] - a[1]) * u[0] - (c[0] - a[0]) * u[1] })
        const [s, e] = [spot(q.a), spot(q.b)].sort((x, y) => x.along - y.along)
        if (Math.abs(s.off) > 1.2 * tolerance * unit || Math.abs(e.off) > 1.2 * tolerance * unit || Math.abs(s.off - e.off) > 0.1 * q.long + 0.4 * tolerance * unit) continue
        const after = e.along > long
        const gap = after ? s.along - long : -e.along
        if (gap < -0.3 * unit || gap > 3.5 * unit || (best && gap >= best.gap)) continue
        best = { q, gap, low: s.c, high: e.c, after }
      }
      if (!best) break
      ids.add(best.q.id)
      parts.push(best.q)
      if (best.after) b = best.high
      else a = best.low
    }
    if (parts.length < 4) continue

    // Các gạch chạm nhau tính là một.
    const long = dist(a, b)
    const place = (c: Point) => ((c[0] - a[0]) * (b[0] - a[0]) + (c[1] - a[1]) * (b[1] - a[1])) / long
    const runs: { from: number; to: number; made: boolean; ids: string[] }[] = []
    for (const s of parts.map(p => ({ from: Math.min(place(p.a), place(p.b)), to: Math.max(place(p.a), place(p.b)), made: MADE.test(p.layer), ids: [p.id] })).sort((p, q) => p.from - q.from)) {
      const last = runs.at(-1)
      if (last && s.from - last.to < 0.35 * unit) Object.assign(last, { to: Math.max(last.to, s.to), made: last.made || s.made, ids: [...last.ids, ...s.ids] })
      else runs.push(s)
    }
    const gaps = runs.slice(1).map((r, i) => r.from - runs[i].to)
    // Gạch ở hai đầu có thể bị cắt ngắn hay dính vào nét khác nên không xét.
    const inner = runs.slice(1, -1).filter(r => !r.made).map(r => r.to - r.from)
    if (gaps.length < 3 || inner.length < 2 || Math.max(...gaps) > 2.5 * median(gaps)) continue
    const [gap, top] = [median(gaps), Math.max(...inner)]
    const [short, tall] = [inner.filter(v => v < 0.45 * top), inner.filter(v => v >= 0.45 * top)]
    const even = Math.max(...inner) < 2.2 * Math.min(...inner) && top < 9 * unit
    // Đường tâm: gạch dài và gạch ngắn xen kẽ nhau.
    const mixed = short.length > 0 && Math.abs(short.length - tall.length) <= 1 + 0.2 * inner.length && inner.filter((v, i) => i && v < 0.45 * top === inner[i - 1] < 0.45 * top).length <= 0.25 * inner.length
    if (!even && !mixed) continue
    // Gạch của nét đứt có hai đầu tự do. Đầu nào cũng nối vào nét khác thì đó là cạnh của một dãy hình giống nhau.
    const spot = (t: number): Point => [a[0] + ((b[0] - a[0]) * t) / long, a[1] + ((b[1] - a[1]) * t) / long]
    const ends = runs.slice(1, -1).flatMap(r => [spot(r.from), spot(r.to)])
    const tied = ends.filter(e => [...all.near([e, e])].some(l => !ids.has(l.id) && toSegment(e, l.points) < tolerance * unit))
    if (tied.length > 0.4 * ends.length) continue
    // Đường gióng, đường bao nối thẳng vào đầu dãy gạch: nét liền, để riêng.
    const solid = (r: (typeof runs)[0]) => !r.made && r.to - r.from > 1.5 * top
    if (solid(runs[0])) runs.shift()
    if (solid(runs.at(-1)!)) runs.pop()
    const mine = runs.flatMap(r => r.ids)
    mine.forEach(id => used.add(id))
    out.push({ kind: even ? 'HIDDEN' : 'CENTER', a: spot(runs[0].from), b: spot(runs.at(-1)!.to), period: even ? median(inner) + gap : median(tall) + median(short) + 2 * gap, ids: mine })
  }
  return out
}

/** Chữ do máy đọc: chỉ có trong bản chuyển từ ảnh. */
const isRead = (e: unknown): e is AcDbText => e instanceof AcDbText && /^TEXT_(OCR|CHECK)$/.test(e.layer)

/** 1 mm giấy dài bao nhiêu trên bản vẽ. Chữ trên giấy thường cao khoảng 3 mm. */
export function paperUnit(db: AcDbDatabase) {
  const heights = [...db.tables.blockTable.modelSpace.newIterator()].filter(isRead).map(e => e.height).sort((a, b) => a - b)
  if (!heights.length) return 1
  const u = heights[heights.length >> 1] / 3
  return u > 0.6 && u < 1.7 ? 1 : u
}

export interface Cleaned {
  /** Số vòng tròn và cung dựng lại. */
  rings: number
  /** Số đường tâm, nét khuất gộp lại từ các gạch rời. */
  dashes: number
  /** Số nét thừa đã bỏ. */
  lines: number
}

/** Dọn nét của bản chuyển từ ảnh scan. Hoàn tác được bằng một lần Undo. */
export function refine(db: AcDbDatabase, unit = paperUnit(db)): Cleaned {
  const space = db.tables.blockTable.modelSpace
  const strokes: Stroke[] = []
  const known: Circle[] = []
  for (const e of space.newIterator()) {
    if (isRevised(e) || !(e instanceof AcDbCurve) || /^(TEXT|FILL|REVISION|DIM|IMAGE)/.test(e.layer)) continue
    if (e instanceof AcDbCircle) known.push({ x: e.center.x, y: e.center.y, r: e.radius })
    else if (e instanceof AcDbLine || e instanceof AcDbArc || (e instanceof AcDbPolyline && !e.closed)) strokes.push({ id: e.objectId, layer: e.layer, points: curve(e) })
    else if (!(e instanceof AcDbEllipse || e instanceof AcDbSpline)) continue
  }
  const usable = strokes.filter(s => s.points.length > 1)
  const { linetypeTable, layerTable } = db.tables
  const tolerance = toleranceOf(usable)
  const round = rings(usable, unit, known, tolerance).filter(r => !r.dash || linetypeTable.has('HIDDEN'))
  const used = new Set(round.flatMap(r => r.ids))
  const straight = usable.filter(s => !used.has(s.id) && s.points.length === 2)
  const lines = overlaps(straight, unit, tolerance)
  const gone = new Set(lines.drop)
  const grown = new Map(lines.grow.map(g => [g.id, g.points]))
  const rows = dashes(straight.filter(s => !gone.has(s.id)).map(s => ({ ...s, points: grown.get(s.id) ?? s.points })), unit, tolerance).filter(d => layerTable.has(d.kind) && linetypeTable.has(d.kind))
  for (const id of rows.flatMap(d => d.ids)) used.add(id)
  const done = { rings: round.length, dashes: rows.length, lines: lines.drop.length }
  if (!done.rings && !done.dashes && !done.lines) return done
  // Để mỗi chu kỳ của kiểu nét dài bằng một chu kỳ gạch trên giấy.
  const scaleOf = (kind: string, period: number) => period / (linetypeTable.getAt(kind)?.patternLength || period) / (db.ltscale || 1)
  db.runDatabaseEdit('Dọn nét scan', () => {
    for (const r of round) {
      const at = { x: r.x, y: r.y, z: 0 }
      const e = r.from === undefined ? new AcDbCircle(at, r.r) : new AcDbArc(at, r.r, r.from, r.to!)
      e.layer = r.layer
      if (r.dash) {
        e.lineType = 'HIDDEN'
        e.linetypeScale = scaleOf('HIDDEN', r.dash)
      }
      space.appendEntity(e)
    }
    for (const { kind, a, b, period } of rows) {
      const e = new AcDbLine({ x: a[0], y: a[1], z: 0 }, { x: b[0], y: b[1], z: 0 })
      e.layer = kind
      e.lineType = kind
      e.linetypeScale = scaleOf(kind, period)
      space.appendEntity(e)
    }
    for (const { id, points: [a, b] } of lines.grow) {
      if (used.has(id)) continue
      const e = db.openEntityForWrite(id)
      if (!(e instanceof AcDbLine)) continue
      e.startPoint = { x: a[0], y: a[1], z: 0 } as never
      e.endPoint = { x: b[0], y: b[1], z: 0 } as never
    }
    for (const id of [...used, ...lines.drop]) db.openEntityForWrite(id)?.erase()
  })
  return done
}
