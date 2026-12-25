import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbLine } from '@mlightcad/data-model'

import { countEntities, describe, missing } from '../src/io/census.ts'
import { blank, open, throughDwg, toDxf } from './helpers.ts'

/** Loại mà lõi không hiểu (HELIX) hoặc ít gặp vẫn phải đi trọn đường mở, lưu, mở lại. */
test('đối tượng lạ không bị rơi và không bị báo nhầm', async () => {
  const p = (...a: (string | number)[]) => a.join('\n') + '\n'
  const entity = (type: string, handle: string, body: string) => p(0, type, 5, handle, 100, 'AcDbEntity', 8, 0) + body
  const at = (code: number, x: number, y: number) => [code, x, code + 10, y, code + 20, 0]
  const spline = [100, 'AcDbSpline', 70, 8, 71, 1, 72, 4, 73, 2, 74, 0, 40, 0, 40, 0, 40, 1, 40, 1, ...at(10, 0, 0), ...at(10, 5, 0)]
  const helix = [100, 'AcDbHelix', 90, 29, 91, 63, ...at(10, 0, 0), ...at(11, 1, 0), 12, 0, 22, 0, 32, 1, 40, 1, 41, 3, 42, 1, 290, 1, 280, 1]
  const extra =
    entity('HELIX', 'F002', p(...spline, ...helix)) +
    entity('TOLERANCE', 'F004', p(100, 'AcDbFcf', 3, 'Standard', ...at(10, 0, 0), 1, 'x', ...at(11, 1, 0))) +
    entity('LWPOLYLINE', 'F005', p(100, 'AcDbPolyline', 90, 2, 70, 0, 10, 0, 20, 0, 10, 5, 20, 5)) +
    entity('POINT', 'F006', p(100, 'AcDbPoint', ...at(10, 1, 1)))
  const source = toDxf(await blank()).replace(/\r/g, '').replace(/(\n\s*2\nENTITIES\n)/, `$1${extra}`)
  const before = await count(source)
  assert.deepEqual(before, { HELIX: 1, TOLERANCE: 1, POLYLINE: 1, POINT: 1 })
  const opened = toDxf(await open(source))
  assert.deepEqual(missing(before, await count(opened)), {})
  for (const version of ['AC1015', 'AC1032']) {
    assert.deepEqual(missing(before, await count(throughDwg(opened, version))), {})
  }
})

const count = (dxf: string | Uint8Array) => countEntities(new Blob([dxf as BlobPart]))
const dxf = (...types: string[]) => ['0', 'SECTION', '2', 'ENTITIES', ...types.flatMap(t => ['0', t, '8', '0']), '0', 'ENDSEC', '0', 'EOF', ''].join('\n')

test('chỉ báo loại bị hụt, không nhầm khi đổi tên cùng họ', async () => {
  const before = await count(dxf('LINE', 'LINE', 'HELIX', 'LWPOLYLINE', 'ARC_DIMENSION'))
  const lost = missing(before, await count(dxf('LINE', 'POLYLINE', 'VERTEX', 'SEQEND', 'DIMENSION', 'TEXT')))
  assert.deepEqual(lost, { LINE: 1, HELIX: 1 })
  assert.equal(describe(lost), 'LINE (1), HELIX (1)')
})

test('lưu DWG bình thường không báo nhầm', async () => {
  const db = await blank()
  db.tables.blockTable.modelSpace.appendEntity(new AcDbLine({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }))
  const out = toDxf(db)
  assert.deepEqual(missing(await count(out), await count(throughDwg(out, 'AC1032'))), {})
})
