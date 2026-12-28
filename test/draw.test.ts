import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { createDatabaseSession, executeCadScript } from '@mlightcad/cad-script-core'
import { AcDbArc, AcDbCircle, type AcDbDatabase, AcDbDimension, AcDbLine, AcDbPolyline, type AcDbRotatedDimension } from '@mlightcad/data-model'

import { localAnswer, wanted } from '../src/ai/draw/answer.ts'
import { closing, createDrawer, drawSection } from '../src/ai/draw/index.ts'
import { drawPlate } from '../src/ai/draw/plate.ts'
import { evaluate, expand, readProduct, resolve, toRound } from '../src/ai/draw/product.ts'
import { drawRound } from '../src/ai/draw/round.ts'
import { spokenTolerances } from '../src/ai/draw/tolerance.ts'
import { addRule, AGENT_PROMPT, rules, withRules } from '../src/ai/rules.ts'
import { installDimensionDxf } from '../src/io/dimensions.ts'
import { blank, open, throughDwg, toDxf, VERSIONS } from './helpers.ts'

installDimensionDxf()

// Bảng bịa ra để thử, không phải sản phẩm thật.
const TUBE = {
  name: 'tube',
  code: 'TUBE-X',
  title: 'Test tube',
  table_key: ['D', 'd'],
  params: { D: {}, d: {}, L: { required: true, aliases: ['Lcut'] }, C: {}, S: {}, ID: { info: true } },
  table: [
    { D: 30, d: 9, L: '20/45/50~150/200', C: 0.5, S: { range: [10, 12], also: [5] }, ID: 'M1' },
    { D: 30, d: 14, L: '20~50', C: 0.5, ID: 'M2' },
    { D: 40, d: 14, L: '20~50', C: 1, ID: 'M3' }
  ],
  rules: [{ text: 'L=50 thì S=5', if: '20<=D<=30 and L==50', then: { S: 5 } }],
  checks: [{ expr: 'd + 1 < D - 2*C', msg: 'Lỗ quá lớn' }],
  naming: { parts_name: 'TUBE-X D{D}-d{d}-L{L}', info: 'ID: {ID}' },
  generator: { type: 'cylinder', D: 'D', bore: 'd', chamfer: 'C', bore_chamfer: 0.5 },
  drawing: { material: 'S45C', dims: { L: { tol: [0.3, 0.2] }, d: { tol: [['d<14', 0.1, -0.1], ['d>=14', 0.2, -0.2]] } }, gdt: [{ kind: 'concentricity', value: '0.15', datum: 'A', at: 'bore' }], datum_on_top: 'A' }
}
const PIN = {
  name: 'pin-x',
  table_key: 'No',
  params: { No: {}, L: { required: true }, P: {}, H: {}, S: {}, M: {}, l: {}, d1: {}, d2: {}, d3: {} },
  table: [{ No: 10, P: { range: [9, 10] }, H: 13, S: 20, M: 5, l: 8, d1: 2, d2: 4.3, d3: 1.5 }],
  solid: { outer: [['0', 'H/2'], ['5', 'H/2'], ['5', 'P/2'], ['L', 'P/2']], inner: [['0', 'M/2'], ['l', 'M/2'], ['l', 'd2/2'], ['L-S', 'd2/2'], ['L-S', 'd1/2'], ['L', 'd1/2']], cross: [{ x: 'L-S-1', d: 'd3' }] },
  drawing: { dims: { S: { tol: [0.2, -0.2] }, H: { tol: [-0.02, -0.18] } } }
}
const table = (t: { name: string }) => ({ name: `${t.name}.json`, text: JSON.stringify(t), on: true })
const tables = [table(TUBE), table(PIN)]

