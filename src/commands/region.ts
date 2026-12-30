/** Tìm vùng kín bao quanh một điểm, từ các nét cắt nhau tuỳ ý. Chỉ tính toán, không đụng tới bản vẽ. */

export type Flat = { x: number; y: number }
/** Đoạn thẳng (bulge = 0) hoặc cung tròn, bulge như của polyline. */
export interface Piece {
  a: Flat
  b: Flat
  bulge: number
}
export interface Corner extends Flat {
  bulge: number
}
export interface Region {
  outer: Corner[]
  islands: Corner[][]
}

interface Round {
  c: Flat
  r: number
  /** Góc bắt đầu và góc quét có dấu. */
  from: number
  sweep: number
}
interface Half {
  from: number
  to: number
  piece: Piece
  twin: Half
  next?: Half
  /** Hướng rời khỏi đỉnh đầu. */
  angle: number
}

const TURN = 2 * Math.PI
const gap = (p: Flat, q: Flat) => Math.hypot(p.x - q.x, p.y - q.y)
const flip = ({ a, b, bulge }: Piece): Piece => ({ a: b, b: a, bulge: -bulge })

export function roundOf({ a, b, bulge }: Piece): Round | undefined {
  if (!bulge) return undefined
  const sweep = 4 * Math.atan(bulge)
  const k = (1 - bulge * bulge) / (4 * bulge)
  const c = { x: (a.x + b.x) / 2 - (b.y - a.y) * k, y: (a.y + b.y) / 2 + (b.x - a.x) * k }
  return { c, r: gap(a, c), from: Math.atan2(a.y - c.y, a.x - c.x), sweep }
}
export const lengthOf = (p: Piece) => {
  const o = roundOf(p)
  return o ? Math.abs(o.sweep) * o.r : gap(p.a, p.b)
}
/** Điểm ở tỉ lệ t (0 đến 1) dọc theo nét. */
export function along(p: Piece, t: number): Flat {
  const o = roundOf(p)
  if (!o) return { x: p.a.x + (p.b.x - p.a.x) * t, y: p.a.y + (p.b.y - p.a.y) * t }
  const angle = o.from + o.sweep * t
  return { x: o.c.x + o.r * Math.cos(angle), y: o.c.y + o.r * Math.sin(angle) }
}
/** Tỉ lệ dọc theo nét của một điểm nằm trên đường chứa nét; ngoài khoảng 0..1 là ngoài nét. */
export function where(p: Piece, q: Flat): number {
  const o = roundOf(p)
  if (!o) {
    const [dx, dy] = [p.b.x - p.a.x, p.b.y - p.a.y]
    return ((q.x - p.a.x) * dx + (q.y - p.a.y) * dy) / (dx * dx + dy * dy)
  }
  let turn = (Math.atan2(q.y - o.c.y, q.x - o.c.x) - o.from) * Math.sign(o.sweep)
  turn = ((turn % TURN) + TURN) % TURN
  const size = Math.abs(o.sweep)
  // Hơi trước điểm đầu thì tính là âm, không phải gần đủ một vòng.
  if (turn > size + (TURN - size) / 2) turn -= TURN
  return turn / size
}
export function cut(p: Piece, t0: number, t1: number): Piece {
  return { a: along(p, t0), b: along(p, t1), bulge: p.bulge && Math.tan((Math.atan(p.bulge) * (t1 - t0))) }
}
const boxOf = (p: Piece) => {
  const o = roundOf(p)
  const pad = o ? o.r - o.r * Math.cos(Math.min(Math.abs(o.sweep) / 2, Math.PI)) : 0
  return { x0: Math.min(p.a.x, p.b.x) - pad, x1: Math.max(p.a.x, p.b.x) + pad, y0: Math.min(p.a.y, p.b.y) - pad, y1: Math.max(p.a.y, p.b.y) + pad }
}

