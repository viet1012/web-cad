import { fmt, INFO, type Info, need, only, pickScale, type Point, Sheet, tapDrill, type Tol } from './sheet.ts'

/** Lỗ trên tấm, tâm tính từ góc dưới bên trái. */
export interface PlateHole {
  x: number
  y: number
  D?: number
  M?: number
  /** Bỏ trống là lỗ suốt. */
  depth?: number
  /** Lỗ bậc ở mặt trước. */
  cbore?: { D: number; depth: number }
}
export interface Plate extends Info {
  W: number
  H: number
  T: number
  /** Bo góc, hoặc vát góc. */
  R?: number
  C?: number
  holes?: PlateHole[]
  tolW?: Tol
  tolH?: Tol
  tolT?: Tol
}

const label = (h: PlateHole, n: number) =>
  `${n > 1 ? `${n}-` : ''}${h.M ? `M${h.M}` : `%%c${fmt(h.D!)}`} ${h.depth === undefined ? 'THRU' : `DP ${fmt(h.depth)}`}${h.cbore ? `, %%c${fmt(h.cbore.D)} DP ${fmt(h.cbore.depth)}` : ''}`

/** Tấm chữ nhật có lỗ. Hình chiếu đứng W × H, hình chiếu cạnh nhìn từ phải đặt bên phải; mặt trước quay sang trái. */
export function drawPlate(o: Plate): Sheet {
  only('scad.plate', o, ['W', 'H', 'T', 'R', 'C', 'holes', 'tolW', 'tolH', 'tolT', ...INFO])
  need('tấm', { W: o.W, H: o.H, T: o.T })
  const { W, H, T } = o
  const corner = o.R || o.C || 0
  if (o.R && o.C) throw new Error('Góc tấm chỉ bo R hoặc vát C, không dùng cả hai.')
  if (corner < 0 || corner * 2 >= Math.min(W, H)) throw new Error(`Góc ${o.R ? 'R' : 'C'}${corner} quá lớn so với tấm ${W} × ${H}.`)
  const holes = o.holes ?? []
  const wide = (h: PlateHole) => Math.max(h.D ?? h.M!, h.cbore?.D ?? 0) / 2
  holes.forEach((h, i) => {
    const what = `lỗ ${i + 1}`
    only(what, h, ['x', 'y', 'D', 'M', 'depth', 'cbore'])
    need(what, { x: h.x, y: h.y, ...(h.M === undefined ? { D: h.D } : { M: h.M }), ...(h.depth === undefined ? {} : { depth: h.depth }), ...(h.cbore ? { 'cbore.D': h.cbore.D, 'cbore.depth': h.cbore.depth } : {}) })
    const r = wide(h)
    if (h.x - r <= 0 || h.x + r >= W || h.y - r <= 0 || h.y + r >= H) throw new Error(`Lỗ ${i + 1} tại (${h.x}, ${h.y}) vượt ra ngoài tấm ${W} × ${H}.`)
    if ((h.depth ?? 0) > T || (h.cbore && (h.cbore.depth >= T || h.cbore.D <= (h.D ?? h.M!)))) throw new Error(`Chiều sâu hoặc lỗ bậc của lỗ ${i + 1} không hợp lệ với tấm dày ${T}.`)
    const hit = holes.findIndex((g, j) => j < i && Math.hypot(g.x - h.x, g.y - h.y) <= r + wide(g))
    if (hit >= 0) throw new Error(`Lỗ ${hit + 1} và lỗ ${i + 1} chồng lên nhau.`)
  })

  const k = pickScale(W + T, H)
  const s = new Sheet(k)

  // ---- Hình chiếu đứng
  if (o.R) {
    const R = o.R
    s.line([R, 0], [W - R, 0])
    s.line([W, R], [W, H - R])
    s.line([W - R, H], [R, H])
    s.line([0, H - R], [0, R])
    s.arc([R, R], R, 180, 270)
    s.arc([W - R, R], R, 270, 0)
    s.arc([W - R, H - R], R, 0, 90)
    s.arc([R, H - R], R, 90, 180)
  } else if (o.C) {
    const C = o.C
    s.poly([[C, 0], [W - C, 0], [W, C], [W, H - C], [W - C, H], [C, H], [0, H - C], [0, C]])
  } else s.poly([[0, 0], [W, 0], [W, H], [0, H]])
  if (corner) s.leader([W - corner * (o.R ? 1 - Math.SQRT1_2 : 0.5), corner * (o.R ? 1 - Math.SQRT1_2 : 0.5)], [W + 5 * k, -6 * k], `4-${o.R ? 'R' : 'C'}${fmt(corner)}`)
  const groups = new Map<string, PlateHole[]>()
  holes.forEach((h, i) => {
    const c: Point = [h.x, h.y]
    const id = s.circle(c, (h.D ?? h.M!) / 2)
    s.check(`Lỗ ${i + 1}: ${h.M ? 'M' : 'Ø'}${fmt(h.D ?? h.M!)}`, 'radius', id, (h.D ?? h.M!) / 2)
    if (h.M) s.circle(c, tapDrill(h.M) / 2)
    if (h.cbore) s.circle(c, h.cbore.D / 2)
    s.cross(c, wide(h) - 1.5 * k > 0 ? wide(h) - 1.5 * k : 0)
    const key = label(h, 1)
    groups.set(key, [...(groups.get(key) ?? []), h])
  })
  // Nhãn đặt ở chỗ đầu tiên không chạm lỗ và nhãn khác; hết chỗ thì vẫn ghi để không thiếu thông tin.
  const used: { x0: number; x1: number; y0: number; y1: number }[] = holes.map(h => ({ x0: h.x - wide(h), x1: h.x + wide(h), y0: h.y - wide(h), y1: h.y + wide(h) }))
  let far = W
  for (const list of groups.values()) {
    const text = label(list[0], list.length)
    const spots = [4, 9, 15, 25].flatMap(gap => [...list].sort((a, b) => b.x + b.y - a.x - a.y).flatMap(h => ([[1, -1], [1, 1], [-1, -1], [-1, 1]] as const).map(([sx, sy]) => {
      const r = wide(h)
      const tip: Point = [h.x + sx * r * Math.SQRT1_2, h.y + sy * r * Math.SQRT1_2]
      const elbow: Point = [h.x + sx * (r + gap * k), h.y + sy * (r + gap * k)]
      const [a, b] = s.shelf(tip, elbow, text)
      return { tip, elbow, box: { x0: a, x1: b, y0: elbow[1] - k, y1: elbow[1] + 4.5 * k } }
    })))
    const free = ({ box }: (typeof spots)[number]) => box.x0 > 0 && box.y0 > 0 && box.y1 < H && !used.some(u => u.x0 < box.x1 && u.x1 > box.x0 && u.y0 < box.y1 && u.y1 > box.y0)
    const spot = spots.find(p => free(p) && p.box.x1 < W) ?? spots.find(free) ?? spots[0]
    used.push(spot.box)
    far = Math.max(far, spot.box.x1)
    s.leader(spot.tip, spot.elbow, text)
  }

  // ---- Hình chiếu cạnh
  const x0 = Math.max(W + 35 * k, far + 10 * k)
  s.poly([[x0, 0], [x0 + T, 0], [x0 + T, H], [x0, H]])
  if (corner) for (const y of [corner, H - corner]) if (o.C) s.line([x0, y], [x0 + T, y])
  const rows = new Set<string>()
  for (const h of holes) {
    const key = `${h.y} ${label(h, 1)}`
    if (rows.has(key)) continue
    rows.add(key)
    const r = (h.D ?? h.M!) / 2
    const from = x0 + (h.cbore?.depth ?? 0)
    const to = x0 + (h.depth ?? T)
    for (const sign of [1, -1]) {
      if (to > from) s.line([from, h.y + sign * r], [to, h.y + sign * r], 'HIDDEN')
      if (h.M && to > from) s.line([from, h.y + (sign * tapDrill(h.M)) / 2], [to, h.y + (sign * tapDrill(h.M)) / 2], 'HIDDEN')
      if (h.cbore) s.line([x0, h.y + (sign * h.cbore.D) / 2], [from, h.y + (sign * h.cbore.D) / 2], 'HIDDEN')
    }
    if (to < x0 + T) s.line([to, h.y - r], [to, h.y + r], 'HIDDEN')
    if (h.cbore) s.line([from, h.y - h.cbore.D / 2], [from, h.y + h.cbore.D / 2], 'HIDDEN')
    s.line([x0 - 3 * k, h.y], [x0 + T + 3 * k, h.y], 'CENTER')
  }

  // ---- Kích thước
  const chain = (values: number[], draw: (a: number, b: number) => void) => {
    const list = [0, ...[...new Set(values)].sort((a, b) => a - b)]
    for (let i = 1; i < list.length; i++) draw(list[i - 1], list[i])
  }
  chain(holes.map(h => h.x), (a, b) => s.dim([a, H], [b, H], H + 10 * k, false, b - a))
  chain(holes.map(h => h.y), (a, b) => s.dim([0, a], [0, b], -10 * k, true, b - a))
  s.dim([0, corner], [W, corner], -14 * k, false, W, '', o.tolW)
  s.dim([corner, 0], [corner, H], holes.length ? -20 * k : -10 * k, true, H, '', o.tolH)
  s.dim([x0, 0], [x0 + T, 0], -14 * k, false, T, '', o.tolT)

  s.footer(o)
  return s
}
