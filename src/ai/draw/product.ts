import type { Round, Step } from './round.ts'
import { fmt, type Gdt, type Tol } from './sheet.ts'

type Values = Record<string, number | string>
type Cell = number | string | [number, number] | { range?: [number, number]; also?: number[]; values?: string | number[]; default?: number; step?: number }
type TolSpec = [number, number] | [string, number, number][]

/** Bảng tham số của một họ sản phẩm. Cùng dạng với `template.json` của công cụ chuyển PDF sang CAD nên dùng chung được file. */
export interface Product {
  name: string
  code?: string
  title?: string
  draft?: boolean
  table_key: string | string[]
  values_step?: number
  params: Record<string, { desc?: string; required?: boolean; info?: boolean; column?: boolean; strict?: boolean; derived?: string; default?: number; aliases?: string[] }>
  table: Record<string, Cell>[]
  rules?: { text: string; if: string; then: Record<string, number> }[]
  checks?: { expr: string; msg: string }[]
  naming?: { parts_name?: string; drawing_no?: string; info?: string }
  examples?: string[]
  generator?: { type?: string; D?: string; bore?: string; chamfer?: string; bore_chamfer?: number; head?: { D: string; L: string } }
  /** Nửa mặt cắt: [x, r] từ mặt trái. */
  solid?: { outer: [string, string][]; inner?: [string, string][]; cross?: { x: string; d: string }[] }
  drawing?: {
    material?: string
    roughness?: string
    notes?: string[]
    dims?: Record<string, { tol?: TolSpec }>
    gdt?: { kind: string; value: string; datum?: string; at?: string; note?: string }[]
    datum_on_top?: string
  }
}

/** Tính biểu thức trong bảng (`d<14`, `8<=No<=13 and L==40`, `L-S`). Không dùng eval vì file do người dùng nạp. */
export function evaluate(text: string, vars: Values): number {
  const tokens = text.match(/\d+(?:\.\d+)?|[\p{L}_][\p{L}\d_]*|<=|>=|==|!=|[-+*/()<>]|\S/gu) ?? []
  let at = 0
  const take = (...options: string[]) => (options.includes(tokens[at]) ? tokens[at++] : undefined)
  const atom = (): number => {
    const t = tokens[at++]
    if (t === '-') return -atom()
    if (t === '(') {
      const v = either()
      if (!take(')')) throw new Error(`Biểu thức "${text}" thiếu dấu ngoặc`)
      return v
    }
    if (t && /^\d/.test(t)) return Number(t)
    if (t && Object.hasOwn(vars, t) && typeof vars[t] === 'number') return vars[t]
    throw new Error(`Không tính được "${text}"${t ? `: chưa có ${t}` : ''}`)
  }
  const product = () => {
    let v = atom()
    for (let op = take('*', '/'); op; op = take('*', '/')) v = op === '*' ? v * atom() : v / atom()
    return v
  }
  const sum = () => {
    let v = product()
    for (let op = take('+', '-'); op; op = take('+', '-')) v = op === '+' ? v + product() : v - product()
    return v
  }
  const compare = () => {
    let left = sum()
    let ok: boolean | undefined
    for (let op = take('<=', '>=', '==', '!=', '<', '>'); op; op = take('<=', '>=', '==', '!=', '<', '>')) {
      const right = sum()
      ok = (ok ?? true) && (op === '<' ? left < right : op === '>' ? left > right : op === '<=' ? left <= right : op === '>=' ? left >= right : op === '==' ? left === right : left !== right)
      left = right
    }
    return ok === undefined ? left : Number(ok)
  }
  const both = () => {
    let v = compare()
    while (take('and')) v = Number(!!compare() && !!v)
    return v
  }
  const either = (): number => {
    let v = both()
    while (take('or')) v = Number(!!both() || !!v)
    return v
  }
  const v = either()
  if (at < tokens.length) throw new Error(`Không hiểu biểu thức "${text}"`)
  return v
}

/** "20~50/55/60~150" thành danh sách; "a~b" gồm a, các bội số của step, và b. */
export function expand(text: string, step = 10): number[] {
  const out = new Set<number>()
  for (const part of text.replace(/\s/g, '').split('/').filter(Boolean)) {
    const [a, b = a] = part.split('~').map(Number)
    if (Number.isNaN(a) || Number.isNaN(b)) throw new Error(`Bảng có giá trị lạ: "${text}"`)
    out.add(a)
    for (let v = (Math.floor(a / step) + 1) * step; v < b - 1e-9; v += step) out.add(Number(v.toFixed(4)))
    out.add(b)
  }
  return [...out].sort((x, y) => x - y)
}

