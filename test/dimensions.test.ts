import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDb3PointAngularDimension, AcDbAlignedDimension, type AcDbDatabase, AcDbDiametricDimension, AcDbOrdinateDimension, AcDbRadialDimension, AcDbRotatedDimension, AcGePoint3d } from '@mlightcad/data-model'

import { installDimensionDxf } from '../src/io/dimensions.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

installDimensionDxf()

const p = (x: number, y: number) => new AcGePoint3d(x, y, 0)
const KEYS = ['xLine1Point', 'xLine2Point', 'dimLinePoint', 'center', 'chordPoint', 'farChordPoint', 'centerPoint', 'arcPoint', 'definingPoint', 'leaderEndPoint', 'rotation', 'leaderLength']
const read = (db: AcDbDatabase) =>
  [...db.tables.blockTable.modelSpace.newIterator()].map(e => {
    const d = e as unknown as Record<string, number | AcGePoint3d | undefined>
    return [e.type, ...KEYS.filter(k => d[k] !== undefined).map(k => { const v = d[k]!; return `${k}=${typeof v === 'number' ? v.toFixed(3) : `${v.x.toFixed(3)},${v.y.toFixed(3)}`}` })].join(' ')
  })

test('mọi loại kích thước giữ nguyên loại và điểm đo qua DXF và DWG', async () => {
  const db = await blank()
  db.tables.blockTable.modelSpace.appendEntity([
    new AcDbRotatedDimension(p(1, 2), p(101, 2), p(50, 20)),
    Object.assign(new AcDbRotatedDimension(p(1, 2), p(30, 102), p(50, 20)), { rotation: Math.PI / 2 }),
    new AcDbAlignedDimension(p(1, 2), p(31, 42), p(5, 60)),
    new AcDbRadialDimension(p(10, 10), p(15, 10), 7),
    new AcDbDiametricDimension(p(25, 10), p(5, 10), 7),
    new AcDb3PointAngularDimension(p(1, 1), p(11, 1), p(1, 11), p(8, 8)),
    new AcDbOrdinateDimension(p(3, 4), p(30, 40))
  ])
  const want = read(db)
  const dxf = toDxf(db)
  assert.deepEqual(read(await open(dxf)), want)
  for (const v of VERSIONS) assert.deepEqual(read(await open(throughDwg(dxf, v))), want, v)
})

test('kích thước thẳng ghi đúng chuẩn DXF: mã loại, điểm đường kích thước, đủ hai nhãn', async () => {
  const db = await blank()
  db.tables.blockTable.modelSpace.appendEntity(new AcDbRotatedDimension(p(1, 2), p(101, 2), p(50, 20)))
  const dxf = toDxf(db)
  const from = dxf.indexOf('AcDbDimension')
  const pairs = dxf.slice(from, from + 900).split(/\r?\n/).map(s => s.trim())
  const at = (code: string) => pairs[pairs.findIndex((s, i) => i % 2 === 1 && s === code) + 1]
  assert.deepEqual([at('10'), at('20')].map(Number), [50, 20])
  assert.ok(dxf.indexOf('AcDbAlignedDimension', from) < dxf.indexOf('AcDbRotatedDimension', from))
})
