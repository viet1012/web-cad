import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDb3dPolyline, AcDbArc, type AcDbDatabase, AcDbEllipse, AcDbLine, AcDbPolyline, AcDbSpline } from '@mlightcad/data-model'

import {
  addFit, addPoint, close, closest, deletePoint, elevate, fitOf, fromEdges, isLoop, join, movePoint, nearest, open, pointAt, putFit, putShape, range, reverse, reverseFit, setWeight, type Shape, shapeOf, toPolyline, vertices
} from '../src/commands/splineEdit.ts'
import { edgesFrom } from '../src/solid/profile.ts'
import { gap, len, sub, unit, type Vec } from '../src/solid/vec.ts'
import { blank, open as reopen, throughDwg, toDxf, VERSIONS } from './helpers.ts'

const P = (x: number, y: number, z = 0) => ({ x, y, z })
const wave = () => new AcDbSpline([P(0, 0), P(10, 20), P(30, 20), P(40, -10), P(60, -10), P(70, 10)], [0, 0, 0, 0, 1, 2, 3, 3, 3, 3], undefined, 3)
const fitted = (...pts: number[][]) => new AcDbSpline(pts.map(([x, y]) => P(x, y)), 'Chord', 3)
const near = (a: Vec, b: Vec, tol = 1e-7) => assert.ok(gap(a, b) < tol, `${a} khác ${b}`)
/** Hai đường trùng nhau dù tham số khác nhau. */
function sameCurve(a: Shape, b: Shape, tol = 1e-6) {
  for (const [s, o] of [[a, b], [b, a]]) {
    const [lo, hi] = range(s)
    for (let i = 0; i <= 60; i++) {
      const p = pointAt(s, lo + ((hi - lo) * i) / 60)
      assert.ok(gap(pointAt(o, closest(o, p)), p) < tol, `lệch ${gap(pointAt(o, closest(o, p)), p)} tại ${p}`)
    }
  }
}
const slope = (s: Shape, end: boolean) => {
  const [a, b] = range(s)
  const h = (b - a) * 1e-6
  return unit(end ? sub(pointAt(s, b), pointAt(s, b - h)) : sub(pointAt(s, a + h), pointAt(s, a)))
}
const shape = (e: Parameters<typeof edgesFrom>[0]) => fromEdges(edgesFrom(e)!)
const splineOf = (s: Shape) => {
  const e = new AcDbSpline()
  putShape(e, s)
  return e
}
const only = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()].filter((e): e is AcDbSpline => e instanceof AcDbSpline)

test('nâng bậc, thêm điểm, đảo chiều không làm đổi hình', () => {
  const s = shapeOf(wave())
  for (const d of [4, 7, 25]) {
    const up = elevate(s, d)
    assert.equal(up.degree, d)
    assert.equal(up.knots.length, up.points.length + d + 1)
    for (let i = 0; i <= 40; i++) near(pointAt(up, (3 * i) / 40), pointAt(s, (3 * i) / 40), 1e-6)
  }
  const more = addPoint(s, [30, 12, 0])!
  assert.equal(more.points.length, 7)
  sameCurve(more, s)
  assert.equal(addPoint(s, [-10, -10, 0]), undefined)
  const back = reverse(s)
  near(back.points[0], s.points[5])
  sameCurve(back, s)
})

test('nâng bậc cung tròn (có trọng số) vẫn là cung tròn', () => {
  const s = shape(new AcDbArc(P(5, 5), 10, 0.3, 4.9))
  assert.equal(s.degree, 2)
  for (const c of [s, elevate(s, 5)]) for (let i = 0; i <= 50; i++) assert.ok(Math.abs(gap(pointAt(c, (range(c)[1] * i) / 50), [5, 5, 0]) - 10) < 1e-9)
})

test('đóng rồi mở: nối trơn, phần cũ giữ nguyên, mở ra lại đúng đường cũ', () => {
  for (const e of [wave(), new AcDbSpline([P(0, 0), P(10, 20), P(30, 0)], [0, 0, 0, 1, 1, 1], undefined, 2)]) {
    const s = shapeOf(e)
    const c = close(s)
    assert.ok(c.closed && isLoop(c))
    const [a, b] = [slope(c, false), slope(c, true)]
    assert.ok(gap(a, b) < 1e-4, `gãy ở chỗ nối: ${a} ${b}`)
    sameCurve({ ...open(c)!, closed: false }, s)
  }
  // Nửa đường tròn đóng lại gần thành đường tròn đủ.
  const c = close(shape(new AcDbArc(P(0, 0), 10, 0, Math.PI)))
  const [lo, hi] = range(c)
  for (let i = 0; i <= 80; i++) assert.ok(Math.abs(len(pointAt(c, lo + ((hi - lo) * i) / 80)) - 10) < 0.25)
})

test('nối với đường thẳng, cung, elip, polyline ở cả hai đầu, chiều nào cũng được', () => {
  const s = shapeOf(wave())
  const others = [
    new AcDbLine(P(100, 10), P(70, 10)),
    new AcDbLine(P(500, 500), P(600, 600)),
    new AcDbArc(P(-5, 0), 5, 0, Math.PI),
    new AcDbEllipse(P(100, 20), { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }, 20, 10, 1.5 * Math.PI, 2 * Math.PI)
  ]
  const { shape: all, used } = join(s, others.map(shape))
  assert.deepEqual([...used].sort(), [0, 2, 3])
  assert.ok(!all.closed && all.degree === 3)
  near(all.points[0], [-10, 0, 0])
  near(all.points[all.points.length - 1], [120, 20, 0])
  for (const part of [s, ...[0, 2, 3].map(i => shape(others[i]))]) {
    const [a, b] = range(part)
    for (let i = 0; i <= 20; i++) {
      const p = pointAt(part, a + ((b - a) * i) / 20)
      near(pointAt(all, closest(all, p)), p, 1e-6)
    }
  }
  const p = new AcDbPolyline()
  ;[[70, 10], [70, 50], [0, 50], [0, 0]].forEach(([x, y], i) => p.addVertexAt(i, { x, y }))
  const loop = join(s, [shape(p)])
  assert.ok(loop.shape.closed && loop.used.length === 1)
  assert.deepEqual(join(s, [shape(others[1])]), { shape: s, used: [] })
})

