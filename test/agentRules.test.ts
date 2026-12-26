import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { addRule, AGENT_PROMPT, MAX_CHARS, rules, withRules } from '../src/ai/rules.ts'

const prompt = `${AGENT_PROMPT} embedded in a 2D CAD viewer.`
const on = [{ name: 'a.md', text: 'Ø luôn đo bằng mm', on: true }, { name: 'b.md', text: 'đang tắt', on: false }]

test('thư viện vẫn mở đầu prompt của Agents bằng câu dùng để nhận ra', () => {
  const source = readFileSync(new URL('../node_modules/@mlightcad/cad-agent-core/lib/prompt/cadAgentSystemPrompt.js', import.meta.url), 'utf8')
  assert.ok(source.includes(`CAD_AGENT_SYSTEM_PROMPT = "${AGENT_PROMPT}`))
})

test('chèn quy tắc đang bật vào đúng prompt hệ thống của từng nhà cung cấp', () => {
  const user = { role: 'user', content: `Hỏi: ${AGENT_PROMPT} là gì?` }
  const shapes = [
    { messages: [{ role: 'system', content: prompt }, user] },
    { system: [{ type: 'text', text: prompt }], messages: [user] },
    { systemInstruction: { parts: [{ text: prompt }] }, contents: [user] },
    { input: [{ role: 'developer', content: prompt }, user] }
  ]
  for (const shape of shapes) {
    const { body, used } = withRules(JSON.stringify(shape), on)
    assert.deepEqual(used, ['a.md'])
    const text = body as string
    assert.equal(text.split('Ø luôn đo bằng mm').length, 2)
    assert.ok(!text.includes('đang tắt'))
    assert.ok(text.includes(JSON.stringify(user.content)), 'câu của người dùng phải giữ nguyên')
  }
})

test('không đụng vào yêu cầu AI khác, hoặc khi không bật quy tắc nào', () => {
  for (const [body, list] of [['{"messages":[{"role":"system","content":"OCR"}]}', on], [JSON.stringify({ system: prompt }), []], [undefined, on], [`hỏng ${AGENT_PROMPT}`, on]] as const)
    assert.deepEqual(withRules(body, [...list]), { body, used: [] })
})

test('nạp trùng tên thì thay, file rỗng hoặc quá dài thì từ chối', () => {
  addRule('x.md', '\uFEFF một ')
  addRule('x.md', 'hai')
  assert.deepEqual(rules.list.map(r => ({ ...r })), [{ name: 'x.md', text: 'hai', on: true }])
  assert.throws(() => addRule('y.md', '  '), /không có nội dung/)
  assert.throws(() => addRule('y.md', 'a'.repeat(MAX_CHARS + 1)), /Hãy rút gọn/)
  assert.equal(rules.list.length, 1)
})
