import assert from 'node:assert/strict'
import { test } from 'node:test'

const store = new Map<string, string>()
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } })
store.set('cad.agentRules', JSON.stringify([
  { name: 'cu.md', text: 'bản nạp tay cũ', on: false },
  { name: 'rieng.md', text: 'của tôi', on: true },
  { name: 'da-go.md', text: '', on: true }
]))
const { addRule, rules, storeRules, useBuiltin } = await import('../src/ai/rules.ts')

test('file có sẵn thay bản nạp tay cùng tên, giữ lựa chọn bật tắt và file riêng', () => {
  useBuiltin({ '/agent-rules/cu.md': '\uFEFFbản mới\n', '/agent-rules/moi.json': '{}', '/agent-rules/rong.md': ' ' })
  assert.deepEqual(rules.list.map(r => [r.name, r.text, r.on, !!r.builtin]), [['cu.md', 'bản mới', false, true], ['moi.json', '{}', true, true], ['rieng.md', 'của tôi', true, false]])
  assert.throws(() => addRule('cu.md', 'khác'), /đã có sẵn trong dự án/)
})

test('trình duyệt chỉ nhớ bật tắt của file có sẵn, không giữ nội dung cũ', () => {
  rules.list[1].on = false
  storeRules()
  assert.deepEqual(JSON.parse(store.get('cad.agentRules')!), [{ name: 'cu.md', text: '', on: false }, { name: 'moi.json', text: '', on: false }, { name: 'rieng.md', text: 'của tôi', on: true }])
  useBuiltin({})
  assert.deepEqual(rules.list.map(r => r.name), ['rieng.md'])
})
