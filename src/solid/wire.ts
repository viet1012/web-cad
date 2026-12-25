import { type Brep, edgePoints, edgesOf, type Face, facesOf, startOf } from './brep.ts'
import { add, cross, dot, gap, len, mul, sub, type Vec } from './vec.ts'

const TAU = Math.PI * 2
/** Lệch rất nhẹ để đường sinh không trùng đúng vào cạnh có sẵn. */
const SHIFT = 1e-3
const LINES = 4

type Curved = Exclude<Face['surface'], { kind: 'plane' | 'nurbs' }>

/** Toạ độ góc và cao độ trên mặt cong; du × dv luôn hướng ra ngoài. */
function chart(s: Curved) {
  const axis = s.kind === 'sphere' ? s.pole : s.normal
  const x = s.kind === 'cone' ? mul(s.major, 1 / len(s.major)) : s.u
  const y = cross(axis, x)
  const r = s.kind === 'cone' ? len(s.major) : 0
  const ratio = s.kind === 'cone' ? s.ratio : 1
  const slope = s.kind === 'cone' ? s.sin / s.cos : 0
  const ring = (u: number, k: number) => add(mul(x, k * Math.cos(u)), mul(y, k * ratio * Math.sin(u)))
  const point = (u: number, v: number): Vec => {
    if (s.kind === 'cone') return add(s.center, add(ring(u, r + v * slope), mul(axis, v)))
    if (s.kind === 'sphere') return add(s.center, add(ring(u, Math.abs(s.radius) * Math.cos(v)), mul(axis, Math.abs(s.radius) * Math.sin(v))))
    return add(s.center, add(ring(u, s.major + Math.abs(s.minor) * Math.cos(v)), mul(axis, Math.abs(s.minor) * Math.sin(v))))
  }
  /** u là NaN ở cực mặt cầu và đỉnh nón, nơi góc không xác định. */
  const uv = (p: Vec): [number, number] => {
    const d = sub(p, s.center)
    const h = dot(d, axis)
    const a = dot(d, x)
    const b = dot(d, y) / ratio
    const q = Math.hypot(a, b)
    const size = s.kind === 'cone' ? r : s.kind === 'sphere' ? Math.abs(s.radius) : s.major
    const u = q < 1e-7 * Math.max(size, 1e-6) ? NaN : Math.atan2(b, a)
    if (s.kind === 'cone') return [u, h]
    if (s.kind === 'sphere') return [u, Math.atan2(h, q)]
    return [u, Math.atan2(h, q - s.major)]
  }
  const inward = s.kind === 'cone' ? s.cos < 0 : s.kind === 'sphere' ? s.radius < 0 : s.minor < 0
  /** Hai đầu của mặt theo v khi không gặp cạnh nào: cực mặt cầu, đỉnh nón. */
  const ends: [number | undefined, number | undefined] =
    s.kind === 'sphere' ? [-Math.PI / 2, Math.PI / 2] : slope > 0 ? [-r / slope, undefined] : slope < 0 ? [undefined, -r / slope] : [undefined, undefined]
  return { point, uv, inward, ends }
}

const near = (a: number, ref: number) => a + TAU * Math.round((ref - a) / TAU)

type Hit = { at: number; opens: boolean }

/** Các khoảng nằm trong mặt dọc theo một đường toạ độ. */
function spans(hits: Hit[], ends: [number | undefined, number | undefined], loops: boolean): [number, number][] {
  const list = hits.sort((a, b) => a.at - b.at)
  const out: [number, number][] = []
  if (loops) {
    // Đường khép kín: chỗ mở cuối cùng nối vòng sang chỗ đóng đầu tiên.
    list.forEach((h, i) => {
      if (!h.opens) return
      const next = list[(i + 1) % list.length]
      if (!next.opens) out.push([h.at, next.at + (i + 1 === list.length ? TAU : 0)])
    })
    return out
  }
  if (list.length && !list[0].opens && ends[0] !== undefined) list.unshift({ at: ends[0], opens: true })
  if (list.length && list[list.length - 1].opens && ends[1] !== undefined) list.push({ at: ends[1], opens: false })
  for (let i = 0; i + 1 < list.length; i++) if (list[i].opens && !list[i + 1].opens) out.push([list[i].at, list[i + 1].at])
  return out
}

