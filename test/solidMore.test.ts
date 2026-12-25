import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type Brep, facesOf, transformBrep } from '../src/solid/brep.ts'
import { type Drawing, strokeLine } from '../src/solid/flat.ts'
import { SolidError } from '../src/solid/kernelOps.ts'
import { box, cone, cylinder, sphere, torus } from '../src/solid/primitives.ts'
import type { Vec } from '../src/solid/vec.ts'
import { circle, kernel, make, mass, polygon, sheet, stored } from './solidHelpers.ts'

const { PI } = Math
const near = (a: number, b: number, tol = 1e-5) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} khác ${b}`)
/** Thể tích đúng, và vẫn đúng sau khi đi qua cả hai dạng lưu của ACIS. */
function check(b: Brep, volume: number, tol = 1e-5) {
  near(mass(b).volume, volume, tol)
  for (const s of stored(b)) near(mass(s).volume, volume, tol)
}
const cut = (a: Brep, ...tools: Brep[]) => make({ op: 'subtract', bodies: [a], tools })[0]
const push = (body: Brep, face: Vec, distance: number) => make({ op: 'presspull', body, face, distance })[0]
const scale = (x: number, y: number, z: number, t: Vec = [0, 0, 0]) => ({ x: [x, 0, 0] as Vec, y: [0, y, 0] as Vec, z: [0, 0, z] as Vec, t })
const stretch = (body: Brep, x: number, y: number, z: number, t?: Vec) => make({ op: 'stretch', body, motion: scale(x, y, z, t) })[0]
const lift = (b: Brep, z: number) => transformBrep(b, scale(1, 1, 1, [0, 0, z]))
const refuses = (f: () => unknown, text: RegExp) => assert.throws(f, (e: Error) => e instanceof SolidError && text.test(e.message))

test('loft tiết diện có lỗ: ống côn, hai lỗ lệch vị trí', () => {
  const ring = (r: number, hole: number) => sheet(circle([0, 0, 0], r), circle([0, 0, 0], hole))
  const [pipe] = make({ op: 'loft', sections: [ring(20, 15), lift(ring(10, 5), 30)], ruled: true })
  check(pipe, (30 * PI * (400 + 200 + 100)) / 3 - (30 * PI * (225 + 75 + 25)) / 3)

  const plate = (a: number, b: number) =>
    sheet(polygon([[0, 0, 0], [100, 0, 0], [100, 40, 0], [0, 40, 0]]), circle([a, 20, 0], 5), circle([b, 20, 0], 8))
  // Thứ tự hai lỗ bị đảo ở tiết diện trên: vẫn phải nối lỗ với lỗ cùng bên.
  const [block] = make({ op: 'loft', sections: [plate(20, 70), lift(sheet(polygon([[0, 0, 0], [100, 0, 0], [100, 40, 0], [0, 40, 0]]), circle([75, 20, 0], 8), circle([25, 20, 0], 5)), 50)], ruled: true })
  check(block, 100 * 40 * 50 - 50 * PI * (25 + 64))
  refuses(() => make({ op: 'loft', sections: [plate(20, 70), lift(ring(20, 5), 30)], ruled: true }), /same number of holes/)
})

test('đổi đường kính lỗ và trục bằng PRESSPULL', () => {
  const base = box([0, 0, 0], [100, 60, 40])
  const through = cut(base, cylinder([50, 30, -5], 10, 60))
  check(push(through, [60, 30, 20], 4), 240000 - PI * 36 * 40)
  check(push(through, [60, 30, 20], -5), 240000 - PI * 225 * 40)
  const blind = cut(base, cylinder([50, 30, 15], 10, 60))
  check(push(blind, [60, 30, 25], -2), 240000 - PI * 144 * 25)
  const boss = make({ op: 'union', bodies: [base, cylinder([50, 30, 40], 10, 20)] })[0]
  check(push(boss, [60, 30, 50], 3), 240000 + PI * 169 * 20)
  check(push(boss, [60, 30, 50], -3), 240000 + PI * 49 * 20)
  // Vỏ ngoài của ống dày lên mà lòng ống vẫn rỗng.
  check(push(cut(cylinder([0, 0, 0], 20, 50), cylinder([0, 0, -1], 15, 60)), [20, 0, 25], 5), PI * 50 * (625 - 225))
  refuses(() => push(through, [60, 30, 20], 10), /radius/)
})

test('PRESSPULL lỗ thoát ra mặt nghiêng, mặt nón và chỏm cầu', () => {
  const ramp = make({ op: 'slice', bodies: [box([0, 0, 0], [100, 60, 80])], at: [0, 0, 60], normal: [0.3, 0, 1] }).sort((a, b) => mass(b).volume - mass(a).volume)[0]
  const solid = mass(ramp).volume
  const holed = cut(ramp, cylinder([50, 30, -5], 10, 200))
  // Chiều cao trung bình của lỗ là chiều cao tại tâm.
  check(push(holed, [60, 30, 10], -5), solid - PI * 225 * 45)
  const c = cone([0, 0, 0], 20, 30, 10)
  const k = 2 * Math.hypot(1, 1 / 3)
  check(push(c, [15, 0, 15], 2), (30 * PI * ((20 + k) ** 2 + (20 + k) * (10 + k) + (10 + k) ** 2)) / 3)
  const dome = make({ op: 'slice', bodies: [sphere([0, 0, 0], 20)], at: [0, 0, 5], normal: [0, 0, 1] }).find(b => mass(b).center[2] > 5)!
  check(push(dome, [0, 0, 20], 5), (PI * 400 * (3 * 25 - 20)) / 3, 1e-4)
  check(push(sphere([0, 0, 0], 10), [10, 0, 0], 2), (4 * PI * 1728) / 3)
})

test('PRESSPULL từ chối mặt tròn không tự đổi bán kính được', () => {
  const rounded = make({ op: 'fillet', body: box([0, 0, 0], [100, 60, 40]), edges: [[0, 0, 20]], radius: 5 })[0]
  refuses(() => push(rounded, [5 - 5 * Math.SQRT1_2, 5 - 5 * Math.SQRT1_2, 20], 1), /all the way around/)
  const cross = make({ op: 'union', bodies: [cylinder([0, 0, 0], 10, 60), transformBrep(cylinder([0, 0, -40], 5, 80), { x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0], t: [0, 0, 30] })] })[0]
  refuses(() => push(cross, [5, 30, 30], 1), /another round face/)
})

test('co giãn không đều: trụ, nón nghiêng, cầu, xuyến', () => {
  check(stretch(cylinder([5, 5, 0], 10, 30), 2, 1, 1), 2 * PI * 3000)
  check(stretch(cone([0, 0, 0], 10, 30, 4), 1, 3, 0.5), 1.5 * 10 * PI * (100 + 40 + 16), 1e-4)
  check(stretch(cone([0, 0, 0], 10, 30, 0), 2, 1, 1), 2 * PI * 1000, 1e-4)
  const egg = stretch(sphere([100, 0, 0], 10), 1, 2, 3, [7, 0, 0])
  check(egg, 8000 * PI, 1e-4)
  const m = mass(egg)
  for (const [i, v] of [97, -20, -30].entries()) near(m.min[i], v, 1e-3)
  for (const [i, v] of [117, 20, 30].entries()) near(m.max[i], v, 1e-3)
  check(stretch(torus([0, 0, 0], 20, 5), 1, 1.5, 2), 3 * 2 * PI * PI * 20 * 25, 1e-4)
})

test('co giãn theo hướng chéo giữ đúng mặt nón', () => {
  // Trượt ngang (shear) làm trục nón đổi hướng, là trường hợp khó nhất.
  const motion = { x: [1, 0, 0] as Vec, y: [0, 1, 0] as Vec, z: [0.5, 0.2, 1] as Vec, t: [3, 4, 5] as Vec }
  const c = cone([0, 0, 0], 10, 30, 4)
  const direct = transformBrep(c, motion)
  const side = facesOf(direct).find(f => f.surface.kind === 'cone')!.surface
  assert.ok(side.kind === 'cone' && side.ratio < 1)
  near(mass(direct).volume, 10 * PI * 156, 1e-4)
  for (const s of stored(direct)) near(mass(s).volume, 10 * PI * 156, 1e-4)
})

test('khối đã bo và khoan lỗ vẫn co giãn được, rồi sửa tiếp được', () => {
  const edges: Vec[] = [[0, 0, 20], [50, 0, 40], [0, 30, 40]]
  const part = make({ op: 'fillet', body: cut(box([0, 0, 0], [100, 60, 40]), cylinder([50, 30, -5], 10, 60)), edges, radius: 6 })[0]
  assert.ok(facesOf(part).some(f => f.surface.kind === 'sphere'))
  const wide = stretch(part, 1, 1, 2)
  check(wide, mass(part).volume * 2, 1e-4)
  const [low] = make({ op: 'slice', bodies: [wide], at: [0, 0, 40], normal: [0, 0, 1] })
  assert.ok(mass(low).volume > 0)
})

const S = Math.SQRT1_2
const FRONT = { toward: [0, -1, 0] as Vec, right: [1, 0, 0] as Vec }
const TOP = { toward: [0, 0, 1] as Vec, right: [1, 0, 0] as Vec }
const ISO = { toward: [1, -1, 1] as Vec, right: [S, S, 0] as Vec }
const project = (bodies: Brep[], ...views: (typeof FRONT)[]): Drawing[] => kernel({ op: 'project', bodies, views }).drawings!
const kinds = (d: Drawing['visible']) => d.map(s => s.kind).sort().join()
const length = (d: Drawing['visible']) =>
  d.flatMap(s => strokeLine(s).slice(1).map((p, i) => Math.hypot(p[0] - strokeLine(s)[i][0], p[1] - strokeLine(s)[i][1]))).reduce((a, b) => a + b, 0)

test('chiếu hộp: không có nét trùng, nét khuất đúng', () => {
  const [front, iso] = project([box([1000, 2000, 0], [1100, 2060, 40])], FRONT, ISO)
  assert.equal(front.visible.length, 4)
  assert.equal(front.hidden.length, 0)
  near(length(front.visible), 280)
  assert.equal(iso.visible.length, 9)
  assert.equal(iso.hidden.length, 3)
})

test('chiếu khối có lỗ: đường tròn thật và nét khuất của lỗ', () => {
  const part = cut(box([0, 0, 0], [100, 60, 40]), cylinder([50, 30, -5], 10, 60))
  const [top, front] = project([part], TOP, FRONT)
  assert.equal(kinds(top.visible), 'ellipse,line,line,line,line')
  assert.equal(top.hidden.length, 0)
  const hole = top.visible.find(s => s.kind === 'ellipse')!
  assert.ok(hole.kind === 'ellipse' && hole.ratio === 1)
  near(Math.hypot(...hole.major), 10)
  near(hole.to - hole.from, PI * 2)
  assert.equal(kinds(front.visible), 'line,line,line,line')
  assert.equal(kinds(front.hidden), 'line,line')
  near(length(front.hidden), 80)
})

test('chiếu trụ, cầu: đường bao đầy đủ và không vẽ đường nối', () => {
  const [side, tilted] = project([cylinder([0, 0, 0], 10, 30)], FRONT, ISO)
  assert.equal(side.visible.length, 4)
  near(length(side.visible), 100)
  assert.equal(side.hidden.length, 0)
  // Đáy trên trọn vòng, đáy dưới nửa vòng, hai đường bao.
  assert.equal(kinds(tilted.visible), 'ellipse,ellipse,line,line')
  assert.equal(kinds(tilted.hidden), 'ellipse')
  const [ball] = project([sphere([0, 0, 0], 10)], ISO)
  assert.equal(kinds(ball.visible), 'ellipse')
  near(length(ball.visible), 20 * PI, 1e-2)
})

test('khối đứng trước che khối đứng sau', () => {
  const [d] = project([box([0, 0, 0], [10, 10, 10]), box([2, 20, 2], [8, 30, 8])], FRONT)
  assert.equal(d.visible.length, 4)
  assert.equal(d.hidden.length, 4)
  near(length(d.hidden), 24)
})

test('cắt mặt nón ra hypebol và parabol, ghép lại vẫn đủ thể tích', () => {
  const body = cone([0, 0, 0], 20, 40, 5)
  const v = mass(body).volume
  near(v, (Math.PI * 40 * (400 + 100 + 25)) / 3)
  const cuts: [Vec, Vec][] = [
    [[3, 0, 0], [1, 0, 0]],
    [[0, 11, 0], [0.2, 1, 0.05]],
    // Song song với đường sinh: parabol.
    [[4, 0, 10], [40, 0, 15]]
  ]
  for (const [at, normal] of cuts) {
    const parts = make({ op: 'slice', bodies: [body], at, normal })
    assert.equal(parts.length, 2)
    const curves = parts.flatMap(b => facesOf(b).flatMap(f => f.loops.flatMap(l => l.map(c => c.edge.curve?.kind))))
    assert.ok(curves.includes('nurbs'))
    near(parts.reduce((s, b) => s + mass(b).volume, 0), v)
    for (const b of parts) for (const again of stored(b)) near(mass(again).volume, mass(b).volume)
    const joined = make({ op: 'union', bodies: parts })
    assert.equal(joined.length, 1)
    near(mass(joined[0]).volume, v)
  }
})
