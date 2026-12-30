import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  AcDb3PointAngularDimension, AcDbArc, AcDbCircle, type AcDbDatabase, AcDbDiametricDimension, type AcDbDimension, type AcDbEntity, AcDbLine, AcDbMText, AcDbRotatedDimension, AcGePoint3d
} from '@mlightcad/data-model'

import { crossing, installDimBlocks, neighbours, placeText, readBreaks, remains, spanOn, writeBreaks } from '../src/commands/dimBlock.ts'
import { installDimensionDxf } from '../src/io/dimensions.ts'
import { blank, open, throughDwg, toDxf } from './helpers.ts'

installDimBlocks()
installDimensionDxf()
const P = (x: number, y: number) => new AcGePoint3d(x, y, 0)
const add = <T extends AcDbEntity>(db: AcDbDatabase, e: T) => (db.tables.blockTable.modelSpace.appendEntity(e), e)
const line = (db: AcDbDatabase, a: [number, number], b: [number, number]) => add(db, new AcDbLine(P(...a), P(...b)))
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
/** Kích thước ngang 0..40, đường kích thước ở y = 20. */
function linear(db: AcDbDatabase) {
  const d = new AcDbRotatedDimension(P(0, 0), P(40, 0), P(20, 20))
  d.rotation = 0
  add(db, d)
  d.recomputeDimBlock()
  return d
}
const lines = (d: AcDbDimension) => d.explode().filter((e): e is AcDbLine => e instanceof AcDbLine)
const level = (d: AcDbDimension) =>
  lines(d).filter(l => near(l.startPoint.y, 20) && near(l.endPoint.y, 20)).map(l => [l.startPoint.x, l.endPoint.x].map(v => Number(v.toFixed(4)))).sort((a, b) => a[0] - b[0])
const breakAll = (db: AcDbDatabase, d: AcDbDimension, gap = 4) => {
  writeBreaks(d, { gap, ids: crossing(d, neighbours(db, d), gap), spans: [] })
  d.recomputeDimBlock()
}

test('bỏ các khoảng trên một nét, khoảng chồng nhau thì gộp', () => {
  const p = { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, bulge: 0 }
  const kept = (gaps: [number, number][]) => remains(p, gaps).map(r => [r.a.x, r.b.x])
  assert.deepEqual(kept([]), [[0, 10]])
  assert.deepEqual(kept([[4, 6]]), [[0, 4], [6, 10]])
  assert.deepEqual(kept([[5, 7], [4, 6], [-1, 1]]), [[1, 4], [7, 10]])
  assert.deepEqual(kept([[-1, 11]]), [])
})

test('ngắt đúng chỗ cắt nhau, gỡ ra thì liền lại', async () => {
  const db = await blank()
  const d = linear(db)
  assert.deepEqual(level(d), [[0, 40]])
  const across = line(db, [10, 10], [10, 30])
  line(db, [100, 0], [100, 50])
  assert.deepEqual(crossing(d, neighbours(db, d), 4), [across.objectId])
  breakAll(db, d)
  assert.deepEqual(level(d), [[0, 8], [12, 40]])
  assert.equal(lines(d).length, 4, 'hai đường gióng còn nguyên')
  writeBreaks(d, undefined)
  d.recomputeDimBlock()
  assert.deepEqual([level(d), readBreaks(d)], [[[0, 40]], undefined])
})

test('đang có chỗ ngắt vẫn dò ra vật cản cũ, để đổi được bề rộng hoặc ngắt lại', async () => {
  const db = await blank()
  const d = linear(db)
  line(db, [10, 10], [10, 30])
  breakAll(db, d)
  breakAll(db, d, 6)
  assert.deepEqual(level(d), [[0, 7], [13, 40]])
  assert.equal(readBreaks(d)?.gap, 6, 'dò xong không làm mất chỗ ngắt đang có')
  assert.ok(spanOn(d, { x: 6, y: 20 }, { x: 14, y: 20 }, 1), 'chỉ được hai điểm vắt qua chỗ đã ngắt')
})

test('kéo đường kích thước thì chỗ ngắt đi theo; vật cản bị xoá thì hết ngắt', async () => {
  const db = await blank()
  const d = linear(db)
  const slope = line(db, [5, 5], [35, 35])
  breakAll(db, d)
  assert.deepEqual(level(d).map(s => s.map(Math.round)), [[0, 18], [22, 40]])
  d.dimLinePoint = P(20, 30)
  d.recomputeDimBlock()
  const moved = lines(d).filter(l => near(l.startPoint.y, 30) && near(l.endPoint.y, 30)).map(l => Math.round(l.endPoint.x)).sort((a, b) => a - b)
  assert.deepEqual(moved, [28, 40])
  slope.erase()
  d.recomputeDimBlock()
  assert.equal(lines(d).length, 3)
})

test('kích thước nối tiếp chung đường gióng thì không bị cắt ở đầu mũi tên', async () => {
  const db = await blank()
  const d = linear(db)
  const next = new AcDbRotatedDimension(P(40, 0), P(70, 0), P(55, 20))
  next.rotation = 0
  add(db, next)
  next.recomputeDimBlock()
  assert.deepEqual(crossing(d, neighbours(db, d), 4), [])
})

