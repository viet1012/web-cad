import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  AcDb3dPolyline, AcDbFcf, AcDbLine, AcDbPoly3dType, AcDbPolyline, AcDbSolid, AcGePoint3d
} from '@mlightcad/data-model'

import { cover, fitted, setVertices, verticesOf } from '../src/commands/poly.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

const round = (n: number) => Math.round(n * 1e4) / 1e4
type Box = { min: { x: number; y: number }; max: { x: number; y: number } }
const box = ({ min, max }: Box) => [min.x, min.y, max.x, max.y].map(round)

for (const version of VERSIONS) {
  test(`SOLID, WIPEOUT, 3DPOLY, TOLERANCE, đường tâm và polyline đã Fit còn nguyên qua DWG ${version}`, async () => {
    const db = await blank()
    const solid = new AcDbSolid()
    ;[[0, 0], [20, 0], [0, 20], [20, 20]].forEach(([x, y], i) => solid.setPointAt(i, new AcGePoint3d(x, y, 0)))
    const wipe = cover({ x: 30, y: 0 }, { x: 60, y: 20 })
    const poly = new AcDb3dPolyline(AcDbPoly3dType.SimplePoly, [[0, 0, 0], [10, 0, 5], [10, 10, 10]].map(([x, y, z]) => new AcGePoint3d(x, y, z)))
    const frame = new AcDbFcf()
    frame.text = '{\\Fgdt;j}%%v0.1%%vA%%v%%v'
    frame.location = new AcGePoint3d(100, 50, 0)
    const center = new AcDbLine({ x: 0, y: 60, z: 0 }, { x: 40, y: 60, z: 0 })
    center.lineType = 'Continuous'
    center.linetypeScale = 0.25
    const curve = new AcDbPolyline()
    setVertices(curve, fitted([[0, 80], [10, 90], [20, 80]].map(([x, y]) => ({ x, y, bulge: 0, w0: 0, w1: 0 })), false), false)
    db.tables.blockTable.modelSpace.appendEntity([solid, wipe, poly, frame, center, curve])

    const again = [...(await open(throughDwg(toDxf(db), version))).tables.blockTable.modelSpace.newIterator()]
    const one = (type: string) => {
      const found = again.filter(e => e.dxfTypeName === type)
      assert.equal(found.length, 1, `${type}: ${again.map(e => e.dxfTypeName)}`)
      return found[0]
    }
    assert.deepEqual(box(one('SOLID').geometricExtents), [0, 0, 20, 20])
    assert.deepEqual(box(one('WIPEOUT').geometricExtents), [30, 0, 60, 20])
    const p3 = one('POLYLINE') as AcDb3dPolyline
    assert.deepEqual([p3.numberOfVertices, round(p3.geometricExtents.max.z)], [3, 10])
    const f = one('TOLERANCE') as AcDbFcf
    assert.equal(f.text, frame.text)
    assert.equal(round((one('LINE') as AcDbLine).linetypeScale), 0.25)
    assert.deepEqual(verticesOf(one('LWPOLYLINE') as AcDbPolyline).map(v => round(v.bulge)), verticesOf(curve).map(v => round(v.bulge)))
  })
}
