import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type AcDbDatabase, AcDbLine, AcDbText } from '@mlightcad/data-model'

import { align, at, chain, invert, type Matrix, pageMatrix } from '../src/io/scanAlign.ts'
import { longLines, measuredIn, readScanned, removeReading, settle, withMeasured } from '../src/io/scanText.ts'
import { blank, open, throughDwg, toDxf } from './helpers.ts'

type Line = [[number, number], [number, number]]
/** Khung, bảng và khung tên của một tờ A3 nằm ngang, tính bằng mm. */
const LINES: Line[] = [
  [[10, 10], [410, 10]], [[410, 10], [410, 287]], [[410, 287], [10, 287]], [[10, 287], [10, 10]],
  ...[0, 1, 2, 3, 4, 5].map((i): Line => [[20, 250 - 9 * i], [130, 250 - 9 * i]]),
  ...[20, 48, 75, 130].map((x): Line => [[x, 250], [x, 205]]),
  [[250, 45], [410, 45]], [[250, 10], [250, 45]], [[310, 10], [310, 45]],
  [[180, 150], [330, 150]], [[180, 120], [180, 180]], [[330, 120], [330, 180]]
]

/** Vẽ các đoạn thẳng lên ảnh giấy hơi xám, có hạt bẩn. */
function photo(w: number, h: number, matrix: Matrix) {
  const data = new Uint8Array(w * h).map((_, i) => 225 + ((i * 7919) % 23) - 11)
  for (let i = 0; i < 4000; i++) data[(i * 104729) % data.length] = 40
  for (const [a, b] of LINES) {
    const [p, q] = [at(matrix, a), at(matrix, b)]
    const n = Math.ceil(2 * Math.hypot(q[0] - p[0], q[1] - p[1]))
    for (let i = 0; i <= n; i++) {
      const [x, y] = [Math.floor(p[0] + ((q[0] - p[0]) * i) / n), Math.floor(p[1] + ((q[1] - p[1]) * i) / n)]
      if (x >= 0 && y >= 0 && x < w && y < h) data[y * w + x] = 120
    }
  }
  return { w, h, data }
}

test('khớp ảnh với bản vẽ dù trang bị xoay, nghiêng và co giãn', () => {
  const mm = 0.3
  for (const [turns, stretch, tilt] of [[0, 1, 0], [0, 1.013, 0.9], [1, 0.985, -1.4], [2, 1.004, 0.3], [3, 1.02, 1.9]]) {
    const [w, h] = turns % 2 ? [990, 1400] : [1400, 990]
    const real = pageMatrix(w, h, mm, turns, stretch, (tilt * Math.PI) / 180)
    const { matrix, sure } = align(photo(w, h, real), LINES, mm, turns)
    assert.ok(sure, `xoay ${turns}`)
    for (const p of [[10, 10], [410, 287], [410, 10], [200, 150]] as [number, number][]) {
      const [a, b] = [at(real, p), at(matrix, p)]
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5, `xoay ${turns}, lệch ${Math.hypot(a[0] - b[0], a[1] - b[1])}`)
    }
  }
})

test('ảnh không phải của bản vẽ này thì báo là không chắc', () => {
  const other = photo(1400, 990, pageMatrix(1400, 990, 0.11, 0))
  assert.equal(align(other, LINES, 0.3, 0).sure, false)
  assert.equal(align(other, [], 0.3, 0).sure, false)
})

test('trang xoay 90° thì góc dưới trái của bản vẽ nằm đúng góc ảnh', () => {
  // Trang 100×200 điểm; xoay ngược chiều kim đồng hồ một lần thì góc trên trái cũ xuống góc dưới trái.
  const corners = [0, 1, 2, 3].map(t => at(pageMatrix(100, 200, 1, t), [0, 0]).map(v => v + 0))
  assert.deepEqual(corners, [[0, 200], [0, 0], [100, 0], [100, 200]])
  const m = pageMatrix(100, 200, 0.5, 1, 1.01, 0.02)
  const [x, y] = at(chain(m, invert(m)), [12, 34])
  assert.ok(Math.abs(x - 12) < 1e-9 && Math.abs(y - 34) < 1e-9)
})

test('đọc số đo được từ cảnh báo của pdf2cad', () => {
  const w = 'Ghi chú khác · Số kích thước OCR lệch hình > 5% (đã chuyển TEXT_CHECK, cần soát): 160 (theo hình ≈ 180), %%c3.5 (H7) (theo hình ≈ 8.5), 20～50 (theo hình ≈ 26) … +2 · Còn nữa'
  assert.deepEqual(measuredIn(w), { 160: '180', '%%c3.5 (H7)': '8.5', '20~50': '26' })
  assert.deepEqual(measuredIn('Khung tên ghi FREE'), {})
  assert.deepEqual(measuredIn(), {})
  assert.equal(withMeasured('Ø3.5 (H7)', '8.5'), 'Ø8.5 (H7)')
})

const add = (db: AcDbDatabase, layer: string, x: number, y: number, s: string, more = {}) =>
  db.tables.blockTable.modelSpace.appendEntity(Object.assign(new AcDbText(), { position: { x, y, z: 0 }, textString: s, height: 3, layer, ...more }))
