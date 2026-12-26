import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { createDatabaseSession, executeCadScript } from '@mlightcad/cad-script-core'
import { AcDbCircle, type AcDbDatabase, AcDbDimension, type AcDbEntity, AcDbLine, AcDbText } from '@mlightcad/data-model'

import { decide, wantedChange } from '../src/ai/draw/answer.ts'
import { createDrawer } from '../src/ai/draw/index.ts'
import { measure, readLayout } from '../src/ai/draw/layout.ts'
import { readProduct } from '../src/ai/draw/product.ts'
import { finish, isRevised, keyFor, readRevision, readTol } from '../src/ai/draw/revise.ts'
import { installDimensionDxf } from '../src/io/dimensions.ts'
import { blank, open, throughDwg, toDxf } from './helpers.ts'

installDimensionDxf()

// Sản phẩm và tờ bản vẽ bịa ra để thử.
const TUBE = {
  name: 'tube',
  code: 'TUBE-X',
  table_key: ['D', 'd'],
  params: { D: { desc: 'Đường kính ngoài' }, d: { desc: 'Lỗ suốt' }, L: { desc: 'Chiều dài', required: true }, C: { desc: 'Vát mép' }, Y: { desc: 'Độ vuông góc mặt đầu' } },
  table: [
    { D: 20, d: 7, L: '20~100', C: 0.5, Y: 0.26 },
    { D: 30, d: 7, L: '20~100', C: 0.5, Y: 0.39 },
    { D: 30, d: 9, L: '20~100', C: 0.5, Y: 0.39 },
    { D: 40, d: 9, L: '20~100', C: 1, Y: 0.4 }
  ],
  naming: { parts_name: 'TUBE-X D{D}-d{d}-L{L}' },
  generator: { type: 'cylinder', D: 'D', bore: 'd', chamfer: 'C', bore_chamfer: 0.5 },
  drawing: {
    dims: { D: { tol: [0, -0.2] }, L: { tol: [0.3, 0.2] }, d: { tol: [0.1, -0.1] } },
    gdt: [{ kind: 'concentricity', value: '0.15', datum: 'A', at: 'bore' }, { kind: 'perpendicularity', value: 'Y', datum: 'A', at: 'left_face' }],
    datum_on_top: 'A'
  }
}
const tables = [{ name: 'tube.json', text: JSON.stringify(TUBE), on: true }]

/** Tờ A4: bảng bên trái, hình ở giữa, bảng sửa đổi góc trên, khung tên góc dưới. Nét rời, không có kích thước thật, như bản scan. */
async function sheet() {
  const db = await blank()
  const space = db.tables.blockTable.modelSpace
  const line = (...p: number[]) => space.appendEntity(new AcDbLine({ x: p[0], y: p[1], z: 0 }, { x: p[2], y: p[3], z: 0 }))
  const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]].forEach(p => line(...p))
  const text = (x: number, y: number, s: string, height = 2.5) => space.appendEntity(Object.assign(new AcDbText(), { position: { x, y, z: 0 }, textString: s, height }))
  box(0, 0, 290, 200)
  // Bảng kích thước
  const rows = [['D', 'd', 'L'], ['20', '7', '20~100'], ['30', '7', '20~100'], ['30', '9', '20~100'], ['40', '9', '20~100']]
  box(10, 120, 60, 150)
  rows.forEach((r, i) => (line(10, 144 - 6 * i, 60, 144 - 6 * i), r.forEach((s, c) => text([14, 24, 36][c], 145.5 - 6 * i, s))))
  // Hình cũ, ghi bằng ký hiệu
  box(130, 100, 200, 120)
  line(125, 110, 205, 110)
  line(130, 98, 130, 88)
  line(200, 98, 200, 88)
  line(130, 90, 200, 90)
  text(160, 91, '+0.3')
  text(160, 87, '+0.2')
  text(206, 97, '2-C')
  box(100, 124, 122, 129)
  text(105, 125, '0.15')
  text(117, 125, 'A')
  box(100, 84, 122, 89)
  text(108, 85, 'Y')
  space.appendEntity(new AcDbCircle({ x: 245, y: 110, z: 0 }, 10))
  space.appendEntity(new AcDbCircle({ x: 245, y: 110, z: 0 }, 3))
  line(235, 108, 235, 90)
  line(255, 108, 255, 90)
  line(235, 92, 255, 92)
  text(241, 93, '%%cD')
  // Bảng sửa đổi
  for (const y of [195, 190, 185]) line(180, y, 270, y)
  for (const x of [180, 200, 245, 270]) line(x, 195, x, 185)
  ;['REQUEST', 'CORRECTIONS', 'DATE'].forEach((s, i) => text([182, 208, 250][i], 191.5, s, 2))
  ;['RQ1', 'FIRST ISSUE', '01.02.2025'].forEach((s, i) => text([184, 209, 248][i], 186.5, s, 2))
  // Khung tên
  box(190, 0, 290, 30)
  line(190, 15, 290, 15)
  line(240, 0, 240, 30)
  text(195, 26, 'Parts Name', 2)
  text(195, 19, 'TUBE-X (%%c20~%%c40)')
  text(245, 26, 'Material', 2)
  text(245, 19, 'S45C')
  return db
}
const model = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()]
const words = (list: AcDbEntity[]) => list.filter(e => e instanceof AcDbText).map(e => (e as AcDbText).textString)
async function run(db: AcDbDatabase, code: string) {
  Object.assign(globalThis, { scad: createDrawer(() => tables, () => db, () => []) })
  const r = await executeCadScript({ code }, createDatabaseSession(db))
  return { ...r, reply: (r.data as { reply?: string } | undefined)?.reply ?? '' }
}
const draw = (db: AcDbDatabase, L = 80) => run(db, `return scad.product(cad, 'TUBE-X', { D: 30, d: 9, L: ${L} })`)
const field = (db: AcDbDatabase, key: string) => readRevision(db)!.fields.find(f => f.key === key)
afterEach(() => {
  delete (globalThis as { scad?: unknown }).scad
})

