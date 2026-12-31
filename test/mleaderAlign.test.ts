import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcDbMLeader, AcDbMLeaderContentType } from '@mlightcad/data-model'

import { bendOf, landingOf, moveLanding, onLine, parallel, spaced, spread } from '../src/commands/mleaderAlign.ts'
import { gap, sub, unit, type Vec } from '../src/solid/vec.ts'

const P = (x: number, y: number) => ({ x, y, z: 0 })
function leader(tip: number[], land: number[]) {
  const m = new AcDbMLeader()
  const side = land[0] >= tip[0] ? 1 : -1
  m.contentType = AcDbMLeaderContentType.MTextContent
  m.doglegEnabled = true
  m.doglegLength = 5
  m.textHeight = 2.5
  m.addLeader({ lastLeaderLinePoint: P(land[0], land[1]), landingPoint: P(land[0], land[1]), doglegVector: P(side, 0), doglegLength: 5, leaderLines: [{ vertices: [P(tip[0], tip[1])] }] })
  m.mtextContent = { text: 'A1', anchorPoint: P(land[0] + 6 * side, land[1] + 1) }
  return m
}
const near = (a: Vec, b: Vec) => assert.ok(gap(a, b) < 1e-9, `${a} khác ${b}`)
const points: Vec[] = [[20, 30, 0], [33, 10, 0], [27, -15, 0]]

test('dời chữ tới đúng chỗ, kể cả khi sang bên kia mũi tên; mũi tên đứng yên', () => {
  for (const to of [[40, 5, 0], [-30, 12, 0]] as Vec[]) {
    const m = leader([0, 0], [20, 30])
    assert.ok(moveLanding(m, to))
    near(landingOf(m)!, to)
    near(bendOf(m)!, [0, 0, 0])
  }
  assert.equal(landingOf(new AcDbMLeader()), undefined)
})

test('thẳng hàng, rải đều, cách đều', () => {
  assert.deepEqual(onLine(points, points[0], [0, -5, 0]), [[20, 30, 0], [20, 10, 0], [20, -15, 0]])
  assert.deepEqual(spread(points, [0, 0, 0], [0, 40, 0]), [[0, 40, 0], [0, 20, 0], [0, 0, 0]])
  assert.deepEqual(spaced(points, 1, [0, 1, 0], 8), [[33, 18, 0], [33, 10, 0], [33, 2, 0]])
})

test('đoạn cuối song song với đoạn mốc', () => {
  const to = parallel([10, 0, 0], [30, 10, 0], [1, 1, 0])
  near(unit(sub(to, [10, 0, 0])), unit([1, 1, 0]))
  // Ngược hẳn hướng mốc thì giữ độ dài, không co về một điểm.
  assert.ok(Math.abs(gap(parallel([0, 0, 0], [-10, 0, 0], [1, 0, 0]), [0, 0, 0]) - 10) < 1e-9)
})
