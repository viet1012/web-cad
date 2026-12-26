import { type AcDbDatabase, AcDbDimStyleTableRecord } from '@mlightcad/data-model'

/**
 * `cad.redraw.draw` tự tạo kiểu kích thước tên REDRAW_<tỷ lệ> nhưng để số có 4 số 0 thừa và chữ đè lên đường kích thước.
 * Tạo trước kiểu cùng tên thì thư viện dùng luôn. Kiểu đã có trong bản vẽ thì không sửa.
 */
export function dimStyle(db: AcDbDatabase | undefined, textHeight: number) {
  const dimscale = textHeight / (AcDbDimStyleTableRecord.DEFAULT_DIM_VALUES.dimtxt || 2.5)
  const name = `REDRAW_${Number(dimscale.toPrecision(4))}`
  if (!db || db.tables.dimStyleTable.has(name)) return
  db.tables.dimStyleTable.add(new AcDbDimStyleTableRecord({ name, dimscale, dimtxsty: 'REDRAW_TEXT', dimdec: 3, dimzin: 8, dimtad: 1, dimexe: 1.25 }))
}