interface Allowed {
  text: string
  values: number[]
  range?: [number, number]
  first: number
  fixed: boolean
}
function allowed(cell: Cell | undefined, step: number): Allowed | undefined {
  if (cell === undefined || cell === null) return undefined
  const c = typeof cell === 'number' ? { range: [cell, cell] as [number, number] } : typeof cell === 'string' ? { values: cell } : Array.isArray(cell) ? { range: cell } : cell
  const also = c.also ?? []
  const listed = typeof c.values === 'string' ? expand(c.values, c.step ?? step) : (c.values ?? [])
  const range = listed.length ? undefined : c.range
  if (!listed.length && !range) return undefined
  const base = listed.length ? (typeof c.values === 'string' ? c.values : listed.map(fmt).join('/')) : range![0] === range![1] ? fmt(range![0]) : `${fmt(range![0])}~${fmt(range![1])}`
  return {
    text: base + (also.length ? ` (hoặc ${also.map(fmt).join(', ')})` : ''),
    values: [...listed, ...also],
    range,
    first: c.default ?? listed[0] ?? range![0],
    fixed: c.default === undefined && (listed.length ? listed.length === 1 : range![0] === range![1])
  }
}
const allows = (a: Allowed, v: number) => a.values.some(x => Math.abs(x - v) < 1e-6) || (!!a.range && v >= a.range[0] - 1e-9 && v <= a.range[1] + 1e-9)
const nearest = (a: Allowed, v: number) => [...new Set([...a.values, ...(a.range ?? [])])].sort((x, y) => Math.abs(x - v) - Math.abs(y - v)).slice(0, 3).sort((x, y) => x - y).map(fmt).join(', ')

const keysOf = (p: Product) => [p.table_key].flat()
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Đọc file bảng. Báo rõ khi sai dạng, vì người dùng tự nạp file. */
export function readProduct(text: string): Product {
  let p: Product
  try {
    p = JSON.parse(text)
  } catch {
    throw new Error('không phải JSON hợp lệ')
  }
  if (!isObject(p) || typeof p.name !== 'string' || !isObject(p.params) || !Array.isArray(p.table) || !p.table.length || !p.table.every(isObject)) throw new Error('không phải bảng sản phẩm (cần name, params, table, table_key)')
  const keys = keysOf(p)
  if (!keys.every(k => typeof k === 'string' && k in p.params && p.table.every(r => Number.isFinite(Number(r[k]))))) throw new Error('có hàng thiếu cột khoá (table_key)')
  if (!p.params.L) throw new Error('thiếu tham số L')
  const { generator: g, solid } = p
  if (!Array.isArray(solid?.outer) && !(g?.type === 'cylinder' && g.D)) throw new Error('chưa có cách dựng hình: cần generator kiểu cylinder hoặc solid.outer')
  return p
}
export const codeOf = (p: Product) => p.code ?? p.name.toUpperCase()

/** Không vẽ được vì yêu cầu thiếu số hoặc không có trong bảng. `text` viết cho người dùng, `message` nhắc thêm cho mô hình. */
export class Ask extends Error {
  readonly text: string
  readonly missing: string[]
  constructor(text: string, missing: string[] = []) {
    super(`${text} Hãy hỏi lại người dùng, không tự chọn.`)
    this.text = text
    this.missing = missing
  }
}

