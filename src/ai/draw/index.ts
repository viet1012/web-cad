import type { AcDbDatabase } from '@mlightcad/data-model'

import { plain, type Rule } from '../rules.ts'
import { callOf, wanted } from './answer.ts'
import { dimStyle } from './dimStyle.ts'
import { drawPlate, type Plate } from './plate.ts'
import { Ask, codeOf, toRound } from './product.ts'
import { build, change, readRevision, type Result } from './revise.ts'
import { drawRound, type Round } from './round.ts'
import type { Info, Sheet } from './sheet.ts'
import { readTables, words } from './tables.ts'
import { readTolerance, spokenTolerances, tolLabel, withTolerances } from './tolerance.ts'
import { told } from './told.ts'

interface Box {
  isEmpty: boolean
  min: { x: number; y: number }
  max: { x: number; y: number }
}
interface Check {
  name: string
  expected: number
  actual: number | null
  pass: boolean
}
/** Phần của `cad` trong script mà các hàm vẽ dùng tới. */
interface Cad {
  drawing: { units: number; extents: Box }
  redraw: {
    draw(spec: unknown, options: { offset: { x: number; y: number } }): { drawn: boolean; status: string; errors: { message: string }[]; warnings: { message: string }[]; checks: Check[]; dimensionChecks: Check[]; entityIds?: string[] }
  }
  edit: { transaction(label: string, run: () => void): void }
  view: { zoomExtents(): void }
}

/** Vùng đã vẽ trong từng lần chạy script; một script vẽ nhiều chi tiết thì màn hình chưa kịp cập nhật vùng bản vẽ. */
const drawn = new WeakMap<Cad, { x: number; y: number }>()

/** Góc dưới phải của phần đã có trên bản vẽ. Bản vẽ trống ghi vùng là ±1e20 chứ không báo rỗng. */
function corner(cad: Cad) {
  const { isEmpty, min, max } = cad.drawing.extents
  const real = !isEmpty && max.x >= min.x && Math.max(...[min.x, min.y, max.x, max.y].map(Math.abs)) < 1e15
  const last = drawn.get(cad)
  if (!last) return real ? { x: max.x, y: min.y } : undefined
  return real ? { x: Math.max(max.x, last.x), y: last.y } : last
}

const GEOMETRIC: Record<string, string> = { concentricity: 'độ đồng tâm', roundness: 'độ tròn', cylindricity: 'độ trụ', perpendicularity: 'độ vuông góc' }

/** App tự viết câu trả lời: mô hình nhỏ tự tóm tắt thì hay nói sai những gì có trên hình. */
function describe(sheet: Sheet, info: Info, beside: boolean, checked: string, warnings: string[]) {
  return [
    `Đã vẽ ${info.name ?? 'chi tiết'}${beside ? ', nằm bên phải phần đã có' : ''}.`,
    ...warnings.map(w => `Lưu ý: ${w}`),
    `Kích thước trên bản vẽ: ${sheet.labels.join(', ')}.`,
    ...(sheet.geometric.length ? [`Dung sai hình học: ${sheet.geometric.map(g => `${GEOMETRIC[g.kind]} ${g.value}${g.datum ? ` theo chuẩn ${g.datum}` : ''}`).join(', ')}.`] : []),
    ...(info.material ? [`Vật liệu: ${info.material}.`] : []),
    ...(sheet.tolerances ? [] : ['Kích thước chưa có dung sai.']),
    `${checked}.`
  ].join('\n')
}

function place(cad: Cad, sheet: Sheet, info: Info, db?: AcDbDatabase, warnings: string[] = []) {
  if (!cad?.redraw) throw new Error('Tham số đầu tiên phải là cad, ví dụ scad.round(cad, { D: 30, L: 100 })')
  const { units } = cad.drawing
  // Vẽ theo mm vào bản vẽ inch thì mọi kích thước sai 25,4 lần.
  if (units !== 0 && units !== 4) throw new Error('Bản vẽ đang mở không dùng đơn vị mm. Hãy tạo bản vẽ mới bằng new_drawing rồi vẽ lại.')
  const { box, k } = sheet
  const from = corner(cad)
  const at = info.at ?? (from ? { x: from.x + 20 * k - box.x0, y: from.y - box.y0 } : { x: 0, y: 0 })
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) throw new Error('at phải có dạng { x, y }')
  let done!: ReturnType<Cad['redraw']['draw']>
  cad.edit.transaction(`Vẽ ${info.name ?? 'chi tiết'}`, () => {
    dimStyle(db, 3 * k)
    done = cad.redraw.draw(sheet.spec(), { offset: at })
  })
  if (!done.drawn) throw new Error(`Không vẽ được: ${done.errors.map(e => e.message).join('; ')}`)
  drawn.set(cad, { x: at.x + box.x1, y: at.y + box.y0 })
  cad.view.zoomExtents()
  const checks = [...done.checks, ...done.dimensionChecks]
  const wrong = checks.filter(c => !c.pass)
  const reply = describe(sheet, info, !!from && !info.at, `${checks.length - wrong.length}/${checks.length} kích thước đo lại đúng`, warnings)
  // Có kích thước sai thì để mô hình đọc `wrong` và xử lý, không báo thay.
  if (!wrong.length && !done.errors.length) told.add(cad, reply.split('\n')[0], reply)
  return {
    ok: !wrong.length && !done.errors.length,
    reply,
    at,
    ...(wrong.length ? { wrong } : {}),
    ...(done.warnings.length ? { drawingWarnings: done.warnings.map(w => w.message) } : {})
  }
}

