import type { Brep, Coedge, Edge, Face, Vertex } from './brep.ts'
import { cross, sub, unit, type Vec } from './vec.ts'

const Z: Vec = [0, 0, 1]
const DOWN: Vec = [0, 0, -1]
const X: Vec = [1, 0, 0]

const solid = (faces: Face[]): Brep => ({ lumps: [[faces]] })
const forward = (edge: Edge): Coedge => ({ edge, reversed: false })
const backward = (edge: Edge): Coedge => ({ edge, reversed: true })

/** Khối nhiều mặt phẳng. Mỗi mặt liệt kê đỉnh ngược chiều kim đồng hồ khi nhìn từ ngoài vào. */
export function polyhedron(points: Vec[], faces: number[][]): Brep {
  const vertices: Vertex[] = points.map(at => ({ at }))
  const edges = new Map<string, Edge>()
  const use = (a: number, b: number): Coedge => {
    const back = edges.get(`${b}-${a}`)
    if (back) return backward(back)
    const edge: Edge = {
      from: vertices[a],
      to: vertices[b],
      curve: { kind: 'line', at: points[a], dir: unit(sub(points[b], points[a])) },
      reversed: false
    }
    edges.set(`${a}-${b}`, edge)
    return forward(edge)
  }
  return solid(
    faces.map(f => {
      const u = unit(sub(points[f[1]], points[f[0]]))
      return {
        surface: { kind: 'plane', at: points[f[0]], normal: unit(cross(u, sub(points[f[2]], points[f[1]]))), u },
        reversed: false,
        loops: [f.map((a, i) => use(a, f[(i + 1) % f.length]))]
      }
    })
  )
}

export function box(a: Vec, b: Vec): Brep {
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])]
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])]
  const [z0, z1] = [Math.min(a[2], b[2]), Math.max(a[2], b[2])]
  return polyhedron(
    [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
  )
}

/** Nêm: cạnh đứng nằm ở phía điểm a, thấp dần về phía điểm b theo trục X. */
export function wedge(a: Vec, b: Vec): Brep {
  const points: Vec[] = [
    [a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]],
    [a[0], a[1], b[2]], [a[0], b[1], b[2]]
  ]
  const faces = [[0, 3, 2, 1], [0, 1, 4], [1, 2, 5, 4], [2, 3, 5], [3, 0, 4, 5]]
  // Kéo sang trái, xuống dưới hay ra sau đều lật hình một lần.
  const mirrored = (b[0] - a[0]) * (b[1] - a[1]) * (b[2] - a[2]) < 0
  return polyhedron(points, mirrored ? faces.map(f => [...f].reverse()) : faces)
}

/** Chóp đều n cạnh; top > 0 thì là chóp cụt. Bán kính tính tới đỉnh của đa giác. */
export function pyramid(base: Vec, sides: number, radius: number, height: number, top = 0, turn = 0): Brep {
  const ring = (r: number, z: number): Vec[] =>
    Array.from({ length: sides }, (_, i) => {
      const t = turn + (Math.PI * 2 * i) / sides
      return [base[0] + r * Math.cos(t), base[1] + r * Math.sin(t), z]
    })
  const [low, high] = [base[2], base[2] + height]
  const next = (i: number) => (i + 1) % sides
  const all = Array.from({ length: sides }, (_, i) => i)
  const points = top > 0 ? [...ring(radius, low), ...ring(top, high)] : [...ring(radius, low), [base[0], base[1], high] as Vec]
  const faces =
    top > 0
      ? [[...all].reverse(), all.map(i => i + sides), ...all.map(i => [i, next(i), next(i) + sides, i + sides])]
      : [[...all].reverse(), ...all.map(i => [i, next(i), sides])]
  return polyhedron(points, height < 0 ? faces.map(f => [...f].reverse()) : faces)
}

/** Nón, nón cụt; hai bán kính bằng nhau thì là trụ. */
export function cone(base: Vec, r0: number, height: number, r1: number): Brep {
  if (height < 0) return cone([base[0], base[1], base[2] + height], r1, -height, r0)
  const top: Vec = [base[0], base[1], base[2] + height]
  const circle = (c: Vec, r: number): Edge => {
    const v: Vertex = { at: [c[0] + r, c[1], c[2]] }
    return { from: v, to: v, curve: { kind: 'ellipse', center: c, normal: Z, major: [r, 0, 0], ratio: 1 }, reversed: false }
  }
  const tip = (at: Vec): Coedge => {
    const v: Vertex = { at }
    return forward({ from: v, to: v, reversed: false })
  }
  const low = r0 > 0 ? circle(base, r0) : undefined
  const high = r1 > 0 ? circle(top, r1) : undefined
  const slant = Math.hypot(r1 - r0, height)
  const [center, r] = low ? [base, r0] : [top, r1]
  const side: Face = {
    surface: { kind: 'cone', center, normal: Z, major: [r, 0, 0], ratio: 1, sin: (r1 - r0) / slant, cos: height / slant },
    reversed: false,
    loops: [[low ? forward(low) : tip(base)], [high ? backward(high) : tip(top)]]
  }
  const faces = [side]
  if (low) faces.push({ surface: { kind: 'plane', at: base, normal: DOWN, u: X }, reversed: false, loops: [[backward(low)]] })
  if (high) faces.push({ surface: { kind: 'plane', at: top, normal: Z, u: X }, reversed: false, loops: [[forward(high)]] })
  return solid(faces)
}

export const cylinder = (base: Vec, radius: number, height: number) => cone(base, radius, height, radius)

export const sphere = (center: Vec, radius: number): Brep =>
  solid([{ surface: { kind: 'sphere', center, radius, u: X, pole: Z }, reversed: false, loops: [] }])

export const torus = (center: Vec, major: number, minor: number): Brep =>
  solid([{ surface: { kind: 'torus', center, normal: Z, major, minor, u: X }, reversed: false, loops: [] }])

