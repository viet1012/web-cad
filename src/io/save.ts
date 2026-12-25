import { AcApDocManager } from '@mlightcad/cad-simple-viewer'

import { ElNotification } from 'element-plus'

import { cleanDxf, dxfToDwg, verifyDwg } from './cadWorker'
import { describe } from './census'
import { currentTrack, markSaved } from './autosave'
import { untilIdle } from '../perf/idle'
import { settleSolids } from '../solid/settle'
import { exportAtOnce, exportDxf, StaleExport } from './exportDxf'

export interface SaveFormat {
  id: string
  ext: 'dwg' | 'dxf'
  version?: string
  label: string
}

export const FORMATS: SaveFormat[] = [
  { id: 'dwg2018', ext: 'dwg', version: 'AC1032', label: 'DWG – AutoCAD 2018 trở lên' },
  { id: 'dwg2013', ext: 'dwg', version: 'AC1027', label: 'DWG – AutoCAD 2013' },
  { id: 'dwg2010', ext: 'dwg', version: 'AC1024', label: 'DWG – AutoCAD 2010' },
  { id: 'dwg2004', ext: 'dwg', version: 'AC1018', label: 'DWG – AutoCAD 2004' },
  { id: 'dwg2000', ext: 'dwg', version: 'AC1015', label: 'DWG – AutoCAD 2000' },
  { id: 'dxf', ext: 'dxf', label: 'DXF' }
]

export const baseName = (name: string) => name.replace(/\.(dwg|dxf)$/i, '').trim() || 'ban-ve'

let userExports = 0
let turn = 0

/** Người dùng đang chờ một lần xuất; việc nền phải nhường. */
export const isExporting = () => userExports > 0

interface Snapshot {
  dxf: Blob
  track: ReturnType<typeof currentTrack>
  version?: number
}

/** Nội dung bản vẽ đang mở. Bản vẽ bị sửa giữa chừng thì làm lại. */
async function snapshot(): Promise<Snapshot> {
  const db = AcApDocManager.instance.curDocument.database
  const track = currentTrack()
  turn++
  userExports++
  try {
    await settleSolids(db)
    for (let i = 0; i < 3; i++) {
      const version = track?.version
      try {
        const dxf = await exportDxf(db, { isStale: () => currentTrack() !== track || track?.version !== version })
        return { dxf, track, version }
      } catch (error) {
        if (!(error instanceof StaleExport)) throw error
        if (currentTrack() !== track) throw new Error('Bản vẽ khác vừa được mở trong lúc đang xuất. Hãy thử lại.')
      }
    }
    // Đang bị sửa liên tục: xuất liền một mạch cho chắc.
    return { dxf: exportAtOnce(db), track, version: track?.version }
  } finally {
    userExports--
  }
}
export const currentDxf = async () => (await snapshot()).dxf

/** Xuất ở chế độ nền: tạm dừng khi người dùng đang thao tác, bỏ dở khi họ sửa bản vẽ hoặc cần lưu. */
export async function backgroundDxf(changed: () => boolean, options: { gentle?: boolean; urgent?: () => boolean } = {}): Promise<Blob> {
  const mine = ++turn
  const isStale = () => mine !== turn || changed()
  const rest = () => untilIdle(() => isStale() || !!options.urgent?.())
  const db = AcApDocManager.instance.curDocument.database
  await settleSolids(db)
  return exportDxf(db, { gentle: options.gentle, isStale, rest })
}

async function exportFile(format: SaveFormat) {
  const shot = await snapshot()
  const bytes = format.ext === 'dwg' ? await dxfToDwg(shot.dxf, format.version!) : await cleanDxf(shot.dxf)
  return { ...shot, bytes }
}

/** Mở lại DWG vừa ghi (ở nền) để chắc rằng không có đối tượng nào bị rơi. */
async function checkWritten(name: string, format: SaveFormat, dxf: Blob, bytes: ArrayBuffer) {
  if (format.ext !== 'dwg') return
  let message = ''
  try {
    const lost = await verifyDwg(dxf, new Blob([bytes]), format.version!)
    if (Object.keys(lost).length) message = `File thiếu: ${describe(lost)}. Hãy lưu thêm một bản DXF, và giữ file gốc (tab History).`
  } catch (error) {
    console.error(error)
    message = 'Không mở lại được file vừa ghi để kiểm tra. Hãy lưu thêm một bản DXF cho chắc.'
  }
  if (message) ElNotification({ type: 'warning', title: `Kiểm tra ${name}`, message, duration: 0 })
}

interface WritableHandle {
  name: string
  createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }>
}
type Picker = (o: unknown) => Promise<WritableHandle>

/** File đang lưu vào, chỉ có sau khi người dùng tự chọn nơi lưu. Không bao giờ tự ghi đè bản gốc. */
let target: { handle: WritableHandle; format: SaveFormat; track: unknown } | undefined

export const hasTarget = () => !!target && target.track === currentTrack()

export async function saveAgain(): Promise<boolean> {
  if (!target || !hasTarget()) return false
  await writeTo(target.handle, target.format)
  return true
}

async function writeTo(handle: WritableHandle, format: SaveFormat) {
  const { bytes, ...shot } = await exportFile(format)
  const writer = await handle.createWritable()
  await writer.write(new Blob([bytes]))
  await writer.close()
  markSaved(handle.name, shot)
  void checkWritten(handle.name, format, shot.dxf, bytes)
  return shot.track
}

export async function saveAs(name: string, format: SaveFormat): Promise<string | undefined> {
  const fileName = `${baseName(name)}.${format.ext}`
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (picker && window.isSecureContext) {
    try {
      const handle = await picker({
        suggestedName: fileName,
        types: [{ description: format.label, accept: { 'application/octet-stream': [`.${format.ext}`] } }]
      })
      const track = await writeTo(handle, format)
      target = { handle, format, track }
      return handle.name
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') return undefined
      if ((error as DOMException).name !== 'SecurityError') throw error
    }
  }
  const { bytes, ...shot } = await exportFile(format)
  download(bytes, fileName)
  markSaved(fileName, shot)
  void checkWritten(fileName, format, shot.dxf, bytes)
  return fileName
}

export function download(data: ArrayBuffer | string, fileName: string) {
  const url = URL.createObjectURL(new Blob([data]))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