test('chữ nằm đè lên đường kích thước: bỏ cả đoạn dưới chữ', async () => {
  const db = await blank()
  const d = linear(db)
  const t = new AcDbMText()
  t.contents = 'ABCD'
  t.height = 4
  t.width = 20
  t.location = P(8, 22)
  add(db, t)
  const { min, max } = t.geometricExtents
  assert.ok(max.x > min.x && min.y < 20 && max.y > 20, JSON.stringify([min, max]))
  breakAll(db, d, 2)
  const [a, b] = level(d)
  assert.ok(near(a[1], Number((min.x - 1).toFixed(4))) && near(b[0], Number((max.x + 1).toFixed(4))), JSON.stringify([a, b, min, max]))
})

test('kích thước góc: ngắt trên cung; kích thước đường kính: ngắt trên đường xiên', async () => {
  const db = await blank()
  const g = new AcDb3PointAngularDimension(P(0, 0), P(30, 0), P(0, 30), P(20 * Math.SQRT1_2, 20 * Math.SQRT1_2))
  add(db, g)
  g.recomputeDimBlock()
  const arcs = () => g.explode().filter((e): e is AcDbArc => e instanceof AcDbArc)
  const whole = arcs().reduce((n, a) => n + a.radius * (a.endAngle - a.startAngle), 0)
  line(db, [0, 0], [30, 12])
  breakAll(db, g, 2)
  assert.equal(arcs().length, 2)
  assert.ok(Math.abs(whole - arcs().reduce((n, a) => n + a.radius * (a.endAngle - a.startAngle), 0) - 2) < 1e-3)
  const c = new AcDbDiametricDimension(P(110, 100), P(90, 100), 0)
  add(db, c)
  c.recomputeDimBlock()
  add(db, new AcDbCircle({ x: 95, y: 100, z: 0 }, 2))
  breakAll(db, c, 1)
  assert.equal(lines(c).length, 3)
})

test('tự chỉ hai điểm: đưa về đúng nét, chỉ xa quá thì từ chối', async () => {
  const db = await blank()
  const d = linear(db)
  const span = spanOn(d, P(5, 20.4), P(9, 19.8), 3)!
  assert.deepEqual(span.map(p => [p.x, p.y].map(v => Number(v.toFixed(6)))), [[5, 20], [9, 20]])
  assert.equal(spanOn(d, P(5, 60), P(9, 60), 3), undefined)
  writeBreaks(d, { gap: 4, ids: [], spans: [span] })
  d.recomputeDimBlock()
  assert.deepEqual(level(d), [[0, 5], [9, 40]])
})

test('đời chữ: trái, phải, về chỗ cũ, xoay', async () => {
  const db = await blank()
  const d = linear(db)
  const home = d.textPosition.clone()
  const text = () => d.explode().find((e): e is AcDbMText => e instanceof AcDbMText)!
  assert.equal(placeText(d, 'Left'), undefined)
  d.recomputeDimBlock()
  assert.ok(text().location.x < home.x - 5 && text().location.x > 0 && near(text().location.y, home.y))
  placeText(d, 'Right')
  d.recomputeDimBlock()
  assert.ok(text().location.x > home.x + 5 && text().location.x < 40)
  d.textRotation = Math.PI / 4
  d.recomputeDimBlock()
  assert.ok(near(text().rotation, Math.PI / 4))
  placeText(d, 'Home')
  d.recomputeDimBlock()
  assert.ok(near(text().location.x, home.x) && near(text().rotation, 0) && d.isUsingDefaultTextPosition)
  const tiny = new AcDbRotatedDimension(P(0, 0), P(3, 0), P(1, 20))
  tiny.rotation = 0
  add(db, tiny)
  assert.match(placeText(tiny, 'Left')!, /no room/)
})

for (const version of ['AC1015', 'AC1027', 'AC1032']) {
  test(`chỗ ngắt và góc chữ còn nguyên sau khi lưu DWG ${version}, và vẫn đi theo khi sửa tiếp`, async () => {
    const db = await blank()
    const d = linear(db)
    line(db, [10, 10], [10, 40])
    d.textRotation = 0.5
    breakAll(db, d)
    const again = await open(throughDwg(toDxf(db), version))
    const e = [...again.tables.blockTable.modelSpace.newIterator()].find(x => x.dxfTypeName === 'DIMENSION') as AcDbDimension
    assert.deepEqual(level(e), [[0, 8], [12, 40]])
    assert.ok(Math.abs(e.textRotation - 0.5) < 1e-6)
    const b = readBreaks(e)!
    assert.equal(b.gap, 4)
    assert.equal(b.ids.length, 1)
    assert.equal(again.tables.blockTable.getEntityById(b.ids[0])?.dxfTypeName, 'LINE')
    e.recomputeDimBlock()
    assert.deepEqual(level(e), [[0, 8], [12, 40]])
  })
}
