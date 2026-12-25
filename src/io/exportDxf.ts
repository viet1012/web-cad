import { AcDbAssocManager, AcDbDwgVersion, type AcDbDatabase, AcDbDxfFiler, type AcDbEntity } from '@mlightcad/data-model'

/** Bản vẽ bị sửa trong lúc đang xuất, kết quả dở dang phải bỏ. */
export class StaleExport extends Error {}

export interface ExportOptions {
  /** Đúng khi nội dung đã đổi so với lúc bắt đầu. */
  isStale: () => boolean
  /** Chạy nền: nhường máy nhiều hơn cho thao tác của người dùng. */
  gentle?: boolean
  /** Gọi giữa các lát; việc xuất chỉ đi tiếp khi hàm này xong. */
  rest?: () => Promise<void>
}

/** Các bước xuất DXF bên trong thư viện (data-model 1.17.0), vốn chỉ được gọi liền một mạch. */
interface Internals {
  ensureDatabaseDefaults(): void
  planDxfObjectsSection(f: AcDbDxfFiler): Plan
  ensureXDataAppIds(p?: Plan): void
  writeDxfHeaderSection(f: AcDbDxfFiler): void
  writeDxfClassesSection(f: AcDbDxfFiler, p?: Plan): void
  writeDxfTablesSection(f: AcDbDxfFiler, v: AcDbDwgVersion): void
  writeDxfEntity(f: AcDbDxfFiler, e: AcDbEntity): void
  writeDxfObjectsSection(f: AcDbDxfFiler, p?: Plan): void
  writeDxfAcdsDataSection(f: AcDbDxfFiler): void
}
interface Plan {
  writtenObjectIds: Set<string>
  restoreMLeaderRoot?: boolean
}
const STEPS = [
  'ensureDatabaseDefaults', 'planDxfObjectsSection', 'ensureXDataAppIds', 'writeDxfHeaderSection', 'writeDxfClassesSection',
  'writeDxfTablesSection', 'writeDxfEntity', 'writeDxfObjectsSection', 'writeDxfAcdsDataSection'
]

const SLICE = 8
const channel = new MessageChannel()
const waiting: (() => void)[] = []
channel.port1.onmessage = () => waiting.shift()?.()

/** Nhường cho trình duyệt xử lý chuột, phím, vẽ hình. Không dùng hẹn giờ vì bị hãm khi tab ẩn. */
const breathe = (gentle?: boolean) =>
  new Promise<void>(resolve => {
    if (gentle && !document.hidden) {
      setTimeout(resolve, SLICE)
      return
    }
    waiting.push(resolve)
    channel.port2.postMessage(0)
  })

const PRECISION = 6
export const exportAtOnce = (db: AcDbDatabase) => new Blob([db.dxfOut(undefined, PRECISION) as string])

/** Xuất DXF thành từng lát vài mili giây để giao diện không bị đứng. Kết quả giống hệt dxfOut(). */
export async function exportDxf(db: AcDbDatabase, options: ExportOptions): Promise<Blob> {
  const d = db as unknown as Internals & Record<string, unknown>
  const filer = new AcDbDxfFiler({
    database: db,
    precision: PRECISION,
    version: new AcDbDwgVersion(db.version.name),
    outputFormat: 'ascii'
  })
  const lines = (filer as unknown as { _lines?: string[] })._lines
  // Nâng cấp thư viện mà cấu trúc bên trong đổi thì quay về cách xuất thông thường.
  if (!Array.isArray(lines) || STEPS.some(s => typeof d[s] !== 'function')) return exportAtOnce(db)

  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const take = () => {
    if (lines.length) parts.push(encoder.encode(lines.join('\n') + '\n'))
    lines.length = 0
  }
  let started = performance.now()
  const pause = async () => {
    take()
    await breathe(options.gentle)
    await options.rest?.()
    if (options.isStale()) throw new StaleExport()
    started = performance.now()
  }
  const writeAll = async (entities: Iterable<AcDbEntity>) => {
    for (const entity of entities) {
      d.writeDxfEntity(filer, entity)
      if (performance.now() - started > SLICE) await pause()
    }
  }

  let plan: Plan | undefined
  let finished = false
  try {
    d.ensureDatabaseDefaults()
    filer.acisDataRecords = []
    AcDbAssocManager.linkLoadedObjects(db)
    plan = filer.capabilities.supportsObjectsSection ? d.planDxfObjectsSection(filer) : undefined
    filer.writtenObjectIds = plan?.writtenObjectIds ?? new Set()
    d.ensureXDataAppIds(plan)
    d.writeDxfHeaderSection(filer)
    // Phần đầu phải giữ lại vì $HANDSEED chỉ biết được sau khi ghi xong hết.
    const head = lines.slice()
    lines.length = 0

    d.writeDxfClassesSection(filer, plan)
    d.writeDxfTablesSection(filer, new AcDbDwgVersion(db.version.name))
    await pause()

    filer.startSection('BLOCKS')
    for (const block of db.tables.blockTable.newIterator()) {
      block.dxfOutBlockBegin(filer)
      if (!block.isModelSapce && !block.isPaperSapce) await writeAll(block.newIterator())
      block.dxfOutBlockEnd(filer)
      if (performance.now() - started > SLICE) await pause()
    }
    filer.endSection()

    filer.startSection('ENTITIES')
    for (const block of db.tables.blockTable.newIterator()) {
      if (block.isModelSapce || block.isPaperSapce) await writeAll(block.newIterator())
    }
    filer.endSection()
    await pause()

    d.writeDxfObjectsSection(filer, plan)
    finished = true
    d.writeDxfAcdsDataSection(filer)
    filer.writeStart('EOF')
    take()

    lines.push(...head)
    filer.finalizeHandseed()
    parts.unshift(encoder.encode(lines.join('\n') + '\n'))
    return new Blob(parts as BlobPart[])
  } finally {
    if (!finished && plan?.restoreMLeaderRoot) db.objects.dictionary.setAt('ACAD_MLEADERSTYLE', db.objects.mleaderStyle)
  }
}
