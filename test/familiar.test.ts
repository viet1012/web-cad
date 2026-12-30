import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbPolyline } from '@mlightcad/data-model'

import { calculate } from '../src/commands/calc.ts'
import { fitted, reversed, setVertices, type Vertex, verticesOf } from '../src/commands/poly.ts'
import { roundOf } from '../src/commands/region.ts'
import { changeCase, toCsv } from '../src/commands/words.ts'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} khác ${b}`)
const v = (x: number, y: number, bulge = 0, w0 = 0, w1 = 0): Vertex => ({ x, y, bulge, w0, w1 })

test('máy tính: thứ tự phép tính, hàm, góc theo độ', () => {
  near(calculate('1 + 2*3'), 7)
  near(calculate('-(2+3)*2^2'), -20)
  near(calculate('2^3^2'), 512)
  near(calculate('sqrt(3^2 + 4^2) / .5'), 10)
  near(calculate('100*SIN(30)'), 50)
  near(calculate('pi*25^2/4'), (Math.PI * 625) / 4)
  near(calculate('max(3, 8, 5) - 1e-3'), 7.999)
  for (const bad of ['', '1+', '(2', '2 2', 'x+1', '1/0', 'constructor(1)']) assert.throws(() => calculate(bad), bad)
})

test('đổi chữ hoa, chữ thường không đụng tới mã định dạng', () => {
  assert.equal(changeCase('bản vẽ đường kính %%c20', 'Upper'), 'BẢN VẼ ĐƯỜNG KÍNH %%c20')
  assert.equal(changeCase('{\\H0.7x;\\Stol^ tol;}abc\\Pdef', 'Upper'), '{\\H0.7x;\\Stol^ tol;}ABC\\PDEF')
  assert.equal(changeCase('ĐƯỜNG TÂM', 'Lower'), 'đường tâm')
  assert.equal(changeCase('GHI CHÚ KỸ THUẬT', 'Title'), 'Ghi Chú Kỹ Thuật')
  assert.equal(changeCase('VÁT MÉP C0.5. KHÔNG BA VIA\\PMẠ KẼM', 'Sentence'), 'Vát mép c0.5. Không ba via\\PMạ kẽm')
})

test('CSV: ô có dấu phẩy, ngoặc kép, và ô trông như công thức', () => {
  assert.equal(toCsv([['a,b', 'c"d', 5], ['=1+1', '-2.5', '@x']]), '\uFEFF"a,b","c""d",5\r\n\'=1+1,-2.5,\'@x')
})

test('đảo chiều polyline: đi ngược lại, cung và bề rộng theo đúng đoạn', () => {
  const list = [v(0, 0, 0.5, 1, 2), v(10, 0, 0, 3, 4), v(10, 10)]
  const back = reversed(list, false)
  assert.deepEqual(back.map(p => [p.x, p.y]), [[10, 10], [10, 0], [0, 0]])
  assert.deepEqual([back[0].w0, back[0].w1, back[1].bulge, back[1].w0, back[1].w1], [4, 3, -0.5, 2, 1])
  const shut = [v(0, 0, 1), v(10, 0, 0.2), v(10, 10, 0.3)]
  assert.deepEqual(reversed(reversed(shut, true), true).map(p => [p.x, p.y, p.bulge]), shut.map(p => [p.x, p.y, p.bulge]))
})

/** Hướng đi vào và đi ra tại từng đỉnh phải trùng nhau. */
function smooth(list: Vertex[], closed: boolean) {
  const n = list.length
  const ends = list.slice(0, closed ? n : n - 1).map((p, i) => {
    const q = list[(i + 1) % n]
    const chord = Math.atan2(q.y - p.y, q.x - p.x)
    const half = roundOf({ a: p, b: q, bulge: p.bulge }) ? 2 * Math.atan(p.bulge) : 0
    return [chord - half, chord + half]
  })
  for (let i = closed ? 0 : 1; i < ends.length; i++) {
    const d = ends[i][0] - ends[(i + ends.length - 1) % ends.length][1]
    near(Math.atan2(Math.sin(d), Math.cos(d)), 0)
  }
}

test('Fit: đi qua mọi đỉnh và trơn ở mọi chỗ nối', () => {
  const zigzag = [v(0, 0), v(20, 15), v(45, -5), v(70, 20), v(100, 20)]
  const open = fitted(zigzag, false)
  for (const p of zigzag) assert.ok(open.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 1e-9))
  smooth(open, false)
  smooth(fitted([v(0, 0), v(40, 0), v(50, 30), v(0, 40)], true), true)
  // Bốn đỉnh hình vuông thành đúng đường tròn.
  const round = fitted([v(10, 0), v(0, 10), v(-10, 0), v(0, -10)], true)
  assert.equal(round.length, 4)
  round.forEach(p => near(p.bulge, Math.tan(Math.PI / 8)))
})

test('ghi lại các đỉnh vào polyline', () => {
  const p = new AcDbPolyline()
  setVertices(p, [v(0, 0, 1, 2, 2), v(10, 0)], true)
  setVertices(p, reversed(verticesOf(p), true))
  assert.equal(p.numberOfVertices, 2)
  assert.equal(p.closed, true)
})
