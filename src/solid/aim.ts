import { type Brep, curvePoint, type Edge, edgePoints, edgeRange, edgesOf } from './brep.ts'
import type { Mesh } from './kernelOps.ts'
import { add, cross, dot, len, mul, sub, unit, type Vec } from './vec.ts'

/** Tia nhìn từ mắt qua một điểm trên màn hình. */
export interface Ray {
  at: Vec
  dir: Vec
}

export function planeHit(r: Ray, through: Vec, normal: Vec): Vec | undefined {
  const d = dot(r.dir, normal)
  if (Math.abs(d) < 0.02) return undefined
  return add(r.at, mul(r.dir, dot(sub(through, r.at), normal) / d))
}

/** Độ cao dọc theo trục gần với tia nhất; undefined khi nhìn gần như dọc theo trục. */
export function alongAxis(r: Ray, at: Vec, axis: Vec): number | undefined {
  const b = dot(r.dir, axis)
  const d = 1 - b * b
  if (d < 0.01) return undefined
  const w = sub(at, r.at)
  return (b * dot(r.dir, w) - dot(axis, w)) / d
}

export function faceHit(r: Ray, mesh: Mesh): { face: number; far: number } | undefined {
  let best: { face: number; far: number } | undefined
  mesh.faces.forEach(({ points, triangles }, face) => {
    for (const [i, j, k] of triangles) {
      const a = points[i]
      const [u, v] = [sub(points[j], a), sub(points[k], a)]
      const h = cross(r.dir, v)
      const det = dot(u, h)
      if (Math.abs(det) < 1e-14) continue
      const s = sub(r.at, a)
      const x = dot(s, h) / det
      const q = cross(s, u)
      const y = dot(r.dir, q) / det
      if (x < -1e-9 || y < -1e-9 || x + y > 1 + 1e-9) continue
      const far = dot(v, q) / det
      if (!best || far < best.far) best = { face, far }
    }
  })
  return best
}

/** Khoảng cách dọc tia tới một hộp bao, undefined nếu tia không chạm. */
export function boxHit(r: Ray, min: Vec, max: Vec): number | undefined {
  let [near, far] = [-Infinity, Infinity]
  const slack = 1e-6 * Math.max(1, ...max.map((v, i) => v - min[i]))
  for (let i = 0; i < 3; i++) {
    const [low, high] = [min[i] - slack - r.at[i], max[i] + slack - r.at[i]]
    if (Math.abs(r.dir[i]) < 1e-12) {
      if (low > 0 || high < 0) return undefined
      continue
    }
    const [a, b] = [low / r.dir[i], high / r.dir[i]]
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
  }
  return near <= far ? near : undefined
}

/** Một điểm nằm sâu trong mặt, dùng để chỉ mặt đó cho nhân 3D. */
export function insideFace(face: Mesh['faces'][0]): Vec {
  const [a, b, c] = largest(face)
  return mul(add(a, add(b, c)), 1 / 3)
}

/** Hướng của mặt tại đúng điểm mà insideFace trả về. */
export function normalOf(face: Mesh['faces'][0]): Vec {
  const [a, b, c] = largest(face)
  return unit(cross(sub(b, a), sub(c, a)))
}

function largest({ points, triangles }: Mesh['faces'][0]) {
  let best = triangles[0]
  let size = -1
  for (const t of triangles) {
    const area = len(cross(sub(points[t[1]], points[t[0]]), sub(points[t[2]], points[t[0]])))
    if (area > size) [size, best] = [area, t]
  }
  return best.map(i => points[i])
}

export function middleOf(e: Edge): Vec {
  const [a, b] = edgeRange(e)
  return curvePoint(e.curve!, (a + b) / 2)
}

type Flat = readonly [number, number]
/** Cạnh hiện gần con trỏ nhất; nhiều cạnh trùng nhau trên màn hình thì lấy cạnh ở phía trước. */
export function nearestEdge(b: Brep, project: (p: Vec) => Flat, ray: Ray, p: Flat, reach: number): Edge | undefined {
  let best: { e: Edge; gap: number; far: number } | undefined
  for (const e of edgesOf(b)) {
    if (!e.curve) continue
    const line = edgePoints(e)
    const flat = line.map(project)
    for (let i = 1; i < line.length; i++) {
      const [a, c] = [flat[i - 1], flat[i]]
      const [dx, dy] = [c[0] - a[0], c[1] - a[1]]
      const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
      const gap = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])
      if (gap > reach) continue
      const far = dot(sub(add(line[i - 1], mul(sub(line[i], line[i - 1]), t)), ray.at), ray.dir)
      const better = !best || gap < best.gap - 2 || (gap < best.gap + 2 && far < best.far - 1e-9)
      if (better) best = { e, gap, far }
    }
  }
  return best?.e
}

/** Hệ trục vuông góc có z theo hướng cho trước, y cố gắng hướng lên. */
export function frameAlong(z: Vec, at: Vec) {
  const up: Vec = Math.abs(z[2]) > 1 - 1e-9 ? [0, 1, 0] : [0, 0, 1]
  const y = unit(sub(up, mul(z, dot(up, z))))
  return { x: cross(y, z), y, z, t: at }
}
