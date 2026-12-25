/**
 * Làm sạch DXF do bộ lõi xuất ra để phần mềm khác đọc được:
 *  - bỏ biến header không có giá trị ($UCSBASE, $UCSNAME...) làm hỏng cặp mã/giá trị;
 *  - đổi $DWGCODEPAGE "UTF-8" (không phải mã hợp lệ) thành ANSI_1252;
 *  - bỏ mã 440 = 255 (độ trong suốt không hợp lệ, tương đương ByLayer).
 */
export function fixDxf(input: string | Uint8Array): string {
  const text = typeof input === 'string' ? input : new TextDecoder().decode(input)
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  let i = 0
  let inHeader = false
  let subclass = ''
  while (i + 1 < lines.length) {
    const code = lines[i].trim()
    const value = lines[i + 1]
    if (code === '2' && value === 'HEADER') inHeader = true
    if (code === '0') {
      if (value === 'ENDSEC') inHeader = false
      subclass = ''
    }
    if (code === '100') subclass = value
    if (inHeader && code === '9') {
      const next = lines[i + 2]?.trim()
      if (next === '9' || next === '0') {
        i += 2
        continue
      }
      if (value === '$DWGCODEPAGE' && /^utf-?8$/i.test(lines[i + 3] ?? '')) {
        out.push('9', value, '3', 'ANSI_1252')
        i += 4
        continue
      }
    }
    if (code === '440' && value.trim() === '255' && subclass === 'AcDbEntity') {
      i += 2
      continue
    }
    out.push(code, value)
    i += 2
  }
  return out.join('\r\n') + '\r\n'
}
