import { AcDbSpline, AcGeSpline3d } from '@mlightcad/data-model'

import { close, open, putShape, shapeOf, tidy } from '../commands/splineEdit.ts'

let done = false

/** Sửa ba chỗ thư viện làm sai với spline. */
export function installSplines() {
  if (done) return
  done = true

  // Thư viện coi điểm điều khiển đầu, cuối là hai đầu của đường. Spline tuần hoàn của AutoCAD không như vậy,
  // nên bị vẽ dư một đoạn; đổi về dạng thường ngay khi đọc. Mặt cắt có biên là spline cũng đi qua đây.
  const from = AcGeSpline3d.fromControlPoints
  AcGeSpline3d.fromControlPoints = function (points, knots, weights, degree, closed) {
    const s = tidy(points, knots, weights, degree)
    return s ? from.call(this, s.points.map(([x, y, z]) => ({ x, y, z })), s.knots, s.weights, s.degree, closed) : from.call(this, points, knots, weights, degree, closed)
  }

  // Bật "closed" thì thư viện vẽ lại cả đường đi xuyên qua các điểm điều khiển. AutoCAD chỉ nối thêm một đoạn trơn.
  const { get, set } = Object.getOwnPropertyDescriptor(AcDbSpline.prototype, 'closed')!
  Object.defineProperty(AcDbSpline.prototype, 'closed', {
    configurable: true,
    get,
    set(this: AcDbSpline, value: boolean) {
      if (!!this.closed === !!value) return
      const geo = (this as unknown as { _geo: { isFitPointSpline: boolean } })._geo
      // Đường vẽ bằng điểm đi qua thì dựng lại qua đúng các điểm đó là đúng.
      if (geo.isFitPointSpline) return set!.call(this, value)
      const s = shapeOf(this)
      putShape(this, value ? close(s) : (open(s) ?? { ...s, closed: false }))
    }
  })

  // Kéo grip ở chỗ nối của đường kín thì phải kéo cả hai đầu, không thì đường bị hở.
  const move = AcDbSpline.prototype.subMoveGripPointsAt
  AcDbSpline.prototype.subMoveGripPointsAt = function (this: AcDbSpline, indices, offset) {
    const last = this.subGetGripPoints().length - 1
    const seam = this.closed && !(this as unknown as { _geo: { isFitPointSpline: boolean } })._geo.isFitPointSpline && (indices.includes(0) || indices.includes(last))
    return move.call(this, seam ? [...new Set([...indices, 0, last])] : indices, offset) as never
  }
}