async function run(db: AcDbDatabase, code: string, asked: string[] = [], list = tables) {
  if (!('scad' in globalThis)) Object.assign(globalThis, { scad: createDrawer(() => list, () => db, () => asked) })
  return executeCadScript({ code }, createDatabaseSession(db))
}
afterEach(() => {
  delete (globalThis as { scad?: unknown }).scad
})
const model = (db: AcDbDatabase) => [...db.tables.blockTable.modelSpace.newIterator()]
const on = (db: AcDbDatabase, layer: string) => model(db).filter(e => e.layer === layer)
const dims = (db: AcDbDatabase) => model(db).filter(e => e instanceof AcDbDimension) as AcDbDimension[]
/** Số đo tính lại từ hai chân kích thước, tăng dần. */
const measured = (db: AcDbDatabase) =>
  (dims(db) as AcDbRotatedDimension[]).map(d => {
    const [a, b] = [d.xLine1Point, d.xLine2Point]
    return Number(Math.abs((b.x - a.x) * Math.cos(d.rotation) + (b.y - a.y) * Math.sin(d.rotation)).toFixed(3))
  }).sort((a, b) => a - b)
const span = (db: AcDbDatabase) => {
  const box = (model(db).find(e => e instanceof AcDbPolyline && e.layer === 'OUTLINE') as AcDbPolyline).geometricExtents
  return [box.max.x - box.min.x, box.max.y - box.min.y].map(v => Number(v.toFixed(6)))
}

test('ống: Agent gọi một dòng, hình đúng số và gộp trong một lần Undo', async () => {
  const db = await blank()
  const before = model(db).length
  const r = await run(db, "return scad.product(cad, 'tube-x', { D: 30, d: 9, L: 120 })")
  assert.equal(r.success, true, r.error)
  const data = r.data as { ok: boolean; at: object; reply: string }
  assert.equal(data.ok, true)
  assert.deepEqual(data.at, { x: 0, y: 0 })
  assert.equal(data.reply, [
    'Đã vẽ TUBE-X D30-d9-L120.',
    'Lưu ý: Chưa cho S, đã dùng 10 (bảng: 10~12 (hoặc 5)).',
    'Kích thước trên bản vẽ: 120 (+0.3/+0.2), Ø9±0.1, Ø30, 2-C0.5, 2-C0.5.',
    'Dung sai hình học: độ đồng tâm 0.15 theo chuẩn A.',
    'Vật liệu: S45C.',
    '5/5 kích thước đo lại đúng.'
  ].join('\n'))
  assert.deepEqual(span(db), [120, 30])
  const rings = on(db, 'OUTLINE').filter(e => e instanceof AcDbCircle).map(c => (c as AcDbCircle).radius * 2)
  assert.deepEqual(rings.sort((a, b) => a - b), [9, 10, 29, 30])
  assert.ok(on(db, 'HIDDEN').length >= 4 && on(db, 'CENTER').length >= 3)
  assert.equal(db.tables.layerTable.getAt('HIDDEN')?.linetype, 'HIDDEN')
  assert.deepEqual(dims(db).map(d => d.dimensionText).sort(), ['%%c<>', '%%c<>%%p0.1', '<>{\\H0.7x;\\S+0.3^ +0.2;}'])
  // Số 0 thừa: kiểu kích thước của app phải được dùng thay cho kiểu mặc định của thư viện.
  assert.deepEqual([...new Set(dims(db).map(d => db.tables.dimStyleTable.getAt(d.dimensionStyleName!)?.dimzin))], [8])
  db.transactionManager.undo()
  assert.equal(model(db).length, before)
})

test('dung sai đổi theo điều kiện trong bảng', () => {
  const p = readProduct(JSON.stringify(TUBE))
  assert.deepEqual(toRound(p, { D: 30, d: 14, L: 50 }).part.bores![0].tol, [0.2, -0.2])
  assert.deepEqual(toRound(p, { D: 30, d: 9, L: 50 }).part.bores![0].tol, [0.1, -0.1])
})

