import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type AcDbDatabase, AcDbHatch, AcDbHatchObjectType, AcGeLine2d, AcGeLoop2d } from '@mlightcad/data-model'

import { lookOf, problem, restyle } from '../src/commands/hatchEdit.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

function square(db: AcDbDatabase, pattern: string, scale = 1, size = 100) {
  const h = new AcDbHatch()
  const c = [[0, 0], [size, 0], [size, size], [0, size]].map(([x, y]) => ({ x, y }))
  h.add(new AcGeLoop2d(c.map((p, i) => new AcGeLine2d(p, c[(i + 1) % 4]))))
  h.patternAngle = 0
  h.patternScale = scale
  h.patternName = pattern
  db.tables.blockTable.modelSpace.appendEntity(h)
  return h
}
const only = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()].find((e): e is AcDbHatch => e instanceof AcDbHatch)!
/** Khoảng cách giữa hai nét kề nhau và hướng nét, như người dùng nhìn thấy. */
function seen(h: AcDbHatch) {
  const { definitionLines: [l], patternAngle } = (h as unknown as { getRenderablePatternLines(): { definitionLines: AcDbHatch['definitionLines']; patternAngle: number } }).getRenderablePatternLines()
  const apart = Math.abs(l.offset.y * Math.cos(l.angle) - l.offset.x * Math.sin(l.angle))
  return [Number(apart.toFixed(3)), Math.round(((l.angle + patternAngle) * 180) / Math.PI) % 180]
}

test('đổi tỉ lệ, góc, mẫu trên mặt cắt vừa vẽ', async () => {
  const db = await blank()
  const h = square(db, 'ANSI31')
  assert.deepEqual(seen(h), [3.175, 45])
  restyle(h, { scale: 2 })
  assert.deepEqual(seen(h), [6.35, 45])
  restyle(h, { angle: 90 })
  assert.deepEqual([seen(h), lookOf(h)], [[6.35, 135], { pattern: 'ANSI31', scale: 2, angle: 90 }])
  restyle(h, { pattern: 'SOLID' })
  assert.ok(h.isSolidFill && lookOf(h).pattern === 'SOLID')
  restyle(h, { pattern: 'ANSI32', scale: 1, angle: 0 })
  assert.ok(!h.isSolidFill && h.definitionLines.length === 2)
})

for (const version of VERSIONS) {
  test(`mặt cắt đọc từ file DWG ${version}: sửa thật sự có tác dụng, và lưu lại vẫn đúng`, async () => {
    const db = await blank()
    restyle(square(db, 'ANSI31'), { angle: 30 })
    const file = await open(throughDwg(toDxf(db), version))
    const h = only(file)
    assert.deepEqual(seen(h), [3.175, 75])
    restyle(h, { scale: 3 })
    assert.deepEqual(seen(h), [9.525, 75])
    restyle(h, { angle: 0 })
    assert.deepEqual(seen(h), [9.525, 45])
    assert.deepEqual(seen(only(await open(throughDwg(toDxf(file), version)))), [9.525, 45])
    restyle(h, { pattern: 'ANSI37' })
    assert.equal(h.definitionLines.length, 2)
    const last = only(await open(throughDwg(toDxf(file), version)))
    assert.deepEqual([last.patternName, last.definitionLines.length, seen(last)[0]], ['ANSI37', 2, 9.525])
  })
}

test('đổi từ tô chuyển màu sang mẫu nét; từ chối giá trị sai và mẫu quá dày', async () => {
  const db = await blank()
  const h = square(db, 'ANSI31')
  h.hatchObjectType = AcDbHatchObjectType.GradientObject
  assert.equal(lookOf(h).pattern, '')
  restyle(h, { pattern: 'ANSI31' })
  assert.ok(!h.isGradient && h.definitionLines.length === 1)
  assert.match(problem(h, { scale: 0 })!, /lớn hơn 0/)
  assert.match(problem(h, { scale: NaN })!, /lớn hơn 0/)
  assert.match(problem(h, { angle: NaN })!, /Góc/)
  assert.match(problem(h, { pattern: 'KHONGCO' })!, /Không có mẫu/)
  assert.match(problem(h, { scale: 1e-5 })!, /quá nhỏ/)
  assert.equal(problem(h, { scale: 0.5, pattern: 'ANSI37' }), undefined)
  assert.deepEqual(seen(h), [3.175, 45], 'kiểm tra không làm đổi mặt cắt')
})
