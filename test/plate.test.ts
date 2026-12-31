import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbArc, AcDbCircle, AcDbEllipse, type AcDbEntity, AcDbLine, AcDbPolyline, AcDbRegion, AcDbSpline, AcGeMatrix3d, AcGePoint2d, AcGePoint3d, AcGeVector3d } from '@mlightcad/data-model'

import { piecesOf } from '../src/commands/curves.ts'
import { findRegion } from '../src/commands/region.ts'
import { brepOf, installSolids, plateIn, solidEntity } from '../src/solid/entity.ts'
import { crossesItself, plateOf } from '../src/solid/plate.ts'
import { regionsFrom } from '../src/solid/profile.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'
import { circle, make, mass, polygon, sheet } from './solidHelpers.ts'

installSolids()
const near = (a: number, b: number, tol = 1e-7) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} khác ${b}`)
const rect = (x0: number, y0: number, x1: number, y1: number, z = 0) => sheet(polygon([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]))
const poly = (points: [number, number, number?][], closed = true) => {
  const p = new AcDbPolyline()
  points.forEach(([x, y, bulge = 0], i) => p.addVertexAt(i, new AcGePoint2d(x, y), bulge))
  p.closed = closed
  return p
}

test('diện tích, chu vi, trọng tâm, mô men quán tính', () => {
  const r = plateOf(rect(10, 20, 40, 60))
  near(r.area, 1200)
  near(r.perimeter, 140)
  assert.deepEqual(r.center.map(v => Math.round(v * 1e6) / 1e6), [25, 40, 0])
  near(r.ix, (30 * 40 ** 3) / 12)
  near(r.iy, (40 * 30 ** 3) / 12)
  near(r.ixy, 0)
  const c = plateOf(sheet(circle([1000, 2000, 0], 50), circle([1000, 2000, 0], 20)))
  near(c.area, Math.PI * (2500 - 400), 1e-9)
  near(c.perimeter, 2 * Math.PI * 70, 1e-9)
  near(c.ix, (Math.PI * (50 ** 4 - 20 ** 4)) / 4, 1e-6)
  near(plateOf(sheet(circle([0, 0, 0], 50, 0.4))).area, Math.PI * 50 * 20, 1e-9)
})

test('lấy đường kín từ mọi loại nét, mỗi đường một vùng', () => {
  const half = new AcDbArc(new AcGePoint3d(0, 0, 0), 10, 0, Math.PI)
  const base = new AcDbLine(new AcGePoint3d(-10, 0, 0), new AcGePoint3d(10, 0, 0))
  const hole = new AcDbCircle(new AcGePoint3d(100, 0, 0), 5)
  const slot = poly([[80, -10], [120, -10, 1], [120, 10], [80, 10, 1]])
  const loose = new AcDbLine(new AcGePoint3d(300, 0, 0), new AcGePoint3d(310, 0, 0))
  const eight = poly([[400, 0], [410, 10], [410, 0], [400, 10]])
  const { regions, skipped, crossed } = regionsFrom([half, base, hole, slot, loose, eight])
  assert.deepEqual([regions.length, skipped, crossed], [3, 1, 1])
  const areas = regions.map(r => plateOf(r.brep).area).sort((a, b) => a - b)
  ;[25 * Math.PI, 50 * Math.PI, 40 * 20 + 100 * Math.PI].forEach((v, i) => near(areas[i], v, 1e-9))
  assert.ok(regions.every(r => plateOf(r.brep).normal[2] === 1))
})

test('đường vẽ theo chiều kim đồng hồ vẫn cho vùng hướng lên, diện tích dương', () => {
  const [r] = regionsFrom([poly([[0, 0], [0, 10], [10, 10], [10, 0]])]).regions
  const p = plateOf(r.brep)
  near(p.area, 100)
  assert.equal(p.normal[2], 1)
  assert.ok(!crossesItself(r.brep))
})

test('cộng, trừ, giao', () => {
  const [a, b] = [rect(0, 0, 60, 40), rect(40, 20, 100, 60)]
  const areaOf = (op: 'union' | 'intersect') => plateOf(make({ op, bodies: [a, b] })[0])
  near(areaOf('union').area, 2 * 2400 - 400)
  near(areaOf('union').perimeter, 320)
  near(areaOf('intersect').area, 400)
  const drilled = make({ op: 'subtract', bodies: [a], tools: [sheet(circle([20, 20, 0], 5)), sheet(circle([45, 20, 0], 8))] })
  assert.equal(drilled.length, 1)
  assert.equal(drilled[0].lumps.flat(2)[0].loops.length, 3)
  near(plateOf(drilled[0]).area, 2400 - Math.PI * 89, 1e-9)
  // Cắt đôi thành hai mảnh rời vẫn là một vùng.
  const cut = make({ op: 'subtract', bodies: [a], tools: [rect(25, -5, 35, 45)] })
  assert.equal(cut.length, 1)
  near(plateOf(cut[0]).area, 2000)
  assert.deepEqual(make({ op: 'subtract', bodies: [a], tools: [rect(-1, -1, 61, 41)] }), [])
  assert.throws(() => make({ op: 'intersect', bodies: [a, rect(200, 0, 210, 10)] }), /do not overlap/)
  assert.throws(() => make({ op: 'union', bodies: [a, rect(0, 0, 5, 5, 3)] }), /same plane/)
  // Xa gốc như bản vẽ công trình.
  near(plateOf(make({ op: 'union', bodies: [rect(5e5, 3e5, 500060, 300040), rect(500040, 300020, 500100, 300060)] })[0]).area, 4400, 1e-6)
})

test('vùng có lỗ đùn thành khối đúng thể tích', () => {
  const [plate] = make({ op: 'subtract', bodies: [rect(0, 0, 60, 40)], tools: [sheet(circle([20, 20, 0], 5))] })
  near(mass(make({ op: 'extrude', profiles: [plate], vector: [0, 0, 10] })[0]).volume, (2400 - 25 * Math.PI) * 10, 1e-6)
})

test('phá vùng trả lại đúng các đường biên; chỉ điểm bên trong thì nhận ra vùng', () => {
  const shapes: AcDbEntity[] = [
    poly([[0, 0], [40, 0, 1], [40, 20], [0, 20, 1]]),
    new AcDbEllipse(new AcGePoint3d(100, 0, 0), new AcGeVector3d(0, 0, 1), new AcGeVector3d(0, 20, 0), 20, 8, 0, Math.PI * 2),
    new AcDbSpline([[200, 0], [230, 0], [230, 30], [200, 30], [200, 0]].map(([x, y]) => new AcGePoint3d(x, y, 0)), [0, 0, 0, 0, 1, 2, 2, 2, 2], undefined, 3, true)
  ]
  for (const s of shapes) {
    const region = solidEntity(regionsFrom([s]).regions[0].brep)
    assert.ok(region instanceof AcDbRegion)
    region.layer = 'A'
    const parts = region.explode()
    assert.ok(parts.length && parts.every(p => p.layer === 'A'))
    near(plateOf(regionsFrom(parts).regions[0].brep).area, plateIn(region)!.area, 1e-9)
    const { min, max } = region.geometricExtents
    assert.ok(findRegion(piecesOf(region), { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 }))
  }
  const arcs = solidEntity(regionsFrom([shapes[0]]).regions[0].brep).explode().filter(e => e instanceof AcDbArc)
  assert.equal(arcs.length, 2)
  arcs.forEach(a => near(a.radius, 10))
})

for (const version of VERSIONS) {
  test(`vùng còn nguyên sau khi lưu ${version}, kể cả đã dời`, async () => {
    const db = await blank()
    const [plate] = make({ op: 'subtract', bodies: [rect(0, 0, 60, 40)], tools: [sheet(circle([20, 20, 0], 5))] })
    const [a, b] = [solidEntity(plate), solidEntity(plate)]
    db.tables.blockTable.modelSpace.appendEntity([a, b])
    b.transformBy(new AcGeMatrix3d().makeTranslation(500, 100, 0))
    const back = [...(await open(throughDwg(toDxf(db), version))).tables.blockTable.modelSpace.newIterator()]
    assert.equal(back.length, 2)
    back.forEach((e, i) => {
      assert.ok(e instanceof AcDbRegion)
      const p = plateIn(e)!
      near(p.area, 2400 - 25 * Math.PI)
      near(p.center[0], plateOf(plate).center[0] + (i ? 500 : 0))
      assert.equal(brepOf(e).sheet, true)
    })
  })
}