test('tra bảng: thiếu thì hỏi một lần, sai khoá thì dừng, ngoài bảng thì cảnh báo', () => {
  const p = readProduct(JSON.stringify(TUBE))
  assert.throws(() => resolve(p, { D: 30 }), /Thiếu d \(chọn: 9, 14\); L/)
  assert.throws(() => resolve(p, { D: 31, d: 9, L: 50 }), /không có D31 d9 nên chưa vẽ\. Với d9, bảng có D: 30\./)
  assert.throws(() => resolve(p, { D: 40, d: 9, L: 50 }), /Với d9, bảng có D: 30\. Với D40, bảng có d: 14\./)
  assert.throws(() => resolve(p, { D: 30, d: 9, L: 50, X: 1 }), /không có tham số X/)
  assert.deepEqual(resolve(p, { D: 40, d: 14, Lcut: 30 }), { values: { D: 40, d: 14, L: 30, C: 1, ID: 'M3' }, warnings: [] })
  const odd = resolve(p, { D: 30, d: 9, L: 47, S: 11 })
  assert.equal(odd.values.L, 47)
  assert.match(odd.warnings.join(), /L=47 ngoài bảng.*gần nhất: 45, 50/)
  assert.deepEqual(resolve(p, { D: 30, d: 9, L: 50 }).values.S, 5)
  assert.match(resolve(p, { D: 30, d: 9, L: 60 }).warnings.join(), /Chưa cho S, đã dùng 10/)
})

test('biểu thức và khoảng giá trị', () => {
  assert.equal(evaluate('8<=No<=13 and L==40', { No: 10, L: 40 }), 1)
  assert.equal(evaluate('8<=No<=13 and L==40', { No: 14, L: 40 }), 0)
  assert.equal(evaluate('d1 < d2 < M or 0 > 1', { d1: 1, d2: 3, M: 2 }), 0)
  assert.equal(evaluate('(L - S) / 2 * -1', { L: 80, S: 36 }), -22)
  assert.throws(() => evaluate('constructor', {}), /chưa có constructor/)
  assert.throws(() => evaluate('L(1)', { L: 1 }), /Không hiểu/)
  assert.deepEqual(expand('15~40'), [15, 20, 30, 40])
  assert.deepEqual(expand('20~50/55/60~80'), [20, 30, 40, 50, 55, 60, 70, 80])
})

test('chi tiết có đầu, lỗ bậc, ren và lỗ ngang theo biên dạng trong bảng', async () => {
  const db = await blank()
  const r = await run(db, "return scad.product(cad, 'PIN-X', { No: 10, L: 60 })")
  assert.equal(r.success, true, r.error)
  assert.equal((r.data as { ok: boolean }).ok, true)
  assert.deepEqual(span(db), [60, 13])
  // Ø lỗ mũi, Ø lỗ giữa, vai 5, M5, sâu ren 8, Ø thân 9, Ø đầu 13, S 20, lỗ ngang S+1, L
  assert.deepEqual(measured(db), [2, 4.3, 5, 5, 8, 9, 13, 20, 21, 60])
})

test('punch: cung nối tiếp tuyến với mũi, thân ngắn lại, mũi đủ dài', async () => {
  const db = await blank()
  const r = await run(db, 'return scad.round(cad, { L: 60, steps: [{ D: 13, L: 5 }, { D: 10 }, { D: 6, L: 19, blendR: 10 }] })')
  assert.equal((r.data as { ok: boolean }).ok, true, r.error)
  const arcs = on(db, 'OUTLINE').filter(e => e instanceof AcDbArc) as AcDbArc[]
  assert.equal(arcs.length, 2)
  const top = arcs.find(a => a.center.y > 0)!
  assert.deepEqual([top.center.x, top.center.y, top.radius].map(v => Number(v.toFixed(6))), [41, 13, 10])
  const ends = [top.startPoint, top.endPoint].map(p => [Number(p.x.toFixed(4)), Number(p.y.toFixed(4))]).sort((a, b) => a[0] - b[0])
  assert.deepEqual(ends, [[35, 5], [41, 3]])
  const flat = (y: number) => on(db, 'OUTLINE').filter(e => e instanceof AcDbLine && Math.abs(e.startPoint.y - y) < 1e-6 && Math.abs(e.endPoint.y - y) < 1e-6).map(e => [(e as AcDbLine).startPoint.x, (e as AcDbLine).endPoint.x].map(v => Number(v.toFixed(4))))
  assert.deepEqual(flat(3), [[41, 60]])
  assert.deepEqual(flat(5), [[5, 35]])
})

