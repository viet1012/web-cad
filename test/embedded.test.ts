import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type AcDbBlockReference, AcDbBlockReference as Ref, AcDbBlockTableRecord, type AcDbDatabase, AcDbLine } from '@mlightcad/data-model'

import { blank, open, throughDwg, toDxf } from './helpers.ts'

async function withPath(lines: number): Promise<AcDbDatabase> {
  const db = await blank()
  const block = new AcDbBlockTableRecord()
  block.name = 'MAY'
  db.tables.blockTable.add(block)
  for (let i = 0; i < lines; i++) block.appendEntity([new AcDbLine({ x: i, y: 0, z: 0 }, { x: i, y: 5, z: 0 })])
  db.tables.blockTable.modelSpace.appendEntity(new Ref('MAY') as AcDbBlockReference)
  block.pathName = 'C:\\cu\\may.dwg'
  return open(toDxf(db))
}
const size = (db: AcDbDatabase) => [...db.tables.blockTable.getAt('MAY')!.newIterator()].length

test('block có nội dung kèm đường dẫn sót lại không bị rỗng khi lưu DWG', async () => {
  const db = await withPath(3)
  assert.equal(size(db), 3)
  for (const version of ['AC1015', 'AC1032']) assert.equal(size(await open(throughDwg(toDxf(db), version))), 3)
})

test('xref thật (chưa nạp nội dung) vẫn là xref', async () => {
  const block = (await withPath(0)).tables.blockTable.getAt('MAY')!
  assert.ok(block.isXref)
  assert.equal(block.pathName, 'C:\\cu\\may.dwg')
})
