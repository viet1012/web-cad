import type { Surface } from './brep.ts'
import { add, dot, len, mul, sub, unit, type Vec } from './vec.ts'

/** Mặt tròn xoay đơn giản. Bán kính ở độ cao h dọc theo trục là at0 + slope·h. */
export interface Round {
  kind: 'cylinder' | 'cone' | 'sphere'
  at: Vec
  axis: Vec
  radius: number
  at0: number
  slope: number
  /** Mặt ngoài của trụ đặc (true) hay thành lỗ (false). */
  convex: boolean
}

export function roundOf(s: Surface, reversed: boolean): Round | undefined {
  if (s.kind === 'sphere') {
    const radius = Math.abs(s.radius)
    return { kind: 'sphere', at: s.center, axis: s.pole, radius, at0: radius, slope: 0, convex: s.radius > 0 !== reversed }
  }
  if (s.kind !== 'cone' || Math.abs(s.ratio - 1) > 1e-9) return undefined
  const radius = len(s.major)
  const slope = Math.abs(s.sin) < 1e-11 ? 0 : s.sin / s.cos
  return { kind: slope ? 'cone' : 'cylinder', at: s.center, axis: s.normal, radius, at0: radius, slope, convex: s.cos > 0 !== reversed }
}

/** Dời mặt đi một đoạn vuông góc với nó; dương là đi ra khỏi phần vật liệu. */
export function offsetRound(r: Round, distance: number): Round | undefined {
  const d = (r.convex ? distance : -distance) * Math.hypot(1, r.slope)
  const radius = r.radius + d
  return radius > 1e-9 ? { ...r, radius, at0: radius } : undefined
}

/** Hướng đi ra khỏi vật liệu tại một điểm trên mặt. */
export function outwardAt(r: Round, p: Vec): Vec {
  const d = sub(p, r.at)
  const h = dot(d, r.axis)
  const flat = sub(d, mul(r.axis, h))
  const out = r.kind === 'sphere' ? unit(d) : unit(sub(unit(flat), mul(r.axis, r.slope)))
  return r.convex ? out : mul(out, -1)
}

/** Đưa một điểm ở gần (như điểm trên lưới tam giác) về đúng trên mặt. */
export function ontoRound(r: Round, p: Vec): Vec {
  const d = sub(p, r.at)
  if (r.kind === 'sphere') return add(r.at, mul(unit(d), r.radius))
  const h = dot(d, r.axis)
  const foot = mul(r.axis, h)
  return add(add(r.at, foot), mul(unit(sub(d, foot)), r.at0 + r.slope * h))
}

/** Điểm p có nằm trên mặt không. */
export function onRound(r: Round, p: Vec, tol: number) {
  const d = sub(p, r.at)
  const h = dot(d, r.axis)
  const far = r.kind === 'sphere' ? len(d) - r.radius : len(sub(d, mul(r.axis, h))) - (r.at0 + r.slope * h)
  return Math.abs(far) <= tol
}
