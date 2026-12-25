import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AcApZoomCmd } from '@mlightcad/cad-simple-viewer'

import { installZoomRepair, showAll } from '../src/commands/zoom.ts'

/** Khung nhìn mà người dùng đã kéo trong lúc file đang tải: zoomToFitDrawing không làm gì nữa. */
function movedView(box?: object) {
  const zoomed: unknown[] = []
  return { zoomed, view: { zoomToFitDrawing() {}, getDrawingExtents: () => box, zoomTo: (b: unknown) => zoomed.push(b) } as never }
}

const box = { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } }
const zoomExtents = (view: never) => {
  const command = new AcApZoomCmd() as unknown as { rememberViewBeforeZoom(): void; zoomToExtents(c: object): void }
  command.rememberViewBeforeZoom = () => {}
  command.zoomToExtents({ view })
}

test('ZOOM Extents vẫn đưa bản vẽ về sau khi người dùng đã kéo lúc đang tải', () => {
  const before = movedView(box)
  zoomExtents(before.view)
  assert.deepEqual(before.zoomed, [])

  installZoomRepair()
  const after = movedView(box)
  zoomExtents(after.view)
  assert.deepEqual(after.zoomed, [box])
})

test('bản vẽ trống thì Xem toàn bộ không làm gì', () => {
  const { view, zoomed } = movedView()
  showAll(view)
  assert.deepEqual(zoomed, [])
})
