import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbDictionary, AcDbLine } from '@mlightcad/data-model'

import { installOwnerRepair } from '../src/io/owners.ts'
import { blank, open, toDxf } from './helpers.ts'

installOwnerRepair()

test('từ điển phụ thiếu chủ sở hữu không làm hỏng lần xuất', async () => {
  const db = await blank()
  const line = new AcDbLine({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 })
  db.tables.blockTable.modelSpace.appendEntity(line)
  const dict = new AcDbDictionary(db)
  db.registerObjectHandle(dict)
  line.extensionDictionary = dict.objectId
  assert.equal(dict.getAttrWithoutException('ownerId'), undefined)
  const again = await open(toDxf(db))
  assert.equal(dict.ownerId, line.objectId)
  assert.equal([...again.tables.blockTable.modelSpace.newIterator()].length, 1)
})
