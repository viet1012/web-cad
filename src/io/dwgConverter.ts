import {
  AcDbDatabase,
  AcDbDatabaseConverter,
  AcDbDatabaseConverterManager,
  AcDbFileType
} from '@mlightcad/data-model'

import { dwgToDxf } from './cadWorker'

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
    const reader = AcDbDatabaseConverterManager.instance.get(AcDbFileType.DXF)
    if (!reader) throw new Error('Thiếu bộ đọc DXF')
    await reader.read(dxf, db, { ...options, encoding: 'utf-8' })
  }
}

let done = false
export function registerDwgConverter() {
  if (done) return
  done = true
  AcDbDatabaseConverterManager.instance.register(AcDbFileType.DWG, new DwgConverter())
}
