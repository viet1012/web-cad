import { type Brep, type Coedge, type Curve, type Edge, type Face, type Nurbs, type Pcurve, spreadKnots, type Surface, transformBrep, UnsupportedShape, type Vertex } from './brep.ts'
import { cross, unit, type Vec } from './vec.ts'

/** Một ô dữ liệu, chung cho SAT (chữ) và SAB (nhị phân). */
type Token = { ref: number } | { num: number } | { word: string } | { flag: boolean } | { vec: Vec } | '{' | '}'
interface Row {
  type: string
  tokens: Token[]
}

export class BadAcis extends UnsupportedShape {}

/** Tên kiểu con trong SAB khác trong SAT. */
const SHORT: Record<string, string> = { exact_int_cur: 'exactcur', exact_spl_sur: 'exactsur' }

function readSat(text: string): { version: number; rows: Row[] } {
  // Ba dòng đầu là phần mở đầu. Dòng 2 chứa chữ tự do nên không tách theo dấu cách.
  const head = /^\s*(\d+)[^\n]*\n[^\n]*\n[^\n]*\n/.exec(text)
  if (!head) throw new BadAcis('Dữ liệu SAT thiếu phần mở đầu.')
  const rows: Row[] = []
  for (const part of text.slice(head[0].length).split('#')) {
    const words = part.trim().split(/\s+/)
    if (/^-\d+$/.test(words[0])) words.shift()
    if (!words[0] || words[0].startsWith('End-of-')) continue
    const tokens = words.slice(1).map((w): Token => {
      if (w === '{' || w === '}') return w
      if (/^\$-?\d+$/.test(w)) return { ref: Number(w.slice(1)) }
      const n = Number(w)
      return Number.isNaN(n) ? { word: w } : { num: n }
    })
    rows.push({ type: words[0], tokens })
  }
  return { version: Number(head[1]), rows }
}

const TAGS: Record<number, 'int' | 'double' | 'text' | 'long' | 'yes' | 'no' | 'ref' | 'name' | 'part' | '{' | '}' | 'end' | 'vec'> = {
  4: 'int', 6: 'double', 7: 'text', 10: 'yes', 11: 'no', 12: 'ref', 13: 'name', 14: 'part', 15: '{', 16: '}', 17: 'end', 18: 'long', 19: 'vec', 20: 'vec', 21: 'int', 23: 'double'
}

