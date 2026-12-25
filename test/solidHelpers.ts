import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import init from 'replicad-opencascadejs'

import { readAcis } from '../src/solid/acisRead.ts'
import { writeSab, writeSat } from '../src/solid/acisWrite.ts'
import type { Brep, Coedge, Edge, Vertex } from '../src/solid/brep.ts'
import { solidKernel, type SolidRequest } from '../src/solid/kernelOps.ts'
import { sub, unit, type Vec } from '../src/solid/vec.ts'

const wasm = createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')
export const kernel = solidKernel(await init({ wasmBinary: readFileSync(wasm), print() {}, printErr() {} }))
export const mass = (b: Brep) => kernel({ op: 'mass', bodies: [b] }).mass!
export const make = (r: SolidRequest) => kernel(r).solids!.map(s => s.brep)

/** Đi qua cả hai dạng lưu của ACIS. */
export const stored = (b: Brep): Brep[] => [readAcis(writeSat(b)), readAcis(writeSab(b))]

/** Miếng phẳng trên mặt XY từ các vòng cạnh đi ngược chiều kim đồng hồ (lỗ đi thuận chiều). */
export const sheet = (...loops: Edge[][]): Brep => ({
  sheet: true,
  lumps: [[[{
    surface: { kind: 'plane', at: loops[0][0].from.at, normal: [0, 0, 1], u: [1, 0, 0] },
    reversed: false,
    loops: loops.map((l, i): Coedge[] => l.map(edge => ({ edge, reversed: i > 0 && l.length === 1 })))
  }]]]
})
export function polygon(points: Vec[]): Edge[] {
  const v: Vertex[] = points.map(at => ({ at }))
  return v.map((from, i) => {
    const to = v[(i + 1) % v.length]
    return { from, to, curve: { kind: 'line', at: from.at, dir: unit(sub(to.at, from.at)) }, reversed: false }
  })
}
export function circle(c: Vec, r: number, ratio = 1): Edge[] {
  const v: Vertex = { at: [c[0] + r, c[1], c[2]] }
  return [{ from: v, to: v, curve: { kind: 'ellipse', center: c, normal: [0, 0, 1], major: [r, 0, 0], ratio }, reversed: false }]
}
export function spline(points: Vec[]): Edge {
  const n = points.length
  const inner = Array.from({ length: n - 4 }, (_, i) => i + 1)
  return {
    from: { at: points[0] },
    to: { at: points[n - 1] },
    curve: { kind: 'nurbs', degree: 3, knots: [0, 0, 0, 0, ...inner, n - 3, n - 3, n - 3, n - 3], points },
    reversed: false
  }
}
