import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { icons } from '../src/commands/icons.ts'
import { type Button, PANELS, tabOrder, TABS } from '../src/commands/ribbon.ts'
import { shortcutFor } from '../src/ui/shortcuts.ts'

const text = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const ours = new Set([...text('../src/commands/register.ts').matchAll(/\{ name: '([^']+)'/g)].map(m => m[1]))
const library = text('../node_modules/@mlightcad/cad-editor/dist/cad-editor.js')
const viewer = text('../node_modules/@mlightcad/cad-simple-viewer/lib/app/AcApDocManager.js')

const all = (list: Button[]): Button[] => list.flatMap(b => [b, ...all(b.more ?? [])])
const buttons = PANELS.flatMap(p => all(p.buttons))

test('nút nào cũng trỏ tới lệnh có thật và có tên', () => {
  assert.ok(ours.size > 40)
  for (const b of buttons) {
    if (ours.has(b.command)) continue
    assert.ok(library.includes(`"${b.command}"`) || viewer.includes(`'${b.command}'`), b.command)
    assert.ok(b.label, `${b.command} thiếu tên`)
  }
})

test('nút ngoài danh sách thả xuống đều có icon', () => {
  for (const b of PANELS.flatMap(p => p.buttons)) assert.ok(icons[b.command], b.command)
})

test('không lệnh nào của app mất chỗ sau khi bỏ tab Tools+', () => {
  const placed = new Set(buttons.map(b => b.command))
  const typedOnly = ['gripmove', 'plotwindow', 'qsave', 'snap', 'csvg', 'selectall', 'qpmode', 'ltscale', 'pdmode', 'pdsize']
  assert.deepEqual([...ours].filter(c => !placed.has(c) && !typedOnly.includes(c)), [])
})

test('chèn đúng vào nhóm và cạnh nút có thật của thư viện', () => {
  for (const p of PANELS) {
    if (!(p.tab in TABS)) assert.ok(library.includes(`id: "${p.tab}"`), p.tab)
    if (!p.into) assert.ok(p.title, p.id)
    else assert.ok(library.includes(`id: "${p.id}"`), p.id)
    for (const b of p.buttons) if (b.after) assert.ok(library.includes(`id: "${b.after}"`), b.after)
  }
})

test('mã nút không trùng nhau', () => {
  const ids = PANELS.flatMap(p => p.buttons.flatMap(b => [`${p.id}-${b.command}`, ...(b.more ?? []).map(m => `${p.id}-more-${m.command}`)]))
  assert.equal(new Set(ids).size, ids.length)
})

test('tab xếp theo thứ tự của AutoCAD, kể cả khi đổi ngôn ngữ', () => {
  const sorted = (titles: string[]) => {
    const order = tabOrder(titles)
    return titles.map((t, i) => [t, order[i]] as const).sort((a, b) => a[1] - b[1]).map(([t]) => t)
  }
  assert.deepEqual(sorted(['Home', 'Insert', 'View', 'Review', 'Measurement', 'Annotate', '3D Tools', 'Manage', 'Output', 'AI']), [
    'Home', 'Insert', 'Annotate', '3D Tools', 'View', 'Manage', 'Output', 'Review', 'Measurement', 'AI'
  ])
  assert.deepEqual(sorted(['默认', '插入', '视图', '审阅', 'Annotate', 'Output']), ['默认', '插入', 'Annotate', '视图', 'Output', '审阅'])
})

test('phím tắt như AutoCAD, không cướp phím có thêm Shift hay Alt', () => {
  const press = (key: string, more = {}) => shortcutFor({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more })
  assert.equal(press('o', { ctrlKey: true }), 'open')
  assert.equal(press('P', { ctrlKey: true }), 'plot')
  assert.equal(press('1', { ctrlKey: true }), 'properties')
  assert.equal(press('1'), undefined)
  assert.equal(press('p', { ctrlKey: true, shiftKey: true }), 'qpmode')
  assert.equal(press('o', { ctrlKey: true, shiftKey: true }), undefined)
  assert.equal(press('p', { ctrlKey: true, altKey: true }), undefined)
})