/** Câu hỏi lại viết cho người dùng thì ghi nhớ, để app trả lời đúng nguyên văn. */
function asking<T>(cad: Cad, run: () => T): T {
  try {
    return run()
  } catch (e) {
    if (e instanceof Ask) told.add(cad, e.text, e.text)
    throw e
  }
}

/** Bảng đã nạp mà người dùng nhắc tới trong mấy câu gần nhất (câu cuối có khi chỉ là "9" để trả lời câu hỏi lại). */
const mentioned = (list: Rule[], asked: string[]) => readTables(list).filter(p => words(codeOf(p)).test(asked.slice(-3).join('\n')))
/** Chữ giống mã sản phẩm (ABCDE-B) nhưng chưa có bảng. */
const unknown = (list: Rule[], asked: string[]) => {
  const known = readTables(list).map(p => codeOf(p).toUpperCase())
  return [...new Set((asked.at(-1) ?? '').match(/(?<![\w-])[A-Z]{3,}-[A-Z]{1,2}(?![\w-])/g) ?? [])].filter(c => !known.includes(c))
}

/** Câu trả lời khi dựng bản sửa: nêu từng chỗ đổi, cùng số với dấu khoanh trên hình. */
export function describeRevision({ revision, warnings, checked, touched }: Result) {
  const list = revision.fields.filter(f => f.kind !== 'same')
  const line = (f: (typeof list)[number]) => `${f.name}: ${f.before ? `${f.before} → ` : ''}${f.after}${f.kind === 'special' ? ' (ngoài bảng)' : f.kind === 'edit' ? ' (tự đổi)' : ''}`
  if (touched) {
    const named = touched.flatMap(key => list.filter(f => f.key === key).map(f => `${line(f)}, dấu số ${list.indexOf(f) + 1}.`))
    const about = warnings.filter(w => touched.some(k => k.startsWith('param:') && w.startsWith(`${k.slice(6)}=`)))
    return [named.length ? 'Đã đổi trên bản sửa:' : 'Đã trả lại như trước trên bản sửa.', ...named, ...about.map(w => `Lưu ý: ${w}`), ...(checked ? [`${checked}.`] : [])].join('\n')
  }
  return [
    `Đã lập bản sửa ${revision.name} trong khung riêng bên phải. Tờ gốc giữ nguyên.`,
    ...warnings.map(w => `Lưu ý: ${w}`),
    ...list.map((f, i) => `${i + 1}. ${line(f)}`),
    ...(checked ? [`${checked}.`] : []),
    'Bấm từng dòng ở bảng Bản sửa bên phải để xem chỗ đó trên cả hai tờ.'
  ].join('\n')
}
const revised = (cad: Cad, done: Result) => {
  const reply = describeRevision(done)
  told.add(cad, reply.split('\n')[0], reply)
  return { ok: true, reply }
}

/** Từ câu nhờ vẽ gần nhất trở đi: câu sau có khi chỉ bổ sung số còn thiếu. */
const request = (asked: string[]) => {
  const from = asked.map(q => /(?<![\p{L}\d])(ve|draw)(?![\p{L}\d])/u.test(plain(q))).lastIndexOf(true)
  return asked.slice(from < 0 ? -1 : from).join('\n')
}
/** Ghi chú cho mốc lịch sử: câu vừa hỏi; câu quá ngắn ("d9", "SUJ2") thì kèm cả câu nhờ vẽ trước đó. */
export function turnNote(asked: string[]) {
  const last = asked.at(-1) ?? ''
  const text = last.trim().split(/\s+/).length > 2 ? last : request(asked)
  return text.replace(/\n/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 200)
}
const lost = (tols: string[]) => tols.map(t => `Bạn có nêu dung sai ${t} nhưng app chưa rõ thuộc kích thước nào nên chưa ghi lên hình. Hãy nói rõ, ví dụ "dung sai lỗ ${t}".`)