test('góc lượn ở vai: vai giữ nguyên chỗ, cả khi đoạn nhỏ nằm bên trái', () => {
  for (const steps of [[{ D: 120, L: 16 }, { D: 60, L: 34, R: 5 }], [{ D: 60, L: 34 }, { D: 120, L: 16, R: 5 }]]) {
    const arcs = drawRound({ steps }).entities.filter(e => e.type === 'arc')
    const right = steps[0].D < steps[1].D
    assert.deepEqual(arcs.map(a => a.center), right ? [[29, 35], [29, -35]] : [[21, 35], [21, -35]])
    assert.deepEqual(arcs.map(a => [a.startAngle, a.endAngle]), right ? [[270, 0], [0, 90]] : [[180, 270], [90, 180]])
  }
})

test('lỗ khuất vẽ nét khuất ở hình chiếu cạnh', () => {
  const rings = (o: Parameters<typeof drawRound>[0]) => Object.fromEntries(drawRound(o).entities.filter(e => e.type === 'circle').map(e => [(e.radius as number) * 2, e.layer]))
  assert.deepEqual(rings({ D: 50, L: 40, bores: [{ D: 20, depth: 10, from: 'left' }] }), { 50: 'OUTLINE', 20: 'HIDDEN' })
  assert.deepEqual(rings({ D: 50, L: 40, bores: [{ D: 10 }, { D: 30, depth: 10, from: 'right' }, { D: 24, depth: 5 }] }), { 50: 'OUTLINE', 30: 'OUTLINE', 10: 'OUTLINE', 24: 'HIDDEN' })
  assert.deepEqual(rings({ steps: [{ D: 20, L: 10 }, { D: 40, L: 10 }] }), { 40: 'OUTLINE', 20: 'HIDDEN' })
})

test('thiếu số hoặc hình vô lý thì báo, không vẽ', async () => {
  const bad: [() => unknown, RegExp][] = [
    [() => drawRound({ D: 30 }), /Thiếu.*L/],
    [() => drawRound({ steps: [{ D: 13, L: 5 }, { D: 10 }] }), /L của đoạn 2 \(Ø10\), L tổng/],
    [() => drawRound({ L: 50, steps: [{ D: 13, L: 5 }, { D: 10, L: 40 }] }), /không khớp L=50/],
    [() => drawRound({ D: 30, L: 50, bores: [{ D: 30 }] }), /lớn hơn thân/],
    [() => drawRound({ D: 30, L: 50, chamfer: 0.5, dia: 3 } as never), /không có tham số dia/],
    [() => drawRound({ L: 26, steps: [{ D: 13, L: 5 }, { D: 10 }, { D: 6, L: 19, blendR: 10 }] }), /quá ngắn/],
    [() => drawRound({ D: 100, L: 10, boltCircle: { n: 6, D: 11, pcd: 95 } }), /vượt ra ngoài/],
    [() => drawPlate({ W: 100, H: 50 } as never), /Thiếu.*T/],
    [() => drawPlate({ W: 100, H: 50, T: 10, holes: [{ x: 98, y: 20, D: 9 }] }), /vượt ra ngoài/],
    [() => drawPlate({ W: 100, H: 50, T: 10, holes: [{ x: 20, y: 20, D: 9 }, { x: 25, y: 20, D: 9 }] }), /chồng lên nhau/]
  ]
  for (const [f, why] of bad) assert.throws(f, why)
  const db = await blank()
  const before = model(db).length
  const r = await run(db, 'return scad.round(cad, { D: 30 })')
  assert.equal(r.success, false)
  assert.match(r.error!, /hỏi người dùng/)
  assert.equal(model(db).length, before)
})

