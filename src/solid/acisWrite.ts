import { type Brep, type Coedge, type Curve, type Edge, edgeRange, type Face, packKnots, type Pcurve, type Surface, type Vertex } from './brep.ts'
import { gap, len, type Vec } from './vec.ts'

/** Ghi dữ liệu ACIS theo cùng một trình tự, đầu ra là SAT (chữ) hoặc SAB (nhị phân). */
interface Sink {
  begin(type: string): void
  end(): void
  ref(i: number): void
  int(n: number): void
  num(n: number): void
  point(v: Vec): void
  dir(v: Vec): void
  flag(on: boolean, yes: string, no: string): void
  text(s: string): void
  /** Từ khoá trong dữ liệu spline. */
  name(sat: string, sab?: string): void
  /** Lựa chọn: SAB ghi số, SAT ghi chữ. */
  choice(n: number, word: string): void
  open(): void
  close(): void
  /** SAB (212) có thêm vài ô so với SAT 4.0. */
  readonly binary: boolean
}

/** Ngày giờ kiểu ctime của C, đúng 24 ký tự. */
function stamp() {
  const [day, month, date, year, time] = new Date().toString().split(' ')
  return `${day} ${month} ${date} ${time} ${year}`
}

function satSink() {
  const rows: string[] = []
  let row: string[] = []
  const put = (s: string) => void row.push(s)
  const num = (n: number) => {
    if (!Number.isFinite(n)) throw new Error('Khối có số đo không hợp lệ.')
    put(Object.is(n, -0) ? '0' : String(n))
  }
  const sink: Sink = {
    binary: false,
    begin: type => (row = [type]),
    end: () => rows.push(row.join(' ') + ' #'),
    ref: i => put(`$${i}`),
    int: num,
    num,
    point: v => v.forEach(num),
    dir: v => v.forEach(num),
    flag: (on, yes, no) => put(on ? yes : no),
    text: s => put(s),
    name: s => put(s),
    choice: (_, word) => put(word),
    open: () => put('{'),
    close: () => put('}')
  }
  const finish = () => {
    const now = stamp()
    return ['400 0 1 0', `7 web-cad 11 ACIS 4.0 NT ${now.length} ${now}`, '1 9.9999999999999995e-007 1e-010', ...rows, 'End-of-ACIS-data'].join('\n') + '\n'
  }
  return { sink, finish }
}

function sabSink() {
  let bytes = new Uint8Array(4096)
  let view = new DataView(bytes.buffer)
  let i = 0
  const room = (n: number) => {
    if (i + n <= bytes.length) return
    const bigger = new Uint8Array(Math.max(bytes.length * 2, i + n))
    bigger.set(bytes)
    bytes = bigger
    view = new DataView(bytes.buffer)
  }
  const byte = (b: number) => {
    room(1)
    bytes[i++] = b
  }
  const int32 = (n: number) => {
    room(4)
    view.setInt32(i, n, true)
    i += 4
  }
  const double = (n: number) => {
    if (!Number.isFinite(n)) throw new Error('Khối có số đo không hợp lệ.')
    room(8)
    view.setFloat64(i, n, true)
    i += 8
  }
  const raw = (s: string) => {
    for (const ch of s) byte(ch.charCodeAt(0))
  }
  const text = (tag: number, s: string) => {
    byte(tag)
    byte(s.length)
    raw(s)
  }
  const type = (s: string) => {
    const parts = s.split('-')
    parts.forEach((p, k) => text(k < parts.length - 1 ? 14 : 13, p))
  }
  const vec = (tag: number) => (v: Vec) => {
    byte(tag)
    v.forEach(double)
  }
  const tagged = (tag: number, write: (n: number) => void) => (n: number) => {
    byte(tag)
    write(n)
  }
  const sink: Sink = {
    binary: true,
    begin: type,
    end: () => byte(17),
    ref: tagged(12, int32),
    int: tagged(4, int32),
    num: tagged(6, double),
    point: vec(19),
    dir: vec(20),
    flag: on => byte(on ? 10 : 11),
    text: s => text(7, s),
    name: (sat, sab = sat) => text(13, sab),
    choice: tagged(21, int32),
    open: () => byte(15),
    close: () => byte(16)
  }
  // Phần đầu giống bản 212 mà các phần mềm CAD vẫn ghi vào DWG 2013 trở lên.
  raw('ACIS BinaryFile')
  int32(21200)
  int32(0)
  int32(0)
  int32(26)
  text(7, 'web-cad')
  text(7, 'ACIS 212.00 NT')
  text(7, stamp())
  for (const n of [1, 1e-6, 1e-10]) sink.num(n)
  const finish = () => {
    const end = 'End-of-ACIS-data'.split('-')
    end.forEach((p, k) => text(k < end.length - 1 ? 14 : 13, p))
    return bytes.slice(0, i)
  }
  return { sink, finish }
}