/** Các hàm vẽ mà script của Agents gọi được. `asked` là các câu người dùng đã hỏi. */
export function createDrawer(tables: () => Rule[], openDb: () => AcDbDatabase | undefined = () => undefined, asked: () => string[] = () => []) {
  // Câu hỏi đã được nhắc dùng bảng, hoặc đã thử bảng. Lần sau thì cho vẽ tự do: có khi người dùng muốn hàng khác bảng.
  let reminded = ''
  return Object.freeze({
    round(cad: Cad, part: Round) {
      const now = asked().join('\n')
      const [table] = mentioned(tables(), asked())
      if (table && reminded !== now) {
        reminded = now
        throw new Error(`Người dùng nêu mã ${codeOf(table)}, mã này có bảng riêng. Hãy gọi: return scad.product(cad, '${codeOf(table)}', { ${[...new Set([table.table_key].flat().concat('L'))].map(k => `${k}: …`).join(', ')} }). Chỉ dùng scad.round khi người dùng muốn hàng khác bảng.`)
      }
      const warnings = unknown(tables(), asked()).map(c => `Chưa nạp bảng của mã ${c} nên hình này chỉ theo số bạn cho, không có dung sai, vát mép và ghi chú tiêu chuẩn. Nạp file .json của mã này ở AI → Agent Rules rồi vẽ lại.`)
      const done = withTolerances(part ?? {}, request(asked()))
      return place(cad, drawRound(done.part), done.part, openDb(), [...warnings, ...lost(done.missed)])
    },
    plate(cad: Cad, part: Plate) {
      const o = { ...part }
      for (const k of ['tolW', 'tolH', 'tolT'] as const) if (o[k] !== undefined) o[k] = readTolerance(o[k], k)
      const drawnTols = [o.tolW, o.tolH, o.tolT].flatMap(t => (t ? [tolLabel(t)] : []))
      const missed = spokenTolerances(request(asked())).map(s => tolLabel(s.tol)).filter(t => !drawnTols.includes(t))
      return place(cad, drawPlate(o), o, openDb(), missed.map(t => `Bạn có nêu dung sai ${t} nhưng hình chưa ghi. Tấm chỉ ghi được dung sai của rộng, cao, dày.`))
    },
    product(cad: Cad, code: string, params: Record<string, unknown> & Pick<Info, 'at'>) {
      reminded = asked().join('\n')
      const all = readTables(tables())
      const wanted = String(code).trim().toUpperCase()
      const found = all.find(p => codeOf(p).toUpperCase() === wanted || p.name.toUpperCase() === wanted)
      if (!found) throw new Error(`Chưa có bảng ${code}. ${all.length ? `Đang có: ${all.map(codeOf).join(', ')}.` : 'Người dùng chưa nạp bảng nào ở AI → Agent Rules.'}`)
      const { at, ...given } = params ?? {}
      return asking(cad, () => {
        const { part, warnings } = toRound(found, given)
        const db = openDb()
        // Đang mở tờ bản vẽ gốc của mã này thì làm trên bản chép của tờ đó.
        const done = db && !at && build(cad, db, { product: found, given: given as Record<string, number>, edits: {} })
        if (done) return revised(cad, done)
        return place(cad, drawRound({ ...part, at }), { ...part, at }, openDb(), warnings)
      })
    },
    change(cad: Cad, changes: Record<string, string | number | null>) {
      return asking(cad, () => {
        const db = openDb()
        if (!db) throw new Error('Chưa mở bản vẽ nào.')
        return revised(cad, change(cad, db, tables(), changes ?? {}))
      })
    }
  })
}

