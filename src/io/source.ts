import { AcDbDatabase, AcDbFileType } from '@mlightcad/data-model'

import { keepEmbeddedBlocks } from './embedded'
import { installDimensionDxf } from './dimensions'
import { keepLayerStates } from './layerStates'
import { dropLeftovers } from './leftovers'
import { installOwnerRepair } from './owners'
import { fontsReady, prepareFonts } from './scanFonts'
import { installSplines } from './splines'
import { installTableDxf } from './tableDxf'
import { padUnicode, withEncoding } from './unicode'
import { installSolids } from '../solid/entity'

/** File người dùng vừa mở, giữ lại nguyên vẹn. */
export interface Source {
  data: Blob
  ext: 'dwg' | 'dxf'
  /** Nội dung dạng DXF trước khi đi qua lõi, để đối chiếu xem lõi có bỏ sót gì. */
  dxf?: Blob
}

const sources = new WeakMap<AcDbDatabase, Source>()

export function takeSource(db: AcDbDatabase) {
  const s = sources.get(db)
  sources.delete(db)
  return s
}
export function noteDxf(db: AcDbDatabase, dxf: ArrayBuffer) {
  const s = sources.get(db)
  if (s) s.dxf = new Blob([dxf])
}

let done = false

/** Sửa các lỗi đọc file của thư viện, và (nếu cần) nhớ lại file gốc của mỗi bản vẽ. */
export function installReader({ remember = false } = {}) {
  if (done) return
  done = true
  installOwnerRepair()
  installTableDxf()
  installDimensionDxf()
  installSolids()
  installSplines()
  prepareFonts()
  const read = AcDbDatabase.prototype.read
  AcDbDatabase.prototype.read = async function (this: AcDbDatabase, data, options, type = AcDbFileType.DXF) {
    if (data instanceof ArrayBuffer) {
      if (remember) {
        const blob = new Blob([data])
        sources.set(this, type === AcDbFileType.DWG ? { data: blob, ext: 'dwg' } : { data: blob, ext: 'dxf', dxf: blob })
      }
      if (type === AcDbFileType.DXF) {
        data = padUnicode(data)
        options = withEncoding(data, options ?? {})
      }
    }
    await fontsReady()
    dropLeftovers(this)
    await read.call(this, data, options, type)
    keepEmbeddedBlocks(this)
    keepLayerStates(this)
  }
}