/** Giao của hai đường thẳng hoặc đường tròn chứa hai nét. */
function crossings(p: Piece, q: Piece, tol: number): Flat[] {
  const [o, u] = [roundOf(p), roundOf(q)]
  if (o && u) {
    const d = gap(o.c, u.c)
    if (d < tol || d > o.r + u.r + tol || d < Math.abs(o.r - u.r) - tol) return []
    const m = (d * d + o.r * o.r - u.r * u.r) / (2 * d)
    const h = Math.sqrt(Math.max(0, o.r * o.r - m * m))
    const [ex, ey] = [(u.c.x - o.c.x) / d, (u.c.y - o.c.y) / d]
    return [h, -h].map(s => ({ x: o.c.x + ex * m - ey * s, y: o.c.y + ey * m + ex * s }))
  }
  if (o || u) {
    const [circle, line] = o ? [o, q] : [u!, p]
    const size = gap(line.a, line.b)
    const [ex, ey] = [(line.b.x - line.a.x) / size, (line.b.y - line.a.y) / size]
    const m = (circle.c.x - line.a.x) * ex + (circle.c.y - line.a.y) * ey
    const off = Math.abs((circle.c.x - line.a.x) * ey - (circle.c.y - line.a.y) * ex)
    if (off > circle.r + tol) return []
    const h = Math.sqrt(Math.max(0, circle.r * circle.r - off * off))
    return [m + h, m - h].map(s => ({ x: line.a.x + ex * s, y: line.a.y + ey * s }))
  }
  const [dx, dy, ex, ey] = [p.b.x - p.a.x, p.b.y - p.a.y, q.b.x - q.a.x, q.b.y - q.a.y]
  const det = dx * ey - dy * ex
  if (Math.abs(det) < 1e-12 * Math.hypot(dx, dy) * Math.hypot(ex, ey)) return []
  const t = ((q.a.x - p.a.x) * ey - (q.a.y - p.a.y) * ex) / det
  return [{ x: p.a.x + dx * t, y: p.a.y + dy * t }]
}

/** Các tỉ lệ dọc theo `p` mà nét `q` cắt qua. Hai nét nằm đè lên nhau thì không tính. */
export function meets(p: Piece, q: Piece, tol: number): number[] {
  const [m, n] = [tol / lengthOf(p), tol / lengthOf(q)]
  if (!Number.isFinite(m) || !Number.isFinite(n)) return []
  return crossings(p, q, tol).flatMap(s => {
    const [t, u] = [where(p, s), where(q, s)]
    return t < -m || t > 1 + m || u < -n || u > 1 + n ? [] : [Math.min(1, Math.max(0, t))]
  })
}

/** Chia mọi nét tại chỗ gặp nhau. */
function split(pieces: Piece[], tol: number): Piece[] {
  const list = pieces.filter(p => lengthOf(p) > tol).map(p => ({ p, box: boxOf(p), size: lengthOf(p), at: [0, 1] }))
  list.sort((a, b) => a.box.x0 - b.box.x0)
  for (let i = 0; i < list.length; i++) {
    const one = list[i]
    for (let j = i + 1; j < list.length && list[j].box.x0 <= one.box.x1 + tol; j++) {
      const two = list[j]
      if (two.box.y0 > one.box.y1 + tol || two.box.y1 < one.box.y0 - tol) continue
      // Đầu mút chạm vào nét kia (kể cả hai nét nằm đè lên nhau) cũng là chỗ chia.
      const spots = [...crossings(one.p, two.p, tol), one.p.a, one.p.b, two.p.a, two.p.b]
      for (const s of spots) {
        const [t, u] = [where(one.p, s), where(two.p, s)]
        const [m, n] = [tol / one.size, tol / two.size]
        if (t < -m || t > 1 + m || u < -n || u > 1 + n || gap(along(one.p, t), s) > tol || gap(along(two.p, u), s) > tol) continue
        one.at.push(Math.min(1, Math.max(0, t)))
        two.at.push(Math.min(1, Math.max(0, u)))
      }
    }
  }
  return list.flatMap(({ p, size, at }) => {
    const stops = at.sort((a, b) => a - b).filter((t, i, all) => !i || (t - all[i - 1]) * size > tol)
    if (stops.length > 1 && (1 - stops[stops.length - 1]) * size <= tol) stops[stops.length - 1] = 1
    return stops.slice(1).map((t, i) => cut(p, stops[i], t))
  })
}

const areaOf = (loop: Corner[]) =>
  loop.reduce((sum, p, i) => {
    const q = loop[(i + 1) % loop.length]
    const piece = { a: p, b: q, bulge: p.bulge }
    const o = roundOf(piece)
    return sum + (p.x * q.y - q.x * p.y) / 2 + (o ? (o.r * o.r * (o.sweep - Math.sin(o.sweep))) / 2 : 0)
  }, 0)

