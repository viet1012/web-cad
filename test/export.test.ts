import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { AcDbLine } from '@mlightcad/data-model'

import { blank, toDxf } from './helpers.ts'

// Kênh nhường lượt mở suốt đời trang; ở Node phải đóng lại thì tiến trình mới thoát.
const channels: MessageChannel[] = []
const Channel = globalThis.MessageChannel
function Tracked() {
  const channel = new Channel()
  channels.push(channel)
  return channel
}
Object.assign(globalThis, { document: { hidden: true }, MessageChannel: Tracked })
after(() => channels.forEach(c => c.port1.close()))

const { exportDxf, StaleExport } = await import('../src/io/exportDxf.ts')

async function drawing() {
  const db = await blank()
  const lines = Array.from({ length: 20000 }, (_, i) => new AcDbLine({ x: i, y: 0, z: 0 }, { x: i, y: 1, z: 0 }))
  db.tables.blockTable.modelSpace.appendEntity(lines)
  return db
}

test('xuất từng lát có dừng nghỉ vẫn cho kết quả như xuất một mạch', async () => {
  const db = await drawing()
  let rests = 0
  const text = await (await exportDxf(db, { isStale: () => false, rest: async () => void rests++ })).text()
  assert.ok(rests > 2)
  const entities = (s: string) => s.slice(s.search(/\n\s*2\r?\nENTITIES/), s.search(/\n\s*2\r?\nOBJECTS/)).replace(/\r/g, '')
  assert.equal(entities(text), entities(toDxf(db)))
})

test('bản vẽ bị sửa trong lúc nghỉ thì bỏ kết quả', async () => {
  let stale = false
  const rest = async () => void (stale = true)
  await assert.rejects(exportDxf(await drawing(), { isStale: () => stale, rest }), StaleExport)
})
