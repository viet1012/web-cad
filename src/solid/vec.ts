export type Vec = readonly [number, number, number]

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
export const len = (a: Vec) => Math.hypot(a[0], a[1], a[2])
export const unit = (a: Vec): Vec => mul(a, 1 / (len(a) || 1))
export const gap = (a: Vec, b: Vec) => len(sub(a, b))
export const neg = (a: Vec): Vec => mul(a, -1)

/** Một vectơ đơn vị bất kỳ vuông góc với n. */
export function anyNormalTo(n: Vec): Vec {
  const a: Vec = Math.abs(n[0]) < 0.9 * len(n) ? [1, 0, 0] : [0, 1, 0]
  return unit(sub(a, mul(n, dot(a, n) / dot(n, n))))
}

/** Phép biến hình: ba cột của ma trận 3x3 rồi tới phần dời. */
export interface Motion {
  x: Vec
  y: Vec
  z: Vec
  t: Vec
}
export const turn = (m: Motion, v: Vec): Vec => add(add(mul(m.x, v[0]), mul(m.y, v[1])), mul(m.z, v[2]))
export const move = (m: Motion, p: Vec): Vec => add(turn(m, p), m.t)
export const isMirror = (m: Motion) => dot(cross(m.x, m.y), m.z) < 0

/** Hệ số phóng đều; undefined nếu phép biến hình làm méo hình. */
export function uniformScale(m: Motion): number | undefined {
  const s = len(m.x)
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, s * s)
  const ok =
    s > 0 && near(len(m.y) * s, s * s) && near(len(m.z) * s, s * s) && near(dot(m.x, m.y), 0) && near(dot(m.x, m.z), 0) && near(dot(m.y, m.z), 0)
  return ok ? s : undefined
}
