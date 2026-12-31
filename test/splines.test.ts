import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbSpline } from '@mlightcad/data-model'

import { closest, isLoop, pointAt, shapeOf } from '../src/commands/splineEdit.ts'
import { installSplines } from '../src/io/splines.ts'
import { gap, type Vec } from '../src/solid/vec.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

installSplines()

const P = (x: number, y: number) => ({ x, y, z: 0 })
type Geo = { _geo: { getPoints(n: number): { x: number; y: number; z: number }[]; tessellate(): { x: number; y: number; z: number }[]; controlPoints: unknown[] } }
const geo = (e: AcDbSpline) => (e as unknown as Geo)._geo
const RING = [[0, 0], [10, 0], [10, 10], [0, 10]]
const loop = [...RING, ...RING.slice(0, 3)].map(([x, y]) => P(x, y))
const even = Array.from({ length: 11 }, (_, i) => i)
/** Điểm xa tâm nhất trên nét vẽ. Đường đều quanh tâm (5, 5) nên chỗ vẽ dư lộ ra ngay. */
const reach = (e: AcDbSpline) => Math.max(...geo(e).tessellate().map(p => Math.hypot(p.x - 5, p.y - 5)))
const wave = () => new AcDbSpline([P(0, 0), P(10, 20), P(30, 20), P(40, -10), P(60, -10), P(70, 10)], [0, 0, 0, 0, 1, 2, 3, 3, 3, 3], undefined, 3)

test('spline tuần hoàn đọc vào được vẽ đúng, không dư đoạn nào', () => {
  // Ở cách cũ, nét chạy tới tận điểm điều khiển (cách tâm 7.07).
  assert.ok(reach(new AcDbSpline(loop, even, undefined, 3)) > 7)
  for (const closed of [true, false]) {
    const e = AcDbSpline.fromControlPoints(loop, even, undefined, 3, closed)!
    assert.equal(e.closed, closed)
    assert.ok(reach(e) < 5, String(reach(e)))
    const all = geo(e).tessellate()
    assert.ok(Math.hypot(all[0].x - all.at(-1)!.x, all[0].y - all.at(-1)!.y) < 1e-6)
  }
})

test('spline thường, kể cả có trọng số, giữ nguyên từng số', () => {
  const s = shapeOf(wave())
  const e = AcDbSpline.fromControlPoints(s.points.map(([x, y]) => P(x, y)), s.knots, [1, 1, 5, 1, 1, 1], 3, false)!
  assert.deepEqual(shapeOf(e), { ...s, weights: [1, 1, 5, 1, 1, 1], closed: false })
})

for (const v of VERSIONS) {
  test(`mở file có spline tuần hoàn, lưu ${v} rồi mở lại`, async () => {
    const db = await blank()
    db.tables.blockTable.modelSpace.appendEntity(new AcDbSpline(loop, even, undefined, 3, true))
    let now = await open(toDxf(db))
    for (let i = 0; i < 2; i++) {
      const e = [...now.tables.blockTable.modelSpace.newIterator()].find((x): x is AcDbSpline => x instanceof AcDbSpline)!
      assert.ok(e.closed && reach(e) < 5)
      now = await open(throughDwg(toDxf(now), v))
    }
  })
}

test('bật tắt closed trong Properties giữ nguyên phần đường cũ', () => {
  const e = wave()
  const before = shapeOf(e)
  const same = () => {
    for (let i = 0; i <= 30; i++) {
      const p = pointAt(before, i / 10)
      const now = shapeOf(e)
      assert.ok(gap(pointAt(now, closest(now, p)), p) < 1e-6)
    }
  }
  e.closed = true
  assert.ok(e.closed && isLoop(shapeOf(e)))
  same()
  e.closed = true
  assert.equal(shapeOf(e).points.length, 9)
  e.closed = false
  assert.ok(!e.closed)
  assert.equal(shapeOf(e).points.length, 6)
  same()
})

test('kéo grip ở chỗ nối thì đường vẫn kín', () => {
  const e = wave()
  e.closed = true
  const last = e.subGetGripPoints().length - 1
  for (const i of [0, last]) {
    e.subMoveGripPointsAt([i], { x: 3, y: 4, z: 0 })
    assert.ok(isLoop(shapeOf(e)))
  }
  assert.deepEqual(shapeOf(e).points[0], [6, 8, 0] as Vec)
  const f = wave()
  f.subMoveGripPointsAt([0], { x: 3, y: 4, z: 0 })
  assert.deepEqual([shapeOf(f).points[0], shapeOf(f).points[5]], [[3, 4, 0], [70, 10, 0]])
})