/** Tra bảng. Thiếu tham số hoặc khoá không có trong bảng thì dừng; chiều dài ngoài bảng thì vẫn vẽ và cảnh báo. */
export function resolve(p: Product, given: Record<string, unknown>): { values: Values; warnings: string[] } {
  const keys = keysOf(p)
  const req: Record<string, number> = {}
  for (const [name, v] of Object.entries(given)) {
    const key = Object.keys(p.params).find(k => k === name || p.params[k].aliases?.includes(name))
    if (!key) throw new Error(`${codeOf(p)} không có tham số ${name}. Dùng được: ${Object.keys(p.params).filter(k => !p.params[k].info && !p.params[k].derived).join(', ')}`)
    if (v === undefined || v === null) continue
    if (typeof v !== 'number' || !(v > 0)) throw new Error(`${name} phải là số lớn hơn 0`)
    req[key] = v
  }
  const step = p.values_step ?? 10
  const rowsFor = (skip?: string) => p.table.filter(r => keys.every(k => k === skip || req[k] === undefined || Math.abs(Number(r[k]) - req[k]) < 1e-9))
  const missing: { name: string; options: string }[] = []
  const optionsOf = (k: string) => [...new Set(rowsFor(k).map(r => Number(r[k])))].sort((a, b) => a - b).map(fmt).join(', ')
  if (!rowsFor().length) {
    const known = keys.filter(k => req[k] !== undefined)
    // Nêu cả hai chiều: người dùng muốn giữ D hay giữ d thì đều biết còn gì để chọn.
    const hints = known.filter(k => optionsOf(k)).map(k => {
      const others = known.filter(x => x !== k).map(x => `${x}${fmt(req[x])}`)
      return `${others.length ? `Với ${others.join(' ')}, bảng` : 'Bảng'} có ${k}: ${optionsOf(k)}.`
    })
    throw new Ask(`Bảng ${codeOf(p)} không có ${known.map(k => `${k}${fmt(req[k])}`).join(' ')} nên chưa vẽ. ${hints.join(' ')}`.trim())
  }
  for (const k of keys) if (req[k] === undefined) missing.push({ name: k, options: `chọn: ${optionsOf(k)}` })
  const row = missing.length ? undefined : rowsFor()[0]
  const values: Values = Object.fromEntries(keys.filter(k => req[k] !== undefined).map(k => [k, req[k]]))
  const warnings: string[] = []
  const label = keys.map(k => `${k}=${req[k]}`).join(', ')
  for (const [k, def] of Object.entries(p.params)) {
    if (keys.includes(k) || def.derived) continue
    if (def.info) {
      if (row && row[k] !== undefined) values[k] = row[k] as string | number
      continue
    }
    const cell = row && allowed(row[k], step)
    if (req[k] !== undefined) {
      values[k] = req[k]
      if (cell && !allows(cell, req[k])) {
        const text = `${k}=${req[k]} ngoài bảng tiêu chuẩn cho ${label} (bảng: ${cell.text}; gần nhất: ${nearest(cell, req[k])})`
        if (def.strict) throw new Ask(`${text}.`)
        warnings.push(`${text}. Vẫn vẽ theo yêu cầu, coi là hàng đặc biệt.`)
      }
    } else if (def.required || (row && !cell && def.column)) missing.push({ name: k, options: cell ? `bảng: ${cell.text}` : '' })
    else if (cell) {
      values[k] = cell.first
      if (!cell.fixed) warnings.push(`Chưa cho ${k}, đã dùng ${fmt(cell.first)} (bảng: ${cell.text}).`)
    } else if (def.default !== undefined) values[k] = def.default
  }
  if (missing.length) {
    const about = (k: string) => p.params[k].desc?.replace(/\s*\(.*/, '')
    throw new Ask(`Thiếu ${missing.map(({ name, options }) => [name, about(name) && ` là ${about(name)}`, options && ` (${options})`].filter(Boolean).join('')).join('; ')}.`, missing.map(m => m.name))
  }

  for (const r of p.rules ?? []) {
    if (!evaluate(r.if, values)) continue
    for (const [k, v] of Object.entries(r.then)) {
      if (req[k] === undefined) {
        // Quy tắc thay cho giá trị mặc định nên câu "chưa cho" không còn đúng.
        const old = warnings.findIndex(w => w.startsWith(`Chưa cho ${k},`))
        if (old >= 0) warnings.splice(old, 1)
        values[k] = v
        warnings.push(`${k}=${v} theo ghi chú của bảng: ${r.text}`)
      } else if (Math.abs(req[k] - v) > 1e-9) warnings.push(`Ghi chú của bảng "${r.text}" cho ${k}=${v}, đang dùng ${k}=${req[k]} theo yêu cầu.`)
    }
  }
  for (const [k, def] of Object.entries(p.params)) if (def.derived) values[k] = evaluate(def.derived, values)
  for (const c of p.checks ?? []) if (!evaluate(c.expr, values)) throw new Error(`${codeOf(p)}: ${c.msg}`)
  if (p.draft) warnings.unshift('Bảng này là bản nháp tự học từ bản vẽ, chưa được người kiểm tra.')
  return { values, warnings }
}

/** Đổi tham số đã tra thành mô tả chi tiết tròn. */
export function toRound(p: Product, given: Record<string, unknown>): { part: Round; values: Values; warnings: string[] } {
  const { values, warnings } = resolve(p, given)
  const dr = p.drawing ?? {}
  const num = (e: string | number) => (typeof e === 'number' ? e : evaluate(e, values))
  const tolOf = (name: string | undefined): Tol | undefined => {
    const spec = name ? dr.dims?.[name]?.tol : undefined
    if (!spec) return undefined
    if (!Array.isArray(spec[0])) return spec as Tol
    const hit = (spec as [string, number, number][]).find(([when]) => evaluate(when, values))
    return hit && [hit[1], hit[2]]
  }
  if (!dr.dims) warnings.push('Bảng không khai báo dung sai nên kích thước chưa có dung sai.')
  const fill = (text?: string) => text?.replace(/\{([^}]+)\}/g, (_, e: string) => (Object.hasOwn(values, e) ? (typeof values[e] === 'number' ? fmt(values[e]) : values[e]) : fmt(num(e))))

  const L = num('L')
  const shape: Pick<Round, 'D' | 'L' | 'steps' | 'tolD' | 'tolL' | 'chamfer' | 'bores' | 'cross'> = { L, tolL: tolOf('L') }
  if (p.solid) {
    const { outer, inner = [], cross } = p.solid
    // Mỗi cặp điểm cùng bán kính là một đoạn thẳng; cặp cùng x là vai.
    const runs = (list: [string, string][]) =>
      list.slice(1).flatMap(([x, r], i) => {
        const [x0, r0] = [num(list[i][0]), num(list[i][1])]
        const [x1, r1] = [num(x), num(r)]
        if (Math.abs(x1 - x0) < 1e-9) return []
        if (Math.abs(r1 - r0) > 1e-9) throw new Error(`${codeOf(p)}: chưa vẽ được đoạn côn trong solid.`)
        return [{ x0, x1, D: 2 * r0, name: r.match(/^\s*(\w+)\s*\/\s*2\s*$/)?.[1], end: x }]
      })
    const body = runs(outer)
    const steps: Step[] = body.map((b, i) => ({ D: b.D, L: i === body.length - 1 && body.length > 1 ? undefined : b.x1 - b.x0, tolD: tolOf(b.name) }))
    if (steps.length > 1) shape.steps = steps
    else Object.assign(shape, { D: steps[0].D, tolD: steps[0].tolD })
    const holes = runs(inner)
    shape.bores = holes.map((h, i) => {
      // Đoạn lòng lỗ cuối cùng mở ra ở đầu phải nên chiều sâu đo từ đó.
      const right = i === holes.length - 1 && holes.length > 1
      const size = h.name === 'M' ? { M: h.D } : { D: h.D }
      if (right) return { ...size, from: 'right' as const, depth: h.x1 - h.x0, tol: tolOf(h.name), tolDepth: tolOf(p.solid!.inner!.at(-2)![0].match(/^L\s*-\s*(\w+)$/)?.[1]) }
      return { ...size, depth: h.x1, tol: tolOf(h.name) }
    })
    shape.cross = cross?.map(c => ({ D: num(c.d), fromRight: L - num(c.x) }))
  } else {
    const g = p.generator!
    const D = num(g.D!)
    if (g.head && values[g.head.D] !== undefined && values[g.head.L] !== undefined) shape.steps = [{ D: num(g.head.D), L: num(g.head.L), tolD: tolOf(g.head.D), tolL: tolOf(g.head.L) }, { D, tolD: tolOf(g.D) }]
    else Object.assign(shape, { D, tolD: tolOf(g.D) })
    if (g.chamfer && values[g.chamfer] !== undefined) shape.chamfer = num(g.chamfer)
    if (g.bore && values[g.bore] !== undefined) shape.bores = [{ D: num(g.bore), chamfer: g.bore_chamfer, tol: tolOf(g.bore) }]
  }
  const gdt = dr.gdt?.map((g): Gdt => ({ kind: g.kind, datum: g.datum, at: g.at, value: Object.hasOwn(values, g.value) ? String(values[g.value]) : g.value, note: fill(g.note) }))
  const info = fill(p.naming?.info)
  return {
    values,
    warnings,
    part: {
      ...shape,
      gdt,
      datumTop: dr.datum_on_top,
      name: fill(p.naming?.parts_name) ?? [codeOf(p), ...Object.entries(values).filter(([k]) => k in given).map(([k, v]) => `${k}${v}`)].join(' '),
      drawingNo: fill(p.naming?.drawing_no),
      material: dr.material,
      roughness: dr.roughness,
      notes: [...(info ? [info] : []), ...(dr.notes ?? [])]
    }
  }
}
