import { alongAxis, type Ray } from '../solid/aim.ts'
import { add, cross, dot, mul, sub, unit, type Vec } from '../solid/vec.ts'

/** Đường gióng: đi qua một điểm, theo một hướng, dài vô tận về hai phía. */
export interface Path {
  origin: Vec
  dir: Vec
  /** Tên hiện cạnh con trỏ, ví dụ Endpoint hay Polar. */
  name: string
}
export interface Sight {
  ray: Ray
  mouse: readonly [number, number]
  project: (p: Vec) => readonly [number, number]
  /** Con trỏ cách đường gióng bao nhiêu pixel thì dính vào. */
  reach: number
}
export interface Followed {
  point: Vec
  on: Path[]
}

const gapTo = (s: Sight, p: Vec, [x, y] = s.mouse) => {
  const [a, b] = s.project(p)
  return Math.hypot(a - x, b - y)
}

/** Chỗ hai đường gióng cắt nhau, lấy trên đường thứ nhất. */
export function meet(a: Path, b: Path): Vec | undefined {
  const n = cross(a.dir, b.dir)
  const size = dot(n, n)
  if (size < 1e-8) return undefined
  return add(a.origin, mul(a.dir, dot(cross(sub(b.origin, a.origin), b.dir), n) / size))
}

/** Hướng 0, 90 độ theo hệ trục đang dùng, thêm các góc Polar nếu có. */
export function directions(x: Vec, y: Vec, step = 90): Vec[] {
  const angles = new Set([0, 90])
  if (step > 0) for (let i = 1; i * step < 180 - 1e-9; i++) angles.add(i * step)
  return [...angles].map(a => {
    if (a === 0) return x
    if (a === 90) return y
    const r = (a * Math.PI) / 180
    return unit(add(mul(x, Math.cos(r)), mul(y, Math.sin(r))))
  })
}

/** Quay hướng của đường gióng về phía điểm đang chỉ. */
export const facing = (p: Path, point: Vec): Path => (dot(sub(point, p.origin), p.dir) < 0 ? { ...p, dir: mul(p.dir, -1) } : p)

/**
 * Tìm chỗ con trỏ dính vào: giao của hai đường gióng nếu ở gần, không thì đường gần nhất.
 * `held` là đường Ortho đang khoá con trỏ: khi đó chỉ được dừng trên chính nó.
 */
export function follow(paths: Path[], s: Sight, held?: Path): Followed | undefined {
  const onHeld = held && closest(held, s)
  const from = onHeld ? s.project(onHeld) : s.mouse
  // Quá sát điểm gốc thì đường nào cũng gần, không đoán được hướng.
  const open = paths.filter(p => gapTo(s, p.origin) > s.reach)
  if (held) {
    if (!onHeld) return undefined
    let best: Followed | undefined
    let least = s.reach
    for (const p of open) {
      const at = meet(held, p)
      const gap = at ? gapTo(s, at, from) : Infinity
      if (gap < least && gapTo(s, at!, s.project(held.origin)) > 1) [least, best] = [gap, { point: at!, on: [facing(held, at!), facing(p, at!)] }]
    }
    return best ?? { point: onHeld, on: [facing(held, onHeld)] }
  }
  const near = open
    .map(path => ({ path, at: closest(path, s) }))
    .flatMap(({ path, at }) => (at ? [{ path, at, gap: gapTo(s, at) }] : []))
    .filter(n => n.gap <= s.reach)
    .sort((a, b) => a.gap - b.gap)
    .slice(0, 8)
  let best: Followed | undefined
  let least = s.reach * 1.5
  near.forEach((a, i) => {
    for (const b of near.slice(i + 1)) {
      const at = meet(a.path, b.path)
      const gap = at ? gapTo(s, at) : Infinity
      if (gap < least && gapTo(s, at!, s.project(a.path.origin)) > 1 && gapTo(s, at!, s.project(b.path.origin)) > 1) {
        ;[least, best] = [gap, { point: at!, on: [facing(a.path, at!), facing(b.path, at!)] }]
      }
    }
  })
  return best ?? (near.length ? { point: near[0].at, on: [facing(near[0].path, near[0].at)] } : undefined)
}

function closest(p: Path, s: Sight): Vec | undefined {
  const t = alongAxis(s.ray, p.origin, p.dir)
  return t === undefined ? undefined : add(p.origin, mul(p.dir, t))
}

/** Làm tròn về mắt lưới gần nhất. */
export const toGrid = (v: number, step: number) => Math.round(v / step) * step

/** Bước lưới vẽ ra màn hình: nhân 5 dần cho tới khi các vạch đủ thưa. */
export function gridStep(unitSize: number, pixels: number, least = 8): number {
  let step = unitSize
  if (!(unitSize > 0) || !(pixels > 0)) return 0
  while (step * pixels < least) step *= 5
  return step
}

export const middle = (a: Vec, b: Vec): Vec => mul(add(a, b), 0.5)

/** Lấy các trục nêu tên từ điểm đầu, các trục còn lại từ điểm sau (point filters). */
export const blend = (axes: string, a: Vec, b: Vec): Vec => [0, 1, 2].map(i => (axes.includes('XYZ'[i]) ? a : b)[i]) as unknown as Vec

/** Góc của một hướng so với trục X của hệ trục đang dùng, từ 0 đến dưới 360 độ. */
export function angleOf(dir: Vec, x: Vec, y: Vec): number {
  const a = (Math.atan2(dot(dir, y), dot(dir, x)) * 180) / Math.PI
  return Math.round(((a + 360) % 360) * 100) / 100 % 360
}

/** Đường tròn hoặc cung tròn. */
export interface Round {
  center: Vec
  normal: Vec
  radius: number
}
/** Hai điểm của đường tròn nằm trên đường thẳng từ `from` qua tâm; điểm gần `from` hơn đứng trước. */
export function acrossRound({ center, normal, radius }: Round, from: Vec): Vec[] {
  const out = flatten(sub(from, center), normal)
  if (dot(out, out) < 1e-20) return []
  const u = unit(out)
  return [add(center, mul(u, radius)), add(center, mul(u, -radius))]
}
/**
 * Hai tiếp điểm kẻ từ `from`; rỗng khi điểm đó nằm trong đường tròn.
 * Hàm của thư viện luôn trả về rỗng với đường tròn đủ vòng.
 */
export function tangents({ center, normal, radius }: Round, from: Vec): Vec[] {
  const out = flatten(sub(from, center), normal)
  const far = Math.hypot(...out)
  if (far <= radius || far < 1e-12) return []
  const u = unit(out)
  const v = cross(unit(normal), u)
  const along = radius / far
  const side = Math.sqrt(1 - along * along)
  return [1, -1].map(sign => add(center, mul(add(mul(u, along), mul(v, sign * side)), radius)))
}
const flatten = (v: Vec, normal: Vec): Vec => {
  const n = unit(normal)
  return sub(v, mul(n, dot(v, n)))
}