function write(brep: Brep, out: Sink) {
  // Số thứ tự bản ghi phải biết trước khi ghi, vì các bản ghi trỏ tới nhau hai chiều.
  const order: (() => void)[] = []
  const number = new Map<object, number>()
  const add = (key: object, body: () => void) => {
    if (!number.has(key)) {
      number.set(key, order.length)
      order.push(body)
    }
  }
  const to = (key?: object) => out.ref(key ? number.get(key)! : -1)
  /** Phần đầu chung của mọi bản ghi. */
  const begin = (type: string) => {
    out.begin(type)
    out.ref(-1)
    if (out.binary) {
      out.int(-1)
      out.ref(-1)
    }
  }
  const infinite = (n: number) => {
    for (let k = 0; k < n; k++) out.flag(false, 'F', 'I')
  }

  const knots = (list: number[]) => {
    const pairs = packKnots(list)
    out.int(pairs.length)
    return () =>
      pairs.forEach(([k, n], i) => {
        out.num(k)
        out.int(i === 0 || i === pairs.length - 1 ? n - 1 : n)
      })
  }
  const closure = (closed: boolean) => out.choice(closed ? 1 : 0, closed ? 'closed' : 'open')
  const meet = (a: Vec[], b: Vec[]) => a.every((p, i) => gap(p, b[i]) < 1e-7)
  /** Ba danh sách chỗ nối giữa các đoạn spline; danh sách ứng với bậc của đường mới có dữ liệu. */
  const breaks = (degree: number, list: number[]) => {
    const inner = packKnots(list).slice(1, -1)
    for (let order = 1; order <= 3; order++) {
      const at = order === Math.min(degree, 3) ? inner : []
      out.int(at.length)
      at.forEach(([k]) => out.num(k))
    }
  }

  function curve(c: Curve) {
    if (c.kind === 'line') {
      begin('straight-curve')
      out.point(c.at)
      out.dir(c.dir)
    } else if (c.kind === 'ellipse') {
      begin('ellipse-curve')
      out.point(c.center)
      out.dir(c.normal)
      out.dir(c.major)
      out.num(c.ratio)
    } else {
      begin('intcurve-curve')
      out.flag(false, 'reversed', 'forward')
      out.open()
      out.name('exactcur', 'exact_int_cur')
      if (out.binary) out.choice(0, 'full')
      out.name(c.weights ? 'nurbs' : 'nubs')
      out.int(c.degree)
      closure(meet([c.points[0]], c.points.slice(-1)))
      knots(c.knots)()
      c.points.forEach((p, i) => {
        p.forEach(out.num)
        if (c.weights) out.num(c.weights[i])
      })
      out.num(0)
      for (const none of ['null_surface', 'null_surface', 'nullbs', 'nullbs']) out.name(none)
      infinite(2)
      breaks(c.degree, c.knots)
      if (out.binary) {
        out.int(0)
        emptyRange()
      }
      out.close()
    }
    infinite(2)
    out.end()
  }
  const emptyRange = () => {
    out.flag(true, 'F', 'I')
    out.num(1)
    out.flag(true, 'F', 'I')
    out.num(0)
  }

  function splineBody(s: Extract<Surface, { kind: 'nurbs' }>) {
    out.open()
    out.name('exactsur', 'exact_spl_sur')
    if (out.binary) {
      out.int(20900)
      out.choice(0, 'full')
    }
    out.name(s.weights ? 'nurbs' : 'nubs')
    out.int(s.du)
    out.int(s.dv)
    if (s.weights) out.name('both')
    const nu = s.ku.length - s.du - 1
    const row = (from: number) => s.points.filter((_, i) => i >= from && i < from + nu)
    const column = (at: number) => s.points.filter((_, i) => i % nu === at)
    closure(meet(column(0), column(nu - 1)))
    closure(meet(row(0), row(s.points.length - nu)))
    out.choice(0, 'none')
    out.choice(0, 'none')
    const u = knots(s.ku)
    const v = knots(s.kv)
    u()
    v()
    s.points.forEach((p, i) => {
      p.forEach(out.num)
      if (s.weights) out.num(s.weights[i])
    })
    out.num(0)
    for (let k = 0; k < 6; k++) out.int(0)
    if (out.binary) {
      out.int(0)
      emptyRange()
      emptyRange()
      out.choice(0, 'none')
    }
    out.close()
  }

  function surface(s: Surface) {
    switch (s.kind) {
      case 'plane':
        begin('plane-surface')
        out.point(s.at)
        out.dir(s.normal)
        out.dir(s.u)
        out.flag(false, 'reverse_v', 'forward_v')
        break
      case 'cone':
        begin('cone-surface')
        out.point(s.center)
        out.dir(s.normal)
        out.dir(s.major)
        out.num(s.ratio)
        infinite(2)
        out.num(s.sin)
        out.num(s.cos)
        out.num(len(s.major))
        out.flag(false, 'reversed', 'forward')
        break
      case 'sphere':
        begin('sphere-surface')
        out.point(s.center)
        out.num(s.radius)
        out.dir(s.u)
        out.dir(s.pole)
        out.flag(false, 'reverse_v', 'forward_v')
        break
      case 'torus':
        begin('torus-surface')
        out.point(s.center)
        out.dir(s.normal)
        out.num(s.major)
        out.num(s.minor)
        out.dir(s.u)
        out.flag(false, 'reverse_v', 'forward_v')
        break
      case 'nurbs':
        begin('spline-surface')
        out.flag(!!s.flip, 'reversed', 'forward')
        splineBody(s)
    }
    infinite(4)
    out.end()
  }

  /** Pcurve chạy theo chiều của coedge; đi ngược đường cong thì tham số đổi dấu. */
  function pcurve(p: Pcurve, on: Extract<Surface, { kind: 'nurbs' }>, backward: boolean) {
    begin('pcurve')
    out.int(0)
    out.flag(false, 'reversed', 'forward')
    out.open()
    out.name('exppc', 'exp_par_cur')
    out.name(p.weights ? 'nurbs' : 'nubs')
    out.int(p.degree)
    out.choice(0, 'open')
    knots(backward ? p.knots.map(k => -k).reverse() : p.knots)()
    const at = p.points.map((q, i) => [...q, ...(p.weights ? [p.weights[i]] : [])])
    if (backward) at.reverse()
    at.flat().forEach(out.num)
    out.num(1e-3)
    out.name('spline')
    out.flag(!!on.flip, 'reversed', 'forward')
    splineBody(on)
    infinite(4)
    out.close()
    out.num(0)
    out.num(0)
    out.end()
  }

  const owner = new Map<Edge, Coedge[]>()
  const vertexEdge = new Map<Vertex, Edge>()
  const faces: Face[] = brep.lumps.flat(2)
  for (const c of faces.flatMap(f => f.loops.flat())) {
    owner.set(c.edge, [...(owner.get(c.edge) ?? []), c])
    for (const v of [c.edge.from, c.edge.to]) if (!vertexEdge.has(v)) vertexEdge.set(v, c.edge)
  }

  const body = {}
  add(body, () => {
    begin('body')
    to(brep.lumps[0])
    out.ref(-1)
    out.ref(-1)
    out.end()
  })
  brep.lumps.forEach((lump, l) => {
    add(lump, () => {
      begin('lump')
      to(brep.lumps[l + 1])
      to(lump[0])
      to(body)
      out.end()
    })
    lump.forEach((shell, k) => {
      add(shell, () => {
        begin('shell')
        to(lump[k + 1])
        out.ref(-1)
        to(shell[0])
        out.ref(-1)
        to(lump)
        out.end()
      })
      shell.forEach((face, n) => {
        add(face, () => {
          begin('face')
          to(shell[n + 1])
          to(face.loops[0])
          to(shell)
          out.ref(-1)
          to(face.surface)
          out.flag(face.reversed, 'reversed', 'forward')
          out.flag(!!brep.sheet, 'double', 'single')
          if (brep.sheet) out.flag(false, 'in', 'out')
          out.end()
        })
        add(face.surface, () => surface(face.surface))
        face.loops.forEach((loop, j) => {
          add(loop, () => {
            begin('loop')
            to(face.loops[j + 1])
            to(loop[0])
            to(face)
            out.end()
          })
          loop.forEach((c, m) => {
            const mates = owner.get(c.edge)!
            const on = face.surface
            // Chỉ mặt spline mới bắt buộc có pcurve.
            const pc = on.kind === 'nurbs' ? c.pcurve : undefined
            add(c, () => {
              begin('coedge')
              to(loop[(m + 1) % loop.length])
              to(loop[(m + loop.length - 1) % loop.length])
              to(mates.length > 1 ? mates[(mates.indexOf(c) + 1) % mates.length] : undefined)
              to(c.edge)
              out.flag(c.reversed, 'reversed', 'forward')
              to(loop)
              to(pc)
              out.end()
            })
            if (pc && on.kind === 'nurbs') add(pc, () => pcurve(pc, on, c.reversed !== c.edge.reversed))
            const e = c.edge
            add(e, () => {
              // Cạnh suy biến ở đỉnh nón mang khoảng tham số rỗng.
              const [t0, t1] = e.curve ? edgeRange(e) : [1, 0]
              begin('edge')
              to(e.from)
              if (out.binary) out.num(e.reversed ? -t1 : t0)
              to(e.to)
              if (out.binary) out.num(e.reversed ? -t0 : t1)
              to(mates[0])
              to(e.curve)
              out.flag(e.reversed, 'reversed', 'forward')
              if (out.binary) out.text('unknown')
              out.end()
            })
            const line = e.curve
            if (line) add(line, () => curve(line))
            for (const v of [e.from, e.to]) {
              add(v, () => {
                begin('vertex')
                to(vertexEdge.get(v))
                if (out.binary) out.int(2)
                to(v.at)
                out.end()
              })
              add(v.at, () => {
                begin('point')
                out.point(v.at)
                out.end()
              })
            }
          })
        })
      })
    })
  })
  for (const body of order) body()
}

/** SAT phiên bản 400: AutoCAD 2000 trở lên đều đọc được. */
export function writeSat(brep: Brep): string {
  const { sink, finish } = satSink()
  write(brep, sink)
  return finish()
}

/** SAB dùng trong DWG/DXF 2013 trở lên. */
export function writeSab(brep: Brep): Uint8Array {
  const { sink, finish } = sabSink()
  write(brep, sink)
  return finish()
}
