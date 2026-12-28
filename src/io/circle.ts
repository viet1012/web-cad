import type { Point } from './scanAlign.ts'

export interface Circle {
  x: number
  y: number
  r: number
}

/** Đường tròn khớp nhất với các điểm (Kåsa). */
export function fitCircle(points: Point[]): Circle | undefined {
  const n = points.length
  const [mx, my] = [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n]
  let [uu, uv, vv, uz, vz, z] = [0, 0, 0, 0, 0, 0]
  for (const [x, y] of points) {
    const [u, v] = [x - mx, y - my]
    const q = u * u + v * v
    uu += u * u; uv += u * v; vv += v * v; uz += u * q; vz += v * q; z += q
  }
  const det = 2 * (uu * vv - uv * uv)
  if (Math.abs(det) < 1e-9) return
  const [a, b] = [(uz * vv - vz * uv) / det, (vz * uu - uz * uv) / det]
  return { x: mx + a, y: my + b, r: Math.sqrt(a * a + b * b + z / n) }
}
