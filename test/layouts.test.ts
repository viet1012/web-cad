import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type AcDbDatabase, acdbHostApplicationServices, AcDbViewport } from '@mlightcad/data-model'

import { createLayout, leaveMissingLayout, removeLayout, renameLayout } from '../src/commands/layouts.ts'
import { blank, open, toDxf } from './helpers.ts'

const layouts = (db: AcDbDatabase) => [...db.objects.layout.entries()].map(([k, l]) => `${k}=${l.layoutName}`).sort()
const START = ['Layout1=Layout1', 'Model=Model']

function add(db: AcDbDatabase, name: string) {
  const { layout, btr } = createLayout(db, name)
  const vp = new AcDbViewport()
  vp.number = 1
  btr.appendEntity([vp])
  return layout
}

test('tạo layout: Undo, Redo rồi lưu', async () => {
  const db = await blank()
  const tm = db.transactionManager
  tm.runUndoable('layout', () => add(db, 'A3'))
  acdbHostApplicationServices().layoutManager.setCurrentLayout('A3', db)
  assert.ok(tm.undo())
  assert.deepEqual(layouts(db), START)
  assert.equal([...db.tables.blockTable.newIterator()].length, 2)
  assert.ok(leaveMissingLayout(db))
  assert.equal(db.currentSpaceId, db.tables.blockTable.modelSpace.objectId)
  assert.ok(tm.redo())
  const again = await open(toDxf(db))
  const made = again.objects.layout.getAt('A3')!
  assert.equal([...again.tables.blockTable.getIdAt(made.blockTableRecordId)!.newIterator()].length, 1)
})

test('đổi tên layout: tìm được theo tên mới, Undo trả lại tên cũ', async () => {
  const db = await blank()
  const tm = db.transactionManager
  tm.runUndoable('layout', () => renameLayout(db, 'Layout1', 'Tầng 1'))
  assert.deepEqual(layouts(db), ['Model=Model', 'Tầng 1=Tầng 1'])
  assert.ok(tm.undo())
  assert.deepEqual(layouts(db), START)
  assert.ok(tm.redo())
  assert.deepEqual(layouts(db), ['Model=Model', 'Tầng 1=Tầng 1'])
})

test('xoá layout: Undo trả lại cả nội dung', async () => {
  const db = await blank()
  const tm = db.transactionManager
  add(db, 'A3')
  tm.runUndoable('layout', () => assert.ok(removeLayout(db, 'A3')))
  assert.deepEqual(layouts(db), START)
  assert.ok(tm.undo())
  const layout = db.objects.layout.getAt('A3')!
  assert.equal([...db.tables.blockTable.getIdAt(layout.blockTableRecordId)!.newIterator()].length, 1)
  assert.deepEqual(layouts(await open(toDxf(db))), ['A3=A3', ...START])
})