test('nhận ra hình cũ và chỗ trống trên tờ gốc, không lấy nhầm bảng và khung tên', async () => {
  const layout = readLayout(measure(model(await sheet())), readProduct(tables[0].text))!
  assert.deepEqual(layout.view.flatMap(i => i.text ?? []).sort(), ['+0.2', '+0.3', '0.15', '2-C', 'A', 'Y', 'ØD'])
  assert.ok(layout.room.x0 >= 60 && layout.room.x1 <= 290 && layout.room.y0 >= 30 && layout.room.y1 <= 185)
  assert.equal(readLayout(measure(model(await blank())), readProduct(tables[0].text)), undefined)
})

test('bản sửa nằm trong khung riêng, tờ gốc không đổi, mỗi chỗ đổi có số', async () => {
  const db = await sheet()
  const before = model(db).map(e => [e.objectId, JSON.stringify(e.geometricExtents)])
  const r = await draw(db)
  assert.equal(r.success, true, r.error)
  assert.match(r.reply, /^Đã lập bản sửa TUBE-X D30-d9-L80 trong khung riêng/)
  assert.deepEqual(model(db).slice(0, before.length).map(e => [e.objectId, JSON.stringify(e.geometricExtents)]), before)
  const now = readRevision(db)!
  assert.ok(now.to.x0 > now.from.x1)
  assert.deepEqual(now.fields.filter(f => f.kind !== 'same').map(f => [f.name, f.before, f.after, f.kind]), [
    ['Đường kính ngoài', 'ØD', 'Ø30 (0/-0.2)', 'table'],
    ['Lỗ suốt', 'Ød', 'Ø9±0.1', 'table'],
    ['Chiều dài', 'L', '80 (+0.3/+0.2)', 'table'],
    ['Vát mép', '2-C', '2-C0.5', 'table'],
    ['Độ vuông góc mặt đầu', 'Y', '0.39', 'table'],
    ['Hàng trong bảng', '', 'D30 d9', 'table'],
    ['Tên chi tiết', 'TUBE-X (Ø20~Ø40)', 'TUBE-X D30-d9-L80', 'table']
  ])
  // Hình mới giữ tỷ lệ 1:1 và nằm gọn trong tờ sửa.
  const made = model(db).filter(e => isRevised(e))
  assert.deepEqual(made.filter(e => e instanceof AcDbCircle && e.layer === 'OUTLINE').map(e => (e as AcDbCircle).radius * 2).sort((a, b) => a - b), [9, 10, 29, 30])
  for (const e of made.filter(e => e instanceof AcDbDimension)) {
    const { min, max } = e.geometricExtents
    assert.ok(min.x > now.to.x0 && max.x < now.to.x1 && min.y > now.to.y0 && max.y < now.to.y1)
  }
  assert.ok(!words(made).includes('+0.3') && words(made).includes('S45C'))
  // Khoanh đúng ô của hàng D30 d9, không phải D30 d7 hay D40 d9.
  const row = now.fields.find(f => f.key === 'row')!
  assert.ok(row.old!.y0 > 126 && row.old!.y1 < 131, JSON.stringify(row.old))
  db.transactionManager.undo()
  assert.equal(model(db).length, before.length)
})

test('ngoài bảng được đánh dấu riêng; vẽ lại thì thay bản sửa cũ chứ không chồng thêm', async () => {
  const db = await sheet()
  await draw(db)
  const n = model(db).length
  await draw(db, 84)
  assert.ok(Math.abs(model(db).length - n) < 5)
  assert.equal(field(db, 'param:L')!.kind, 'special')
  assert.equal(field(db, 'param:L')!.why, 'Ngoài bảng, gần nhất: 70, 80, 90')
})

