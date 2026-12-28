/**
 * Máy scan ghi độ phân giải vào đầu file TIFF. Phần mềm sửa ảnh hay ghi đè thành 96 (độ phân giải màn hình),
 * làm tờ A4 thành to gấp đôi và mọi số đo trên bản vẽ sai theo.
 */

const LONG = [297, 420, 594, 841, 1189]
const SCANNERS = [200, 300, 400, 600, 150, 240]

/** Khổ giấy A khớp với ảnh khi quét ở độ phân giải này. */
const fits = (long: number, short: number, dpi: number) => LONG.some(l => Math.abs((long / dpi) * 25.4 - l) < 0.015 * l && Math.abs((short / dpi) * 25.4 - l / Math.SQRT2) < 0.02 * l)

/** Độ phân giải đúng, khi số ghi trong file không hợp lý. */
export function realDpi(width: number, height: number, tagged: number) {
  if (tagged > 100) return
  const [long, short] = [Math.max(width, height), Math.min(width, height)]
  if (tagged > 0 && fits(long, short, tagged)) return
  return SCANNERS.find(dpi => fits(long, short, dpi))
}

/** Sửa độ phân giải trong file TIFF nếu nó ghi sai. Trả về bản sửa, hoặc undefined nếu không cần. */
export function fixTiffDpi(bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (v.byteLength < 8) return
  const little = v.getUint16(0) === 0x4949
  if ((!little && v.getUint16(0) !== 0x4d4d) || v.getUint16(2, little) !== 42) return
  const edits: [number, number][] = []
  const seen = new Set<number>()
  try {
    for (let at = v.getUint32(4, little); at && !seen.has(at); ) {
      seen.add(at)
      const tags = new Map<number, number>()
      const count = v.getUint16(at, little)
      for (let i = 0; i < count; i++) {
        const e = at + 2 + 12 * i
        const type = v.getUint16(e + 2, little)
        tags.set(v.getUint16(e, little), type === 3 ? v.getUint16(e + 8, little) : v.getUint32(e + 8, little))
      }
      const [width, height, x, y] = [256, 257, 282, 283].map(t => tags.get(t))
      if (width && height && x && y) {
        const unit = tags.get(296) ?? 2
        const tagged = (v.getUint32(x, little) / (v.getUint32(x + 4, little) || 1)) * (unit === 3 ? 2.54 : 1)
        const dpi = realDpi(width, height, unit === 1 ? 0 : tagged)
        if (dpi && unit !== 1) for (const spot of [x, y]) edits.push([spot, unit === 3 ? dpi / 2.54 : dpi])
      }
      at = v.getUint32(at + 2 + 12 * count, little)
    }
    if (!edits.length) return
    const out = new Uint8Array(bytes)
    const w = new DataView(out.buffer)
    for (const [spot, value] of edits) {
      w.setUint32(spot, Math.round(value * 1000), little)
      w.setUint32(spot + 4, 1000, little)
    }
    return out
  } catch {
    // Đầu file lạ: để dịch vụ tự xử lý như trước.
    return
  }
}