/** Hướng dẫn vẽ, gửi kèm mọi câu hỏi nên phải ngắn. Từng hàm tự báo khi thiếu số hoặc sai tên tham số. */
export function drawSection(list: Rule[]) {
  const tables = readTables(list).map(p => {
    const names = Object.entries(p.params).filter(([, d]) => !d.info && !d.derived)
    const must = [p.table_key].flat()
    const optional = names.filter(([k, d]) => !must.includes(k) && !d.required).map(([k]) => k)
    const required = [...must, ...names.filter(([k, d]) => !must.includes(k) && d.required).map(([k]) => k)]
    return `- ${codeOf(p)}: ${p.title ?? p.name}. Required: ${required.join(', ')}.${optional.length ? ` Optional, taken from the table when omitted: ${optional.join(', ')}.` : ''}`
  })
  return `

==================================================
READY-MADE PART DRAWING (scad)
==================================================
Scripts can also call \`scad\`, a global that this app provides (it is allowed, unlike other page globals). It draws a complete dimensioned drawing in mm at true size: views, center and hidden lines, dimensions with tolerances, notes, and it measures the result. ALWAYS use it instead of tx.draw* when the part fits. One call is the whole script:

return scad.round(cad, { D: 25, L: 80, chamfer: 1, bores: [{ D: 6 }] })

scad.round(cad, o) - cylinders, tubes, headed or stepped pins and shafts, flanges. Left end first.
  D, L, or steps: [{ D, L, R? or blendR?, tolD?, tolL? }] from left to right; with L (overall) one step may omit its L. R = fillet at the shoulder with the previous step. blendR = punch point radius (Rf): it lies in the bigger body, the point stays straight over its full L.
  chamfer (both outer ends), tolD, tolL
  bores: [{ D or M, depth?, from?: 'left' | 'right', chamfer?, tol? }] on the axis; no depth = through
  cross: [{ D, x or fromRight }] cross holes; boltCircle: { n, D or M, pcd, startDeg? }
  Every tolerance is an array [upper, lower]: +0.005/0 is [0.005, 0], ±0.1 is [0.1, -0.1]. Tube with a bore tolerance: { D: 30, L: 50, bores: [{ D: 12, tol: [0.018, 0] }] }
  Example, headed punch: { L: 60, steps: [{ D: 13, L: 5 }, { D: 10 }, { D: 6, L: 19, blendR: 10 }] }
scad.plate(cad, o) - rectangular plates: W, H, T, R or C (corners), holes: [{ x, y, D or M, depth?, cbore?: { D, depth } }] from the lower left corner, tolW, tolH, tolT
All also take name, material, drawingNo, notes: [], at: { x, y }. Without \`at\` the part goes beside what is already drawn.
${tables.length ? `scad.product(cad, code, { ...parameters, at? }) - standard products; the app looks up the size table, tolerances, chamfers and notes. ALWAYS use it, never scad.round, when the user names one of these codes:\n${tables.join('\n')}\nExample: return scad.product(cad, '${codeOf(readTables(list)[0])}', { ... })\n` : ''}
Rules:
- Read the numbers from the user's words only. If one is missing the function says so: ask the user for all missing ones in one question. Never invent a dimension, tolerance or material.
- On success the result has \`reply\`, written by the app. Your final answer is that text and nothing else.
scad.change(cad, { 'current text': 'new text' }) - revises the open sheet: the app copies it into a separate frame, changes the text there and marks it; the original stays untouched. Use it whenever the user asks to change a value or text on the open drawing.
- To change a part you drew with scad.round or scad.plate: erase its entityIds with tx.erase, then draw it again with the same \`at\`.
- Other shapes: use tx.draw* with layers OUTLINE, HIDDEN, CENTER, DIM, then check with cad.measure.report.
`
}

/** Các số người dùng đã gõ, tra sẵn: mô hình hay lẫn d với D và quên số ở câu trước. */
function precheck(list: Rule[], asked: string[]) {
  const w = wanted(list, asked)
  if (!w || !Object.keys(w.given).length) return ''
  if (!w.problem) return `- Read from the user's words: ${JSON.stringify(w.given)} (d and D are different parameters). If the user wants it drawn as is, the script is: ${callOf(w)}\n`
  const names = Object.entries(w.table.params).filter(([, d]) => !d.info && !d.derived && d.desc).map(([k, d]) => `${k} = ${d.desc}`)
  return `- The app checked ${JSON.stringify(w.given)} against the table: "${w.problem.text}" If the user wants a drawing, ask for exactly that and list the allowed values; if they insist on a size that is not in the table, use scad.round. Parameter names: ${names.join('; ')}.\n`
}

/** Đặt ở cuối prompt, vì mô hình nhỏ theo sát phần cuối nhất. */
export function closing(list: Rule[], asked: string[], db?: AcDbDatabase) {
  const [table] = mentioned(list, asked)
  const now = db && readRevision(db)
  return `

==================================================
BEFORE YOU ANSWER
==================================================
${table ? `- The user named ${codeOf(table)}. To draw it, call scad.product(cad, '${codeOf(table)}', { ... }), not scad.round.\n${precheck(list, asked)}` : ''}${unknown(list, asked).map(c => `- No size table is loaded for ${c}. Never state its standard sizes or tolerances; say that its .json table can be loaded in AI > Agent Rules.\n`).join('')}${now ? `- A revised sheet (${now.name}) is open. To change it call scad.change(cad, { key: value }) with these keys: ${now.fields.filter(f => f.key !== 'row').map(f => `${f.key} (${f.name}, now ${f.after})`).join('; ')}. To change any other text on the sheet use the exact current text as the key. Never edit those entities yourself.\n` : ''}- Write the answer in Vietnamese, unless the user's own message is a sentence in another language.
- Plain text only: no **, #, tables or backticks, the chat panel does not render Markdown. Be brief.
- After a scad call, answer with its \`reply\` text only.
`
}
