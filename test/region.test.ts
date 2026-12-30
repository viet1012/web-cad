import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type Corner, findRegion, inside, type Piece, tidy } from '../src/commands/region.ts'

const line = (x0: number, y0: number, x1: number, y1: number): Piece => ({ a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, bulge: 0 })
const circle = (x: number, y: number, r: number): Piece[] => [
  { a: { x: x + r, y }, b: { x: x - r, y }, bulge: 1 },
  { a: { x: x - r, y }, b: { x: x + r, y }, bulge: 1 }
]
const box = (x0: number, y0: number, x1: number, y1: number) => [line(x0, y0, x1, y0), line(x1, y0, x1, y1), line(x1, y1, x0, y1), line(x0, y1, x0, y0)]
/** Diện tích tính bằng cách rải điểm, độc lập với công thức trong code. */
function area(loop: Corner[], size = 100, n = 160) {
  let count = 0
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (inside({ x: -size + ((i + 0.503) * 2 * size) / n, y: -size + ((j + 0.497) * 2 * size) / n }, loop)) count++
  return (count * (2 * size) ** 2) / (n * n)
}
const about = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02 * b, `${a} khác ${b}`)

test('các đường kéo dài cắt nhau: chỉ lấy ô chứa điểm chỉ', () => {
  const r = findRegion([line(-90, 0, 90, 0), line(-90, 40, 90, 40), line(0, -90, 0, 90), line(50, -90, 50, 90)], { x: 20, y: 20 })
  const loop = tidy(r!.outer)
  assert.equal(loop.length, 4)
  about(area(loop), 2000)
  assert.equal(r!.islands.length, 0)
})

test('vùng có cung tròn giữ nguyên là cung', () => {
  const r = findRegion([...circle(0, 0, 50), line(-80, 0, 80, 0)], { x: 0, y: 10 })
  const loop = tidy(r!.outer)
  assert.equal(loop.length, 2)
  assert.ok(loop.some(c => Math.abs(Math.abs(c.bulge) - 1) < 1e-9))
  about(area(loop), (Math.PI * 2500) / 2)
})

test('phần chung của hai đường tròn', () => {
  const r = findRegion([...circle(-20, 0, 40), ...circle(20, 0, 40)], { x: 0, y: 0 })
  about(area(r!.outer), 2 * 1600 * Math.acos(0.5) - 20 * Math.sqrt(4 * 1600 - 1600))
})

test('lỗ bên trong thành đảo, cái lồng trong lỗ thì không', () => {
  const pieces = [...box(-90, -90, 90, 90), ...circle(-40, 0, 20), ...circle(-40, 0, 10), ...box(30, 30, 60, 60)]
  const r = findRegion(pieces, { x: 0, y: 0 })
  assert.equal(r!.islands.length, 2)
  about(area(tidy(r!.outer)), 180 * 180)
  // Chỉ vào giữa vành thì đường ngoài là đường tròn lớn.
  const ring = findRegion(pieces, { x: -55, y: 0 })
  about(area(ring!.outer), Math.PI * 400)
  assert.equal(ring!.islands.length, 1)
})

test('nét cụt và nét vẽ đè không làm hỏng vùng', () => {
  const r = findRegion([...box(0, 0, 60, 40), line(0, 0, 60, 0), line(10, 0, 30, 0), line(30, 40, 30, 20)], { x: 20, y: 20 })
  const loop = tidy(r!.outer)
  assert.equal(loop.length, 4)
  about(area(loop), 2400)
})

test('vùng hở, hoặc chỉ ra ngoài, thì không có kết quả', () => {
  assert.equal(findRegion(box(0, 0, 60, 40).slice(1), { x: 20, y: 20 }), undefined)
  assert.equal(findRegion(box(0, 0, 60, 40), { x: 80, y: 20 }), undefined)
  assert.equal(findRegion([], { x: 0, y: 0 }), undefined)
})

test('toạ độ lớn vẫn đúng', () => {
  const far = 500000
  const r = findRegion(box(far, far, far + 60, far + 40), { x: far + 5, y: far + 5 })
  assert.equal(tidy(r!.outer).length, 4)
})
