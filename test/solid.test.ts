import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type Brep, facesOf, transformBrep } from '../src/solid/brep.ts'
import { box, cone, cylinder, pyramid, sphere, torus, wedge } from '../src/solid/primitives.ts'
import type { Vec } from '../src/solid/vec.ts'
import { wireframe } from '../src/solid/wire.ts'
import { circle, kernel, make, mass, polygon, sheet, spline, stored } from './solidHelpers.ts'

const { PI } = Math
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} khác ${b}`)

/** Thể tích đúng, và giữ nguyên sau khi lưu rồi đọc lại. */
function check(b: Brep, volume: number, tol = 1e-6) {
  near(mass(b).volume, volume, tol)
  for (const s of stored(b)) {
    near(mass(s).volume, volume, tol)
    assert.equal(facesOf(s).length, facesOf(b).length)
  }
}

const cube = box([0, 0, 0], [100, 60, 40])

test('khối cơ bản có thể tích đúng công thức', () => {
  check(cube, 240000)
  check(box([10, 10, 10], [-10, -20, -5]), 20 * 30 * 15)
  for (const b of [[30, 20, 10], [-30, 20, 10], [30, -20, 10], [30, 20, -10], [-30, -20, -10]] as Vec[]) check(wedge([0, 0, 0], b), 3000)
  check(pyramid([5, 5, 0], 4, Math.SQRT2 * 10, 30), (400 * 30) / 3)
  check(pyramid([0, 0, 0], 6, 10, -12, 5), (12 / 3) * (1.5 * Math.sqrt(3)) * (100 + 25 + 50))
  check(cylinder([7, 8, 9], 5, 20), PI * 25 * 20)
  check(cylinder([0, 0, 0], 5, -20), PI * 25 * 20)
  check(cone([0, 0, 0], 6, 15, 0), PI * 36 * 5)
  check(cone([0, 0, 0], 6, -15, 0), PI * 36 * 5)
  check(cone([0, 0, 0], 6, 9, 3), (PI * 9 * (36 + 9 + 18)) / 3)
  check(cone([0, 0, 0], 3, 9, 6), (PI * 9 * (36 + 9 + 18)) / 3)
  check(sphere([1, 2, 3], 10), (4 / 3) * PI * 1000)
  check(torus([0, 0, 0], 20, 5), 2 * PI * PI * 20 * 25)
})

test('đùn hình có lỗ, có cung, có elip và spline', () => {
  const plate = sheet(polygon([[0, 0, 0], [50, 0, 0], [50, 30, 0], [0, 30, 0]]), circle([25, 15, 0], 10))
  check(make({ op: 'extrude', profiles: [plate], vector: [0, 0, 8] })[0], (1500 - PI * 100) * 8)
  check(make({ op: 'extrude', profiles: [plate], vector: [0, 0, -8] })[0], (1500 - PI * 100) * 8)
  check(make({ op: 'extrude', profiles: [sheet(circle([0, 0, 0], 10, 0.5))], vector: [0, 0, 7] })[0], PI * 50 * 7)
  const curve = spline([[0, 0, 0], [10, 20, 0], [25, -5, 0], [40, 30, 0], [50, 0, 0]])
  const back = polygon([[50, 0, 0], [50, -20, 0], [0, -20, 0], [0, 0, 0]]).slice(0, 3)
  back[0].from = curve.to
  back[2].to = curve.from
  // Chiều đi: đáy trước, rồi đường cong đi ngược về.
  const loop = [...back, curve]
  const odd: Brep = { sheet: true, lumps: [[[{ surface: { kind: 'plane', at: [0, 0, 0], normal: [0, 0, -1], u: [1, 0, 0] }, reversed: false, loops: [loop.map(edge => ({ edge, reversed: false }))] }]]] }
  const [solid] = make({ op: 'extrude', profiles: [odd], vector: [0, 0, 12] })
  assert.ok(facesOf(solid).some(f => f.surface.kind === 'nurbs' && f.loops.flat().every(c => c.pcurve)))
  check(solid, mass(solid).volume)
})

test('đùn vát thu nhỏ dần', () => {
  const square = sheet(polygon([[0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0]]))
  const [s] = make({ op: 'extrude', profiles: [square], vector: [0, 0, 10], taper: Math.atan(0.5) })
  check(s, (10 / 3) * (400 + 100 + 200))
  const [disc] = make({ op: 'extrude', profiles: [sheet(circle([0, 0, 0], 10))], vector: [0, 0, 10], taper: Math.atan(0.5) })
  check(disc, (PI * 10 * (100 + 25 + 50)) / 3)
})

test('tròn xoay đủ vòng và một phần', () => {
  const p = sheet(polygon([[10, 0, 0], [15, 0, 0], [15, 8, 0], [10, 8, 0]]))
  const turn = (angle: number) => make({ op: 'revolve', profiles: [p], at: [0, 0, 0], axis: [0, 1, 0], angle })[0]
  check(turn(2 * PI), PI * (225 - 100) * 8)
  check(turn(PI / 2), (PI * (225 - 100) * 8) / 4)
  check(turn(-PI / 2), (PI * (225 - 100) * 8) / 4)
  // Hình chạm trục: nón đặc có đỉnh.
  const tri = sheet(polygon([[0, 0, 0], [6, 0, 0], [0, 15, 0]]))
  check(make({ op: 'revolve', profiles: [tri], at: [0, 0, 0], axis: [0, 1, 0], angle: 2 * PI })[0], PI * 36 * 5)
  // Tiết diện tròn: xuyến, thể tích theo định lý Pappus.
  check(make({ op: 'revolve', profiles: [sheet(circle([20, 0, 0], 5))], at: [0, 0, 0], axis: [0, 1, 0], angle: 2 * PI })[0], 2 * PI * PI * 20 * 25)
})

test('tròn xoay đường spline ra mặt spline lưu được', () => {
  const curve = spline([[5, 0, 0], [12, 5, 0], [3, 12, 0], [10, 18, 0], [6, 24, 0]])
  const rest = polygon([[6, 24, 0], [0, 24, 0], [0, 0, 0], [5, 0, 0]]).slice(0, 3)
  rest[0].from = curve.to
  rest[2].to = curve.from
  const p: Brep = { sheet: true, lumps: [[[{ surface: { kind: 'plane', at: [0, 0, 0], normal: [0, 0, 1], u: [1, 0, 0] }, reversed: false, loops: [[curve, ...rest].map(edge => ({ edge, reversed: false }))] }]]] }
  const [s] = make({ op: 'revolve', profiles: [p], at: [0, 0, 0], axis: [0, 1, 0], angle: 2 * PI })
  assert.ok(facesOf(s).some(f => f.surface.kind === 'nurbs'))
  check(s, mass(s).volume, 1e-5)
})

test('cộng, trừ, giao', () => {
  const drill = cylinder([50, 30, -5], 12, 60)
  const holed = make({ op: 'subtract', bodies: [cube], tools: [drill] })[0]
  check(holed, 240000 - PI * 144 * 40)
  assert.equal(facesOf(holed).length, 7)
  check(make({ op: 'intersect', bodies: [cube, drill] })[0], PI * 144 * 40)
  // Hai hộp áp sát: gộp thành một hộp 6 mặt.
  const joined = make({ op: 'union', bodies: [cube, box([100, 0, 0], [150, 60, 40])] })[0]
  check(joined, 360000)
  assert.equal(facesOf(joined).length, 6)
  // Hai ống xuyên vuông góc: giao tuyến là đường spline. Thể tích chung là 16r³/3.
  const a = cylinder([0, 0, -30], 10, 60)
  const b = transformBrep(a, { x: [0, 0, -1], y: [0, 1, 0], z: [1, 0, 0], t: [0, 0, 0] })
  check(make({ op: 'intersect', bodies: [a, b] })[0], 16000 / 3, 1e-4)
  check(make({ op: 'union', bodies: [a, b] })[0], 2 * PI * 100 * 60 - 16000 / 3, 1e-4)
  // Rời nhau: một đối tượng hai phần. Lỗ rỗng bên trong cũng phải giữ.
  const far = make({ op: 'union', bodies: [cube, box([200, 0, 0], [210, 10, 10])] })[0]
  assert.equal(far.lumps.length, 2)
  check(far, 241000)
  const hollow = make({ op: 'subtract', bodies: [cube], tools: [sphere([50, 30, 20], 10)] })[0]
  assert.equal(hollow.lumps[0].length, 2)
  check(hollow, 240000 - (4 / 3) * PI * 1000)
  assert.throws(() => make({ op: 'intersect', bodies: [cube, box([500, 0, 0], [510, 10, 10])] }), /do not overlap/)
  assert.deepEqual(make({ op: 'subtract', bodies: [box([1, 1, 1], [2, 2, 2])], tools: [cube] }), [])
})

test('cắt đôi bằng mặt phẳng', () => {
  const parts = make({ op: 'slice', bodies: [cube], at: [30, 0, 0], normal: [1, 0, 0] })
  assert.deepEqual(parts.map(p => Math.round(mass(p).volume)).sort((x, y) => x - y), [72000, 168000])
  parts.forEach(p => check(p, mass(p).volume))
  // Nhân 3D xấp xỉ biên của phần mặt cầu khi đo, nên chỉ đúng tới cỡ 4e-5.
  check(make({ op: 'slice', bodies: [sphere([0, 0, 0], 10)], at: [0, 0, 0], normal: [1, 1, 1] })[0], (2 / 3) * PI * 1000, 1e-4)
})

test('bo cạnh, vát cạnh, tạo vỏ, đẩy mặt', () => {
  check(make({ op: 'fillet', body: cube, edges: [[0, 0, 20]], radius: 5 })[0], 240000 - (25 - (PI * 25) / 4) * 40)
  check(make({ op: 'chamfer', body: cube, edges: [[0, 0, 20]], distance: 5 })[0], 240000 - 12.5 * 40)
  // Ba cạnh chụm ở một góc: có mặt cầu ở góc.
  const corner = make({ op: 'fillet', body: cube, edges: [[0, 0, 20], [50, 0, 0], [0, 30, 0]], radius: 5 })[0]
  assert.ok(facesOf(corner).some(f => f.surface.kind === 'sphere'))
  check(corner, mass(corner).volume)
  // Miệng trụ bo tròn: mặt xuyến.
  const rim = make({ op: 'fillet', body: cylinder([0, 0, 0], 10, 20), edges: [[-10, 0, 20]], radius: 3 })[0]
  assert.ok(facesOf(rim).some(f => f.surface.kind === 'torus'))
  check(rim, mass(rim).volume)
  check(make({ op: 'shell', body: cube, open: [[50, 30, 40]], thickness: 2 })[0], 240000 - 96 * 56 * 38)
  check(make({ op: 'presspull', body: cube, face: [50, 30, 40], distance: 10 })[0], 300000)
  check(make({ op: 'presspull', body: cube, face: [50, 30, 40], distance: -10 })[0], 180000)
  assert.throws(() => make({ op: 'fillet', body: cube, edges: [[0, 0, 20]], radius: 500 }), /smaller radius/)
})

test('quét theo đường và nối tiết diện', () => {
  const path = polygon([[0, 0, 0], [0, 0, 50], [40, 0, 50]]).slice(0, 2)
  const ring = sheet(circle([0, 0, 0], 5), circle([0, 0, 0], 3))
  const [pipe] = make({ op: 'sweep', profile: ring, path })
  check(pipe, PI * 16 * 90, 1e-4)
  const top = transformBrep(sheet(circle([0, 0, 0], 5)), { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], t: [0, 0, 20] })
  check(make({ op: 'loft', sections: [sheet(circle([0, 0, 0], 10)), top], ruled: true })[0], (PI * 20 * (100 + 25 + 50)) / 3, 1e-4)
})

test('dời, xoay, phóng, soi gương giữ đúng khối', () => {
  const part = make({ op: 'fillet', body: make({ op: 'subtract', bodies: [cube], tools: [cone([50, 30, 40], 10, -20, 4)] })[0], edges: [[0, 0, 20]], radius: 5 })[0]
  const v = mass(part).volume
  const c = Math.cos(0.7)
  const s = Math.sin(0.7)
  check(transformBrep(part, { x: [c, s, 0], y: [-s, c, 0], z: [0, 0, 1], t: [142000, 56000, 900] }), v, 1e-5)
  check(transformBrep(part, { x: [-2, 0, 0], y: [0, 2, 0], z: [0, 0, 2], t: [5, 5, 5] }), v * 8, 1e-5)
  // Kéo méo: làm được cả với biên cong, mặt trụ và mặt nón.
  const stretch = { x: [2, 0, 0.3], y: [0, 1, 0], z: [0, 0.5, -3], t: [0, 0, 0] } as const
  check(transformBrep(cube, stretch), 240000 * 6)
  const oval = facesOf(transformBrep(sheet(circle([0, 0, 0], 10, 0.5)), { x: [1, 0, 0], y: [1, 2, 0], z: [0, 0, 1], t: [0, 0, 0] }))[0].loops[0][0].edge.curve!
  assert.ok(oval.kind === 'ellipse')
  near(Math.hypot(...oval.major) ** 2 * oval.ratio, 100)
  check(transformBrep(part, stretch), v * 6, 1e-3)
})

test('ở toạ độ công trình rất lớn vẫn tính chính xác', () => {
  const at = (b: Brep) => transformBrep(b, { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], t: [2160432.3, -818064.9, 12.5] })
  const [r] = make({ op: 'subtract', bodies: [at(cube)], tools: [at(cylinder([50, 30, -5], 12, 60))] })
  check(r, 240000 - PI * 144 * 40)
})

test('khung dây có đường sinh và không vượt ra ngoài khối', () => {
  const lines = (b: Brep) => wireframe(b).length / 6
  assert.equal(lines(cube), 12)
  // Hai vòng tròn và bốn đường sinh.
  assert.equal(lines(cylinder([0, 0, 0], 5, 10)), 2 * 48 + 4)
  assert.equal(lines(cone([0, 0, 0], 5, 10, 0)), 48 + 4)
  assert.equal(lines(sphere([0, 0, 0], 5)), 4 * 24 + 48)
  assert.equal(lines(torus([0, 0, 0], 10, 2)), 8 * 48)
  for (const b of make({ op: 'slice', bodies: [sphere([0, 0, 0], 10)], at: [0, 0, 3], normal: [0, 0, 1] })) {
    const { min, max } = mass(b)
    const w = wireframe(b)
    assert.ok(w.length > 6 * 60)
    for (let i = 0; i < w.length; i++) assert.ok(w[i] >= min[i % 3] - 0.02 && w[i] <= max[i % 3] + 0.02)
  }
})

test('lưới hiển thị bám đúng bề mặt', () => {
  const [m] = kernel({ op: 'mesh', bodies: [sphere([1000, 0, 0], 10)] }).meshes!
  assert.ok(m.faces[0].triangles.length > 100)
  for (const p of m.faces[0].points) near(Math.hypot(p[0] - 1000, p[1], p[2]), 10, 1e-5)
})