test('chi tiết sau đặt cạnh chi tiết trước, hoặc đúng chỗ được chỉ định', async () => {
  const db = await blank()
  const r = await run(db, 'const a = scad.round(cad, { D: 30, L: 100 }); const b = scad.plate(cad, { W: 80, H: 60, T: 10, R: 5, holes: [{ x: 20, y: 30, M: 8, depth: 6 }] }); const c = scad.round(cad, { D: 10, L: 20, at: { x: 500, y: 500 } }); return [a, b, c]')
  assert.equal(r.success, true, r.error)
  const [a, b, c] = r.data as { ok: boolean; at: { x: number; y: number } }[]
  assert.ok(a.ok && b.ok && c.ok)
  assert.ok(b.at.x > 150, `tấm nằm ở x=${b.at.x}`)
  assert.deepEqual(c.at, { x: 500, y: 500 })
})

test('bản vẽ inch thì không vẽ chồng số mm vào', async () => {
  const db = await blank()
  db.insunits = 1
  const r = await run(db, 'return scad.round(cad, { D: 30, L: 100 })')
  assert.match(r.error!, /không dùng đơn vị mm/)
  assert.equal(db.insunits, 1)
})

test('bản vẽ Agent vẽ ra lưu DWG mọi đời rồi mở lại vẫn đủ', async () => {
  const db = await blank()
  await run(db, "return scad.product(cad, 'tube-x', { D: 30, d: 9, L: 120 })")
  const count = (d: AcDbDatabase) => model(d).reduce<Record<string, number>>((n, e) => ({ ...n, [e.type]: (n[e.type] ?? 0) + 1 }), {})
  const dxf = toDxf(db)
  for (const version of VERSIONS) {
    const back = await open(throughDwg(dxf, version))
    assert.deepEqual(count(back), count(db), version)
    assert.deepEqual(measured(back), [9, 30, 120], version)
    assert.deepEqual(dims(back).map(d => [d.dimensionText, d.dimensionStyleName]), dims(db).map(d => [d.dimensionText, d.dimensionStyleName]), version)
  }
})

test('prompt: nêu mã và tham số, không gửi cả bảng; bảng không bị coi là quy tắc', () => {
  const text = drawSection(tables)
  assert.match(text, /- TUBE-X: Test tube\. Required: D, d, L\. Optional, taken from the table when omitted: C, S\./)
  assert.ok(!text.includes('table_key') && !text.includes('45/50'))
  assert.ok(text.length < 4500, `${text.length} ký tự`)
  assert.ok(!drawSection([]).includes('scad.product'))
  assert.ok(!drawSection([{ ...tables[0], on: false }, tables[1]]).includes('TUBE-X'))
  const body = JSON.stringify({ messages: [{ role: 'system', content: AGENT_PROMPT }, { role: 'user', content: 'hi' }] })
  const out = withRules(body, tables, () => drawSection(tables))
  assert.deepEqual(out.used, ['tube.json', 'pin-x.json'])
  assert.ok(!(out.body as string).includes('USER RULES') && (out.body as string).includes('scad.round'))
})

test('nạp bảng: lấy tên trong file, sai dạng thì báo', () => {
  rules.list = []
  addRule('template.json', JSON.stringify(TUBE))
  addRule('template.json', JSON.stringify(PIN))
  assert.deepEqual(rules.list.map(r => r.name), ['tube.json', 'pin-x.json'])
  assert.throws(() => addRule('a.json', '{'), /không phải JSON/)
  assert.throws(() => addRule('a.json', '{"name":"x"}'), /không phải bảng sản phẩm/)
  assert.throws(() => addRule('a.json', JSON.stringify({ ...TUBE, generator: undefined })), /chưa có cách dựng hình/)
  rules.list = []
})

