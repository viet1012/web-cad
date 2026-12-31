import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcCmColor, AcDbDatabase, AcDbDictionary, AcDbLayerTableRecord, AcDbResultBuffer, AcDbXrecord } from '@mlightcad/data-model'

import { autocadStates, capture, dropState, nameProblem, PARTS, restore, savedStates, storeState } from '../src/io/layerStates.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

async function drawing() {
  const db = await blank()
  for (const [name, color] of [['Nét khuất', 3], ['Kích thước', 2]] as const) {
    const l = new AcDbLayerTableRecord({ name, linetype: 'Continuous', isOff: false, isPlottable: true, standardFlags: 0 } as never)
    l.color = new AcCmColor()
    l.color.colorIndex = color
    db.tables.layerTable.add(l)
  }
  return db
}
const at = (db: AcDbDatabase, name: string) => db.tables.layerTable.getAt(name)!
const looks = (db: AcDbDatabase) => capture(db, '').layers

test('lưu rồi khôi phục trả lại đúng mọi layer', async () => {
  const db = await drawing()
  const before = looks(db)
  storeState(db, capture(db, 'Gốc', 'trước khi in'))
  const [a, b] = [at(db, 'Nét khuất'), at(db, 'Kích thước')]
  a.isOff = true
  a.color = AcCmColor.fromString('1')!
  a.lineWeight = 50
  b.standardFlags = 5
  b.isPlottable = false
  db.clayer = 'Nét khuất'
  const [s] = savedStates(db)
  assert.deepEqual([s.name, s.note], ['Gốc', 'trước khi in'])
  const done = restore(db, s, PARTS, false)
  assert.deepEqual([done.changed, done.missing, done.kept], [2, [], undefined])
  assert.deepEqual(looks(db), before)
  assert.equal(db.clayer, '0')
})

test('chỉ khôi phục phần được chọn; tắt layer tạo sau; báo layer đã mất', async () => {
  const db = await drawing()
  const s = capture(db, 'A')
  s.layers.push({ ...s.layers[0], name: 'Đã xoá' })
  at(db, 'Kích thước').isOff = true
  at(db, 'Kích thước').color = AcCmColor.fromString('1')!
  db.tables.layerTable.add(new AcDbLayerTableRecord({ name: 'Mới', standardFlags: 0, isOff: false } as never))
  const done = restore(db, s, ['off'], true)
  assert.deepEqual(done.missing, ['Đã xoá'])
  assert.ok(!at(db, 'Kích thước').isOff && at(db, 'Kích thước').color.colorIndex === 1)
  assert.ok(at(db, 'Mới').isOff)
})

test('không đóng băng layer hiện hành', async () => {
  const db = await drawing()
  at(db, 'Kích thước').standardFlags = 1
  const s = capture(db, 'A')
  at(db, 'Kích thước').standardFlags = 0
  db.clayer = 'Kích thước'
  const done = restore(db, s, ['frozen'], false)
  assert.equal(done.kept, 'Kích thước')
  assert.equal(at(db, 'Kích thước').standardFlags & 1, 0)
  // Khôi phục cả layer hiện hành thì đóng băng được.
  assert.equal(restore(db, s, PARTS, false).kept, undefined)
  assert.equal(at(db, 'Kích thước').standardFlags & 1, 1)
})

test('ghi đè, xoá, kiểm tra tên', async () => {
  const db = await drawing()
  storeState(db, capture(db, 'In', 'cũ'))
  storeState(db, capture(db, 'IN', 'mới'))
  assert.deepEqual(savedStates(db).map(s => [s.name, s.note]), [['IN', 'mới']])
  dropState(db, 'in')
  assert.deepEqual(savedStates(db), [])
  assert.ok(nameProblem(' ', []) && nameProblem('a*b', []) && nameProblem('in', ['IN']))
  assert.equal(nameProblem('Bản in A3', ['IN']), undefined)
})

for (const v of VERSIONS) {
  test(`còn nguyên sau khi lưu ${v}, kể cả bộ do AutoCAD tạo`, async () => {
    const db = await drawing()
    const want = { ...capture(db, 'Bản in khổ A3', 'có dấu: ỹ') }
    storeState(db, want)
    // Dựng đúng chỗ AutoCAD cất: ngăn ACAD_LAYERSTATES trong từ điển mở rộng của bảng layer.
    const ext = db.getObjectById(db.tables.layerTable.createExtensionDictionary()!) as unknown as AcDbDictionary
    const box = new AcDbDictionary(db)
    ext.setAt('ACAD_LAYERSTATES', box)
    const r = new AcDbXrecord()
    const line = [...db.tables.linetypeTable.newIterator()][0]
    r.data = new AcDbResultBuffer([{ code: 91, value: 3 }, { code: 8, value: 'Nét khuất' }, { code: 90, value: 5 }, { code: 330, value: line.objectId }])
    box.setAt('CAD1', r)
    let now = db
    // Lưu hai lần, vì lỗi chỉ lộ ra ở lần lưu thứ hai.
    for (let i = 0; i < 2; i++) now = await open(throughDwg(toDxf(now), v))
    assert.deepEqual(savedStates(now), [want])
    assert.deepEqual(autocadStates(now), ['CAD1'])
    const dict = (now.getObjectById(now.tables.layerTable.extensionDictionary!) as unknown as AcDbDictionary).getAt('ACAD_LAYERSTATES') as unknown as AcDbDictionary
    const data = [...((dict.getAt('CAD1') as unknown as AcDbXrecord).data as Iterable<{ code: number; value: unknown }>)]
    assert.deepEqual(data.slice(0, 3).map(d => [d.code, d.value]), [[91, 3], [8, 'Nét khuất'], [90, 5]])
    const target = now.getObjectById(String(data[3].value)) as unknown as { name?: string }
    assert.equal(target?.name, line.name)
  })
}
