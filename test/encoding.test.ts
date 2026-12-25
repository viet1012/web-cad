import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbText } from '@mlightcad/data-model'

import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

const words = 'Bảng kê vật tư, tên, chú ý, ông, đường ĐỎ, giữa cửa bạc, số1, 😀abc'

for (const version of VERSIONS) {
  test(`chữ tiếng Việt còn nguyên qua hai lần lưu ${version}`, async () => {
    let db = await blank()
    const text = new AcDbText()
    text.textString = words
    text.height = 2
    db.tables.blockTable.modelSpace.appendEntity(text)
    for (let i = 0; i < 2; i++) db = await open(throughDwg(toDxf(db), version))
    const [back] = [...db.tables.blockTable.modelSpace.newIterator()] as AcDbText[]
    assert.equal(back.textString, words)
  })
}