/** Chỗ tia từ `at` cắt một nét, tính bằng khoảng cách dọc tia. */
const RAY = { x: Math.cos(0.0137), y: Math.sin(0.0137) }
function hits(at: Flat, p: Piece, far: number): number[] {
  const ray = { a: at, b: { x: at.x + RAY.x * far, y: at.y + RAY.y * far }, bulge: 0 }
  return crossings(ray, p, 0)
    .filter(s => {
      const t = where(p, s)
      return t >= 0 && t < 1
    })
    .map(s => (s.x - at.x) * RAY.x + (s.y - at.y) * RAY.y)
    .filter(d => d > 0)
}
const edges = (loop: Corner[]): Piece[] => loop.map((p, i) => ({ a: p, b: loop[(i + 1) % loop.length], bulge: p.bulge }))
export const inside = (at: Flat, loop: Corner[]) => {
  const far = 1 + 2 * Math.max(...loop.map(p => gap(p, at)))
  return edges(loop).reduce((n, p) => n + new Set(hits(at, p, far)).size, 0) % 2 === 1
}

export const findRegion = (pieces: Piece[], at: Flat) => mapRegions(pieces)(at)

/** Chuẩn bị một lần rồi hỏi được nhiều điểm, đủ nhanh để chạy theo con trỏ. */
export function mapRegions(pieces: Piece[]): (at: Flat) => Region | undefined {
  const all = pieces.flatMap(p => [p.a, p.b])
  if (!all.length) return () => undefined
  const size = Math.max(...bounds(all))
  const tol = Math.max(size * 1e-7, 1e-9)
  const parts = split(pieces, tol)

  // Gộp các đầu mút trùng nhau thành đỉnh.
  const nodes: Flat[] = []
  const grid = new Map<string, number[]>()
  const near = 4 * tol
  const nodeOf = (p: Flat) => {
    const [i, j] = [Math.floor(p.x / near), Math.floor(p.y / near)]
    for (let u = i - 1; u <= i + 1; u++) for (let v = j - 1; v <= j + 1; v++) for (const n of grid.get(`${u},${v}`) ?? []) if (gap(nodes[n], p) <= near) return n
    const key = `${i},${j}`
    grid.set(key, [...(grid.get(key) ?? []), nodes.length])
    return nodes.push(p) - 1
  }
  const seen = new Set<string>()
  let halves: Half[] = []
  for (const p of parts) {
    const [from, to] = [nodeOf(p.a), nodeOf(p.b)]
    const mid = along(p, 0.5)
    // Hai nét nằm đè lên nhau chỉ tính một.
    const key = `${Math.min(from, to)},${Math.max(from, to)},${nodeOf(mid)}`
    if (seen.has(key) || (from === to && !p.bulge)) continue
    seen.add(key)
    const one = { from, to, piece: p, angle: 0 } as Half
    const two = { from: to, to: from, piece: flip(p), angle: 0, twin: one } as Half
    one.twin = two
    halves.push(one, two)
  }

  // Bỏ dần các nét cụt.
  for (let before = -1; before !== halves.length; ) {
    before = halves.length
    const degree = new Map<number, number>()
    for (const h of halves) degree.set(h.from, (degree.get(h.from) ?? 0) + 1)
    halves = halves.filter(h => degree.get(h.from)! > 1 && degree.get(h.to)! > 1)
  }

  const around = new Map<number, Half[]>()
  for (const h of halves) around.set(h.from, [...(around.get(h.from) ?? []), h])
  for (const list of around.values()) {
    // Nhìn hướng ở một đoạn ngắn để phân biệt được các cung tiếp xúc nhau.
    const step = 0.01 * Math.min(...list.map(h => lengthOf(h.piece)))
    for (const h of list) {
      const p = along(h.piece, step / lengthOf(h.piece))
      h.angle = Math.atan2(p.y - h.piece.a.y, p.x - h.piece.a.x)
    }
    list.sort((a, b) => a.angle - b.angle)
    // Đi vào bằng nét nào thì ra bằng nét kế bên theo chiều kim đồng hồ: vùng luôn nằm bên trái.
    list.forEach((h, i) => (h.twin.next = list[(i + list.length - 1) % list.length]))
  }
  const trace = (start: Half) => {
    const loop: Half[] = []
    for (let h = start; loop.length <= halves.length; h = h.next!) {
      loop.push(h)
      if (h.next === start) return loop
    }
    return undefined
  }
  const corners = (loop: Half[]): Corner[] => loop.map(h => ({ x: h.piece.a.x, y: h.piece.a.y, bulge: h.piece.bulge }))

  return at => {
    const far = size + gap(at, all[0]) * 2 + 1
    const facing = halves
      .flatMap(h => hits(at, h.piece, far).map(d => ({ h, d })))
      .filter(({ h, d }) => {
        // Chỉ giữ nửa cạnh có điểm chỉ nằm bên trái.
        const o = roundOf(h.piece)
        const s = { x: at.x + RAY.x * d, y: at.y + RAY.y * d }
        const dir = o ? { x: -(s.y - o.c.y) * Math.sign(o.sweep), y: (s.x - o.c.x) * Math.sign(o.sweep) } : { x: h.piece.b.x - h.piece.a.x, y: h.piece.b.y - h.piece.a.y }
        return dir.x * -RAY.y - dir.y * -RAY.x > 0
      })
      .sort((a, b) => a.d - b.d)
    const tried = new Set<Half>()
    for (const { h } of facing) {
      if (tried.has(h)) continue
      const loop = trace(h)
      if (!loop) continue
      loop.forEach(e => tried.add(e))
      const outer = corners(loop)
      if (areaOf(outer) <= 0 || !inside(at, outer)) continue
      return { outer, islands: islands(loop, outer) }
    }
    return undefined
  }

  /** Các cụm nét rời nằm trong vùng, lấy đường bao ngoài cùng của từng cụm. */
  function islands(edge: Half[], outer: Corner[]): Corner[][] {
    const used = new Set(edge.map(h => h.from))
    const spread = (from: number) => {
      const group = new Set([from])
      const queue = [from]
      while (queue.length) for (const h of around.get(queue.pop()!)!) if (!group.has(h.to)) group.add(h.to), queue.push(h.to)
      return group
    }
    const done = spread(edge[0].from)
    const found: { loop: Corner[]; area: number }[] = []
    for (const n of around.keys()) {
      if (done.has(n) || used.has(n)) continue
      const group = spread(n)
      group.forEach(m => done.add(m))
      if (!inside(nodes[n], outer)) continue
      const past = new Set<Half>()
      let best: { loop: Corner[]; area: number } | undefined
      for (const m of group) {
        for (const h of around.get(m)!) {
          if (past.has(h)) continue
          const loop = trace(h)
          if (!loop) continue
          loop.forEach(e => past.add(e))
          const c = corners(loop)
          const area = areaOf(c)
          if (area < 0 && (!best || area < best.area)) best = { loop: c, area }
        }
      }
      if (best) found.push(best)
    }
    // Cụm nằm lồng trong cụm khác không phải là lỗ của vùng này.
    return found.filter(f => !found.some(g => g !== f && inside(f.loop[0], g.loop))).map(f => f.loop)
  }
}

