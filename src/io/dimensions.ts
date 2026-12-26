import {
  AcDb3PointAngularDimension, AcDbAlignedDimension, AcDbDiametricDimension, AcDbDimension, type AcDbDxfFiler, AcDbOrdinateDimension, AcDbRadialDimension, AcDbRotatedDimension, type AcGePoint3d
} from '@mlightcad/data-model'

/** Loại kích thước, 4 bit thấp của mã 70. */
const KIND = { rotated: 0, aligned: 1, diametric: 3, radial: 4, angular: 5, ordinate: 6 }
type Internals = { _dxfDefinitionPoint: AcGePoint3d }
type Fields = { dxfOutFields(filer: AcDbDxfFiler): unknown; dxfInFields(filer: AcDbDxfFiler): unknown }

let done = false

/**
 * data-model 1.17.0 ghi kích thước không đúng chuẩn DXF: mọi loại đều mang mã loại 0 và điểm định nghĩa (0, 0), kích thước
 * thẳng thì thiếu nhãn AcDbAlignedDimension. Bộ ghi DWG tin theo nên kích thước nào cũng thành kích thước thẳng. Chiều
 * đọc cũng bỏ qua hai chân của kích thước thẳng ghi đúng chuẩn, tức là mọi file từ AutoCAD.
 */
export function installDimensionDxf() {
  if (done) return
  done = true
  const base = (AcDbDimension.prototype as Fields).dxfOutFields
  const common = (d: AcDbDimension, filer: AcDbDxfFiler, kind: number, point: AcGePoint3d) => {
    d.dimensionType = (d.dimensionType & ~15) | kind
    ;(d as unknown as Internals)._dxfDefinitionPoint.copy(point)
    base.call(d, filer)
  }

  const aligned = AcDbAlignedDimension.prototype as Fields
  aligned.dxfOutFields = function (this: AcDbAlignedDimension, filer) {
    const rotated = this instanceof AcDbRotatedDimension
    common(this, filer, rotated ? KIND.rotated : KIND.aligned, this.dimLinePoint)
    filer.writeSubclassMarker('AcDbAlignedDimension')
    filer.writePoint3d(13, this.xLine1Point)
    filer.writePoint3d(14, this.xLine2Point)
    if (this.oblique) filer.writeAngle(52, this.oblique)
    if (rotated) {
      filer.writeAngle(50, this.rotation)
      filer.writeSubclassMarker('AcDbRotatedDimension')
    }
    return this
  }
  const read = aligned.dxfInFields
  aligned.dxfInFields = function (this: AcDbAlignedDimension, filer) {
    const rotated = this instanceof AcDbRotatedDimension
    // Nhãn AcDbAlignedDimension đứng trước AcDbRotatedDimension; thư viện chỉ chờ nhãn sau nên dừng ngay khi gặp nhãn trước.
    const at = filer.atSubclassData
    if (rotated) filer.atSubclassData = name => at.call(filer, name) || (name === 'AcDbRotatedDimension' && at.call(filer, 'AcDbAlignedDimension'))
    try {
      read.call(this, filer)
    } finally {
      if (rotated) Reflect.deleteProperty(filer, 'atSubclassData')
    }
    if (!rotated) this.rotation = Math.atan2(this.xLine2Point.y - this.xLine1Point.y, this.xLine2Point.x - this.xLine1Point.x)
    // Có phần mềm ghi góc sau nhãn thứ hai.
    else if (filer.atSubclassData('AcDbRotatedDimension')) {
      while (!filer.atEndOfObject && !filer.atEof && !filer.atExtendedData) {
        const item = filer.readItem()
        if (!item) break
        if (Number(item.code) === 50) this.rotation = (Number(item.value) * Math.PI) / 180
        else if (Number(item.code) === 52) this.oblique = (Number(item.value) * Math.PI) / 180
      }
    }
    return this
  }

  ;(AcDbDiametricDimension.prototype as Fields).dxfOutFields = function (this: AcDbDiametricDimension, filer) {
    common(this, filer, KIND.diametric, this.chordPoint)
    filer.writeSubclassMarker('AcDbDiametricDimension')
    filer.writePoint3d(15, this.farChordPoint)
    filer.writeDouble(40, this.leaderLength)
    return this
  }
  ;(AcDbRadialDimension.prototype as Fields).dxfOutFields = function (this: AcDbRadialDimension, filer) {
    common(this, filer, KIND.radial, this.center)
    filer.writeSubclassMarker('AcDbRadialDimension')
    filer.writePoint3d(15, this.chordPoint)
    filer.writeDouble(40, this.leaderLength)
    return this
  }
  ;(AcDb3PointAngularDimension.prototype as Fields).dxfOutFields = function (this: AcDb3PointAngularDimension, filer) {
    common(this, filer, KIND.angular, this.arcPoint)
    filer.writeSubclassMarker('AcDb3PointAngularDimension')
    filer.writePoint3d(13, this.xLine1Point)
    filer.writePoint3d(14, this.xLine2Point)
    filer.writePoint3d(15, this.centerPoint)
    return this
  }
  const ordinate = (AcDbOrdinateDimension.prototype as Fields).dxfOutFields
  ;(AcDbOrdinateDimension.prototype as Fields).dxfOutFields = function (this: AcDbOrdinateDimension, filer) {
    this.dimensionType = (this.dimensionType & ~15) | KIND.ordinate
    return ordinate.call(this, filer)
  }
}
