import { Lines } from './lines.ts'

const FLUSH = 1 << 16

/**
 * Làm sạch DXF do bộ lõi xuất ra để phần mềm khác đọc được:
 *  - bỏ biến header không có giá trị ($UCSBASE, $UCSNAME...) làm hỏng cặp mã/giá trị;
 *  - đổi $DWGCODEPAGE "UTF-8" (không phải mã hợp lệ) thành ANSI_1252;
 *  - bỏ mã 440 = 255 (độ trong suốt không hợp lệ, tương đương ByLayer);
 *  - bật cờ "có trọng số" cho spline có trọng số khác nhau; thiếu cờ này thì bộ ghi DWG bỏ trọng số, hình bị méo.
 * Nếu nội dung sắp được ghi thành DWG (`dwg` = mã phiên bản) thì chỉnh thêm phần bảng:
 *  - nối chữ dài trong ô thành một dòng, vì bộ ghi DWG chỉ lấy khúc cuối;
 *  - DWG 2000 chưa có đối tượng TABLE nên ghi bảng thành block, hình dáng không đổi.
 */
export function fixDxf(input: string | Uint8Array, { dwg = '' } = {}): string {
  const text = typeof input === 'string' ? input : new TextDecoder().decode(input)
  const lines = new Lines(text)
  let done = ''
  let out: string[] = []
  let inHeader = false
  let subclass = ''
  let cell = ''
  /** Vị trí ô cờ của spline đang đọc, và trọng số đầu tiên của nó. */
  let flags = -1
  let weight: number | undefined
  const flatten = dwg === 'AC1015'
  for (;;) {
    const code = lines.next()?.trim()
    const value = lines.next()
    if (code === undefined || value === undefined) break
    if (out.length > FLUSH && subclass !== 'AcDbSpline') {
      done += out.join('\r\n') + '\r\n'
      out = []
    }
    if (code === '2' && value === 'HEADER') inHeader = true
    if (code === '0') {
      if (value === 'ENDSEC') inHeader = false
      subclass = ''
    }
    if (code === '100') subclass = value
    if (flatten && code === '0' && value === 'ACAD_TABLE') {
      out.push(code, 'INSERT')
      continue
    }
    if (inHeader && code === '9') {
      const next = lines.peek(0)?.trim()
      if (next === '9' || next === '0') continue
      if (value === '$DWGCODEPAGE' && /^utf-?8$/i.test(lines.peek(1) ?? '')) {
        out.push('9', value, '3', 'ANSI_1252')
        lines.next()
        lines.next()
        continue
      }
    }
    if (code === '440' && value.trim() === '255' && subclass === 'AcDbEntity') {
      continue
    }
    if (subclass === 'AcDbSpline') {
      if (code === '70') [flags, weight] = [out.length + 1, undefined]
      if (code === '41') {
        weight ??= Number(value)
        if (Math.abs(Number(value) - weight) > 1e-12 * Math.abs(weight)) out[flags] = String(Number(out[flags]) | 4)
      }
    }
    if (dwg && subclass === 'AcDbTable') {
      if (flatten) {
        continue
      }
      // Khúc giữa: 303 (đời 2007 trở lên) hoặc 2 (đời cũ). Khúc cuối: 302 hoặc 1.
      if (code === '303' || code === '2') {
        cell += value
        continue
      }
      if (cell && (code === '302' || code === '1')) {
        out.push(code, cell + value)
        cell = ''
        continue
      }
    }
    out.push(code, value)
  }
  return done + (out.length || !done ? out.join('\r\n') + '\r\n' : '')
}
