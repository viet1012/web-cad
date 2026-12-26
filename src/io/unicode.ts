const isHex = (b: number) => (b >= 48 && b <= 57) || (b >= 65 && b <= 70) || (b >= 97 && b <= 102)
const ZERO = 48

/**
 * DXF đời cũ (2000, 2004) ghi chữ có dấu là \U+ kèm đúng 4 chữ số hex. Bộ đọc của thư viện nhận tới 8 chữ số
 * nên nuốt cả chữ đứng sau: "giữa" = gi\U+1EEFa bị đọc thành gi + U+1EEFA. Đệm cho đủ 8 chữ số thì hết mơ hồ.
 */
export function padUnicode(data: ArrayBuffer): ArrayBuffer {
  const src = new Uint8Array(data)
  const at: number[] = []
  for (let i = src.indexOf(92); i >= 0; i = src.indexOf(92, i + 1)) {
    if ((src[i + 1] !== 85 && src[i + 1] !== 117) || src[i + 2] !== 43) continue
    const digits = src.subarray(i + 3, i + 11)
    let n = 0
    while (n < digits.length && isHex(digits[n])) n++
    // Dạng 8 chữ số do chính thư viện ghi cho ký tự ngoài mặt phẳng cơ bản, ví dụ \U+0001F600.
    const full = n === 8 && digits[0] === ZERO && digits[1] === ZERO && digits[2] <= ZERO + 1
    if (n > 4 && !full) at.push(i + 3)
  }
  if (!at.length) return data
  const out = new Uint8Array(src.length + at.length * 4)
  let from = 0
  let to = 0
  for (const i of at) {
    out.set(src.subarray(from, i), to)
    to += i - from
    out.fill(ZERO, to, to + 4)
    to += 4
    from = i
  }
  out.set(src.subarray(from), to)
  return out.buffer
}

/** Bộ ghi DWG chỉ hiểu mã 4 chữ số, nên ký tự ngoài mặt phẳng cơ bản phải tách thành hai mã. */
export const splitUnicode = (text: string) =>
  text.replace(/\\U\+00(0[1-9A-F]|10)([0-9A-F]{4})/gi, (_, hi: string, lo: string) =>
    [...String.fromCodePoint(parseInt(hi + lo, 16)).split('')].map(c => `\\U+${c.charCodeAt(0).toString(16).toUpperCase()}`).join('')
  )

const PIECE = 1 << 24

/**
 * File chắc chắn là UTF-8. Thư viện tự dò bằng JavaScript hai lượt trên từng byte, mất vài giây với file vài trăm MB;
 * bộ giải mã sẵn có của trình duyệt làm việc này nhanh hơn nhiều. Có ký tự thay thế thì để thư viện quyết định.
 */
export function isPlainUtf8(data: ArrayBuffer): boolean {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    for (let at = 0; at < data.byteLength; at += PIECE) {
      const piece = new Uint8Array(data, at, Math.min(PIECE, data.byteLength - at))
      if (decoder.decode(piece, { stream: at + PIECE < data.byteLength }).includes('\uFFFD')) return false
    }
    return true
  } catch {
    return false
  }
}

const BINARY = 'AutoCAD Binary DXF'

/** Báo trước mã chữ cho bộ đọc khi đã chắc là UTF-8, còn lại (ANSI, DXF nhị phân) để bộ đọc tự dò như cũ. */
export function withEncoding<T extends { encoding?: string }>(data: ArrayBuffer, options: T): T {
  if (options.encoding || String.fromCharCode(...new Uint8Array(data, 0, Math.min(BINARY.length, data.byteLength))) === BINARY) return options
  return isPlainUtf8(data) ? { ...options, encoding: 'utf-8' } : options
}
