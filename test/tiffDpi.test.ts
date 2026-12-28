import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fixTiffDpi, realDpi } from '../src/io/tiffDpi.ts'

/** Phần đầu file TIFF: khổ ảnh, độ phân giải và đơn vị. */
function tiff(width: number, height: number, dpi: number, { little = true, unit = 2 } = {}) {
  const b = new Uint8Array(100)
  const v = new DataView(b.buffer)
  v.setUint16(0, little ? 0x4949 : 0x4d4d)
  v.setUint16(2, 42, little)
  v.setUint32(4, 8, little)
  const tags: [number, number, number][] = [[256, 3, width], [257, 4, height], [282, 5, 80], [283, 5, 88], [296, 3, unit]]
  v.setUint16(8, tags.length, little)
  tags.forEach(([tag, type, value], i) => {
    const at = 10 + 12 * i
    v.setUint16(at, tag, little)
    v.setUint16(at + 2, type, little)
    v.setUint32(at + 4, 1, little)
    if (type === 3) v.setUint16(at + 8, value, little)
    else v.setUint32(at + 8, value, little)
  })
  for (const at of [80, 88]) {
    v.setUint32(at, Math.round(dpi * 1000), little)
    v.setUint32(at + 4, 1000, little)
  }
  return b
}
const dpiOf = (b: Uint8Array, little = true) => [80, 88].map(at => new DataView(b.buffer).getUint32(at, little) / new DataView(b.buffer).getUint32(at + 4, little))

test('tờ A4 quét 200 dpi nhưng file ghi 96 thì sửa lại 200', () => {
  assert.deepEqual(dpiOf(fixTiffDpi(tiff(2340, 1654, 96.012))!), [200, 200])
  assert.deepEqual(dpiOf(fixTiffDpi(tiff(3508, 2480, 72, { little: false }))!, false), [300, 300])
  const cm = dpiOf(fixTiffDpi(tiff(2340, 1654, 96 / 2.54, { unit: 3 }))!)
  assert.ok(Math.abs(cm[0] - 200 / 2.54) < 0.01)
})

test('file ghi đúng, khổ lạ hoặc file hỏng thì để nguyên', () => {
  assert.equal(fixTiffDpi(tiff(2340, 1654, 200)), undefined)
  assert.equal(fixTiffDpi(tiff(2000, 500, 96)), undefined)
  assert.equal(fixTiffDpi(tiff(1123, 794, 96)), undefined)
  assert.equal(fixTiffDpi(tiff(2340, 1654, 96).slice(0, 40)), undefined)
  assert.equal(fixTiffDpi(new TextEncoder().encode('không phải ảnh')), undefined)
  assert.equal(realDpi(1654, 2340, 96), 200)
})