test('nêu mã có bảng mà mô hình vẽ trụ chung thì nhắc dùng bảng, chỉ một lần', async () => {
  const db = await blank()
  const code = 'return scad.round(cad, { D: 30, L: 120, bores: [{ D: 9 }] })'
  const asked = ['vẽ tube-x D30 L120', '9']
  const first = await run(db, code, asked)
  assert.match(first.error!, /scad\.product\(cad, 'TUBE-X', \{ D: …, d: …, L: … \}\)/)
  // Người dùng muốn hàng khác bảng thì lần sau vẽ được.
  assert.equal((await run(db, code, asked)).success, true)
})

test('đã thử bảng mà không có hàng đó thì được vẽ tự do', async () => {
  const db = await blank()
  const asked = ['vẽ như TUBE-X nhưng D31 d9 L50']
  assert.match((await run(db, "return scad.product(cad, 'TUBE-X', { D: 31, d: 9, L: 50 })", asked)).error!, /không có D31 d9/)
  assert.equal((await run(db, 'return scad.round(cad, { D: 31, L: 50, bores: [{ D: 9 }] })', asked)).success, true)
})

test('mã chưa nạp bảng thì câu trả lời nói rõ là chưa có dung sai', async () => {
  const r = await run(await blank(), 'return scad.round(cad, { D: 30, L: 120 })', ['vẽ ABCDE-X D30 L120'])
  assert.match((r.data as { reply: string }).reply, /Chưa nạp bảng của mã ABCDE-X[\s\S]*chưa có dung sai/)
})

test('nhận mã đúng cả từ, và nhắc ngôn ngữ ở cuối prompt', () => {
  assert.match(closing(tables, ['vẽ Tube X D30']), /The user named TUBE-X/)
  assert.ok(!closing(tables, ['vẽ DTUBE-X D30']).includes('The user named'))
  assert.match(closing([], ['vẽ TUBE-X D30']), /No size table is loaded for TUBE-X/)
  assert.ok(!closing(tables, ['bản vẽ DR-XX-12345 của ai']).includes('No size table'))
  const seen: string[][] = []
  for (const content of ['vẽ a', [{ type: 'text', text: 'vẽ a' }]]) withRules(JSON.stringify({ messages: [{ role: 'system', content: AGENT_PROMPT }, { role: 'user', content }] }), [], q => (seen.push(q), ''))
  withRules(JSON.stringify({ system_instruction: { parts: [{ text: AGENT_PROMPT }] }, contents: [{ role: 'user', parts: [{ text: 'vẽ a' }] }] }), [], q => (seen.push(q), ''))
  assert.deepEqual(seen, [['vẽ a'], ['vẽ a'], ['vẽ a']])
})

test('thiếu số thì prompt có sẵn các giá trị được chọn', () => {
  assert.match(closing(tables, ['vẽ TUBE-X D30 L100']), /checked \{"D":30,"L":100\}[\s\S]*Thiếu d \(chọn: 9, 14\)/)
  assert.match(closing(tables, ['vẽ TUBE-X D=40 d=9 L=30']), /không có D40 d9/)
  for (const q of [['vẽ TUBE-X D30 d9 L120'], ['TUBE-X là gì'], ['vẽ TUBE-X D30 L100', '9']]) assert.ok(!closing(tables, q).includes('The app checked'), q.join())
})