function readSab(bytes: Uint8Array): { version: number; rows: Row[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const latin = new TextDecoder('latin1')
  const magic = latin.decode(bytes.subarray(0, 15))
  let i = magic === 'ACIS BinaryFile' ? 15 : magic === 'ASM BinaryFile4' ? 15 : -1
  if (i < 0) throw new BadAcis('Dữ liệu SAB sai phần mở đầu.')
  const text = (n: number) => latin.decode(bytes.subarray(i, (i += n)))
  const version = view.getInt32(i, true)
  i += 16
  for (let k = 0; k < 3; k++) {
    i++
    text(bytes[i++])
  }
  i += 27
  const rows: Row[] = []
  let row: Row | undefined
  let name = ''
  while (i < bytes.length) {
    const kind = TAGS[bytes[i++]]
    let token: Token | undefined
    switch (kind) {
      case 'int': token = { num: view.getInt32(i, true) }; i += 4; break
      case 'ref': token = { ref: view.getInt32(i, true) }; i += 4; break
      case 'double': token = { num: view.getFloat64(i, true) }; i += 8; break
      case 'vec': token = { vec: [view.getFloat64(i, true), view.getFloat64(i + 8, true), view.getFloat64(i + 16, true)] }; i += 24; break
      case 'text': token = { word: text(bytes[i++]) }; break
      case 'long': { const n = view.getInt32(i, true); i += 4; token = { word: text(n) }; break }
      case 'yes': token = { flag: true }; break
      case 'no': token = { flag: false }; break
      case '{': case '}': token = kind; break
      case 'part': name += text(bytes[i++]) + '-'; break
      case 'name': {
        name += text(bytes[i++])
        if (row) token = { word: name }
        else if (name.startsWith('End-of-')) return { version, rows }
        else rows.push((row = { type: name, tokens: [] }))
        name = ''
        break
      }
      case 'end': row = undefined; break
      default: throw new BadAcis('Dữ liệu SAB có mã lạ.')
    }
    if (token) row?.tokens.push(token)
  }
  return { version, rows }
}

class Cursor {
  private i = 0
  readonly tokens: Token[]
  constructor(tokens: Token[]) {
    this.tokens = tokens
  }
  private fail(want: string): never {
    throw new BadAcis(`Dữ liệu ACIS không đúng cấu trúc (cần ${want}).`)
  }
  peek = () => this.tokens[this.i]
  at = () => this.i
  jump = (i: number) => void (this.i = i)
  ref() {
    const t = this.tokens[this.i++]
    return typeof t === 'object' && 'ref' in t ? t.ref : this.fail('con trỏ')
  }
  num() {
    const t = this.tokens[this.i++]
    return typeof t === 'object' && 'num' in t ? t.num : this.fail('số')
  }
  vec(): Vec {
    const t = this.tokens[this.i]
    if (typeof t === 'object' && 'vec' in t) {
      this.i++
      return t.vec
    }
    return [this.num(), this.num(), this.num()]
  }
  word() {
    const t = this.tokens[this.i++]
    return typeof t === 'object' && 'word' in t ? (SHORT[t.word] ?? t.word) : this.fail('từ khoá')
  }
  /** SAB ghi đúng/sai, SAT ghi thành chữ (bản rất cũ ghi 0/1). */
  is(yes: string) {
    const t = this.tokens[this.i++]
    if (typeof t !== 'object') return this.fail(yes)
    return 'flag' in t ? t.flag : 'word' in t ? t.word === yes : 'num' in t ? t.num !== 0 : this.fail(yes)
  }
  limit() {
    if (this.is('F')) this.num()
  }
  expect(mark: '{' | '}') {
    if (this.tokens[this.i++] !== mark) this.fail(mark)
  }
  isNumber = () => typeof this.peek() === 'object' && 'num' in (this.peek() as object)
}

/** Số lần lặp ở hai đầu của ACIS ít hơn thông thường một lần. */
function knots(c: Cursor, count: number) {
  const pairs = Array.from({ length: count }, (): [number, number] => [c.num(), c.num()])
  pairs[0][1]++
  pairs[count - 1][1]++
  return spreadKnots(pairs)
}

export function readAcis(data: string | Uint8Array): Brep {
  const { version, rows } = typeof data === 'string' ? readSat(data) : readSab(data)
  const withId = version >= 700
  const withParams = version >= 500

  /** Vị trí của các khối { } theo thứ tự xuất hiện, để giải "ref n". */
  const subtypes: { row: Row; at: number }[] = []
  for (const row of rows) {
    row.tokens.forEach((t, at) => {
      const next = row.tokens[at + 1]
      // Bản thân "{ ref n }" chỉ là lời trỏ tới, không được đánh số.
      if (t === '{' && !(typeof next === 'object' && 'word' in next && next.word === 'ref')) subtypes.push({ row, at })
    })
  }

  const open = (index: number, type: string) => {
    const row = rows[index]
    if (!row || !(row.type === type || row.type.endsWith('-' + type))) throw new BadAcis(`Dữ liệu ACIS thiếu bản ghi ${type}.`)
    const c = new Cursor(row.tokens)
    c.ref()
    if (withId) {
      c.num()
      // transform không có con trỏ thứ hai.
      if (type !== 'transform') c.ref()
    }
    return c
  }
  const chain = <T>(first: number, type: string, read: (c: Cursor, index: number) => T) => {
    const out: T[] = []
    const seen = new Set<number>()
    for (let i = first; i >= 0 && !seen.has(i); ) {
      seen.add(i)
      const c = open(i, type)
      const next = c.ref()
      out.push(read(c, i))
      i = next
    }
    return out
  }
  const memo = <T>(read: (index: number) => T) => {
    const known = new Map<number, T>()
    return (index: number) => {
      if (!known.has(index)) known.set(index, read(index))
      return known.get(index)!
    }
  }

  const vertex = memo((i): Vertex => {
    const c = open(i, 'vertex')
    c.ref()
    if (c.isNumber()) c.num()
    return { at: open(c.ref(), 'point').vec() }
  })

  function nurbs(c: Cursor, rational: boolean): Nurbs {
    const degree = c.num()
    closure(c)
    const ks = knots(c, c.num())
    const weights: number[] = []
    const points = Array.from({ length: ks.length - degree - 1 }, () => {
      const p = c.vec()
      if (rational) weights.push(c.num())
      return p
    })
    return { kind: 'nurbs', degree, knots: ks, points, weights: rational ? weights : undefined }
  }
  const closure = (c: Cursor) => (c.isNumber() ? c.num() : c.word())

  /** Bên trong { }: tên kiểu con, số phiên bản và cờ (tuỳ đời), rồi tới dữ liệu spline. */
  function inside(c: Cursor, wanted: string): { body: Cursor; rational: boolean; leave: () => void } {
    const start = c.at()
    c.expect('{')
    let body = c
    let type = c.word()
    if (type === 'ref') {
      const target = subtypes[c.num()]
      if (!target) throw new BadAcis('Dữ liệu ACIS trỏ sai kiểu con.')
      body = new Cursor(target.row.tokens)
      body.jump(target.at + 1)
      type = body.word()
    }
    if (type !== wanted) throw new UnsupportedShape(`Chưa đọc được kiểu hình "${type}".`)
    while (body.isNumber()) body.num()
    let form = body.word()
    if (form === 'full') form = body.word()
    if (form !== 'nubs' && form !== 'nurbs') throw new UnsupportedShape(`Chưa đọc được dạng spline "${form}".`)
    const leave = () => {
      let depth = 0
      c.jump(start)
      for (;;) {
        const t = c.peek()
        if (t === undefined) throw new BadAcis('Dữ liệu ACIS thiếu dấu đóng ngoặc.')
        c.jump(c.at() + 1)
        if (t === '{') depth++
        if (t === '}' && --depth === 0) return
      }
    }
    return { body, rational: form === 'nurbs', leave }
  }

  const reverseNurbs = (n: Nurbs): Nurbs => ({
    ...n,
    knots: n.knots.map(k => -k).reverse(),
    points: [...n.points].reverse(),
    weights: n.weights && [...n.weights].reverse()
  })

  const curve = memo((i): Curve => {
    const c = open(i, 'curve')
    switch (rows[i].type) {
      case 'straight-curve': return { kind: 'line', at: c.vec(), dir: unit(c.vec()) }
      case 'ellipse-curve': return { kind: 'ellipse', center: c.vec(), normal: unit(c.vec()), major: c.vec(), ratio: c.num() }
      case 'intcurve-curve': {
        const back = c.is('reversed')
        const { body, rational } = inside(c, 'exactcur')
        const n = nurbs(body, rational)
        return back ? reverseNurbs(n) : n
      }
    }
    throw new UnsupportedShape(`Chưa đọc được đường "${rows[i].type}".`)
  })

  const surface = memo((i): Surface => {
    const c = open(i, 'surface')
    switch (rows[i].type) {
      case 'plane-surface': return { kind: 'plane', at: c.vec(), normal: unit(c.vec()), u: c.vec() }
      case 'cone-surface': {
        const s = { kind: 'cone' as const, center: c.vec(), normal: unit(c.vec()), major: c.vec(), ratio: c.num() }
        c.limit()
        c.limit()
        return { ...s, sin: c.num(), cos: c.num() }
      }
      case 'sphere-surface': return { kind: 'sphere', center: c.vec(), radius: c.num(), u: unit(c.vec()), pole: unit(c.vec()) }
      case 'torus-surface': return { kind: 'torus', center: c.vec(), normal: unit(c.vec()), major: c.num(), minor: c.num(), u: unit(c.vec()) }
      case 'spline-surface': {
        const flip = c.is('reversed')
        const { body, rational } = inside(c, 'exactsur')
        const du = body.num()
        const dv = body.num()
        if (rational) closure(body)
        for (let k = 0; k < 4; k++) closure(body)
        const nu = body.num()
        const nv = body.num()
        const ku = knots(body, nu)
        const kv = knots(body, nv)
        const weights: number[] = []
        const points = Array.from({ length: (ku.length - du - 1) * (kv.length - dv - 1) }, () => {
          const p = body.vec()
          if (rational) weights.push(body.num())
          return p
        })
        return { kind: 'nurbs', du, dv, ku, kv, points, weights: rational ? weights : undefined, flip }
      }
    }
    throw new UnsupportedShape(`Chưa đọc được mặt "${rows[i].type}".`)
  })

  const edge = memo((i): Edge => {
    const c = open(i, 'edge')
    const from = vertex(c.ref())
    if (withParams && c.isNumber()) c.num()
    const to = vertex(c.ref())
    if (withParams && c.isNumber()) c.num()
    c.ref()
    const at = c.ref()
    return { from, to, curve: at < 0 ? undefined : curve(at), reversed: c.is('reversed') }
  })

  function pcurve(i: number): Pcurve | undefined {
    const c = open(i, 'pcurve')
    if (!c.isNumber() || c.num() !== 0) return undefined
    const back = c.is('reversed')
    try {
      c.expect('{')
      if (!['exp_par_cur', 'exppc'].includes(c.word())) return undefined
      const form = c.word()
      if (form !== 'nubs' && form !== 'nurbs') return undefined
      const degree = c.num()
      closure(c)
      const ks = knots(c, c.num())
      const weights: number[] = []
      const points = Array.from({ length: ks.length - degree - 1 }, () => {
        const p = [c.num(), c.num()] as const
        if (form === 'nurbs') weights.push(c.num())
        return p
      })
      const w = form === 'nurbs' ? weights : undefined
      return back
        ? { degree, knots: ks.map(k => -k).reverse(), points: points.reverse(), weights: w?.reverse() }
        : { degree, knots: ks, points, weights: w }
    } catch {
      // Pcurve chỉ giúp tính nhanh, thiếu thì OpenCascade tự dựng lại từ đường 3D.
      return undefined
    }
  }

  function loop(first: number): Coedge[] {
    const out: Coedge[] = []
    const seen = new Set<number>()
    for (let i = first; i >= 0 && !seen.has(i); ) {
      seen.add(i)
      const c = open(i, 'coedge')
      const next = c.ref()
      c.ref()
      c.ref()
      const e = edge(c.ref())
      const reversed = c.is('reversed')
      c.ref()
      // Bản mới có thêm một số nguyên trước con trỏ pcurve.
      if (c.isNumber()) c.num()
      while (c.isNumber()) c.num()
      const pc = c.peek() ? c.ref() : -1
      out.push({ edge: e, reversed, pcurve: pc >= 0 ? pcurve(pc) : undefined })
      i = next
    }
    return out
  }

  let sheet = false
  const shell = (first: number): Face[] =>
    chain(first, 'face', c => {
      const at = c.ref()
      c.ref()
      if (c.ref() >= 0) throw new UnsupportedShape('Chưa đọc được khối có vỏ con.')
      const on = surface(c.ref())
      const reversed = c.is('reversed')
      if (c.is('double')) sheet = true
      return { surface: on, reversed, loops: chain(at, 'loop', l => loop(l.ref())) }
    })

  const bodies: Brep[] = []
  rows.forEach((row, i) => {
    if (row.type !== 'body') return
    const c = open(i, 'body')
    const first = c.ref()
    if (c.ref() >= 0) throw new UnsupportedShape('Chưa đọc được khối có khung dây rời.')
    const motion = c.ref()
    const body: Brep = {
      lumps: chain(first, 'lump', l =>
        chain(l.ref(), 'shell', s => {
          if (s.ref() >= 0) throw new UnsupportedShape('Chưa đọc được khối có vỏ con.')
          return shell(s.ref())
        })
      )
    }
    bodies.push(motion < 0 ? body : place(body, motion))
  })
  if (!bodies.length) throw new BadAcis('Dữ liệu ACIS không có khối nào.')
  const all: Brep = { lumps: bodies.flatMap(b => b.lumps), sheet }
  for (const l of all.lumps) for (const f of l.flat()) checkFace(f)
  return all

  function place(body: Brep, i: number): Brep {
    const c = open(i, 'transform')
    const t = c.peek()
    // SAB gói cả ma trận trong một chuỗi chữ.
    const n = typeof t === 'object' && 'word' in t ? t.word.trim().split(/\s+/).slice(0, 13).map(Number) : Array.from({ length: 13 }, () => 0)
    if (!(typeof t === 'object' && 'word' in t)) {
      const flat: number[] = []
      while (flat.length < 13) flat.push(...(c.isNumber() ? [c.num()] : c.vec()))
      flat.forEach((v, k) => (n[k] = v))
    }
    if (n.length < 13 || n.some(v => !Number.isFinite(v))) throw new BadAcis('Dữ liệu ACIS có phép dời hình hỏng.')
    const s = n[12]
    const row = (k: number): Vec => [n[k] * s, n[k + 1] * s, n[k + 2] * s]
    return transformBrep(body, { x: row(0), y: row(3), z: row(6), t: [n[9], n[10], n[11]] })
  }
}

function checkFace(f: Face) {
  const s = f.surface
  if (s.kind === 'plane' && Math.hypot(...cross(s.normal, s.u)) < 1e-9) throw new BadAcis('Dữ liệu ACIS có mặt phẳng hỏng.')
  for (const loop of f.loops) if (!loop.length) throw new BadAcis('Dữ liệu ACIS có vòng rỗng.')
}
