import { AcDbMLeader } from '@mlightcad/data-model'

import { add, dot, gap, len, mul, sub, unit, type Vec } from '../solid/vec.ts'

const vec = (p: { x: number; y: number; z?: number }): Vec => [p.x, p.y, p.z ?? 0]

/** Điểm nối giữa đường dẫn và phần chữ; đây là điểm đem đi xếp thẳng hàng. */
export function landingOf(m: AcDbMLeader): Vec | undefined {
  const p = m.leaders[0]?.lastLeaderLinePoint ?? m.leaders[0]?.landingPoint ?? m.landingPoint
  return p && vec(p)
}
/** Đỉnh cuối của đường dẫn, ngay trước điểm nối. */
export function bendOf(m: AcDbMLeader): Vec | undefined {
  const land = landingOf(m)
  const list = m.leaders[0]?.leaderLines[0]?.vertices.map(vec) ?? []
  return land && list.reverse().find(p => gap(p, land) > 1e-9)
}

/** Dời chữ cho điểm nối tới đúng chỗ; đầu mũi tên đứng yên. */
export function moveLanding(m: AcDbMLeader, to: Vec) {
  // Khi chữ đổi sang bên kia mũi tên, thư viện lật đoạn nối nên phải dời bù thêm.
  for (let i = 0; i < 4; i++) {
    const from = landingOf(m)
    const last = m.subGetGripPoints().length - 1
    if (!from || last < 0) return false
    const [x, y, z] = sub(to, from)
    if (Math.hypot(x, y, z) < 1e-9 * Math.max(1, len(to))) return true
    m.subMoveGripPointsAt([last], { x, y, z })
  }
  return true
}

/** Xếp lên đường thẳng qua `base`, giữ khoảng cách sẵn có dọc theo đường đó. */
export const onLine = (points: Vec[], base: Vec, dir: Vec): Vec[] => points.map(p => add(base, mul(unit(dir), dot(sub(p, base), unit(dir)))))

const ranked = (points: Vec[], dir: Vec) => points.map((p, i) => [dot(p, dir), i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i)

/** Rải đều giữa hai điểm, giữ thứ tự dọc theo đường. */
export function spread(points: Vec[], a: Vec, b: Vec): Vec[] {
  const out = [...points]
  ranked(points, sub(b, a)).forEach((at, i, all) => (out[at] = add(a, mul(sub(b, a), all.length > 1 ? i / (all.length - 1) : 0))))
  return out
}
/** Cách nhau đúng `step` dọc theo hướng; chú dẫn mốc đứng yên. */
export function spaced(points: Vec[], anchor: number, dir: Vec, step: number): Vec[] {
  const order = ranked(points, dir)
  const mid = order.indexOf(anchor)
  const out = [...points]
  order.forEach((at, i) => (out[at] = add(points[anchor], mul(unit(dir), (i - mid) * step))))
  return out
}
/** Điểm nối mới để đoạn cuối của đường dẫn song song với đoạn mốc, độ dài gần như cũ. */
export function parallel(bend: Vec, land: Vec, along: Vec): Vec {
  const d = unit(along)
  const reach = dot(sub(land, bend), d)
  return add(bend, mul(d, reach > gap(land, bend) * 0.1 ? reach : gap(land, bend)))
}
