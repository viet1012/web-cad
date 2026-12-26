import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ruleApplies, withRules } from '../src/ai/rules.ts'
import { buildCadAgentSystemPrompt } from '../node_modules/@mlightcad/cad-agent-core/lib/prompt/cadAgentSystemPrompt.js'
import { CAD_SCRIPT_API_SUMMARY } from '@mlightcad/cad-script-core'

const prompt: string = buildCadAgentSystemPrompt({ mode: 'simple' })
const tools = [{ type: 'function', function: { name: 'execute_cad_script', description: `Mở đầu\n${CAD_SCRIPT_API_SUMMARY}\nkết` } }]
const send = (content: unknown, extra = {}) => {
  const body = JSON.stringify({ messages: [{ role: 'system', content: prompt }, { role: 'user', content }], tools, ...extra })
  return JSON.parse(withRules(body, []).body as string)
}

test('không có ảnh: bỏ phần thừa, giữ nguyên các mục còn lại', () => {
  const sent = send('đếm số đường tròn')
  const slim: string = sent.messages[0].content
  assert.ok(slim.length < prompt.length * 0.45, `còn ${slim.length}/${prompt.length}`)
  for (const gone of ['ROUTING RULE', 'FRAME GATE (', 'VISION UNDERSTANDING STRATEGY\n', 'EVIDENCE-TRACKED']) assert.ok(!slim.includes(gone), gone)
  const titles = [...prompt.matchAll(/\n={20,}\n(.+)\n={20,}\n/g)].map(m => m[1])
  assert.equal(titles.filter(t => !slim.includes(`\n${t}\n=`)).length, 5)
  assert.ok(slim.includes('FORBIDDEN'), 'cách truy vấn bản vẽ phải còn')
  assert.deepEqual(sent.tools, tools)
  assert.equal(sent.messages[1].content, 'đếm số đường tròn')
})

test('có ảnh thì giữ hướng dẫn vẽ theo ảnh', () => {
  const slim: string = send([{ type: 'text', text: 'vẽ lại' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }]).messages[0].content
  assert.ok(slim.includes('ROUTING RULE') && slim.includes('EVIDENCE-TRACKED'))
  assert.ok(!slim.includes(CAD_SCRIPT_API_SUMMARY))
})

test('công cụ không kèm tài liệu lệnh thì không bỏ tài liệu trong prompt', () => {
  assert.ok(send('hi', { tools: [] }).messages[0].content.includes(CAD_SCRIPT_API_SUMMARY))
})

test('quy tắc có từ khoá chỉ gửi khi câu hỏi nhắc tới', () => {
  const rule = { name: 'a.md', text: '# Punch\n\nTừ khoá: punch, die, cối, trọng lượng\n', on: true }
  for (const yes of ['Vẽ PUNCH H13', 'tinh trong luong giup toi', 'cối Ø20?', '["die"]']) assert.ok(ruleApplies(rule, yes), yes)
  for (const no of ['hi', 'tính diện tích phòng', 'đếm số đường tròn']) assert.ok(!ruleApplies(rule, no), no)
  assert.ok(ruleApplies({ ...rule, text: '# Chung' }, 'hi'), 'không có từ khoá thì luôn gửi')
  const names = (content: string) => withRules(JSON.stringify({ messages: [{ role: 'system', content: prompt }, { role: 'user', content }] }), [rule]).used
  assert.deepEqual([names('hi'), names('vẽ punch')], [[], ['a.md']])
})
