import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbBlockReference, AcDbBlockTableRecord, AcDbLayerTableRecord, AcDbLine, AcGiMTextFlowDirection, type AcGiMTextData } from '@mlightcad/data-model'

import { layerRule, straighten } from '../src/io/svgRules.ts'
import { blank } from './helpers.ts'

test('SVG bỏ layer tắt, đóng băng, không in; đối tượng trong block theo layer của block', async () => {
  const db = await blank()
  const layer = (name: string, o: Partial<AcDbLayerTableRecord> = {}) => {
    const l = new AcDbLayerTableRecord()
    l.name = name
    db.tables.layerTable.add(Object.assign(l, o))
  }
  layer('HIEN')
  layer('TAT', { isOff: true })
  layer('BANG', { isFrozen: true })
  layer('KHONGIN', { isPlottable: false })
  const block = new AcDbBlockTableRecord()
  block.name = 'B'
  db.tables.blockTable.add(block)
  const line = new AcDbLine({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 })
  const insert = new AcDbBlockReference('B')
  db.tables.blockTable.modelSpace.appendEntity([line, insert])

  const rule = layerRule(db)
  const shown = (layerName: string, from = line.objectId, visible = true, inherited?: string) => rule({ objectId: from, layerName, visible }, inherited).shown
  assert.deepEqual(['0', 'HIEN', 'TAT', 'BANG', 'KHONGIN'].map(l => shown(l)), [true, true, false, false, false])
  assert.equal(shown('HIEN', line.objectId, false), false)
  assert.equal(shown(''), true)

  assert.deepEqual(rule({ objectId: insert.objectId, layerName: 'TAT', visible: true }), { shown: true, inner: 'TAT' })
  assert.equal(shown('0', line.objectId, true, 'TAT'), false)
  assert.equal(shown('HIEN', line.objectId, true, 'TAT'), true)
  assert.equal(shown('BANG', insert.objectId), false)
})

test('chữ một dòng nằm ngang, MTEXT giữ nguyên hướng', () => {
  const text = (width: number, drawingDirection: AcGiMTextFlowDirection) => ({ width, drawingDirection }) as AcGiMTextData
  const { BOTTOM_TO_TOP, LEFT_TO_RIGHT, TOP_TO_BOTTOM } = AcGiMTextFlowDirection
  assert.equal(straighten(text(Infinity, BOTTOM_TO_TOP)).drawingDirection, LEFT_TO_RIGHT)
  assert.equal(straighten(text(100, BOTTOM_TO_TOP)).drawingDirection, BOTTOM_TO_TOP)
  assert.equal(straighten(text(100, TOP_TO_BOTTOM)).drawingDirection, TOP_TO_BOTTOM)
})