test('sửa điểm điều khiển: dời, bớt, trọng số; đường kín vẫn kín', () => {
  const s = shapeOf(wave())
  const i = nearest(s.points, [31, 19, 0])
  assert.equal(i, 2)
  near(movePoint(s, i, [30, 50, 0]).points[2], [30, 50, 0])
  const heavy = setWeight(s, i, 5)
  const far = (c: Shape) => gap(pointAt(c, closest(c, [30, 20, 0])), [30, 20, 0])
  assert.ok(far(heavy) < far(s) / 2)
  for (let k = 0; k < 6; k++) {
    const d = deletePoint(s, k)!
    assert.equal(d.knots.length, d.points.length + 4)
    assert.ok(d.knots[3] === 0 && d.knots[d.points.length] === 3)
  }
  assert.equal(deletePoint(deletePoint(deletePoint(s, 1)!, 1) ?? s, 1)?.points.length, undefined)
  const c = close(s)
  for (const k of [0, c.points.length - 1, 3]) {
    for (const x of [movePoint(c, k, [1, 2, 0]), deletePoint(c, k)!, setWeight(c, k, 3)]) {
      near(x.points[0], x.points[x.points.length - 1])
      assert.equal(x.weights[0], x.weights[x.weights.length - 1])
    }
  }
})

test('điểm đi qua: thêm, tiếp tuyến, đảo chiều', () => {
  const e = fitted([0, 0], [10, 10], [20, 0], [30, 10])
  const f = fitOf(e)!
  assert.equal(f.points.length, 4)
  const on = (g: ReturnType<typeof fitOf>) => g!.points.map(p => p[0])
  assert.deepEqual(on(addFit(f, [15, 8, 0])), [0, 10, 15, 20, 30])
  assert.deepEqual(on(addFit(f, [-5, -5, 0])), [-5, 0, 10, 20, 30])
  assert.deepEqual(on(addFit(f, [40, 20, 0])), [0, 10, 20, 30, 40])
  assert.deepEqual(on(addFit(f, [40, 0, 0])), [0, 10, 20, 30, 40])
  assert.ok(putFit(e, { ...f, start: [0, 1, 0], end: [1, 0, 0] }))
  const s = shapeOf(e)
  near(slope(s, false), [0, 1, 0], 1e-4)
  near(slope(s, true), [1, 0, 0], 1e-4)
  for (const p of f.points) near(pointAt(s, closest(s, p)), p, 1e-6)
  assert.ok(putFit(e, reverseFit(fitOf(e)!)))
  sameCurve(shapeOf(e), s)
  assert.ok(fitOf(e.clone() as AcDbSpline)?.start)
  assert.equal(fitOf(wave()), undefined)
  assert.equal(putFit(e, { ...f, points: f.points.slice(0, 1) }), false)
})

test('spline tuần hoàn (không kẹp đầu) giữ nguyên hình', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]]
  const e = new AcDbSpline([...ring, ...ring.slice(0, 3)].map(([x, y]) => P(x, y)), Array.from({ length: 11 }, (_, i) => i), undefined, 3)
  const s = shapeOf(e)
  assert.ok(isLoop(s))
  assert.ok(s.knots[0] === s.knots[3] && s.knots.length === s.points.length + 4)
  for (let i = 0; i < 20; i++) {
    const q = e.getPointAtParam(3 + i / 5)!
    near(pointAt(s, 3 + i / 5), [q.x, q.y, q.z])
  }
})

test('đổi thành polyline', () => {
  const s = shapeOf(wave())
  // Ba đoạn, mỗi đoạn 10 phần; chỗ đi thẳng thì bỏ bớt đỉnh.
  assert.ok(vertices(s, 10).length > 28)
  const p = toPolyline(s, 10) as AcDbPolyline
  assert.ok(p instanceof AcDbPolyline && !p.closed && p.numberOfVertices > 28)
  assert.ok((toPolyline(close(s), 10) as AcDbPolyline).closed)
  // Đoạn thẳng nằm trong spline chỉ còn hai đầu.
  const line = elevate(shape(new AcDbLine(P(0, 0), P(100, 0))), 3)
  assert.equal(vertices(line, 10).length, 2)
  assert.ok(toPolyline(movePoint(s, 2, [30, 20, 15]), 5) instanceof AcDb3dPolyline)
})

for (const v of VERSIONS) {
  test(`còn nguyên sau khi lưu ${v}`, async () => {
    const db = await blank()
    const s = shapeOf(wave())
    const list = [close(s), elevate(s, 6), setWeight(s, 2, 5), join(s, [shape(new AcDbArc(P(-5, 0), 5, 0, Math.PI))]).shape]
    db.tables.blockTable.modelSpace.appendEntity(list.map(splineOf))
    const back = only(await reopen(throughDwg(toDxf(db), v)))
    assert.equal(back.length, list.length)
    back.forEach((e, i) => sameCurve(shapeOf(e), list[i]))
    assert.deepEqual(back.map(e => e.closed), [true, false, false, false])
  })
}