async function scanned() {
  const db = await blank()
  add(db, 'TEXT_CHECK', 50, 100, '%%c96')
  add(db, 'TEXT_CHECK', 10, 100.4, '160')
  // Một dòng "20～50" gồm ba TEXT.
  add(db, 'TEXT_CHECK', 10, 60, '20')
  add(db, 'TEXT_CHECK', 14, 60, '～')
  add(db, 'TEXT_CHECK', 17, 60, '50')
  add(db, 'TEXT_OCR', 80, 60, '25.5')
  add(db, 'TEXT_OCR', 80, 40, 'MATERIAL')
  add(db, 'TEXT_CHECK', 200, 20, '40', { rotation: Math.PI / 2 })
  add(db, 'TEXT', 90, 90, '999')
  return db
}
const layers = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()].map(e => [e.layer, (e as AcDbText).textString].join(' '))

test('liệt kê chữ cần soát theo thứ tự đọc, gộp dòng có dấu ～', async () => {
  const r = readScanned(await scanned(), { 160: '180' })
  assert.deepEqual(r.doubts.map(d => [d.text, d.measured, Math.round(d.angle)]), [['160', '180', 0], ['Ø96', undefined, 0], ['20～50', undefined, 0], ['40', undefined, 90]])
  assert.deepEqual(r.numbers.map(d => d.text), ['25.5'])
  assert.equal(r.done, 0)
})

test('số ô ở viền tờ giấy không phải soát, số cách đều trong lòng tờ thì vẫn soát', async () => {
  const db = await blank()
  // Tờ nghiêng nhẹ; viền trên thiếu ô 4, viền dưới có ô máy đọc không chắc.
  for (const n of [1, 2, 3, 5, 6]) add(db, 'TEXT_OCR', 35 * n, 195 - 0.2 * n, String(n))
  for (const n of [1, 2, 3, 4]) add(db, n === 2 ? 'TEXT_CHECK' : 'TEXT_OCR', 35 * n, 5, String(n))
  for (const n of [4, 5, 6]) add(db, 'TEXT_OCR', 35 * n, 100, String(n))
  add(db, 'TEXT_OCR', 60, 120, '7')
  const r = readScanned(db, { 2: '15' })
  assert.deepEqual(r.doubts, [])
  assert.deepEqual(r.numbers.map(d => d.text), ['7', '4', '5', '6'])
})

test('hàng lỗ tròn bị đọc thành dãy số 0 thì xếp vào chữ nghi ngờ', async () => {
  const db = await blank()
  add(db, 'TEXT_OCR', 10, 10, '000000')
  add(db, 'TEXT_OCR', 10, 30, '100')
  const r = readScanned(db)
  assert.deepEqual([r.doubts.map(d => d.text), r.numbers.map(d => d.text)], [['000000'], ['100']])
  settle(db, r.doubts[0])
  assert.equal(readScanned(db).doubts.length, 0)
})

test('xoá cả loạt dãy số 0, hoàn tác một lần là về đủ', async () => {
  const db = await blank()
  for (const [i, s] of ['0000', '000', '100', '0000'].entries()) add(db, 'TEXT_OCR', 10, 20 * i, s)
  removeReading(db, ...readScanned(db).doubts)
  assert.deepEqual(layers(db), ['TEXT_OCR 100'])
  db.transactionManager.undo()
  assert.equal(readScanned(db).doubts.length, 3)
})

test('xác nhận, sửa, xoá: chữ rời danh sách, đổi layer, hoàn tác được, còn nguyên sau khi lưu', async () => {
  const db = await scanned()
  const find = (text: string) => {
    const r = readScanned(db)
    return [...r.doubts, ...r.numbers].find(d => d.text === text)!
  }
  settle(db, find('Ø96'), ' Ø95 ')
  db.transactionManager.undo()
  assert.equal(readScanned(db).doubts.length, 4)
  settle(db, find('Ø96'), 'Ø95')
  settle(db, find('160'))
  settle(db, find('25.5'))
  settle(db, find('20～50'), '20~500')
  removeReading(db, find('40'))
  const left = readScanned(db)
  assert.deepEqual([left.doubts.length, left.numbers.length, left.done], [0, 0, 4])
  assert.deepEqual(layers(db), ['TEXT_OCR %%c95', 'TEXT_OCR 160', 'TEXT_OCR 20', 'TEXT_OCR ～', 'TEXT_OCR 500', 'TEXT_OCR 25.5', 'TEXT_OCR MATERIAL', 'TEXT 999'])
  for (const again of [await open(toDxf(db)), await open(throughDwg(toDxf(db), 'AC1032'))]) {
    const r = readScanned(again)
    assert.deepEqual([r.doubts.length, r.numbers.length, r.done], [0, 0, 4])
  }
})

test('dòng nhiều đoạn: đoạn đầu dài ra thì đoạn sau dời theo; bỏ dấu ～ thì còn một chữ', async () => {
  const db = await scanned()
  const line = () => readScanned(db).doubts.find(d => d.text.startsWith('20'))!
  const old = line()
  settle(db, old, '200～50')
  const xs = old.ids.map(id => (db.getObjectById(id) as AcDbText).position.x)
  assert.deepEqual(xs, [10, 16, 19])
  const next = await scanned()
  settle(next, readScanned(next).doubts[2], '2050')
  assert.deepEqual(layers(next).filter(s => /20/.test(s)), ['TEXT_OCR 2050'])
  assert.ok(!layers(next).some(s => s.includes('～')))
})

test('chỉ lấy các đoạn thẳng dài để khớp ảnh', async () => {
  const db = await blank()
  const put = (x: number) => db.tables.blockTable.modelSpace.appendEntity(new AcDbLine({ x: 0, y: 0, z: 0 }, { x, y: 0, z: 0 }))
  for (const x of [400, 1, 30]) put(x)
  assert.deepEqual(longLines(db), [[[0, 0], [400, 0]], [[0, 0], [30, 0]]])
})
