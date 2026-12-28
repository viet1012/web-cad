import assert from 'node:assert/strict'
import { test } from 'node:test'

import { turnNote } from '../src/ai/draw/index.ts'
import { AGENT_PROMPT, withRules } from '../src/ai/rules.ts'
import { KEEP, outdated } from '../src/io/keep.ts'

test('mốc của Agent không đẩy mất bản lưu và bản có ghi chú của người dùng', () => {
  const agent = Array.from({ length: KEEP + 5 }, (_, i) => ({ id: `a${i}`, note: `vẽ ${i}`, auto: true }))
  const mine = [{ id: 'mốc', note: 'dời máy' }, { id: 'lưu', note: '' }]
  assert.deepEqual(outdated([...agent, ...mine]).map(v => (v as { id: string }).id), ['a40', 'a41', 'a42', 'a43', 'a44'])
  const saves = Array.from({ length: KEEP + 1 }, (_, i) => ({ id: `s${i}`, note: '' }))
  assert.deepEqual(outdated([...mine.slice(0, 1), ...saves]).map(v => (v as { id: string }).id), ['s40'])
})

test('ghi chú của mốc là câu vừa hỏi, câu trả lời ngắn thì kèm câu nhờ vẽ', () => {
  assert.equal(turnNote(['vẽ ống D45 d31 L80', 'đổi S45C thành SKD11']), 'đổi S45C thành SKD11')
  assert.equal(turnNote(['xin chào', 'vẽ TUBE-X D30 L100', 'd9']), 'vẽ TUBE-X D30 L100, d9')
  assert.equal(turnNote([`vẽ ${'x '.repeat(300)}`]).length, 200)
})

test('phân biệt câu người dùng vừa hỏi với bước Agent đang làm tiếp', () => {
  const system = { role: 'system', content: AGENT_PROMPT }
  const ask = { role: 'user', content: 'vẽ ống' }
  const fresh = (messages: object[]) => {
    let seen: boolean | undefined
    withRules(JSON.stringify({ messages: [system, ...messages] }), [], (_, f) => ((seen = f), ''))
    return seen
  }
  assert.equal(fresh([ask]), true)
  assert.equal(fresh([ask, { role: 'assistant', content: '' }, { role: 'tool', content: 'xong' }]), false)
  assert.equal(fresh([ask, { role: 'user', content: [{ type: 'tool_result', content: 'xong' }] }]), false)
})
