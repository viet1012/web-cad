import { fmt, type Gdt, INFO, type Info, need, only, pickScale, type Point, Sheet, tapDrill, type Tol } from './sheet.ts'

/** Một đoạn trụ, kể từ trái sang phải. */
export interface Step {
  D: number
  /** Bỏ trống ở nhiều nhất một đoạn khi đã có chiều dài tổng. */
  L?: number
  /** Bán kính góc lượn ở vai nối với đoạn đứng trước: cung nằm trong phần dài của đoạn nhỏ, vai giữ nguyên chỗ. */
  R?: number
  /** Cung nối kiểu mũi punch: cung ăn vào đoạn to, đoạn nhỏ thẳng đủ chiều dài L. */
  blendR?: number
  tolD?: Tol
  tolL?: Tol
}
/** Lỗ dọc tâm. */
export interface Bore {
  D?: number
  /** Ren hệ mét, thay cho D. */
  M?: number
  /** Bỏ trống là lỗ suốt. */
  depth?: number
  from?: 'left' | 'right'
  chamfer?: number
  tol?: Tol
  tolDepth?: Tol
}
export interface Round extends Info {
  D?: number
  L?: number
  steps?: Step[]
  tolD?: Tol
  tolL?: Tol
  /** Vát mép ngoài hai đầu. */
  chamfer?: number
  bores?: Bore[]
  /** Lỗ ngang vuông góc trục; x tính từ mặt trái, hoặc fromRight tính từ mặt phải. */
  cross?: { D: number; x?: number; fromRight?: number }[]
  /** Nhóm lỗ dọc trục chia đều trên một vòng tròn. */
  boltCircle?: { n: number; D?: number; M?: number; pcd: number; startDeg?: number }
  gdt?: Gdt[]
  datumTop?: string
}

/** Một đoạn lòng lỗ đã gộp. */
interface Hollow {
  x0: number
  x1: number
  r: number
  M?: number
  tol?: Tol
}

const EPS = 1e-6

/** Chiều dài cung nối giữa hai bán kính. */
const blend = (big: number, small: number, R: number) => {
  const h = big - small
  return h >= R ? R : Math.sqrt(2 * R * h - h * h)
}

function readSteps(o: Round): { list: (Step & { L: number })[]; total: number; free: number } {
  if (!o.steps?.length) {
    need('chi tiết tròn', { D: o.D, L: o.L })
    return { list: [{ D: o.D!, L: o.L!, tolD: o.tolD }], total: o.L!, free: 0 }
  }
  if (o.D !== undefined) throw new Error('Dùng D và L, hoặc dùng steps, không dùng cả D và steps.')
  o.steps.forEach((s, i) => {
    only(`steps[${i}]`, s, ['D', 'L', 'R', 'blendR', 'tolD', 'tolL'])
    need(`đoạn ${i + 1}`, { D: s.D, ...(s.L === undefined ? {} : { L: s.L }) })
  })
  const open = o.steps.flatMap((s, i) => (s.L === undefined ? [i] : []))
  if (open.length > 1 || (open.length && o.L === undefined)) need('các đoạn', Object.fromEntries([...open.map(i => [`L của đoạn ${i + 1} (Ø${o.steps![i].D})`, undefined]), ...(o.L === undefined ? [['L tổng', undefined]] : [])]))
  const known = o.steps.reduce((a, s) => a + (s.L ?? 0), 0)
  const total = o.L ?? known
  if (open.length ? total - known <= EPS : Math.abs(total - known) > 1e-3) throw new Error(`Tổng chiều dài các đoạn là ${fmt(known)}, không khớp L=${fmt(total)}.`)
  const list = o.steps.map(s => ({ ...s, L: s.L ?? total - known }))
  const longest = list.reduce((best, s, i) => (s.L > list[best].L ? i : best), 0)
  return { list, total, free: open[0] ?? longest }
}

