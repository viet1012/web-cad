import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbArc, AcDbCircle, type AcDbDatabase, type AcDbEntity, AcDbLayerTableRecord, AcDbLine, AcDbLinetypeTableRecord, AcDbText } from '@mlightcad/data-model'

import { dashes, overlaps, refine, rings, type Stroke, toleranceOf } from '../src/io/refine.ts'
import type { Point } from '../src/io/scanAlign.ts'
import { blank, open, toDxf } from './helpers.ts'

let n = 0
const seg = (a: Point, b: Point, layer = 'THIN'): Stroke => ({ id: String(++n), layer, points: [a, b] })
const on = (x: number, y: number, r: number, deg: number, off = 0): Point => [x + (r + off) * Math.cos((deg * Math.PI) / 180), y + (r + off) * Math.sin((deg * Math.PI) / 180)]
/** Vòng tròn nét đứt bị tách thành từng gạch thẳng, lệch qua lại một chút như bản chuyển thật. */
const broken = (x: number, y: number, r: number, from = 0, to = 360, step = 15, fill = 10) => {
  const list: Stroke[] = []
  for (let d = from, i = 0; d + fill <= to; d += step, i++) list.push(seg(on(x, y, r, d, i % 2 ? 0.08 : -0.08), on(x, y, r, d + fill, i % 3 ? -0.08 : 0.08)))
  return list
}
const near = (a: number, b: number, by = 0.15) => assert.ok(Math.abs(a - b) < by, `${a} khác ${b}`)

test('gạch rời trên một đường tròn thành một vòng nét đứt', () => {
  const other = [seg([0, 0], [120, 0]), seg([60, -30], [60, 90])]
  const [ring, ...rest] = rings([...broken(60, 40, 15), ...other])
  assert.equal(rest.length, 0)
  near(ring.x, 60)
  near(ring.y, 40)
  near(ring.r, 15)
  assert.equal(ring.from, undefined)
  near(ring.dash!, (2 * Math.PI * 15) / 24, 0.3)
  assert.equal(ring.ids.length, 24)
})

test('cung liền bị gãy khúc thành một cung liền', () => {
  const [ring] = rings(broken(0, 0, 30, 150, 210, 10, 10))
  near(ring.r, 30, 0.5)
  near((ring.from! * 180) / Math.PI, 150, 1)
  near((ring.to! * 180) / Math.PI, 210, 1)
  assert.equal(ring.dash, undefined)
})

test('không bịa ra cung từ lục giác, góc vát của nét khuất hay hai vòng gần nhau', () => {
  const hexagon = Array.from({ length: 6 }, (_, i) => seg(on(0, 0, 10, 60 * i), on(0, 0, 10, 60 * i + 60)))
  assert.deepEqual(rings(hexagon), [])
  // Lỗ khoan nét khuất: dãy gạch ngang, đầu nhọn chéo.
  const hole = [0, 4, 8, 12, 16].map(x => seg([x, 0], [x + 3, 0]))
  assert.deepEqual(rings([...hole, seg([19.6, 0.4], [20.8, 1.8]), seg([21.2, 2.4], [22.2, 4.2]), seg([22.4, 4.8], [22.8, 6.2])]), [])
  // Ren: vòng chân ren cách vòng đỉnh 0,8 mm.
  const two = rings([...broken(0, 0, 8), ...broken(0, 0, 8.8)]).map(r => r.r).sort((a, b) => a - b)
  assert.equal(two.length, 2)
  near(two[0], 8)
  near(two[1], 8.8)
})

test('đường tâm và nét khuất vỡ thành gạch được gộp lại, đường gióng nối vào thì để riêng', () => {
  const center: Stroke[] = []
  for (let x = 0; x < 80; x += 16) center.push(seg([x, 0], [x + 11, 0.05]), seg([x + 12.5, 0.1], [x + 14.5, 0.1]))
  const [c, ...more] = dashes(center)
  assert.equal(more.length, 0)
  assert.equal(c.kind, 'CENTER')
  near(c.period, 16, 0.6)
  near(c.b[0] + c.a[0], 78.5)

  const gauge = seg([20.5, 0], [34, 0])
  const [h] = dashes([0, 4, 8, 12, 16].map(x => seg([x, 0], [x + 3, 0])).concat(gauge))
  assert.equal(h.kind, 'HIDDEN')
  near(h.period, 4)
  near(Math.max(h.a[0], h.b[0]), 19)
  assert.ok(!h.ids.includes(gauge.id))
  // Vài đoạn dài ngắn bất kỳ không phải nét đứt.
  assert.deepEqual(dashes([seg([0, 0], [20, 0]), seg([21, 0], [22, 0]), seg([22.6, 0], [30, 0]), seg([33, 0], [36, 0]), seg([36.5, 0], [37, 0])]), [])
})

