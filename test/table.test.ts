import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type AcDbBlockReference, AcDbTable, AcGePoint3d } from '@mlightcad/data-model'

import { createTable, readEntity, type TableData } from '../src/commands/tableModel.ts'
import { installTableDxf } from '../src/io/tableDxf.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

installTableDxf()
const long = 'Đầu ' + 'a'.repeat(300) + ' giữa ' + 'b'.repeat(300) + ' cuối'
const data: TableData = {
  title: true,
  textHeight: 3,
  cells: [['Bảng kê vật tư', '', ''], ['STT', 'Tên', 'Ghi chú'], ['1', 'Bu lông {M8} C:\\Temp\\P1', 'dòng 1\ndòng 2'], ['2', long, '']]
}

async function insert(change?: (t: AcDbTable) => void) {
  const db = await blank()
  const table = createTable(db, data)
  table.position = new AcGePoint3d(10, 20, 0)
  change?.(table)
  db.tables.blockTable.modelSpace.appendEntity(table)
  return db
}
const only = (db: Awaited<ReturnType<typeof blank>>) => {
  const all = [...db.tables.blockTable.modelSpace.newIterator()]
  assert.equal(all.length, 1)
  return all[0] as AcDbBlockReference
}

for (const version of VERSIONS) {
  test(`bảng còn nguyên sau khi lưu ${version}`, async () => {
    const dxf = throughDwg(toDxf(await insert(t => (t.rotation = 0.5))), version)
    const db = await open(dxf)
    const table = only(db)
    assert.ok(Math.abs(table.rotation - 0.5) < 1e-6, `góc xoay ${table.rotation}`)
    const back = readEntity(db, table)
    assert.deepEqual(back?.cells, data.cells)
    assert.equal(back?.title, true)
    assert.ok(Math.abs(back!.textHeight - 3) < 1e-6)
    // AutoCAD có bảng từ bản 2005, nên định dạng 2000 giữ bảng dưới dạng block.
    if (version === 'AC1015') return assert.equal(table.dxfTypeName, 'INSERT')
    assert.ok(table instanceof AcDbTable)
    const styles = [...(db.objects.dictionary.getAt('ACAD_TABLESTYLE') as never as { entries(): Iterable<[string, { objectId: string }]> }).entries()]
    assert.equal(table.tableStyleId, styles[0]?.[1].objectId, 'trỏ tới kiểu bảng có thật')
  })
}

for (const version of ['AC1015', 'AC1032']) {
  test(`mở bảng từ DWG ${version}, lưu lại lần nữa vẫn đủ chữ`, async () => {
    const first = await open(throughDwg(toDxf(await insert()), version))
    const second = await open(throughDwg(toDxf(first), version))
    assert.deepEqual(readEntity(second, only(second))?.cells, data.cells)
  })
}

test('bảng bị phóng to vẫn giữ tỉ lệ và vẫn sửa được', async () => {
  const db = await open(throughDwg(toDxf(await insert(t => (t.scaleFactors = new AcGePoint3d(2, 2, 2)))), 'AC1032'))
  const ref = only(db)
  assert.equal(ref.dxfTypeName, 'INSERT')
  assert.equal(ref.scaleFactors.x, 2)
  assert.deepEqual(readEntity(db, ref)?.cells, data.cells)
})

test('bảng có ô gộp hoặc chữ định dạng thì từ chối sửa', async () => {
  const db = await insert()
  const table = only(db) as AcDbTable
  table.setCell(4, { ...table.cell(4)!, text: '{\\C1;đỏ}' })
  assert.equal(readEntity(db, table), undefined)
  table.setCell(4, { ...table.cell(4)!, text: 'x', borderWidth: 2 })
  assert.equal(readEntity(db, table), undefined)
})
