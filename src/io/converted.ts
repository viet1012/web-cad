import type { AcDbDatabase, AcDbDictionary, AcDbObject } from '@mlightcad/data-model'

/** pdf2cad luôn tạo đủ các layer này; bản vẽ khác hầu như không bao giờ có. */
const LAYERS = ['TEXT_OCR', 'TEXT_CHECK', 'TEXT_GLYPH']
/** Lúc pdf2cad xong đợt sửa lớn cho bản scan: nét đứt, vòng tròn gãy, chữ dính nhau, rãnh chữ V, vát góc, khung tên bị mộc đè. File tạo trước đó nên chuyển lại. */
const BETTER = Date.parse('2026-12-31T06:00:00Z')

/** Lúc pdf2cad tạo bản vẽ này; undefined khi bản vẽ không phải do pdf2cad chuyển. Dấu này còn nguyên khi lưu lại thành DXF hay DWG. */
export function convertedAt(db: AcDbDatabase): Date | undefined {
  if (!LAYERS.every(name => db.tables.layerTable.getAt(name))) return undefined
  const meta = (db.objects.dictionary as unknown as AcDbDictionary<AcDbObject>).getAt('EZDXF_META') as AcDbDictionary<AcDbObject> | undefined
  const mark = (meta?.getAt?.('CREATED_BY_EZDXF') as { value?: unknown } | undefined)?.value
  const time = Date.parse(String(mark ?? '').split('@')[1]?.trim().replace(/(\.\d{3})\d+/, '$1') ?? '')
  return Number.isNaN(time) ? undefined : new Date(time)
}

export const isOutdated = (at: Date) => at.getTime() < BETTER
