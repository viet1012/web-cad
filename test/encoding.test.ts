import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbText } from '@mlightcad/data-model'

import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'
import { isPlainUtf8, withEncoding } from '../src/io/unicode.ts'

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

test('chỉ báo trước mã chữ khi file chắc chắn là UTF-8', () => {
  const buffer = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap(p => (typeof p === 'string' ? [...new TextEncoder().encode(p)] : p))).buffer
  const given = (data: ArrayBuffer, options: { encoding?: string } = {}) => withEncoding(data, options).encoding
  assert.equal(given(buffer(words)), 'utf-8')
  assert.equal(given(buffer('chỉ ASCII')), 'utf-8')
  // Chữ é mã ANSI đứng riêng, và ký tự thay thế trong file cũ: để bộ đọc tự dò theo $DWGCODEPAGE.
  assert.equal(given(buffer('caf', [0xe9], '\n')), undefined)
  assert.equal(given(buffer('a\uFFFDb')), undefined)
  assert.equal(given(buffer('AutoCAD Binary DXF\r\n', [26, 0], 'x')), undefined)
  assert.equal(given(buffer(words), { encoding: 'windows-1258' }), 'windows-1258')
  // Chữ nhiều byte nằm vắt qua ranh giới giữa hai mảnh 16 MB.
  const long = new Uint8Array((1 << 24) + 10).fill(65)
  long.set(new TextEncoder().encode('ữ'), (1 << 24) - 1)
  assert.equal(isPlainUtf8(long.buffer), true)
  long[(1 << 24) + 1] = 65
  assert.equal(isPlainUtf8(long.buffer), false)
})
