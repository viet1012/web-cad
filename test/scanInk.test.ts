import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbCircle, type AcDbDatabase, AcDbLine, AcDbPolyline, AcDbText, AcGePoint2d } from '@mlightcad/data-model'

import { at, ink, pageMatrix } from '../src/io/scanAlign.ts'
import { missing, shapes } from '../src/io/scanInk.ts'
import { blank } from './helpers.ts'

// Tờ A4 nằm ngang, 5 điểm ảnh trên 1 mm.
const [W, H, PAPER] = [1485, 1050, 5]
const M = pageMatrix(W, H, 1 / PAPER, 0, 1.004, 0.006)

function paper(draw: (pen: (a: [number, number], b: [number, number]) => void, ring: (x: number, y: number, r: number) => void) => void) {
  const data = new Uint8Array(W * H).fill(250)
  const dot = (p: [number, number]) => {
    const [x, y] = at(M, p).map(Math.round)
    for (let v = y - 1; v <= y; v++) for (let u = x - 1; u <= x; u++) if (u >= 0 && v >= 0 && u < W && v < H) data[v * W + u] = 20
  }
  draw(
    (a, b) => {
      const n = Math.ceil(8 * Math.hypot(b[0] - a[0], b[1] - a[1]))
      for (let i = 0; i <= n; i++) dot([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
    },
    (x, y, r) => {
      for (let i = 0; i < 60 * r; i++) dot([x + r * Math.cos((i * Math.PI) / 30 / r), y + r * Math.sin((i * Math.PI) / 30 / r)])
    }
  )
  return { w: W, h: H, dark: ink({ w: W, h: H, data }) }
}
const add = (db: AcDbDatabase, ...list: Parameters<typeof db.tables.blockTable.modelSpace.appendEntity>[0][]) => list.forEach(e => db.tables.blockTable.modelSpace.appendEntity(e as never))
const line = (a: number, b: number, c: number, d: number) => new AcDbLine({ x: a, y: b, z: 0 }, { x: c, y: d, z: 0 })

const sheet = paper((pen, ring) => {
  pen([20, 20], [270, 20])
  pen([20, 20], [20, 190])
  ring(200, 120, 25)
  // Nét khuất: dãy gạch 3 mm cách nhau 1 mm.
  for (let x = 60; x < 120; x += 4) pen([x, 100], [x + 3, 100])
  // Hạt bẩn.
  pen([240, 60], [240.6, 60])
})

test('bản vẽ đủ nét thì không báo thiếu', async () => {
  const db = await blank()
  add(db, line(20, 20, 270, 20), line(20, 20, 20, 190), line(60, 100, 120, 100), new AcDbCircle({ x: 200, y: 120, z: 0 }, 25))
  const { gaps, kept } = missing(sheet, shapes(db), M, PAPER)
  assert.deepEqual(gaps, [])
  assert.equal(kept, 1)
})

test('báo đúng chỗ thiếu, gom dãy gạch đứt thành một chỗ, bỏ qua hạt bẩn', async () => {
  const db = await blank()
  add(db, line(20, 20, 270, 20), line(20, 20, 20, 190))
  const { gaps, kept } = missing(sheet, shapes(db), M, PAPER)
  assert.equal(gaps.length, 2)
  const [circle, dashes] = gaps.map(g => g.box)
  for (const [now, want] of [[circle.x0, 175], [circle.x1, 225], [circle.y0, 95], [circle.y1, 145], [dashes.x0, 60], [dashes.x1, 119], [(dashes.y0 + dashes.y1) / 2, 100]]) assert.ok(Math.abs(now - want) < 1.5, `${now} khác ${want}`)
  assert.ok(kept > 0.5 && kept < 0.8, String(kept))
})

test('cung của polyline tính theo đường cong, chữ tính theo ô chữ', async () => {
  const db = await blank()
  const ring = new AcDbPolyline()
  ring.addVertexAt(0, new AcGePoint2d(175, 120), 1)
  ring.addVertexAt(1, new AcGePoint2d(225, 120), 1)
  ring.closed = true
  const text = new AcDbText()
  text.textString = '20~50/55/60'
  text.height = 3
  text.position = { x: 60, y: 98.5, z: 0 } as never
  add(db, line(20, 20, 270, 20), line(20, 20, 20, 190), ring, text)
  const { gaps } = missing(sheet, shapes(db), M, PAPER)
  // Chữ che phần đầu của dãy gạch, phần còn lại vẫn thiếu.
  assert.equal(gaps.length, 1)
  assert.ok(gaps[0].box.x0 > 65 && Math.abs(gaps[0].box.x1 - 119) < 1.5, JSON.stringify(gaps[0].box))
})

test('chữ đọc chắc thì che ảnh gốc bên dưới, chữ nghi ngờ thì không', async () => {
  const db = await blank()
  for (const [x, layer] of [[60, 'TEXT_OCR'], [160, 'TEXT_CHECK']] as const) add(db, Object.assign(new AcDbText(), { textString: '20.5', height: 3, layer, position: { x, y: 100, z: 0 } }))
  const { text } = missing(sheet, shapes(db), M, PAPER)
  const over = (x: number, y: number) => {
    const [u, v] = at(M, [x, y]).map(Math.round)
    return text[v * W + u]
  }
  assert.deepEqual([over(62, 101), over(162, 101), over(62, 110)], [1, 0, 0])
})

test('dấu mộc tròn có chữ không bị báo thiếu, hạt nhiễu không gom thành vùng thiếu', async () => {
  const stamped = paper((pen, ring) => {
    pen([20, 20], [270, 20])
    // Dấu mộc: vành hở một đoạn, hai vạch ngang và chữ.
    for (const r of [15, 15.2]) for (let d = 0; d < 300; d++) pen([100 + r * Math.cos((d * Math.PI) / 180), 100 + r * Math.sin((d * Math.PI) / 180)], [100 + r * Math.cos(((d + 1) * Math.PI) / 180), 100 + r * Math.sin(((d + 1) * Math.PI) / 180)])
    for (const y of [95, 105]) pen([87, y], [113, y])
    for (const y of [89, 91, 98, 100, 102, 108]) for (let x = 93; x < 107; x += 2) pen([x, y], [x + 1.2, y + 1.5])
    // Lỗ thật của bản vẽ: vòng tròn trống.
    ring(200, 120, 15)
    for (let i = 0; i < 3000; i++) {
      const [x, y] = [25 + ((i * 37) % 240), 25 + ((i * 53 + i / 7) % 150)]
      pen([x, y], [x + 0.1, y])
    }
  })
  const db = await blank()
  add(db, line(20, 20, 270, 20))
  const { gaps, lost } = missing(stamped, shapes(db), M, PAPER)
  const [real, ...stamps] = gaps
  assert.ok(!real.stamp && Math.abs(real.box.x0 - 185) < 1.5 && Math.abs(real.box.x1 - 215) < 1.5, JSON.stringify(real))
  assert.ok(stamps.length > 0 && stamps.every(g => g.stamp), JSON.stringify(gaps))
  const [x, y] = at(M, [100, 95]).map(Math.round)
  assert.equal(lost[y * W + x] || lost[(y - 1) * W + x], 0)
})

test('đường bao mất vẫn được báo dù gạch mặt cắt và chữ nằm sát nó', async () => {
  const hatch = Array.from({ length: 31 }, (_, i): [number, number, number, number] => [60 + 2 * i, 100, 72 + 2 * i, 112])
  const drawn = paper(pen => {
    pen([20, 20], [270, 20])
    pen([60, 100], [125, 100])
    for (const [a, b, c, d] of hatch) pen([a, b], [c, d])
  })
  const db = await blank()
  add(db, line(20, 20, 270, 20), ...hatch.map(l => line(...l)))
  const { gaps } = missing(drawn, shapes(db), M, PAPER)
  assert.equal(gaps.length, 1)
  assert.ok(gaps[0].box.x0 < 64 && gaps[0].box.x1 > 121, JSON.stringify(gaps[0].box))
})
