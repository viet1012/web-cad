import type { AcDbDatabase } from '@mlightcad/data-model'

import { AGENT_PROMPT, plain, type Rule, textOf } from '../rules.ts'
import { Ask, codeOf, type Product, resolve } from './product.ts'
import { keyFor, readRevision } from './revise.ts'
import { readTables, words } from './tables.ts'
import { told } from './told.ts'

/** Chữ đệm quanh một yêu cầu vẽ. Còn chữ nào khác thì câu có ý khác, để mô hình đọc. */
const FILLER = new Set('ve giup cho toi minh em anh nhe nha di hay lai mot cai chiec tru do san pham hang ma voi ban hinh tiep la chon lay size kich thuoc mm please draw'.split(' '))
/** Câu nhờ thêm việc sau khi vẽ, hoặc vẽ nhiều chi tiết. */
const MORE_WORK = /\?|(?<![\p{L}\d])(roi|va|tinh|nang|khoi luong|sau do|xong|xoa|so sanh|bao nhieu|hai|ba|bon|\d+ (cai|chiec|ban))(?![\p{L}\d])/u

/** Đọc các số viết kèm tên tham số (D30, L=100). `rest` là phần chữ còn lại. */
export function readParams(p: Product, text: string) {
  const given: Record<string, number> = {}
  let rest = text.replace(words(codeOf(p)), ' ')
  for (const [name, d] of Object.entries(p.params)) {
    if (d.info || d.derived) continue
    rest = rest.replace(new RegExp(`(?<![\\p{L}\\d])${name}\\s*[=:]?\\s*(\\d+(?:[.,]\\d+)?)(?:\\s*mm)?(?![\\p{L}\\d])`, 'u'), (_, v: string) => {
      given[name] = Number(v.replace(',', '.'))
      return ' '
    })
  }
  const left = plain(rest).match(/[\p{L}\d.,]*[\p{L}\d]/gu) ?? []
  return { given, left: left.filter(w => !FILLER.has(w)) }
}

export interface Wanted {
  table: Product
  given: Record<string, number>
  /** Câu cuối chỉ là yêu cầu vẽ kèm số, app tự làm được mà không cần mô hình. */
  clear: boolean
  problem?: Ask
}

/**
 * Yêu cầu vẽ theo bảng, gộp từ câu nêu mã tới câu cuối: "vẽ ABCDE-B D30 L100" rồi "d9".
 * Mô hình nhỏ hay lẫn d với D và quên số ở câu trước nên app tự đọc.
 */
export function wanted(list: Rule[], asked: string[]): Wanted | undefined {
  const tables = readTables(list)
  let from = asked.length - 1
  while (from >= 0 && !tables.some(p => words(codeOf(p)).test(asked[from]))) from--
  if (from < 0) return
  const named = tables.filter(p => words(codeOf(p)).test(asked[from]))
  const [table] = named
  const check = (given: Record<string, number>) => {
    try {
      resolve(table, given)
    } catch (e) {
      return e instanceof Ask ? e : new Ask((e as Error).message)
    }
  }
  const first = readParams(table, asked[from])
  let given = first.given
  let clear = named.length === 1 && !first.left.length
  for (const text of asked.slice(from + 1)) {
    const next = readParams(table, text)
    // Câu trả lời chỉ có một con số: là của tham số đang thiếu, nếu chỉ thiếu một.
    const missing = check(given)?.missing ?? []
    const alone = text.trim().match(/^(\d+(?:[.,]\d+)?)(?:\s*mm)?$/)
    if (alone && missing.length === 1) {
      next.given = { [missing[0]]: Number(alone[1].replace(',', '.')) }
      next.left = []
    }
    clear = !next.left.length && Object.keys(next.given).length > 0
    // Câu hỏi xen giữa ("D40 thì sao?") không phải là đổi yêu cầu.
    if (clear) given = { ...given, ...next.given }
  }
  clear &&= /(?<![\p{L}\d])(ve|draw)(?![\p{L}\d])/u.test(plain(asked[from]))
  return { table, given, clear, problem: check(given) }
}

export const callOf = ({ table, given }: Wanted) => `return scad.product(cad, ${JSON.stringify(codeOf(table))}, ${JSON.stringify(given)})`

/** "đổi độ đồng tâm thành 0.10", "sửa S45C thành SKD11": tên hoặc chữ đang có, rồi tới giá trị mới. */
export function wantedChange(db: AcDbDatabase, text: string): string | undefined {
  const m = text.trim().match(/^(?:hãy |giúp (?:tôi |mình )?)?(?:đổi|sửa|thay)\s+(?:lại\s+)?(.+?)\s+(?:thành|sang|bằng|->|→|=)\s+(.+?)(?:\s+(?:nhé|nha|đi|giúp tôi))?\.?$/iu)
  if (!m || /(?<![\p{L}])(thành|sang|và|rồi)(?![\p{L}])/iu.test(`${m[1]} ${m[2]}`)) return
  try {
    return `return scad.change(cad, ${JSON.stringify({ [keyFor(db, readRevision(db), m[1].replace(/^["“'](.*)["”']$/, '$1'))]: m[2].replace(/^["“'](.*)["”']$/, '$1') })})`
  } catch {
    // Không khớp chỗ nào, hoặc khớp nhiều chỗ: để mô hình đọc cả câu.
    return
  }
}

type Message = { role: string; content?: unknown }

/** Câu trả lời của app thay cho mô hình, hoặc undefined khi phải hỏi mô hình. */
export function decide(messages: Message[], list: Rule[], db?: AcDbDatabase): { text: string } | { code: string } | undefined {
  const asked = messages.filter(m => m.role === 'user').map(textOf).filter(Boolean)
  const last = messages.at(-1)
  if (!last || !asked.length) return
  if (last.role === 'user') {
    const code = db && wantedChange(db, asked.at(-1)!)
    if (code) return { code }
    const w = wanted(list, asked)
    if (!w?.clear) return
    return w.problem ? { text: w.problem.text } : { code: callOf(w) }
  }
  if (last.role !== 'tool' || MORE_WORK.test(plain(asked.at(-1)!))) return
  const text = told.find(textOf(last))
  return text ? { text } : undefined
}

/** Trả lời theo đúng dạng luồng của máy chủ kiểu OpenAI, để phần còn lại của Agents chạy như thường. */
export function localAnswer(body: unknown, list: Rule[], db?: AcDbDatabase): Response | undefined {
  if (typeof body !== 'string' || !body.includes(AGENT_PROMPT)) return
  const { messages, stream, model, tools } = JSON.parse(body)
  if (!stream || !Array.isArray(messages) || !JSON.stringify(tools ?? '').includes('execute_cad_script')) return
  const answer = decide(messages, list, db)
  if (!answer) return
  const id = `scad-${Date.now()}`
  const chunk = (delta: object, finish_reason: string | null = null) =>
    `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  const out =
    'text' in answer
      ? chunk({ role: 'assistant', content: answer.text }) + chunk({}, 'stop')
      : chunk({ role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: { name: 'execute_cad_script', arguments: JSON.stringify({ code: answer.code }) } }] }) + chunk({}, 'tool_calls')
  return new Response(`${out}data: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })
}