/** Gộp các lỗ khoan từ hai đầu thành một biên dạng: chỗ chồng nhau lấy lỗ lớn nhất. */
function readBores(list: Bore[], L: number) {
  const holes = list.map((b, i) => {
    only(`bores[${i}]`, b, ['D', 'M', 'depth', 'from', 'chamfer', 'tol', 'tolDepth'])
    need(`lỗ ${i + 1}`, b.M === undefined ? { D: b.D } : { M: b.M })
    if (b.depth !== undefined) need(`lỗ ${i + 1}`, { depth: b.depth })
    if ((b.depth ?? 0) > L + EPS) throw new Error(`Lỗ ${i + 1} sâu ${b.depth} hơn chiều dài chi tiết ${fmt(L)}.`)
    const right = b.from === 'right'
    const depth = b.depth ?? L
    return { ...b, right, through: depth > L - EPS, x0: right ? L - depth : 0, x1: right ? L : depth, r: (b.D ?? b.M!) / 2 }
  })
  const cuts = [...new Set(holes.flatMap(h => [h.x0, h.x1]))].sort((a, b) => a - b)
  const hollows: Hollow[] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [x0, x1] = [cuts[i], cuts[i + 1]]
    if (x1 - x0 < EPS) continue
    const top = holes.filter(h => h.x0 < x1 - EPS && h.x1 > x0 + EPS).sort((a, b) => b.r - a.r)[0]
    if (!top) continue
    const last = hollows[hollows.length - 1]
    if (last && last.x1 === x0 && last.r === top.r && last.M === top.M) last.x1 = x1
    else hollows.push({ x0, x1, r: top.r, M: top.M, tol: top.tol })
  }
  // Hai lỗ khoan từ hai đầu gặp nhau thì chỉ ghi chiều sâu một bên, ghi cả hai là thừa.
  const met = (h: (typeof holes)[number], i: number) => holes.some((g, j) => j > i && !g.through && g.right !== h.right && Math.abs(g.right ? g.x0 - h.x1 : h.x0 - g.x1) < EPS)
  const depths = holes.filter((h, i) => !h.through && !met(h, i)).map(h => ({ right: h.right, depth: h.depth!, tol: h.tolDepth }))
  const chamfers = { left: Math.max(0, ...holes.filter(h => h.x0 === 0).map(h => h.chamfer ?? 0)), right: Math.max(0, ...holes.filter(h => h.x1 > L - EPS).map(h => h.chamfer ?? 0)) }
  return { hollows, depths, chamfers }
}

/**
 * Chi tiết tròn xoay: trụ, trụ có đầu, trụ nhiều bậc, ống, mặt bích. Hình chiếu đứng nằm ngang, hình nhìn từ đầu phải
 * đặt bên phải (góc chiếu thứ ba). Mặt trái của chi tiết nằm ở (0, 0).
 * `k`: cỡ chữ theo tờ có sẵn. `bare`: không kèm ghi chú và bảng tên, vì tờ đã có.
 */
