import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDb3dPolyline, AcDbArc, AcDbCircle, AcDbEllipse, AcDbLine, AcDbPolyline, AcDbSpline, AcDbText, AcGeMatrix3d, AcGePoint2d } from '@mlightcad/data-model'

import { edgePoints, facesOf } from '../src/solid/brep.ts'
import { installSolids, solidEntity } from '../src/solid/entity.ts'
import { pathFrom, pathStart, profilesFrom, withHoles } from '../src/solid/profile.ts'
import { gap, type Vec } from '../src/solid/vec.ts'
import { kernel, make, mass, sheet, circle, polygon } from './solidHelpers.ts'

installSolids()
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} khác ${b}`)
const p = (x: number, y: number, z = 0) => ({ x, y, z })
const line = (a: number[], b: number[]) => new AcDbLine(p(a[0], a[1], a[2]), p(b[0], b[1], b[2]))
function pline(points: number[][], closed = true) {
  const e = new AcDbPolyline()
  points.forEach(([x, y, bulge], i) => e.addVertexAt(i, new AcGePoint2d(x, y), bulge ?? 0))
  e.closed = closed
  return e
}
const up = (list: Parameters<typeof profilesFrom>[0], h = 10) => {
  const found = profilesFrom(list)
  assert.equal(found.open.length + found.other.length, 0)
  return found.profiles.map(f => make({ op: 'extrude', profiles: [f.brep], vector: f.normal.map(n => n * h) as unknown as Vec })[0])
}
const volumes = (list: Parameters<typeof profilesFrom>[0], h = 10) => up(list, h).map(b => mass(b).volume)

test('đường tròn, elip, polyline có cung', () => {
  near(volumes([new AcDbCircle(p(5, 5, 3), 10)])[0], Math.PI * 1000)
  near(volumes([new AcDbEllipse(p(1, 2, 0), { x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, 10, 4, 0, Math.PI * 2)])[0], Math.PI * 400)
  // Hình viên thuốc: chữ nhật 40x20 và hai nửa hình tròn, vẽ xuôi rồi vẽ ngược.
  near(volumes([pline([[0, 0], [40, 0, 1], [40, 20], [0, 20, 1]])])[0], (800 + Math.PI * 100) * 10)
  near(volumes([pline([[0, 20, -1], [0, 0], [40, 0], [40, 20]].reverse().map(([x, y], i) => [x, y, i % 2 ? 0 : -1]))])[0], (800 + Math.PI * 100) * 10)
  // Cung lõm và đỉnh trùng nhau.
  near(volumes([pline([[0, 0], [40, 0, -0.5], [40, 20], [40, 20], [0, 20]])])[0], (800 - segmentArea(20, 0.5)) * 10)
})
function segmentArea(chord: number, bulge: number) {
  const a = 4 * Math.atan(bulge)
  const r = (chord * (1 + bulge * bulge)) / (4 * bulge)
  return (r * r * (a - Math.sin(a))) / 2
}

test('nhiều đoạn rời nối thành hình kín, vẽ lộn xộn', () => {
  const parts = [
    line([40, 0], [0, 0]),
    new AcDbArc(p(40, 10), 10, -Math.PI / 2, Math.PI / 2),
    line([0, 20], [40, 20]),
    line([0, 20, 0], [0, 0, 0])
  ]
  near(volumes(parts)[0], (800 + (Math.PI * 100) / 2) * 10)
  assert.equal(profilesFrom(parts.slice(0, 3)).open.length, 3)
  assert.equal(profilesFrom([...parts, new AcDbCircle(p(200, 0), 5)]).profiles.length, 2)
  assert.equal(profilesFrom([new AcDbText()]).other.length, 1)
})

test('spline kín và spline nối với đoạn thẳng', () => {
  const s = new AcDbSpline([p(0, 0), p(10, 25), p(30, -5), p(40, 0)], [0, 0, 0, 0, 1, 1, 1, 1])
  const [b] = up([s, line([40, 0], [40, -30]), line([40, -30], [0, -30]), line([0, -30], [0, 0])])
  assert.ok(facesOf(b).some(f => f.surface.kind === 'nurbs'))
  // Diện tích dưới đường Bezier tính bằng tích phân số.
  let area = 0
  const at = (t: number) => [0, 1].map(k => 3 * (1 - t) ** 2 * t * [10, 25][k] + 3 * (1 - t) * t * t * [30, -5][k] + t ** 3 * [40, 0][k])
  for (let i = 0; i < 20000; i++) {
    const [a, c] = [at(i / 20000), at((i + 1) / 20000)]
    area += ((a[1] + c[1]) / 2) * (c[0] - a[0])
  }
  near(mass(b).volume, (1200 + area) * 10, 1e-5)
})

test('hình nằm nghiêng trong không gian, REGION có lỗ', () => {
  const tilt = new AcGeMatrix3d().makeRotationX(Math.PI / 2)
  const wall = pline([[0, 0], [30, 0], [30, 20, 0.3], [0, 20]])
  const flat = volumes([wall])[0]
  const up2 = wall.clone() as AcDbPolyline
  up2.transformBy(tilt)
  near(volumes([up2])[0], flat)
  const [f] = profilesFrom([up2]).profiles
  near(Math.abs(f.normal[1]), 1)
  const loop = new AcDb3dPolyline(0 as never, [p(0, 0, 0), p(0, 10, 0), p(0, 10, 10), p(0, 0, 10)], true)
  near(volumes([loop])[0], 1000)
  assert.throws(() => profilesFrom([new AcDb3dPolyline(0 as never, [p(0, 0, 0), p(10, 0, 0), p(10, 10, 5), p(0, 10, 0)], true)]), /one plane/)
  const region = solidEntity(sheet(polygon([[0, 0, 0], [50, 0, 0], [50, 30, 0], [0, 30, 0]]), circle([25, 15, 0], 10)))
  near(volumes([region])[0], (1500 - Math.PI * 100) * 10)
})

test('đường dẫn: hướng ở điểm đầu, tự xếp thứ tự các đoạn', () => {
  const path = pathFrom([new AcDbArc(p(0, 10), 10, -Math.PI / 2, 0), line([10, 30], [10, 10]), line([-20, 0], [0, 0])])
  assert.equal(path.length, 3)
  const ends = [path[0].from.at, path[2].to.at].map(v => v[0]).sort((a, b) => a - b)
  assert.deepEqual(ends, [-20, 10])
  for (const [i, e] of path.entries()) if (i) assert.ok(gap(edgePoints(path[i - 1]).at(-1)!, edgePoints(e)[0]) < 1e-9)
  for (const one of [path, pathFrom([new AcDbArc(p(0, 0), 10, 0.3, 2)]), pathFrom([new AcDbSpline([p(0, 0), p(10, 25), p(30, -5), p(40, 0)], [0, 0, 0, 0, 1, 1, 1, 1])])]) {
    const { at, dir } = pathStart(one)
    const next = edgePoints(one[0], 1e-4)[1]
    const chord = [0, 1, 2].map(k => next[k] - at[k])
    const size = Math.hypot(...chord)
    assert.ok(chord.reduce((s, c, k) => s + (c / size) * dir[k], 0) > 0.99)
  }
  assert.throws(() => pathFrom([line([0, 0], [1, 0]), line([5, 5], [6, 6])]), /one connected/)
  // Ống uốn cong: thể tích bằng tiết diện nhân chiều dài đường tâm.
  const tube = sheet(polygon([[-20, -2, -2], [-20, 2, -2], [-20, 2, 2], [-20, -2, 2]]))
  tube.lumps[0][0][0].surface = { kind: 'plane', at: [-20, 0, 0], normal: [1, 0, 0], u: [0, 1, 0] }
  const [t] = kernel({ op: 'sweep', profile: tube, path: pathStart(path).at[0] === -20 ? path : pathFrom([line([-20, 0], [0, 0]), new AcDbArc(p(0, 10), 10, -Math.PI / 2, 0), line([10, 10], [10, 30])]) }).solids!
  near(mass(t.brep).volume, 16 * (20 + (Math.PI * 10) / 2 + 20), 1e-4)
})

test('đường kín nằm trong đường khác thành lỗ của mặt cắt', () => {
  const ring = (z: number, r = 20) => [new AcDbCircle(p(0, 0, z), r), new AcDbCircle(p(0, 0, z), 10)]
  const { profiles } = profilesFrom([...ring(0), ...ring(50), new AcDbCircle(p(0, 0, 50), 5), new AcDbCircle(p(100, 0), 3)])
  const found = withHoles(profiles)
  assert.deepEqual(found.map(f => f.sources.length).sort(), [1, 1, 2, 2])
  const [a, b] = found.filter(f => f.sources.length === 2)
  near(mass(make({ op: 'loft', sections: [a.brep, b.brep], ruled: true })[0]).volume, Math.PI * 300 * 50, 1e-3)
  // Hai đường cắt nhau không phải là lỗ.
  assert.equal(withHoles(profilesFrom([new AcDbCircle(p(0, 0), 10), new AcDbCircle(p(8, 0), 5)]).profiles).length, 2)
})