test('dãy cạnh của các hình giống nhau không phải nét khuất', () => {
  // Thang có bậc: mỗi đoạn dọc nối hai bậc ngang.
  const ladder = [0, 4, 8, 12, 16, 20].flatMap(y => [seg([0, y], [0, y + 3]), seg([-3, y], [5, y]), seg([-3, y + 3], [5, y + 3])])
  assert.deepEqual(dashes(ladder), [])
})

test('PDF xuất từ CAD: hai vòng cách nhau 0,3 mm vẫn là hai vòng', () => {
  const circle = (r: number) => Array.from({ length: 60 }, (_, i) => seg(on(0, 0, r, 6 * i), on(0, 0, r, 6 * i + 6)))
  const lines = [...circle(8), ...circle(7.7)]
  assert.equal(toleranceOf(lines), 0.04)
  assert.deepEqual(rings(lines, 1, [], 0.04).map(r => r.r.toFixed(1)).sort(), ['7.7', '8.0'])
  // Bản scan: không đầu nét nào trùng nhau.
  assert.equal(toleranceOf(broken(0, 0, 15).concat(broken(90, 0, 15), broken(0, 90, 15))), 0.3)
})

test('bỏ nét trùng nhưng giữ mũi tên, nét đậm và hai nét song song', () => {
  const long = seg([0, 0], [100, 0])
  const copy = seg([10, 0.2], [40, 0.22])
  const fake = seg([50, 0.1], [57, 0.1], 'HIDDEN')
  const barb = seg([0, 0], [1.4, 0.25])
  const thick = seg([60, 0], [90, 0], 'OUTLINE')
  const next = seg([0, 0.6], [100, 0.6])
  const more = seg([80, 0.1], [120, 0.1])
  const { drop, grow } = overlaps([long, copy, fake, barb, thick, next, more])
  assert.deepEqual(new Set(drop), new Set([copy.id, fake.id, more.id]))
  assert.equal(grow.length, 1)
  assert.deepEqual(grow[0], { id: long.id, points: [[0, 0], [120, 0.1]] })
})

const space = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()]
const put = (db: AcDbDatabase, layer: string, ...list: AcDbEntity[]) => list.forEach(e => {
  e.layer = layer
  db.tables.blockTable.modelSpace.appendEntity(e)
})

test('dọn cả bản vẽ, giữ kiểu nét sau khi lưu DXF', async () => {
  const db = await blank()
  for (const name of ['THIN', 'CENTER', 'TEXT_OCR']) db.tables.layerTable.add(new AcDbLayerTableRecord({ name, isOff: false, isPlottable: true, linetype: 'Continuous' }))
  for (const name of ['HIDDEN', 'CENTER'])
    if (!db.tables.linetypeTable.has(name)) db.tables.linetypeTable.add(new AcDbLinetypeTableRecord({ name, standardFlag: 0, description: '', totalPatternLength: 9.525, pattern: [{ elementLength: 6.35, elementTypeFlag: 0 }, { elementLength: -3.175, elementTypeFlag: 0 }] } as never))
  const line = ({ points: [a, b] }: Stroke) => new AcDbLine({ x: a[0], y: a[1], z: 0 }, { x: b[0], y: b[1], z: 0 })
  const text = new AcDbText()
  Object.assign(text, { textString: '12', height: 3, position: { x: 5, y: 5, z: 0 } })
  put(db, 'THIN', ...broken(60, 40, 15).map(line), ...broken(150, 40, 30, 150, 210, 10, 10).map(line), line(seg([0, 0], [200, 0])), line(seg([20, 0.1], [70, 0.1])))
  put(db, 'TEXT_OCR', text)
  for (let x = 0; x < 80; x += 16) put(db, 'THIN', line(seg([x, 80], [x + 11, 80])), line(seg([x + 12.5, 80], [x + 14.5, 80])))
  assert.deepEqual(refine(db), { rings: 2, dashes: 1, lines: 1 })
  assert.deepEqual(refine(db), { rings: 0, dashes: 0, lines: 0 })

  const back = space(await open(toDxf(db)))
  assert.equal(back.length, 5)
  const circle = back.find(e => e instanceof AcDbCircle)!
  assert.equal(circle.lineType, 'HIDDEN')
  near(circle.linetypeScale * 9.525, 3.93, 0.1)
  assert.equal(back.find(e => e instanceof AcDbArc)!.lineType === 'HIDDEN', false)
  assert.ok(back.some(e => e instanceof AcDbLine && e.layer === 'CENTER' && e.lineType === 'CENTER'))
})