export function drawRound(o: Round, { k = 0, bare = false } = {}): Sheet {
  only('scad.round', o, ['D', 'L', 'steps', 'tolD', 'tolL', 'chamfer', 'bores', 'cross', 'boltCircle', 'gdt', 'datumTop', ...INFO])
  const { list: steps, total: L, free } = readSteps(o)
  const { hollows, depths, chamfers } = readBores(o.bores ?? [], L)
  const starts = steps.map((_, i) => steps.slice(0, i).reduce((a, s) => a + s.L, 0))
  const Rmax = Math.max(...steps.map(s => s.D)) / 2
  const C = o.chamfer ?? 0
  const first = steps[0]
  const last = steps[steps.length - 1]
  k ||= pickScale(L + 2 * Rmax, 2 * Rmax)
  const s = new Sheet(k)

  // Phần thẳng còn lại của từng đoạn sau khi trừ cung nối và vát mép.
  const flat = steps.map((step, i) => ({ x0: starts[i], x1: starts[i] + step.L }))
  flat[0].x0 += C
  flat[flat.length - 1].x1 -= C
  const joints = steps.slice(1).map((step, n) => {
    const i = n + 1
    const [a, b] = [steps[i - 1].D / 2, step.D / 2]
    const x = starts[i]
    if (step.R && step.blendR) throw new Error(`Đoạn ${i + 1} chỉ dùng R hoặc blendR.`)
    const R = step.R || step.blendR || 0
    if (Math.abs(a - b) < EPS) throw new Error(`Đoạn ${i} và đoạn ${i + 1} cùng Ø${fmt(step.D)}: gộp lại thành một đoạn.`)
    const w = R > 0 ? blend(Math.max(a, b), Math.min(a, b), R) : 0
    // Đoạn nhỏ nằm bên nào, và cung ăn vào đoạn nào.
    const dir = a > b ? -1 : 1
    if ((a > b) === !step.R) flat[i - 1].x1 -= w
    else flat[i].x0 += w
    // Cung đi từ vai (shoulder) tới chỗ tiếp tuyến với đoạn nhỏ (x).
    return { x: step.R ? x - dir * w : x, shoulder: step.R ? x : x + dir * w, dir, big: Math.max(a, b), small: Math.min(a, b), R, w }
  })
  if (C < 0 || C >= Math.min(first.D, last.D) / 2) throw new Error(`Vát mép C${C} quá lớn so với đường kính.`)
  flat.forEach((f, i) => {
    if (f.x1 - f.x0 < -EPS) throw new Error(`Đoạn ${i + 1} (Ø${fmt(steps[i].D)}, dài ${fmt(steps[i].L)}) quá ngắn cho cung nối hoặc vát mép, thiếu ${fmt(f.x0 - f.x1)} mm.`)
  })
  for (const h of hollows) steps.forEach((step, i) => {
    if (h.x0 < starts[i] + step.L - EPS && h.x1 > starts[i] + EPS && h.r > step.D / 2 - EPS) throw new Error(`Lỗ Ø${fmt(2 * h.r)} lớn hơn thân Ø${fmt(step.D)}.`)
  })
  if (hollows.length && first.D / 2 - C < (hollows[0].x0 === 0 ? hollows[0].r + chamfers.left : 0) + EPS) throw new Error('Vát mép ngoài và lỗ chạm nhau ở đầu trái.')
  const end = hollows[hollows.length - 1]
  if (end && last.D / 2 - C < (end.x1 > L - EPS ? end.r + chamfers.right : 0) + EPS) throw new Error('Vát mép ngoài và lỗ chạm nhau ở đầu phải.')

  // ---- Đường bao hình chiếu đứng
  const edge = (x: number, r: number) => s.line([x, -r], [x, r])
  if (joints.every(j => !j.R)) {
    const upper: Point[] = []
    steps.forEach((step, i) => {
      const r = step.D / 2
      if (i === 0 && C) upper.push([0, r - C])
      upper.push([flat[i].x0, r], [flat[i].x1, r])
      if (i === steps.length - 1 && C) upper.push([L, r - C])
    })
    s.poly([...upper, ...upper.map(([x, y]): Point => [x, -y]).reverse()])
  } else {
    s.line([0, C - first.D / 2], [0, first.D / 2 - C])
    s.line([L, C - last.D / 2], [L, last.D / 2 - C])
    for (const sign of [1, -1]) {
      if (C) {
        s.line([0, sign * (first.D / 2 - C)], [C, (sign * first.D) / 2])
        s.line([L - C, (sign * last.D) / 2], [L, sign * (last.D / 2 - C)])
      }
      flat.forEach((f, i) => f.x1 - f.x0 > EPS && s.line([f.x0, (sign * steps[i].D) / 2], [f.x1, (sign * steps[i].D) / 2]))
      for (const j of joints.filter(j => j.R)) {
        // Tâm cung nằm ngang chỗ bắt đầu đoạn nhỏ nên cung tiếp tuyến với đoạn nhỏ.
        const { small, dir } = j
        const lift = Math.min(0, j.big - small - j.R)
        const far = (Math.atan2(sign * lift, dir * j.w) * 180) / Math.PI
        const near = sign > 0 ? 270 : 90
        const [a, b] = (dir < 0) === sign > 0 ? [far, near] : [near, far]
        s.arc([j.x, sign * (small + j.R)], j.R, (a + 720) % 360, (b + 720) % 360)
      }
    }
  }
  for (const j of joints) edge(j.shoulder, j.big)
  if (C) {
    edge(C, first.D / 2)
    edge(L - C, last.D / 2)
  }
  s.line([-3 * k, 0], [L + 3 * k, 0], 'CENTER')

  // ---- Lỗ dọc tâm: nét khuất
  hollows.forEach((h, i) => {
    const x0 = h.x0 + (h.x0 === 0 ? chamfers.left : 0)
    const x1 = h.x1 - (h.x1 > L - EPS ? chamfers.right : 0)
    for (const sign of [1, -1]) {
      s.line([x0, sign * h.r], [x1, sign * h.r], 'HIDDEN')
      if (h.M) s.line([x0, (sign * tapDrill(h.M)) / 2], [x1, (sign * tapDrill(h.M)) / 2], 'HIDDEN')
      if (x0 > h.x0) s.line([0, sign * (h.r + chamfers.left)], [x0, sign * h.r], 'HIDDEN')
      if (x1 < h.x1) s.line([x1, sign * h.r], [L, sign * (h.r + chamfers.right)], 'HIDDEN')
    }
    const next = hollows[i + 1]
    if (x0 > EPS) s.line([x0, -h.r], [x0, h.r], 'HIDDEN')
    if (x1 < L - EPS) s.line([x1, -Math.max(h.r, next?.x0 === h.x1 ? next.r : 0)], [x1, Math.max(h.r, next?.x0 === h.x1 ? next.r : 0)], 'HIDDEN')
  })

  // ---- Hình chiếu cạnh, nhìn từ đầu phải
  const boreAt = (side: 'left' | 'right') => hollows.filter(h => (side === 'left' ? h.x0 === 0 && !(h.x1 > L - EPS) : h.x1 > L - EPS && h.x0 !== 0))
  const through = hollows.length === 1 && hollows[0].x0 === 0 && hollows[0].x1 > L - EPS
  const rightDims = boreAt('right').length + (steps.length > 1 ? 1 : 0)
  const cx = L + (rightDims * 10 + 30) * k + Rmax
  const seen = new Set<string>()
  const ring = (r: number, hidden: boolean) => {
    const id = fmt(r)
    if (seen.has(id)) return undefined
    seen.add(id)
    return s.circle([cx, 0], r, hidden ? 'HIDDEN' : 'OUTLINE')
  }
  let cover = 0
  for (let i = steps.length - 1; i >= 0; i--) {
    const r = steps[i].D / 2
    if (i === steps.length - 1 && C) ring(r - C, false)
    const id = ring(r, r <= cover)
    if (id) s.check(`Ø${fmt(steps[i].D)} (hình chiếu cạnh)`, 'radius', id, r)
    if (i === 0 && C && r > cover) ring(r - C, true)
    cover = Math.max(cover, r)
  }
  let hole = Infinity
  for (const h of [...hollows].reverse()) {
    const open = h.x1 > L - EPS || hole < Infinity
    const visible = open && h.r < hole
    if (visible && h.x1 > L - EPS && chamfers.right) ring(h.r + chamfers.right, false)
    const id = ring(h.r, !visible)
    if (id) s.check(`${h.M ? 'M' : 'Ø'}${fmt(2 * h.r)} (hình chiếu cạnh)`, 'radius', id, h.r)
    if (h.M) ring(tapDrill(h.M) / 2, !visible)
    // Lỗ bị phần đặc chắn thì những lỗ phía sau đều khuất.
    hole = visible ? h.r : 0
  }
  s.cross([cx, 0], Rmax)

  // ---- Lỗ chia đều trên vòng tròn
  let top = 0
  if (o.boltCircle) {
    const b = o.boltCircle
    only('boltCircle', b, ['n', 'D', 'M', 'pcd', 'startDeg'])
    need('nhóm lỗ', { n: b.n, pcd: b.pcd, ...(b.M === undefined ? { D: b.D } : { M: b.M }) })
    const d = b.D ?? b.M!
    const [inner, outer] = [(b.pcd - d) / 2, (b.pcd + d) / 2]
    const at = steps.flatMap((step, i) => (step.D / 2 > outer ? [i] : []))
    if (!at.length) throw new Error(`Vòng lỗ PCD ${b.pcd} với lỗ Ø${d} vượt ra ngoài Ø${fmt(2 * Rmax)}.`)
    if (at.some((i, n) => n && i !== at[n - 1] + 1)) throw new Error('Vòng lỗ đi qua hai vành tách rời nhau: hãy vẽ riêng.')
    const [x0, x1] = [starts[at[0]], starts[at[at.length - 1]] + steps[at[at.length - 1]].L]
    if (hollows.some(h => h.x1 > x0 + EPS && h.x0 < x1 - EPS && h.r > inner)) throw new Error('Vòng lỗ chạm vào lỗ tâm.')
    if (b.n > 1 && b.pcd * Math.sin(Math.PI / b.n) <= d) throw new Error(`${b.n} lỗ Ø${d} trên PCD ${b.pcd} chồng lên nhau.`)
    for (const sign of [1, -1]) {
      for (const r of [inner, outer]) s.line([x0, sign * r], [x1, sign * r], 'HIDDEN')
      s.line([x0 - 3 * k, (sign * b.pcd) / 2], [x1 + 3 * k, (sign * b.pcd) / 2], 'CENTER')
    }
    s.circle([cx, 0], b.pcd / 2, 'CENTER')
    const points = Array.from({ length: b.n }, (_, i): Point => {
      const a = (((b.startDeg ?? 90) + (360 * i) / b.n) * Math.PI) / 180
      return [cx + (b.pcd / 2) * Math.cos(a), (b.pcd / 2) * Math.sin(a)]
    })
    for (const p of points) {
      s.circle(p, d / 2)
      if (b.M) s.circle(p, tapDrill(b.M) / 2)
    }
    const right = points.reduce((a, p) => (p[0] + p[1] > a[0] + a[1] ? p : a))
    s.leader([right[0] + (d / 2) * Math.SQRT1_2, right[1] + (d / 2) * Math.SQRT1_2], [cx + Rmax + 5 * k, Rmax + 5 * k], `${b.n}-${b.M ? `M${b.M}` : `%%c${fmt(d)}`} PCD ${fmt(b.pcd)}`)
  }

  // ---- Kích thước chiều dài, dưới hình
  let below = -Rmax - 10 * k
  if (steps.length > 1) {
    steps.forEach((step, i) => i !== free && s.dim([starts[i], -step.D / 2], [starts[i] + step.L, -step.D / 2], below, false, step.L, '', step.tolL))
    below -= 10 * k
  }
  s.dim([0, C - first.D / 2], [L, C - last.D / 2], below, false, L, '', o.tolL)

  // ---- Đường kính
  let left = -10 * k
  let right = L + 10 * k
  const bore = (h: Hollow, x: number, from: number) => s.dim([from, -h.r], [from, h.r], x, true, 2 * h.r, h.M ? 'M' : '%%c', h.tol)
  for (const h of through ? hollows : boreAt('left')) {
    bore(h, left, chamfers.left)
    left -= 10 * k
  }
  for (const h of boreAt('right')) {
    bore(h, right, L - chamfers.right)
    right += 10 * k
  }
  const middle = hollows.filter(h => h.x0 !== 0 && !(h.x1 > L - EPS))
  for (const h of middle) bore(h, h.x0 + (h.x1 - h.x0) / 3, h.x0 + (h.x1 - h.x0) / 3)
  if (steps.length === 1) s.dim([cx - Rmax, 0], [cx + Rmax, 0], -Rmax - 10 * k, false, first.D, '%%c', first.tolD)
  else steps.forEach((step, i) => {
    const r = step.D / 2
    const at = i === 0 ? left : i === steps.length - 1 ? right : flat[i].x0 + (flat[i].x1 - flat[i].x0) * (middle.length ? 0.7 : 0.5)
    const x = i === 0 ? C : i === steps.length - 1 ? L - C : at
    s.dim([x, -r], [x, r], at, true, step.D, '%%c', step.tolD)
  })

  // ---- Chiều sâu lỗ và vị trí lỗ ngang, trên hình
  const above = () => Rmax + (10 + 10 * top++) * k
  for (const d of depths) s.dim([d.right ? L - d.depth : 0, Rmax], [d.right ? L : d.depth, Rmax], above(), false, d.depth, '', d.tol)
  o.cross?.forEach((c, i) => {
    only(`cross[${i}]`, c, ['D', 'x', 'fromRight'])
    need(`lỗ ngang ${i + 1}`, { D: c.D, ...(c.fromRight === undefined ? { x: c.x } : { fromRight: c.fromRight }) })
    const x = c.fromRight === undefined ? c.x! : L - c.fromRight
    if (!steps.some((step, n) => x - c.D / 2 > starts[n] - EPS && x + c.D / 2 < starts[n] + step.L + EPS && c.D < step.D)) throw new Error(`Lỗ ngang Ø${c.D} tại x=${fmt(x)} không nằm gọn trong một đoạn thân.`)
    const id = s.circle([x, 0], c.D / 2)
    s.check(`Ø${c.D} (lỗ ngang)`, 'radius', id, c.D / 2)
    s.line([x, -c.D / 2 - 2 * k], [x, c.D / 2 + 2 * k], 'CENTER')
    if (c.fromRight === undefined) s.dim([0, Rmax], [x, Rmax], above(), false, x)
    else s.dim([x, Rmax], [L, Rmax], above(), false, c.fromRight)
    s.leader([x - (c.D / 2) * Math.SQRT1_2, (-c.D / 2) * Math.SQRT1_2], [x - 4 * k, -steps.find((step, n) => x < starts[n] + step.L)!.D / 2 - 6 * k], `%%c${fmt(c.D)}`)
  })
  joints.filter(j => j.R).forEach(j => {
    const { small, dir } = j
    // Điểm giữa cung.
    const half = Math.atan2(Math.min(0, j.big - small - j.R), j.w)
    const a = (half - Math.PI / 2) / 2
    s.leader([j.x + dir * j.R * Math.cos(a), small + j.R + j.R * Math.sin(a)], [j.x + (depths.some(d => d.right) ? -6 : 6) * k, Rmax + 5 * k], `R${fmt(j.R)}`)
  })
  if (C) s.leader([L - C / 2, C / 2 - last.D / 2], [L + 5 * k, -last.D / 2 - 5 * k], `2-C${fmt(C)}`)
  if (through && chamfers.left && chamfers.left === chamfers.right) s.leader([L - chamfers.right / 2, hollows[0].r + chamfers.right / 2], [L + 6 * k, hollows[0].r + 6 * k], `2-C${fmt(chamfers.right)}`)
  else {
    if (chamfers.left) s.leader([chamfers.left / 2, hollows[0].r + chamfers.left / 2], [-6 * k, Rmax + 5 * k], `C${fmt(chamfers.left)}`)
    if (chamfers.right) s.leader([L - chamfers.right / 2, end.r + chamfers.right / 2], [L + 6 * k, Rmax + 5 * k], `C${fmt(chamfers.right)}`)
  }

  // ---- Dung sai hình học
  let stack = 0
  for (const g of o.gdt ?? []) {
    if (g.at === 'bore' && hollows.length) {
      const [x, y] = s.frame(-50 * k, Rmax + 8 * k, g)
      s.line([x, y], [-10 * k, y], 'DIM')
      s.line([-10 * k, y], [-10 * k, hollows[0].r], 'DIM')
    } else if (g.at === 'left_face') {
      const [x, y] = s.frame(-50 * k, below - 14 * k, g)
      s.line([x, y], [0, y], 'DIM')
      s.line([0, y], [0, C - first.D / 2], 'DIM')
      if (g.note) s.text(g.note, -50 * k, y - 5 * k, 2.5)
    } else {
      const y = -Rmax - 24 * k - 5 * k * stack
      const [x] = s.frame(cx - Rmax - 12 * k, y, g)
      if (!stack++) s.line([x, y + 2.5 * k], [cx + Rmax, -Rmax - 10 * k], 'DIM')
    }
  }
  if (o.datumTop) s.datum(starts[free] + steps[free].L * 0.65, steps[free].D / 2, o.datumTop)

  if (!bare) s.footer(o)
  return s
}
