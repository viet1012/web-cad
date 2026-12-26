import {
  AcDbDatabase,
  AcDbDatabaseConverter,
  AcDbDatabaseConverterManager,
  AcDbFileType
} from '@mlightcad/data-model'

import { dwgToDxf } from './cadWorker'
import { noteDxf } from './source'
import { padUnicode, withEncoding } from './unicode'

/** Mở DWG: đổi sang DXF trong worker (acadrust, MPL-2.0) rồi đọc bằng bộ đọc DXF có sẵn. */
class DwgConverter extends AcDbDatabaseConverter<null> {
  constructor() {
    super({ useWorker: false })
  }

  override async read(
    data: ArrayBuffer,
    db: AcDbDatabase,
    options: Parameters<AcDbDatabaseConverter['read']>[2]
  ) {
    const dxf = await dwgToDxf(data)
    noteDxf(db, dxf)
    const reader = AcDbDatabaseConverterManager.instance.get(AcDbFileType.DXF)
    if (!reader) throw new Error('Thiếu bộ đọc DXF')
    // DWG 2000, 2004 cho ra DXF mã ANSI, đời sau là UTF-8. Bộ đọc tự nhận ra, ép một mã thì hỏng chữ có dấu.
    const text = padUnicode(dxf)
    await reader.read(text, db, withEncoding(text, { ...options, encoding: undefined }))
  }
}

let done = false
export function registerDwgConverter() {
  if (done) return
  done = true
  AcDbDatabaseConverterManager.instance.register(AcDbFileType.DWG, new DwgConverter())
}
