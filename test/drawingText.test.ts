import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbBlockReference, AcDbBlockTableRecord, type AcDbDatabase, AcDbMText, AcDbText, AcGePoint3d, AcGiMTextAttachmentPoint } from '@mlightcad/data-model'

import { drawingSection, drawingText, MAX_TEXT, plainText } from '../src/ai/drawingText.ts'
import { AGENT_PROMPT, withRules } from '../src/ai/rules.ts'
import { blank } from './helpers.ts'

const text = (s: string, x: number, y: number, h = 2) => {
  const t = new AcDbText()
  t.textString = s
  t.position = new AcGePoint3d(x, y, 0)
  t.height = h
  return t
}
const model = (db: AcDbDatabase) => db.tables.blockTable.modelSpace

test('chữ rời được xếp thành hàng, trái qua phải, trên xuống dưới', async () => {
  const db = await blank()
  model(db).appendEntity([text('S45C', 60, 90), text('Material', 60, 100), text('Parts Name', 10, 100.4), text('ABCDE-B (%%c15)', 10, 90)])
  assert.equal(drawingText(db), 'y101: [10] Parts Name [60] Material\ny91: [10] ABCDE-B (Ø15) [60] S45C')
})

test('chữ trong block tính theo chỗ đặt block', async () => {
  const db = await blank()
  const block = new AcDbBlockTableRecord()
  block.name = 'KHUNG'
  db.tables.blockTable.add(block)
  block.appendEntity(text('DR-XX-1', 5, 0))
  const ref = new AcDbBlockReference('KHUNG')
  ref.position = new AcGePoint3d(100, 50, 0)
  ref.scaleFactors = new AcGePoint3d(2, 2, 1)
  model(db).appendEntity(ref)
  assert.equal(drawingText(db), 'y52: [110] DR-XX-1')
})

test('MTEXT bỏ mã định dạng; TEXT giữ nguyên dấu gạch chéo', async () => {
  assert.equal(plainText('{\\fArial|b0|i0;\\H2.5;ADDED}\\PLENGTH \\S+0.2^-0.1;', true), 'ADDED / LENGTH +0.2 / -0.1')
  assert.equal(plainText('\\\\may\\Ban ve\\a.dwg'), '\\\\may\\Ban ve\\a.dwg')
  const db = await blank()
  const m = new AcDbMText()
  m.contents = 'GHI CHÚ'
  m.location = new AcGePoint3d(10, 11, 0)
  m.height = 2
  m.attachmentPoint = AcGiMTextAttachmentPoint.TopLeft
  model(db).appendEntity([m, text('cùng hàng', 0, 9)])
  assert.equal(drawingText(db)?.split('\n').length, 1)
})

test('quá nhiều chữ thì chỉ dạy cách tìm theo từ khoá', async () => {
  const db = await blank()
  model(db).appendEntity(Array.from({ length: MAX_TEXT / 20 }, (_, i) => text('chữ dài mười mấy ký tự', 0, i * 5)))
  assert.equal(drawingText(db), undefined)
  assert.match(drawingSection(undefined), /KEYWORD/)
})

test('đưa chữ của bản vẽ vào prompt Agents, không đưa vào yêu cầu AI khác', () => {
  const body = (system: string) => JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: 'hi' }] })
  const add = () => drawingSection('y1: [2] S45C')
  assert.match(JSON.parse(withRules(body(`${AGENT_PROMPT}.`), [], add).body as string).messages[0].content, /<drawing_text>\ny1: \[2\] S45C\n/)
  assert.equal(withRules(body('Nhận dạng chữ'), [], add).body, body('Nhận dạng chữ'))
})