function isolines(f: Face): Vec[][] {
  const s = f.surface
  if (s.kind === 'plane' || s.kind === 'nurbs' || (s.kind === 'torus' && s.major <= 0)) return []
  const { point, uv, inward, ends } = chart(s)
  const flip = f.reversed !== inward
  const torus = s.kind === 'torus'

  const paths = f.loops
    .filter(l => l.some(c => c.edge.curve))
    .map(loop => {
      const points = loop.flatMap(c => {
        const p = edgePoints(c.edge)
        if (c.reversed) p.reverse()
        return p.slice(1)
      })
      const path = [startOf(loop[0]).at, ...points].map(uv)
      const first = path.find(p => !Number.isNaN(p[0]))?.[0] ?? 0
      let u = first
      let v = path[0][1]
      return path.map(([a, b]): [number, number] => {
        if (!Number.isNaN(a)) u = near(a, u)
        v = torus ? near(b, v) : b
        return [u, v]
      })
    })

  /** Nơi các vòng biên cắt đường toạ độ thứ k = value. */
  const hits = (k: 0 | 1, value: number, periodic: boolean): Hit[] => {
    const out: Hit[] = []
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]]
        const [lo, hi] = a[k] < b[k] ? [a[k], b[k]] : [b[k], a[k]]
        if (lo === hi) continue
        const from = periodic ? Math.ceil((lo - value) / TAU) : 0
        for (let x = value + from * TAU; x < hi && x >= lo; x += periodic ? TAU : Infinity) {
          const t = (x - a[k]) / (b[k] - a[k])
          const at = a[1 - k] + (b[1 - k] - a[1 - k]) * t
          // Mặt nằm bên trái chiều đi: đi về +u thì phía trong là +v, đi về +v thì phía trong là -u.
          const opens = (b[k] > a[k]) === (k === 0) !== flip
          const wraps = k === 1 || torus
          out.push({ at: wraps ? ((at % TAU) + TAU) % TAU : at, opens })
        }
      }
    }
    return out
  }

  const out: Vec[][] = []
  const draw = (range: [number, number], at: (t: number) => Vec, straight: boolean) => {
    const n = straight ? 1 : Math.max(2, Math.ceil((range[1] - range[0]) / (Math.PI / 24)))
    out.push(Array.from({ length: n + 1 }, (_, i) => at(range[0] + ((range[1] - range[0]) * i) / n)))
  }

  const covered: [number, number][] = []
  for (let i = 0; i < LINES; i++) {
    const u = (TAU * i) / LINES + SHIFT
    const ranges = paths.length ? spans(hits(0, u, true), ends, torus) : torus ? [[0, TAU] as [number, number]] : ends[0] !== undefined && ends[1] !== undefined ? [ends as [number, number]] : []
    if (!i) covered.push(...ranges)
    for (const r of ranges) draw(r, t => point(u, t), s.kind === 'cone')
  }
  if (s.kind !== 'cone') {
    for (const v of torus ? [0, 1, 2, 3].map(i => (TAU * i) / 4) : [0]) {
      const cut = paths.length ? hits(1, v + SHIFT, torus) : []
      if (cut.length) for (const r of spans(cut, [undefined, undefined], true)) draw(r, t => point(t, v), false)
      else if (covered.some(([a, b]) => [0, TAU].some(k => v + SHIFT + k > a && v + SHIFT + k < b))) draw([0, TAU], t => point(t, v), false)
    }
  }
  return out
}

/** Khung dây của khối: mọi cạnh thật, thêm vài đường sinh cho mặt cong dễ hình dung. Trả về từng cặp điểm, 64 bit để không rung ở toạ độ lớn. */
export function wireframe(b: Brep): Float64Array {
  const paths = [...edgesOf(b).map(e => edgePoints(e)), ...facesOf(b).flatMap(isolines)]
  const out: number[] = []
  for (const p of paths) for (let i = 1; i < p.length; i++) if (gap(p[i - 1], p[i])) out.push(...p[i - 1], ...p[i])
  return new Float64Array(out)
}