test('đổi từng chỗ rồi trả lại; d và D không lẫn nhau', async () => {
  const db = await sheet()
  await draw(db)
  const r = await run(db, "return scad.change(cad, { 'độ đồng tâm': '0,10', S45C: 'SKD11', 'dung sai d': '±0.05', L: 90 })")
  assert.equal(r.success, true, r.error)
  assert.match(r.reply, /^Đã đổi trên bản sửa:\n.*0\.15 → 0\.10 \(tự đổi\), dấu số \d/)
  assert.deepEqual(['gdt:0', 'param:d', 'param:D', 'param:L'].map(k => field(db, k)!.after), ['0.10', 'Ø9±0.05', 'Ø30 (0/-0.2)', '90 (+0.3/+0.2)'])
  assert.equal(readRevision(db)!.name, 'TUBE-X D30-d9-L90')
  assert.deepEqual(words(model(db)).filter(t => /S45C|SKD11/.test(t)), ['S45C', 'SKD11'])
  await run(db, "return scad.change(cad, { 'param:L': null, 'gdt:0': null })")
  assert.deepEqual([field(db, 'param:L')!.after, field(db, 'gdt:0')!.kind], ['80 (+0.3/+0.2)', 'same'])
  assert.equal(field(db, 'param:d')!.after, 'Ø9±0.05')
})

test('số sai hoặc chỗ không rõ thì báo và không đụng tới bản vẽ', async () => {
  const db = await sheet()
  await draw(db)
  const n = model(db).length
  for (const [changes, message] of [["{ L: 'abc' }", /không phải là một kích thước/], ["{ 'dung sai L': '0.1' }", /Không hiểu dung sai/], ["{ 'XYZ': '1' }", /Không thấy "XYZ"/], ['{ d: 29 }', /không có D30 d29/], ["{ '20~100': '1' }", /Có 4 chỗ/]] as const) {
    assert.match((await run(db, `return scad.change(cad, ${changes})`)).error ?? '', message)
    assert.equal(model(db).length, n)
  }
  assert.deepEqual([readTol('0/-0.2'), readTol('±0,1'), readTol('+0.3 / +0.2')], [[0, -0.2], [0.1, -0.1], [0.3, 0.2]])
})

test('chưa có bản sửa vẫn đổi được chữ trên tờ', async () => {
  const db = await sheet()
  const r = await run(db, "return scad.change(cad, { S45C: 'SKD11' })")
  assert.equal(r.success, true, r.error)
  const now = readRevision(db)!
  assert.deepEqual([now.scale, now.fields.map(f => [f.before, f.after])], [1, [['S45C', 'SKD11']]])
})

test('lưu DWG rồi mở lại vẫn biết bản sửa và sửa tiếp được', async () => {
  const db = await open(throughDwg(toDxf(await sheet().then(async d => (await draw(d), d))), 'AC1032'))
  assert.equal(readRevision(db)?.name, 'TUBE-X D30-d9-L80')
  const r = await run(db, "return scad.change(cad, { 'độ đồng tâm': '0.10' })")
  assert.equal(r.success, true, r.error)
  assert.equal(field(db, 'gdt:0')!.after, '0.10')
})

test('chốt: bỏ dấu, thêm dòng sửa đổi, tách được riêng tờ đã sửa; lần sau vẫn lấy tờ gốc', async () => {
  const db = await sheet()
  await draw(db)
  const cad = { edit: { transaction: (label: string, run: () => void) => void db.runDatabaseEdit(label, run) } } as Parameters<typeof finish>[0]
  const { row, ids } = finish(cad, db, { request: 'RQ2', text: 'L 80', date: '26.12.2026' })
  assert.equal(row, true)
  assert.equal(readRevision(db), undefined)
  const alone = await open(toDxf(db.wblock(ids)))
  const texts = words(model(alone))
  assert.equal(model(alone).length, ids.length)
  for (const t of ['RQ1', 'RQ2', 'L 80', '26.12.2026', 'TUBE-X D30-d9-L80']) assert.equal(texts.filter(x => x === t).length, 1, t)
  assert.ok(!model(alone).some(e => e.layer === 'SCAD_MARK' && e instanceof AcDbCircle))
  await draw(db, 90)
  const now = readRevision(db)!
  assert.ok(now.from.x1 < 291 && now.to.x0 > Math.max(...ids.map(id => db.getObjectById(id) as AcDbEntity).map(e => e.geometricExtents.max.x)))
})

test('câu "đổi … thành …" app tự làm; câu mơ hồ thì để mô hình đọc', async () => {
  const db = await sheet()
  await draw(db)
  assert.equal(wantedChange(db, 'đổi chiều dài thành 90 nhé'), 'return scad.change(cad, {"param:L":"90"})')
  assert.equal(wantedChange(db, 'Sửa d thành 7'), 'return scad.change(cad, {"param:d":"7"})')
  assert.match(wantedChange(db, 'đổi "S45C" thành "SKD11"')!, /"text:[0-9A-F]+":"SKD11"/)
  for (const q of ['đổi L thành 90 và d thành 7', 'đổi màu nền thành trắng', 'đổi 20~100 thành 1', 'L là bao nhiêu']) assert.equal(wantedChange(db, q), undefined, q)
  assert.deepEqual(decide([{ role: 'user', content: 'đổi D thành 40' }], tables, db), { code: 'return scad.change(cad, {"param:D":"40"})' })
  assert.equal(keyFor(db, readRevision(db), 'D'), 'param:D')
})