const TOOLS = [{ type: 'function', function: { name: 'execute_cad_script' } }]
const says = (...talk: [string, string][]) => talk.map(([role, content]) => ({ role, content }))
/** App tự trả lời gì: chữ, mã lệnh, hoặc undefined khi để mô hình đọc. */
async function own(messages: object[], extra: object = { stream: true, tools: TOOLS }) {
  const r = localAnswer(JSON.stringify({ model: 'm', messages: [{ role: 'system', content: AGENT_PROMPT }, ...messages], ...extra }), tables)
  if (!r) return
  const text = await r.text()
  assert.ok(text.endsWith('data: [DONE]\n\n'))
  const [first, end] = text.split('\n\n').map(l => l.slice(6)).slice(0, 2).map(l => JSON.parse(l).choices[0])
  assert.equal(end.finish_reason, first.delta.tool_calls ? 'tool_calls' : 'stop')
  return first.delta.content ?? JSON.parse(first.delta.tool_calls[0].function.arguments).code
}
const user = (...q: string[]) => own(says(...q.flatMap((t, i): [string, string][] => (i ? [['assistant', '…'], ['user', t]] : [['user', t]]))))

test('yêu cầu vẽ theo bảng đủ rõ thì app tự làm, không lẫn d với D', async () => {
  const draw = (o: object) => `return scad.product(cad, "TUBE-X", ${JSON.stringify(o)})`
  assert.match(await user('vẽ TUBE-X D30 L100'), /^Thiếu d \(chọn: 9, 14\)\.$/)
  assert.equal(await user('vẽ TUBE-X D30 L100', 'd9'), draw({ D: 30, L: 100, d: 9 }))
  assert.equal(await user('vẽ TUBE-X D30 L100', '9'), draw({ D: 30, L: 100, d: 9 }))
  assert.equal(await user('Vẽ giúp tôi trụ đỡ tube x, D=30, d=9mm, L = 125 nhé'), draw({ D: 30, d: 9, L: 125 }))
  assert.equal(await user('vẽ TUBE-X D40 d9 L30'), 'Bảng TUBE-X không có D40 d9 nên chưa vẽ. Với d9, bảng có D: 30. Với D40, bảng có d: 14.')
  assert.equal(await user('vẽ TUBE-X D40 d9 L30', 'd14'), draw({ D: 40, d: 14, L: 30 }))
  // Thiếu hai số thì con số đứng một mình không biết là của số nào.
  assert.equal(await user('vẽ TUBE-X D30', '9'), undefined)
})

test('câu có ý khác thì để mô hình đọc', async () => {
  for (const q of ['TUBE-X D30 d9 L120', 'TUBE-X D30 có những d nào?', 'đừng vẽ TUBE-X D30 d9 L120', 'vẽ TUBE-X D30 d9 L120 rồi tính khối lượng', 'vẽ TUBE-X D30 d9 L100 và L120', 'vẽ TUBE-X và PIN-X D30', 'vẽ tấm 200x120', 'vẽ trụ D30 L100']) assert.equal(await user(q), undefined, q)
  assert.equal(await user('vẽ TUBE-X D30 L100', 'cứ vẽ D31 d9 đi'), undefined)
  // Câu hỏi xen giữa không đổi số đã cho.
  assert.deepEqual(wanted(tables, ['vẽ TUBE-X D30 L100', 'D40 thì sao', 'd9'])?.given, { D: 30, L: 100, d: 9 })
  const messages = says(['user', 'vẽ TUBE-X D30 L100'])
  assert.equal(await own(messages, { tools: TOOLS }), undefined)
  assert.equal(await own(messages, { stream: true }), undefined)
  assert.equal(localAnswer('{"messages":[]}', tables), undefined)
})

test('vẽ xong thì người dùng đọc đúng câu app viết, kể cả cảnh báo ngoài bảng', async () => {
  const result = async (question: string, code: string) => {
    const r = await run(await blank(), code)
    return own([...says(['user', question]), { role: 'tool', content: JSON.stringify(r) }])
  }
  assert.match(await result('vẽ TUBE-X D30 d9 L125', "return scad.product(cad, 'TUBE-X', { D: 30, d: 9, L: 125 })"), /^Đã vẽ TUBE-X D30-d9-L125\.\nLưu ý: .*L=125 ngoài bảng/)
  assert.match(await result('vẽ trụ D30 L100', 'return scad.round(cad, { D: 30, L: 100 })'), /^Đã vẽ/)
  assert.match(await result('vẽ tube x to', "return scad.product(cad, 'TUBE-X', { D: 40, d: 9, L: 30 })"), /^Bảng TUBE-X không có D40 d9/)
  assert.equal(await result('vẽ trụ D30 L100 rồi tính khối lượng', 'return scad.round(cad, { D: 30, L: 100 })'), undefined)
  assert.equal(await result('đếm vòng tròn', 'return 5'), undefined)
})