function bounds(points: Flat[]) {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const p of points) {
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  return [x1 - x0, y1 - y0]
}

/** Bỏ các đỉnh nằm giữa một đoạn thẳng hoặc giữa một cung. */
export function tidy(loop: Corner[]): Corner[] {
  const out: Piece[] = []
  const size = Math.max(...bounds(loop))
  const joined = (p: Piece, q: Piece): Piece | undefined => {
    const [o, u] = [roundOf(p), roundOf(q)]
    if (!o !== !u) return undefined
    if (o && u) {
      const sweep = o.sweep + u.sweep
      return gap(o.c, u.c) < size * 1e-7 && Math.abs(o.r - u.r) < size * 1e-7 && o.sweep * u.sweep > 0 && Math.abs(sweep) < 1.5 * Math.PI ? { a: p.a, b: q.b, bulge: Math.tan(sweep / 4) } : undefined
    }
    const t = where({ a: p.a, b: q.b, bulge: 0 }, p.b)
    return t > 0 && t < 1 && gap(along({ a: p.a, b: q.b, bulge: 0 }, t), p.b) < size * 1e-7 ? { a: p.a, b: q.b, bulge: 0 } : undefined
  }
  for (const e of edges(loop)) {
    const both = out.length ? joined(out[out.length - 1], e) : undefined
    if (both) out[out.length - 1] = both
    else out.push(e)
  }
  if (out.length > 2) {
    const both = joined(out[out.length - 1], out[0])
    if (both) out.splice(0, 1, both), out.pop()
  }
  return out.map(p => ({ x: p.a.x, y: p.a.y, bulge: p.bulge }))
}
