import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  AcDbArc, AcDbBlockReference, AcDbCircle, AcDbLine, AcDbMText, AcDbPolyline, AcDbRadialDimension, AcDbRotatedDimension, AcDbText, AcGePoint2d, AcGePoint3d
} from '@mlightcad/data-model'

import { assign, summarize } from '../src/commands/quickProps.ts'
import { blank } from './helpers.ts'

const db = await blank()
const add = <T extends Parameters<typeof db.tables.blockTable.modelSpace.appendEntity>[0]>(e: T) => (db.tables.blockTable.modelSpace.appendEntity(e), e)
const line = (x: number, y: number) => add(new AcDbLine({ x: 0, y: 0, z: 0 }, { x, y, z: 0 }))
const circle = (r: number) => add(new AcDbCircle({ x: 0, y: 0, z: 0 }, r))
const values = (s: ReturnType<typeof summarize>) => Object.fromEntries(s!.rows.map(r => [r.key, r.value]))

test('mỗi loại hiện đúng số đo chính', () => {
  assert.equal(summarize(db, []), undefined)
  const l = values(summarize(db, [line(30, 40)]))
  assert.deepEqual([l.length, l.angle, l.color, l.lineType], ['50', '53.1301°', 'ByLayer', 'ByLayer'])
  const c = summarize(db, [circle(5)])
  assert.equal(c!.title, 'Đường tròn')
  assert.deepEqual([values(c).diameter, values(c).radius, values(c).area], ['10', '5', '78.5398'])
  const a = values(summarize(db, [add(new AcDbArc({ x: 0, y: 0, z: 0 }, 10, Math.PI * 1.75, Math.PI * 0.25))]))
  assert.deepEqual([a.radius, a.length, a.sweep], ['10', '15.708', '90°'])
  const p = new AcDbPolyline()
  ;[[0, 0], [10, 0], [10, 5], [0, 5]].forEach(([x, y], i) => p.addVertexAt(i, new AcGePoint2d(x, y)))
  assert.equal(values(summarize(db, [p])).area, undefined, 'đường hở không có diện tích')
  p.closed = true
  assert.deepEqual([values(summarize(db, [p])).length, values(summarize(db, [p])).area], ['30', '50'])
})

test('kích thước vừa vẽ có số đo, chữ MTEXT bỏ mã định dạng, block có tên', () => {
  const d = new AcDbRotatedDimension(new AcGePoint3d(0, 0, 0), new AcGePoint3d(40, 7, 0), new AcGePoint3d(0, 20, 0))
  d.rotation = 0
  assert.equal(values(summarize(db, [d])).measured, '40')
  assert.equal(values(summarize(db, [new AcDbRadialDimension(new AcGePoint3d(0, 0, 0), new AcGePoint3d(8, 0, 0), 5)])).measured, '8')
  const m = new AcDbMText()
  m.contents = '{\\fArial|b0;Dài} %%c20'
  const row = summarize(db, [m])!.rows.find(r => r.key === 'text')!
  assert.deepEqual([row.value, row.editable], ['Dài Ø20', false])
  assert.equal(values(summarize(db, [new AcDbBlockReference('VAN')])).block, 'VAN')
})

test('chọn nhiều: khác nhau thì để trống, cùng loại thì sửa chung được', () => {
  const s = summarize(db, [circle(5), circle(8)])!
  assert.equal(s.title, 'Đường tròn (2)')
  assert.deepEqual([values(s).layer, values(s).diameter, values(s).total], ['0', undefined, '81.6814'])
  const mixed = summarize(db, [circle(5), line(10, 0)])!
  assert.equal(mixed.title, '2 đối tượng')
  assert.deepEqual(mixed.rows.map(r => r.key), ['layer', 'color', 'lineType', 'total'])
})

test('sửa giá trị, từ chối giá trị sai, layer khoá thì không cho sửa', () => {
  const c = circle(5)
  assert.equal(assign(c, 'diameter', '12,5'), undefined)
  assert.equal(c.radius, 6.25)
  for (const bad of ['', '0', '-3', 'abc']) assert.match(assign(c, 'radius', bad)!, /lớn hơn 0/)
  assert.equal(c.radius, 6.25)
  assert.equal(assign(c, 'color', '1'), undefined)
  const s = summarize(db, [c])!
  assert.deepEqual([values(s).color, s.swatch?.toLowerCase()], ['1', 'rgb(255,0,0)'])
  assert.equal(assign(c, 'color', 'RGB:10,20,30'), undefined)
  assert.ok(summarize(db, [c])!.rows.find(r => r.key === 'color')!.options!.some(o => o.value === 'RGB:10,20,30'), 'màu lạ vẫn có trong danh sách')
  const t = new AcDbText()
  t.textString = 'A'
  assert.match(assign(t, 'text', '  ')!, /không được để trống/)
  assert.ok(summarize(db, [c], true)!.rows.every(r => !r.editable))
})
