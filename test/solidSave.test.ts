import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { type AcDbDatabase, AcDbOsnapMode, AcGeMatrix3d } from '@mlightcad/data-model'

import { type Brep, facesOf } from '../src/solid/brep.ts'
import { convertSolids } from '../src/solid/dxfPayloads.ts'
import { brepOf, ghost, installSolids, isSolid, onMeshWanted, setMesh, shade, solidEntity } from '../src/solid/entity.ts'
import { box, cone, cylinder, sphere, torus } from '../src/solid/primitives.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'
import { kernel, make, mass } from './solidHelpers.ts'

// Kênh nhường lượt mở suốt đời trang; ở Node phải đóng lại thì tiến trình mới thoát.
const channels: MessageChannel[] = []
const Channel = globalThis.MessageChannel
function Tracked() {
  const channel = new Channel()
  channels.push(channel)
  return channel
}
Object.assign(globalThis, { document: { hidden: true }, MessageChannel: Tracked })
after(() => channels.forEach(c => c.port1.close()))
const { exportDxf } = await import('../src/io/exportDxf.ts')

installSolids()
const near = (a: number, b: number, tol = 1e-5) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} khác ${b}`)
const solidsOf = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()].filter(isSolid)
const drill = cylinder([0, 0, -30], 10, 60)
const parts: Brep[] = [
  box([0, 0, 0], [100, 60, 40]),
  cone([200, 0, 0], 20, 50, 0),
  sphere([300, 0, 0], 25),
  torus([400, 0, 0], 30, 8),
  // Có mặt spline, lỗ rỗng bên trong, và hai phần rời nhau.
  make({ op: 'subtract', bodies: [sphere([0, 0, 0], 20)], tools: [drill] })[0],
  make({ op: 'subtract', bodies: [box([-50, -50, -50], [50, 50, 50])], tools: [sphere([0, 0, 0], 10)] })[0],
  make({ op: 'union', bodies: [box([0, 0, 0], [1, 1, 1]), box([5, 0, 0], [6, 1, 1])] })[0],
  make({ op: 'fillet', body: box([0, 0, 0], [100, 60, 40]), edges: [[0, 0, 20], [50, 0, 0], [0, 30, 0]], radius: 5 })[0]
]
const volumes = parts.map(p => mass(p).volume)

async function drawing() {
  const db = await blank()
  db.tables.blockTable.modelSpace.appendEntity(parts.map(p => solidEntity(p)))
  return db
}
const text = toDxf(await drawing())

for (const version of VERSIONS) {
  test(`khối 3D còn nguyên sau khi lưu ${version}`, async () => {
    const db = await open(throughDwg(text, version))
    const back = solidsOf(db)
    assert.equal(back.length, parts.length)
    back.forEach((e, i) => {
      const b = brepOf(e)
      assert.equal(facesOf(b).length, facesOf(parts[i]).length)
      near(mass(b).volume, volumes[i])
    })
    // Lưu tiếp lần nữa từ file vừa mở, sang đời khác.
    const other = version === 'AC1015' ? 'AC1032' : 'AC1015'
    const again = solidsOf(await open(throughDwg(toDxf(db), other)))
    again.forEach((e, i) => near(mass(brepOf(e)).volume, volumes[i]))
    assert.equal(again.length, parts.length)
  })
}

test('DWG đời cũ nhận dạng chữ ACIS 4.0, đời mới nhận dạng nhị phân', async () => {
  const old = convertSolids(text, 'AC1015')
  assert.ok(!old.includes('ACDSDATA'))
  assert.equal(old.match(/AcDbModelerGeometry\r\n70\r\n1\r\n/g)!.length, parts.length)
  assert.ok(old.endsWith('EOF\r\n') && old.includes('OBJECTS'))
  // Chữ trở lại nhị phân cũng đủ, kể cả khi file chưa có phần ACDSDATA.
  const back = convertSolids(old, 'AC1032')
  assert.equal(back.match(/\nACDSRECORD\r\n 90\r\n1\r\n/g)!.length, parts.length)
  const again = solidsOf(await open(back))
  again.forEach((e, i) => near(mass(brepOf(e)).volume, volumes[i]))
  assert.equal(convertSolids('  0\r\nEOF\r\n', 'AC1015'), '  0\r\nEOF\r\n')
})

test('dời, xoay, soi gương, phóng rồi lưu', async () => {
  const db = await drawing()
  const mirror = new AcGeMatrix3d().makeScale(-1, 1, 1)
  const spin = new AcGeMatrix3d().makeRotationX(0.6).multiply(new AcGeMatrix3d().makeTranslation(142000.5, -9000, 77))
  const grow = new AcGeMatrix3d().makeScale(2, 2, 2)
  const all = solidsOf(db)
  all.forEach((e, i) => e.transformBy([mirror, spin, grow][i % 3]))
  const boxes = all.map(e => e.geometricExtents)
  const saved = [await open(toDxf(db)), await open(throughDwg(toDxf(db), 'AC1018')), await open(await (await exportDxf(db, { isStale: () => false })).text())]
  for (const d of saved) {
    solidsOf(d).forEach((e, i) => {
      near(mass(brepOf(e)).volume, volumes[i] * (i % 3 === 2 ? 8 : 1))
      for (const k of ['x', 'y', 'z'] as const) near(e.geometricExtents.max[k], boxes[i].max[k], 1e-3)
    })
  }
})

test('khối trong bản vẽ đời cũ vẫn xuất DXF được', async () => {
  const db = await open(throughDwg(text, 'AC1018'))
  assert.equal(db.version.name, 'AC1018')
  db.tables.blockTable.modelSpace.appendEntity(solidEntity(parts[0]))
  const back = solidsOf(await open(toDxf(db)))
  assert.equal(back.length, parts.length + 1)
  near(mass(brepOf(back[parts.length])).volume, volumes[0])
})

test('bản sao độc lập với khối gốc', () => {
  const a = solidEntity(parts[0])
  const b = a.clone() as typeof a
  b.transformBy(new AcGeMatrix3d().makeTranslation(1000, 0, 0))
  near(a.geometricExtents.max.x, 100)
  near(b.geometricExtents.max.x, 1100)
  near(mass(brepOf(b)).max[0], 1100)
  near(mass(brepOf(a)).max[0], 100)
  const c = b.clone() as typeof a
  c.transformBy(new AcGeMatrix3d().makeTranslation(0, 500, 0))
  near(mass(brepOf(c)).max[1], 560)
  near(mass(brepOf(c)).max[0], 1100)
})

test('bắt điểm vào góc, giữa cạnh và tâm', () => {
  const snap = (e: ReturnType<typeof solidEntity>, mode: AcDbOsnapMode) => {
    const out: { x: number; y: number; z?: number }[] = []
    e.subGetOsnapPoints(mode, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, out as never)
    return out
  }
  const e = solidEntity(parts[0])
  assert.ok(snap(e, AcDbOsnapMode.EndPoint).some(p => p.x === 100 && p.y === 60 && p.z === 40))
  assert.ok(snap(e, AcDbOsnapMode.MidPoint).some(p => p.x === 50 && p.y === 0 && p.z === 40))
  e.transformBy(new AcGeMatrix3d().makeTranslation(0, 0, 5))
  assert.ok(snap(e, AcDbOsnapMode.EndPoint).some(p => p.z === 45))
  assert.deepEqual(snap(solidEntity(drill), AcDbOsnapMode.Center).map(p => p.z).sort(), [-30, 30])
})

test('vẽ: khung dây khi chưa có bề mặt, tô bóng khi đã có', () => {
  const calls: string[] = []
  const wanted: unknown[] = []
  onMeshWanted(e => wanted.push(e))
  const color = (n: number) => {
    const data = new Float32Array(n * 3).fill(1)
    return { count: n, needsUpdate: false, clone: () => color(n), data, getX: (i: number) => data[i * 3], getY: (i: number) => data[i * 3 + 1], getZ: (i: number) => data[i * 3 + 2], setXYZ: (i: number, ...v: number[]) => data.set(v, i * 3) }
  }
  const renderer = (flat: boolean) => ({
    context: { is2dWireframe: flat },
    lineSegments: (a: Float64Array) => (calls.push(`nét ${a.length / 6}`), {}),
    triangleMesh: (_p: Float64Array, i: Uint32Array) => (calls.push(`mặt ${i.length / 3}`), {})
  })
  const e = solidEntity(parts[0])
  e.subWorldDraw(renderer(true) as never)
  assert.equal(wanted.length, 0)
  e.subWorldDraw(renderer(false) as never)
  assert.equal(wanted.length, 1)
  setMesh(e, kernel({ op: 'mesh', bodies: [parts[0]] }).meshes![0])
  e.subWorldDraw(renderer(false) as never)
  assert.deepEqual(calls, ['nét 12', 'nét 12', 'mặt 12'])
  ghost([0, 0, 0, 1, 1, 1]).subWorldDraw(renderer(false) as never)
  assert.equal(wanted.length, 1)

  // Ba mặt nhìn thấy ở góc nhìn phối cảnh phải có độ sáng khác nhau rõ rệt.
  const tone = (n: number[]) => {
    const [normal, c] = [color(1), color(1)]
    normal.setXYZ(0, ...n)
    const material = { vertexColors: false }
    shade({ traverse: (f: (o: unknown) => void) => f({ isMesh: true, material, geometry: { getAttribute: (k: string) => (k === 'normal' ? normal : c), computeVertexNormals() {} } }) })
    assert.ok(material.vertexColors)
    return c.data[0]
  }
  const [top, front, right] = [tone([0, 0, 1]), tone([0, -1, 0]), tone([1, 0, 0])]
  assert.ok(top - front > 0.08 && front - right > 0.08 && right > 0.3 && top <= 1)
})

test('khung dây chỉ dựng khi cần, và không lệch chỗ khi dời trước lúc dựng', async () => {
  const waiting = (e: object) => !!Object.getOwnPropertyDescriptor(e, '_wireframe')?.get
  const place = (e: ReturnType<typeof solidsOf>[number]) => {
    const { min, max } = e.geometricExtents
    return [min.x, min.y, min.z, max.x, max.y, max.z]
  }
  const same = (a: number[], b: number[]) => a.forEach((v, i) => near(v, b[i]))
  const ready = solidsOf(await open(text))
  const lazy = solidsOf(await open(text))
  assert.ok(lazy.length && lazy.every(waiting), 'vừa đọc xong đã dựng')
  lazy.forEach((e, i) => {
    const before = place(ready[i])
    assert.ok(!waiting(ready[i]))
    const copy = e.clone() as typeof e
    e.transformBy(new AcGeMatrix3d().makeTranslation(10, 20, 30))
    same(place(e), before.map((v, k) => v + [10, 20, 30][k % 3]))
    same(place(copy), before)
  })
})

test('lưu bản vẽ chưa dựng khung dây nào vẫn đủ khối', async () => {
  const back = solidsOf(await open(toDxf(await open(text))))
  assert.deepEqual(back.map(e => facesOf(brepOf(e)).length), parts.map(p => facesOf(p).length))
  back.forEach((e, i) => near(mass(brepOf(e)).volume, volumes[i]))
})
