import assert from 'node:assert/strict'
import { test } from 'node:test'

import { acrossRound, angleOf, blend, directions, follow, gridStep, meet, middle, type Path, type Sight, tangents, toGrid } from '../src/commands/tracking.ts'
import type { Vec } from '../src/solid/vec.ts'

const X: Vec = [1, 0, 0]
const Y: Vec = [0, 1, 0]
const near = (a: readonly number[] | undefined, b: number[]) => assert.ok(a && a.every((v, i) => Math.abs(v - b[i]) < 1e-9), `${a} khác ${b}`)
/** Nhìn thẳng từ trên xuống, 1 đơn vị là 1 pixel. */
const looking = (x: number, y: number): Sight => ({ ray: { at: [x, y, 100], dir: [0, 0, -1] }, mouse: [x, y], project: p => [p[0], p[1]], reach: 10 })
const through = (origin: Vec, name = 'Endpoint'): Path[] => [X, Y].map(dir => ({ origin, dir, name }))

test('con trỏ gần đường gióng thì dính vào, xa thì không', () => {
  const paths = through([100, 50, 0])
  const got = follow(paths, looking(300, 56))
  near(got?.point, [300, 50, 0])
  assert.equal(got?.on.length, 1)
  assert.equal(follow(paths, looking(300, 75)), undefined)
})

test('gần chỗ hai đường gióng cắt nhau thì lấy đúng giao điểm', () => {
  const got = follow([...through([100, 50, 0]), ...through([300, 200, 0])], looking(294, 55))
  near(got?.point, [300, 50, 0])
  assert.equal(got?.on.length, 2)
  // Hướng quay về phía con trỏ, để gõ chiều dài đi đúng chiều.
  near(got?.on.find(p => p.origin[1] === 200)?.dir, [0, -1, 0])
})

test('point filters: lấy trục nêu tên từ điểm đầu, trục còn lại từ điểm sau', () => {
  near(blend('X', [1, 2, 3], [7, 8, 9]), [1, 8, 9])
  near(blend('XY', [1, 2, 3], [7, 8, 9]), [1, 2, 9])
  near(blend('YZ', [1, 2, 3], [7, 8, 9]), [7, 2, 3])
})

test('sát điểm gốc thì không đoán hướng', () => {
  assert.equal(follow(through([100, 50, 0]), looking(104, 53)), undefined)
})

test('Ortho: chỉ dừng trên phương đang khoá, và bắt được chỗ gặp đường gióng', () => {
  const held: Path = { origin: [0, 0, 0], dir: X, name: 'Ortho' }
  near(follow(through([200, 90, 0]), looking(194, 40), held)?.point, [200, 0, 0])
  near(follow(through([200, 90, 0]), looking(150, 40), held)?.point, [150, 0, 0])
})

test('đường gióng qua điểm ở độ cao khác vẫn gặp nhau khi nhìn từ trên xuống', () => {
  near(meet({ origin: [0, 0, 5], dir: X, name: '' }, { origin: [30, 40, 0], dir: Y, name: '' }), [30, 0, 5])
  assert.equal(meet({ origin: [0, 0, 0], dir: X, name: '' }, { origin: [0, 9, 0], dir: X, name: '' }), undefined)
})

test('hướng gióng theo góc Polar', () => {
  assert.equal(directions(X, Y).length, 2)
  const ways = directions(X, Y, 45)
  assert.equal(ways.length, 4)
  assert.ok(ways.some(d => Math.abs(d[0] - Math.SQRT1_2) < 1e-12 && Math.abs(d[1] - Math.SQRT1_2) < 1e-12))
  assert.equal(angleOf([0, -1, 0], X, Y), 270)
  assert.equal(angleOf([1, -1e-15, 0], X, Y), 0)
})

test('mắt lưới, bước lưới và điểm giữa', () => {
  assert.equal(toGrid(14.9, 10), 10)
  assert.equal(toGrid(-16, 10), -20)
  assert.equal(gridStep(10, 2), 10)
  assert.equal(gridStep(10, 0.05), 250)
  assert.equal(gridStep(0, 1), 0)
  near(middle([0, 0, 10], [20, 40, 30]), [10, 20, 20])
})

test('tiếp điểm và chân vuông góc trên đường tròn đủ vòng', () => {
  const round = { center: [0, 0, 0] as Vec, normal: [0, 0, 1] as Vec, radius: 6 }
  const got = tangents(round, [12, 0, 3])
  near(got[0], [3, 6 * Math.sin(Math.PI / 3), 0])
  near(got[1], [3, -6 * Math.sin(Math.PI / 3), 0])
  assert.deepEqual(tangents(round, [2, 0, 0]), [])
  near(acrossRound(round, [0, 20, 0])[0], [0, 6, 0])
  near(acrossRound(round, [0, 20, 0])[1], [0, -6, 0])
})