test('dung sai người dùng gõ: đọc đúng số và đúng kích thước', () => {
  const read = (t: string) => spokenTolerances(t).map(s => [s.slot ?? '?', ...s.tol])
  for (const [text, want] of [
    ['vẽ ống D45 d31 L80, dung sai lỗ +0.005/0, vật liệu SUJ2', [['bore', 0.005, 0]]],
    ['vẽ trụ D30 L100 dung sai dài ±0,1', [['L', 0.1, -0.1]]],
    ['vẽ ống D30 0/-0.2 d9 +0.1/-0.1 L50 +0.3/+0.1', [['D', 0, -0.2], ['bore', 0.1, -0.1], ['L', 0.3, 0.1]]],
    ['dung sai +0.02/0 cho lỗ', [['bore', 0.02, 0]]],
    ['đường kính ngoài -0.02/-0.05, chiều dài +/-0.5', [['D', -0.02, -0.05], ['L', 0.5, -0.5]]],
    ['vẽ ống D45 d31 L80 dung sai ±0.05', [['?', 0.05, -0.05]]],
    ['vẽ punch L60, đầu Ø13 dày 5, mã AB-12/30, ngày 26/12, tỷ lệ 1/2', []]
  ] as const) assert.deepEqual(read(text), want, text)
})

test('mô hình bỏ sót dung sai thì app tự thêm, không gắn được thì cảnh báo', async () => {
  const draw = async (asked: string, code: string) => {
    delete (globalThis as { scad?: unknown }).scad
    const db = await blank()
    const r = await run(db, code, [asked])
    assert.equal(r.success, true, r.error)
    return { db, reply: (r.data as { reply: string }).reply }
  }
  const tube = 'return scad.round(cad, { D: 45, L: 80, bores: [{ D: 31 }] })'
  const a = await draw('vẽ ống D45 d31 L80, dung sai lỗ +0.005/0, vật liệu SUJ2', tube)
  assert.match(a.reply, /Ø31 \(\+0\.005\/0\)/)
  assert.ok(!/chưa có dung sai|Lưu ý/.test(a.reply), a.reply)
  assert.ok(dims(a.db).some(d => d.dimensionText?.includes('+0.005^ 0')))
  // Mô hình viết sai kiểu, hoặc ghi nhầm số: theo đúng lời người dùng.
  for (const bore of ["tol: '+0.005/0'", 'tolD: [0.005, 0]', 'tol: { upper: 0.005, lower: 0 }', 'tol: [0, 0.005]', 'tol: [0.5, 0]'])
    assert.match((await draw('vẽ ống D45 d31 L80, dung sai lỗ +0.005/0', `return scad.round(cad, { D: 45, L: 80, bores: [{ D: 31, ${bore} }] })`)).reply, /Ø31 \(\+0\.005\/0\)/, bore)
  assert.match((await draw('vẽ ống D45 d31 L80 dung sai ±0.05', tube)).reply, /Lưu ý: Bạn có nêu dung sai ±0\.05/)
  assert.match((await draw('vẽ trụ D45 L80, dung sai D 0/-0.0005', 'return scad.round(cad, { D: 45, L: 80 })')).reply, /Ø45 \(0\/-0\.0005\)/)
  assert.match((await draw('vẽ tấm 50x40x10 dung sai ±0.2', 'return scad.plate(cad, { W: 50, H: 40, T: 10 })')).reply, /nêu dung sai ±0\.2 nhưng hình chưa ghi/)
})
