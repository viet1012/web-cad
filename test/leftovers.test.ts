import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type AcDbDatabase, AcDbDictionary, AcDbResultBuffer, AcDbXrecord } from '@mlightcad/data-model'

import { autocadStates, capture, savedStates, storeState } from '../src/io/layerStates.ts'
import { blank, open, toDxf } from './helpers.ts'

type Dict = AcDbDictionary
const root = (db: AcDbDatabase) => db.objects.dictionary as unknown as Dict
function put(db: AcDbDatabase, owner: Dict, key: string, value: string) {
  const [box, r] = [new AcDbDictionary(db), new AcDbXrecord()]
  owner.setAt(key, box)
  r.data = new AcDbResultBuffer([{ code: 1, value }])
  box.setAt('R', r)
}
const read = (db: AcDbDatabase, key: string) => {
  const r = (root(db).getAt(key) as unknown as Dict | undefined)?.getAt('R') as unknown as AcDbXrecord | undefined
  return r && [...r.data!].map(d => d.value).join()
}

test('đọc file đè lên bản vẽ đang có: lấy dữ liệu của file, không giữ của bản cũ', async () => {
  const file = await blank()
  put(file, root(file), 'CHUNG', 'của file')
  storeState(file, capture(file, 'Bộ của file'))
  const old = await blank()
  put(old, root(old), 'CHUNG', 'của bản cũ')
  put(old, root(old), 'RIÊNG', 'của bản cũ')
  storeState(old, capture(old, 'Bộ của bản cũ'))
  put(old, old.getObjectById(old.tables.layerTable.createExtensionDictionary()!) as unknown as Dict, 'ACAD_LAYERSTATES', 'x')

  const db = await open(toDxf(file), old)
  assert.equal(db, old)
  assert.deepEqual([read(db, 'CHUNG'), read(db, 'RIÊNG')], ['của file', undefined])
  assert.deepEqual(savedStates(db).map(s => s.name), ['Bộ của file'])
  assert.deepEqual(autocadStates(db), [])
  // Vẫn lưu và mở lại được bình thường.
  const again = await open(toDxf(db))
  assert.equal(read(again, 'CHUNG'), 'của file')
  assert.deepEqual([...root(again).entries()].map(([k]) => k).sort(), [...root(await open(toDxf(file))).entries()].map(([k]) => k).sort())
})
