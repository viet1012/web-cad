import { plain } from '../rules.ts'
import type { Round } from './round.ts'
import { fmtTol, type Tol } from './sheet.ts'

const NUM = '\\d+(?:[.,]\\d+)?'
const PAIR = `(?:±|\\+\\s*/\\s*-|\\+-)\\s*(${NUM})|([+-]\\s*${NUM}|0)\\s*(?:/|\\s|\\^)\\s*([+-]\\s*${NUM}|0)(?![\\d.,]*\\d)`
const value = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'))

function pair(m: RegExpMatchArray): Tol | undefined {
  if (m[1]) return [value(m[1]), -value(m[1])]
  const [a, b] = [value(m[2]), value(m[3])]
  return a === b ? undefined : a > b ? [a, b] : [b, a]
}

/** Mô hình ghi dung sai đủ kiểu: [0.005, 0], "+0.005/0", "±0.1", { upper, lower }. Kiểu lạ thì báo, không bỏ qua. */
export function readTolerance(v: unknown, name: string): Tol | undefined {
  if (v === undefined || v === null || v === '') return
  if (typeof v === 'number' && v > 0) return [v, -v]
  if (typeof v === 'string') {
    const m = v.trim().match(new RegExp(`^(?:${PAIR})$`))
    const t = m && pair(m)
    if (t) return t
  }
  const o = v as Record<string, unknown>
  const two = Array.isArray(v) ? v : [o.upper ?? o.plus ?? o.max, o.lower ?? o.minus ?? o.min]
  if (two.length === 2 && two.every(x => typeof x === 'number' && Number.isFinite(x)) && two[0] !== two[1]) return two[0] > two[1] ? (two as Tol) : [two[1], two[0]]
  throw new Error(`${name} phải có dạng [sai lệch trên, sai lệch dưới], ví dụ [0.005, 0] hoặc [0.1, -0.1]`)
}

export type Slot = 'bore' | 'D' | 'L'
export interface Spoken {
  tol: Tol
  /** Kích thước mà người dùng gắn dung sai vào; trống khi không rõ. */
  slot?: Slot
}

/** d và D là hai kích thước khác nhau nên phải so đúng hoa thường, còn chữ thì không. */
function slotOf(text: string): Slot | undefined {
  const words = plain(text)
  const found = new Set<Slot>()
  if (/(?<![\p{L}\d])(lo|trong|duong kinh trong)(?![\p{L}\d])/u.test(words) || /(?<![\p{L}\d])[ØøΦφ]?d(?![\p{L}])/u.test(text)) found.add('bore')
  if (/(?<![\p{L}\d])(ngoai)(?![\p{L}\d])/u.test(words) || /(?<![\p{L}\d])[ØøΦφ]?D(?![\p{L}])/u.test(text)) found.add('D')
  if (/(?<![\p{L}\d])(dai|chieu dai)(?![\p{L}\d])/u.test(words) || /(?<![\p{L}\d])L(?![\p{L}])/u.test(text)) found.add('L')
  return found.size === 1 ? [...found][0] : undefined
}

/** Các dung sai người dùng đã gõ: "dung sai lỗ +0.005/0", "L80 ±0.1", "dung sai +0.1/0 cho lỗ". */
export function spokenTolerances(text: string): Spoken[] {
  // Dấu phẩy ngăn ý thì có khoảng trắng hoặc chữ theo sau; dấu phẩy thập phân thì có số theo sau.
  return text.split(/[;\n]|,(?!\d)|(?<!\d)\.(?!\d)|\.(?=\s|$)/).flatMap(part => {
    const all = [...part.matchAll(new RegExp(`(?<![\\d.,\\p{L}])(?:${PAIR})`, 'gu'))]
    return all.flatMap((m, i): Spoken[] => {
      const tol = pair(m)
      if (!tol) return []
      const before = part.slice(i ? all[i - 1].index + all[i - 1][0].length : 0, m.index)
      const after = part.slice(m.index + m[0].length, all[i + 1]?.index)
      // "D45 d31 +0.005/0": dung sai thuộc về kích thước đứng sát trước nó.
      const near = before.trim().match(/(?:[ØøΦφ]\s*)?[dDL]\s*=?\s*[\d.,]*$/)?.[0] ?? ''
      const named = before.split(/dung sai/i).slice(1).at(-1)
      return [{ tol, slot: slotOf(near) ?? slotOf(named ?? '') ?? slotOf(before) ?? (all.length === 1 ? slotOf(after) : undefined) }]
    })
  })
}

export const tolLabel = (t: Tol) => (t[0] === -t[1] ? `±${fmtTol(t[0])}` : `${t[0] > 0 ? '+' : ''}${fmtTol(t[0])}/${fmtTol(t[1])}`)

/** Đưa mọi dung sai của chi tiết về một dạng, rồi thêm những gì người dùng đã nêu mà mô hình bỏ sót. */
export function withTolerances(part: Round, said: string): { part: Round; missed: string[] } {
  const o: Round = { ...part }
  o.tolD = readTolerance(part.tolD, 'tolD')
  o.tolL = readTolerance(part.tolL, 'tolL')
  if (Array.isArray(part.steps)) o.steps = part.steps.map((s, i) => ({ ...s, tolD: readTolerance(s.tolD, `steps[${i}].tolD`), tolL: readTolerance(s.tolL, `steps[${i}].tolL`) }))
  if (Array.isArray(part.bores)) {
    o.bores = part.bores.map((b, i) => {
      // Mô hình hay viết tolD cho lỗ, theo tên dùng ở thân.
      const { tolD, ...bore } = b as typeof b & { tolD?: unknown }
      return { ...bore, tol: readTolerance(b.tol ?? tolD, `bores[${i}].tol`), tolDepth: readTolerance(b.tolDepth, `bores[${i}].tolDepth`) }
    })
  }
  const same = (a: Tol | undefined, b: Tol) => !!a && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9
  const missed: string[] = []
  for (const { tol, slot } of spokenTolerances(said)) {
    if (slot === 'bore' && o.bores?.length === 1) o.bores = [{ ...o.bores[0], tol }]
    else if (slot === 'D' && !o.steps?.length) o.tolD = tol
    else if (slot === 'L') o.tolL = tol
    else if (![o.tolD, o.tolL, ...(o.steps ?? []).flatMap(s => [s.tolD, s.tolL]), ...(o.bores ?? []).flatMap(b => [b.tol, b.tolDepth])].some(t => same(t, tol))) missed.push(tolLabel(tol))
  }
  return { part: o, missed }
}
