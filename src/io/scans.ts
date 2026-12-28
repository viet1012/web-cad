import { tx } from './db'
import type { Picture } from './pdf2cad'
import type { Matrix } from './scanAlign'

/** Ảnh trang gốc của một bản vẽ chuyển từ PDF, ảnh scan. Giữ lại để hôm khác mở bản vẽ vẫn soát tiếp được. */
export interface Scan {
  drawing: string
  time: number
  picture: Picture
  /** Từ toạ độ bản vẽ sang điểm ảnh. */
  matrix: Matrix
  sure: boolean
  /** Chữ máy đọc lệch với hình, kèm số đo được. */
  measured: Record<string, string>
}

/** Mỗi ảnh nặng vài MB. */
const KEEP = 15

export const scanOf = (drawing: string) => tx<Scan | undefined>('scans', 'readonly', s => s('scans').get(drawing))

export async function keepScan(scan: Scan) {
  await tx('scans', 'readwrite', s => s('scans').put(scan))
  const all = await tx<Scan[]>('scans', 'readonly', s => s('scans').getAll())
  for (const old of all.sort((a, b) => b.time - a.time).slice(KEEP)) await tx('scans', 'readwrite', s => s('scans').delete(old.drawing))
}
