import assert from 'node:assert/strict'
import { test } from 'node:test'

import { FileTarget, WriteBlocked } from '../src/io/fileTarget.ts'

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer
const always = () => true
function disk(start = 'cũ') {
  const d = { text: start, time: 1, permission: 'granted' as PermissionState, missing: false, locked: false, writes: 0 }
  const handle = {
    name: 'a.dwg',
    queryPermission: async () => d.permission,
    getFile: async () => {
      if (d.missing) throw new Error('NotFound')
      return new File([d.text], 'a.dwg', { lastModified: d.time })
    },
    createWritable: async () => {
      let next = ''
      return {
        write: async (b: Blob) => void (next = await b.text()),
        abort: async () => {},
        close: async () => {
          if (d.locked) throw new Error('đang bị khoá')
          d.text = next
          d.time++
          d.writes++
        }
      }
    }
  }
  return { d, target: new FileTarget(handle) }
}
const save = (t: FileTarget, s: string) => t.save(async () => ({ bytes: bytes(s) }))
const auto = (t: FileTarget, s: string, wanted = always) => t.autoSave(async () => bytes(s), wanted)

test('tự ghi nối tiếp sau lần lưu đầu', async () => {
  const { d, target } = disk()
  await save(target, 'một')
  assert.equal(await auto(target, 'hai'), true)
  assert.equal(await auto(target, 'ba'), true)
  assert.equal(d.text, 'ba')
  assert.equal(await auto(target, 'bốn', () => false), false)
  assert.equal(d.text, 'ba')
})

test('file bị chương trình khác sửa thì không ghi đè; người dùng bấm Lưu thì ghi', async () => {
  const { d, target } = disk()
  await save(target, 'một')
  Object.assign(d, { text: 'sửa bằng AutoCAD', time: 99 })
  await assert.rejects(auto(target, 'hai'), (e: Error) => e instanceof WriteBlocked && /chương trình khác sửa/.test(e.message))
  assert.equal(d.text, 'sửa bằng AutoCAD')
  await save(target, 'hai')
  assert.equal(await auto(target, 'ba'), true)
  // Chỉ đổi giờ, nội dung y nguyên (phần mềm đồng bộ) thì vẫn ghi tiếp.
  d.time = 500
  assert.equal(await auto(target, 'tư'), true)
  assert.equal(d.text, 'tư')
})

test('file bị sửa đúng lúc đang tạo DWG thì cũng không ghi đè', async () => {
  const { d, target } = disk()
  await save(target, 'một')
  const job = target.autoSave(async () => {
    Object.assign(d, { text: 'người khác', time: 99 })
    return bytes('hai')
  }, always)
  await assert.rejects(job, WriteBlocked)
  assert.equal(d.text, 'người khác')
})

test('bản tự ghi cũ không đè lên bản vừa bấm Lưu', async () => {
  const { d, target } = disk()
  await save(target, 'một')
  let finish!: (b: ArrayBuffer) => void
  const slow = target.autoSave(() => new Promise(r => (finish = r)), always)
  await new Promise(r => setTimeout(r, 5))
  await save(target, 'mới nhất')
  finish(bytes('cũ hơn'))
  assert.equal(await slow, false)
  assert.equal(d.text, 'mới nhất')
})

test('mất quyền, mất file hoặc file bị khoá thì báo rõ và giữ nguyên file', async () => {
  const { d, target } = disk()
  await save(target, 'một')
  for (const [change, reason] of [[{ permission: 'prompt' }, /cho phép/], [{ missing: true }, /Không tìm thấy/], [{ locked: true }, /đang mở trong chương trình khác/]] as const) {
    Object.assign(d, { permission: 'granted', missing: false, locked: false }, change)
    await assert.rejects(auto(target, 'hai'), (e: Error) => e instanceof WriteBlocked && reason.test(e.message))
    assert.equal(d.text, 'một')
  }
  d.locked = false
  await assert.rejects(target.autoSave(() => Promise.reject(new WriteBlocked('thiếu đối tượng')), always), /thiếu/)
  assert.equal(await auto(target, 'hai'), true)
})
