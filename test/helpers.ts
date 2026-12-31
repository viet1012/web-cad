import { readFileSync } from 'node:fs'

import { AcDbDatabase, acdbHostApplicationServices, AcDbFileType } from '@mlightcad/data-model'

import { dwg_to_dxf, dxf_to_dwg, initSync } from '../src/dwgio/dwgio.js'
import { keepEmbeddedBlocks } from '../src/io/embedded.ts'
import { fixDxf } from '../src/io/fixDxf.ts'
import { keepLayerStates } from '../src/io/layerStates.ts'
import { dropLeftovers } from '../src/io/leftovers.ts'
import { padUnicode, splitUnicode } from '../src/io/unicode.ts'
import { convertSolids } from '../src/solid/dxfPayloads.ts'

const file = (path: string) => readFileSync(new URL(path, import.meta.url))
initSync({ module: file('../src/dwgio/dwgio_bg.wasm') })

export const VERSIONS = ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']

/** `into`: đọc đè lên bản vẽ đang có, như app làm với file đầu tiên. */
export async function open(dxf: string | Uint8Array, into?: AcDbDatabase): Promise<AcDbDatabase> {
  const db = into ?? new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  const bytes = typeof dxf === 'string' ? new TextEncoder().encode(dxf) : dxf
  dropLeftovers(db)
  await db.read(padUnicode(new Uint8Array(bytes).buffer), { readOnly: false } as never, AcDbFileType.DXF)
  keepEmbeddedBlocks(db)
  keepLayerStates(db)
  return db
}
export const blank = () => open(file('../public/cad-data/templates/acadiso.dxf'))
export const toDxf = (db: AcDbDatabase) => db.dxfOut(undefined, 6) as string

/** Đúng đường đi của app: xuất DXF, ghi DWG, rồi mở lại. */
export function throughDwg(dxf: string, version: string) {
  const dwg = dxf_to_dwg(new TextEncoder().encode(splitUnicode(convertSolids(fixDxf(dxf, { dwg: version }), version))), version)
  return dwg_to_dxf(dwg)
}
