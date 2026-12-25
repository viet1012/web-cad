import assert from 'node:assert/strict'
import { test } from 'node:test'

import { alongAxis, boxHit, faceHit, insideFace, middleOf, nearestEdge, normalOf, planeHit, type Ray } from '../src/solid/aim.ts'
import type { Mesh } from '../src/solid/kernelOps.ts'
import { box } from '../src/solid/primitives.ts'
import { unit, type Vec } from '../src/solid/vec.ts'

/** Nhìn từ phía Đông Nam xuống, đi qua điểm `p`. */
const eye = (p: Vec): Ray => ({ at: [p[0] + 500, p[1] - 500, p[2] + 500], dir: unit([-1, 1, -1]) })
const near = (a: readonly number[] | undefined, b: number[]) => assert.ok(a && a.every((v, i) => Math.abs(v - b[i]) < 1e-9), `${a} khác ${b}`)

const quad = (a: Vec, b: Vec, c: Vec, d: Vec) => ({ points: [a, b, c, d], triangles: [[0, 1, 2], [0, 2, 3]] })
/** Hộp 100 x 60 x 40: mặt trên, mặt phải, mặt trước, mặt đáy. */
const mesh = {
  faces: [
    quad([0, 0, 40], [100, 0, 40], [100, 60, 40], [0, 60, 40]),
    quad([100, 0, 0], [100, 60, 0], [100, 60, 40], [100, 0, 40]),
    quad([0, 0, 0], [100, 0, 0], [100, 0, 40], [0, 0, 40]),
    quad([0, 0, 0], [0, 60, 0], [100, 60, 0], [100, 0, 0])
  ]
} as unknown as Mesh

test('bấm vào giữa mặt nào thì được mặt đó, phía gần mắt nhất', () => {
  assert.equal(faceHit(eye([50, 25, 40]), mesh)?.face, 0)
  assert.equal(faceHit(eye([100, 30, 20]), mesh)?.face, 1)
  assert.equal(faceHit(eye([50, 0, 20]), mesh)?.face, 2)
  assert.equal(faceHit(eye([300, 300, 0]), mesh), undefined)
  const inside = insideFace(mesh.faces[1])
  assert.ok(inside[0] === 100 && inside[1] > 5 && inside[1] < 55 && inside[2] > 5 && inside[2] < 35)
})

test('hộp bao: tia chạm, trượt và song song với một mặt', () => {
  assert.ok(boxHit(eye([50, 25, 40]), [0, 0, 0], [100, 60, 40]) !== undefined)
  assert.equal(boxHit(eye([300, 300, 0]), [0, 0, 0], [100, 60, 40]), undefined)
  const down = (x: number): Ray => ({ at: [x, 30, 100], dir: [0, 0, -1] })
  assert.ok(Math.abs(boxHit(down(50), [0, 0, 0], [100, 60, 40])! - 60) < 1e-3)
  assert.equal(boxHit(down(101), [0, 0, 0], [100, 60, 40]), undefined)
})

test('điểm trên mặt phẳng làm việc và chiều cao theo con trỏ', () => {
  near(planeHit(eye([20, 30, 0]), [0, 0, 0], [0, 0, 1]), [20, 30, 0])
  assert.equal(planeHit({ at: [0, 0, 5], dir: [1, 0, 0] }, [0, 0, 0], [0, 0, 1]), undefined)
  assert.ok(Math.abs(alongAxis(eye([40, 40, 25]), [40, 40, 0], [0, 0, 1])! - 25) < 1e-9)
  assert.equal(alongAxis({ at: [0, 0, 99], dir: [0, 0, -1] }, [0, 0, 0], [0, 0, 1]), undefined)
})

test('chọn cạnh gần con trỏ, cạnh trùng nhau trên màn hình thì lấy cạnh phía trước', () => {
  const b = box([0, 0, 0], [100, 60, 40])
  const top = (p: Vec) => [p[0], -p[1]] as const
  const ray: Ray = { at: [50, 1, 100], dir: [0, 0, -1] }
  const e = nearestEdge(b, top, ray, [50, -1], 14)
  near(e && middleOf(e), [50, 0, 40])
  assert.equal(nearestEdge(b, top, { at: [50, 30, 100], dir: [0, 0, -1] }, [50, -30], 14), undefined)
})

test('điểm và hướng của mặt cong lấy ở cùng một chỗ', () => {
  // Trụ nhiều cạnh: tam giác đầu tiên nhỏ nhất và nằm ở phía đối diện tam giác lớn nhất.
  const at = (t: number, z: number): Vec => [10 * Math.cos(t), 10 * Math.sin(t), z]
  const turns = [0, 0.1, 1, 2, 3, 4.5, Math.PI * 2]
  const points = turns.flatMap(t => [at(t, 0), at(t, 20)])
  const triangles = turns.slice(1).flatMap((_, i) => [[2 * i, 2 * i + 2, 2 * i + 3], [2 * i, 2 * i + 3, 2 * i + 1]]) as Mesh['faces'][0]['triangles']
  const face = { ...mesh.faces[0], points, triangles }
  const [x, y] = insideFace(face)
  const n = normalOf(face)
  assert.ok(x * n[0] + y * n[1] > 0)
})
