import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbLayerTableRecord } from '@mlightcad/data-model'

import { convertedAt, isOutdated } from '../src/io/converted.ts'
import { blank, open, throughDwg, toDxf } from './helpers.ts'

/** Bản vẽ trống có sẵn dấu của ezdxf; thêm layer của pdf2cad là thành bản chuyển. */
async function converted(time: string, layers = ['TEXT_OCR', 'TEXT_CHECK', 'TEXT_GLYPH']) {
  const db = await blank()
  for (const name of layers) db.tables.layerTable.add(new AcDbLayerTableRecord({ name, standardFlags: 0, isOff: false } as never))
  return open(toDxf(db).replace(/@ 20\d\d-[^\r\n]+/g, `@ ${time}`))
}

test('nhận ra bản chuyển cũ và bản chuyển mới', async () => {
  const old = convertedAt(await converted('2026-11-10T05:13:39.906103+00:00'))!
  assert.equal(old.toISOString(), '2026-11-10T05:13:39.906Z')
  assert.ok(isOutdated(old))
  assert.ok(!isOutdated(convertedAt(await converted('2027-01-10T01:00:00.123456+00:00'))!))
})

test('dấu còn nguyên sau khi lưu lại', async () => {
  const db = await converted('2026-11-10T05:13:39.906103+00:00')
  for (const v of ['AC1015', 'AC1032']) assert.ok(isOutdated(convertedAt(await open(throughDwg(toDxf(db), v)))!), v)
})

test('bản vẽ khác thì không báo', async () => {
  assert.equal(convertedAt(await blank()), undefined)
  assert.equal(convertedAt(await converted('2026-11-10T05:13:39.906103+00:00', ['TEXT_OCR'])), undefined)
  assert.equal(convertedAt(await converted('hỏng')), undefined)
})
