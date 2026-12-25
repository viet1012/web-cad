import { AcDbBlockReference, type AcDbDxfFiler, AcDbTable, AcGeVector3d } from '@mlightcad/data-model'

/** Đối tượng TABLE không có tỉ lệ, chỉ block mới có. */
const isStretched = ({ scaleFactors: s }: AcDbTable) => [s.x, s.y, s.z].some(v => Math.abs(v - 1) > 1e-9)

let done = false

/**
 * TABLE trong DWG lưu hướng bằng một véc-tơ, còn thư viện dùng góc xoay và tỉ lệ của block nên bị mất khi lưu.
 *  - Bảng xoay: đổi qua lại giữa góc và véc-tơ.
 *  - Bảng bị phóng to, kéo giãn hay lật: ghi thành block để hình dáng không đổi.
 */
export function installTableDxf() {
  if (done) return
  done = true
  const proto = AcDbTable.prototype
  const { dxfOutFields, dxfInFields } = proto

  Object.defineProperty(proto, 'dxfTypeName', {
    configurable: true,
    get(this: AcDbTable) {
      return isStretched(this) && this.blockTableRecord ? 'INSERT' : 'ACAD_TABLE'
    }
  })
  proto.dxfOutFields = function (this: AcDbTable, filer: AcDbDxfFiler) {
    if (this.dxfTypeName === 'INSERT') {
      AcDbBlockReference.prototype.dxfOutFields.call(this, filer)
      return this
    }
    const before = this.horizontalDirection
    this.horizontalDirection = new AcGeVector3d(Math.cos(this.rotation), Math.sin(this.rotation), 0)
    try {
      return dxfOutFields.call(this, filer) as typeof this
    } finally {
      this.horizontalDirection = before
    }
  }
  proto.dxfInFields = function (this: AcDbTable, filer: AcDbDxfFiler) {
    dxfInFields.call(this, filer)
    const d = this.horizontalDirection
    if (d && !this.rotation && (d.x || d.y)) this.rotation = Math.atan2(d.y, d.x)
    return this
  }
}
