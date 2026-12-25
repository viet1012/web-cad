import { Lines } from '../io/lines.ts'
import { readAcis } from './acisRead.ts'
import { writeSab, writeSat } from './acisWrite.ts'

const TYPES = new Set(['3DSOLID', 'REGION', 'BODY'])
/** Chữ SAT trong DXF được đảo mã: ký tự c thành 159 - c, riêng dấu cách giữ nguyên. Phép đảo tự nghịch. */
const cipher = (s: string) => s.replace(/[!-~]/g, c => String.fromCharCode(159 - c.charCodeAt(0)))
const EOL = '\r\n'
const CHUNK = 254

function satLines(sat: string) {
  const out: string[] = []
  for (const line of sat.split(/\r?\n/)) {
    if (!line) continue
    // Dấu ^ phải viết thành "^ " để không bị hiểu là ký tự điều khiển.
    const coded = cipher(line).replace(/\^/g, '^ ')
    for (let i = 0; i < coded.length; i += CHUNK) {
      const end = i + CHUNK >= coded.length
      out.push(end ? '  1' : '  3', coded.slice(i, i + CHUNK))
    }
  }
  return out
}

const hex = (bytes: Uint8Array) => {
  let s = ''
  for (const b of bytes) s += (b < 16 ? '0' : '') + b.toString(16)
  return s.toUpperCase()
}
function unhex(s: string) {
  const out = new Uint8Array(s.length >> 1)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** Bản ghi nhị phân của từng khối, theo mã số đối tượng. */
function readRecords(section: string) {
  const found = new Map<string, Uint8Array>()
  const lines = new Lines(section)
  let handle = ''
  let data = ''
  let solid = false
  const keep = () => {
    if (handle && solid && data) found.set(handle, unhex(data))
    handle = data = ''
    solid = false
  }
  for (;;) {
    const code = lines.next()?.trim()
    const value = lines.next()
    if (code === undefined || value === undefined) break
    if (code === '0') keep()
    else if (code === '320') handle = value.trim().toUpperCase()
    else if (code === '2' && value === 'ASM_Data') solid = true
    else if (code === '310' && solid) data += value.trim()
  }
  keep()
  return found
}

function writeRecord(handle: string, bytes: Uint8Array) {
  const out = ['  0', 'ACDSRECORD', ' 90', '1', '  2', 'AcDbDs::ID', '280', '10', '320', handle, '  2', 'ASM_Data', '280', '15', ' 94', String(bytes.length)]
  const text = hex(bytes)
  for (let i = 0; i < text.length; i += CHUNK) out.push('310', text.slice(i, i + CHUNK))
  return out.join(EOL) + EOL
}

const pair = (code: number, value: string | number) => `${String(code).padStart(3)}${EOL}${value}${EOL}`
const SCHEMAS = (() => {
  const named = (i: number, name: string, props: string) => pair(0, 'ACDSSCHEMA') + pair(90, i) + pair(1, name) + props
  const prop = (name: string, type: number, flags: number) => pair(2, name) + pair(280, type) + pair(91, flags)
  const attached = (i: number) =>
    [[2, 'AcDbDs::TreatedAsObjectData'], [3, 'AcDbDs::Legacy']].map(([k, n]) => pair(101, 'ACDSRECORD') + pair(95, i) + pair(90, k) + pair(2, n) + pair(280, 1) + pair(291, 1)).join('') +
    pair(101, 'ACDSRECORD') + pair(1, 'AcDbDs::ID') + pair(90, 4) + pair(2, 'AcDs:Indexable') + pair(280, 1) + pair(291, 1) +
    pair(101, 'ACDSRECORD') + pair(1, 'AcDbDs::ID') + pair(90, 5) + pair(2, 'AcDbDs::HandleAttribute') + pair(280, 7) + pair(282, 1)
  return (
    pair(0, 'SECTION') + pair(2, 'ACDSDATA') + pair(70, 2) + pair(71, 2) +
    named(0, 'AcDb_Thumbnail_Schema', prop('AcDbDs::ID', 10, 8) + prop('Thumbnail_Data', 15, 0) + attached(0)) +
    named(1, 'AcDb3DSolid_ASM_Data', prop('AcDbDs::ID', 10, 8) + prop('ASM_Data', 15, 0) + attached(1)) +
    named(2, 'AcDbDs::TreatedAsObjectDataSchema', prop('AcDbDs::TreatedAsObjectData', 1, 0)) +
    named(3, 'AcDbDs::LegacySchema', prop('AcDbDs::Legacy', 1, 0)) +
    named(4, 'AcDbDs::IndexedPropertySchema', prop('AcDs:Indexable', 1, 0)) +
    named(5, 'AcDbDs::HandleAttributeSchema', prop('AcDbDs::HandleAttribute', 7, 1) + pair(284, 1))
  )
})()

const attempt = <T>(f: () => T): T | undefined => {
  try {
    return f()
  } catch {
    // Khối có thành phần chưa hỗ trợ: giữ nguyên dữ liệu gốc.
    return undefined
  }
}

/**
 * Đổi dữ liệu khối 3D cho đúng đời DWG sắp ghi.
 *  - DWG 2000 tới 2010 chỉ có chỗ cho dạng chữ, và phần mềm đời đó chỉ hiểu ACIS 4.0.
 *  - DWG 2013 trở đi dùng dạng nhị phân, để ở phần ACDSDATA.
 */
export function convertSolids(text: string, dwg: string): string {
  if (!/^[ \t]*0[ \t]*\r?\n(3DSOLID|REGION|BODY)[ \t]*\r?$/m.test(text)) return text
  const binary = dwg >= 'AC1027'
  const mark = /(?:^|\n)[ \t]*0[ \t]*\r?\nSECTION[ \t]*\r?\n[ \t]*2[ \t]*\r?\nACDSDATA[ \t]*\r?\n/g
  // Phần này luôn nằm cuối file; tìm từ phần OBJECTS để khỏi dò hết file lớn hai lần.
  mark.lastIndex = Math.max(0, text.lastIndexOf('\nOBJECTS') - 200)
  const start = mark.exec(text)
  const head = start ? text.slice(0, start.index + (start[0][0] === '\n' ? 1 : 0)) : text
  const tail = start ? text.slice(head.length) : ''
  const records = readRecords(tail)
  if (!binary && !records.size) return text

  let done = ''
  let out: string[] = []
  const added: string[] = []
  const lines = new Lines(head)
  const flush = () => {
    if (out.length) done += out.join(EOL) + EOL
    out = []
  }
  for (;;) {
    const code = lines.next()
    const value = lines.next()
    if (code === undefined || value === undefined) break
    if (code.trim() !== '0' || !TYPES.has(value.trim())) {
      if (!start && code.trim() === '0' && value.trim() === 'EOF') break
      out.push(code, value)
      if (out.length > 1 << 16) flush()
      continue
    }
    const entity = [code, value]
    while (lines.peek(0) !== undefined && lines.peek(0)!.trim() !== '0') entity.push(lines.next()!, lines.next() ?? '')
    const handle = entity.find((_, i) => i % 2 === 1 && entity[i - 1].trim() === '5')?.trim().toUpperCase() ?? ''
    out.push(...(binary ? toBinary(entity, handle) : toText(entity, handle)))
  }
  flush()

  function toText(entity: string[], handle: string): string[] {
    const bytes = records.get(handle)
    const sat = bytes && attempt(() => writeSat(readAcis(bytes)))
    if (!sat) return entity
    records.delete(handle)
    const kept: string[] = []
    let inside = false
    for (let i = 0; i < entity.length; i += 2) {
      const code = entity[i].trim()
      if (code === '100') inside = entity[i + 1].trim() === 'AcDbModelerGeometry'
      if (inside && code !== '100') continue
      kept.push(entity[i], entity[i + 1])
      if (inside) for (const l of ['70', '1', ...satLines(sat)]) kept.push(l)
    }
    return kept
  }

  function toBinary(entity: string[], handle: string): string[] {
    if (records.has(handle)) return entity
    let sat = ''
    let part = ''
    const kept: string[] = []
    let inside = false
    for (let i = 0; i < entity.length; i += 2) {
      const code = entity[i].trim()
      if (code === '100') inside = /^AcDb(ModelerGeometry|3dSolid|Region|Body)$/.test(entity[i + 1].trim())
      if (inside && (code === '1' || code === '3')) {
        part += entity[i + 1]
        if (code === '1') {
          sat += cipher(part.replace(/\^ /g, '^')) + '\n'
          part = ''
        }
        continue
      }
      kept.push(entity[i], entity[i + 1])
    }
    const bytes = sat && handle && attempt(() => writeSab(readAcis(sat)))
    if (!bytes) return entity
    added.push(writeRecord(handle, bytes))
    return kept
  }

  // Bản ghi còn lại là khối chưa đổi được (hoặc ảnh thu nhỏ): giữ nguyên.
  const end = pair(0, 'ENDSEC') + pair(0, 'EOF')
  if (!binary) return done + (records.size ? SCHEMAS + [...records].map(([h, b]) => writeRecord(h, b)).join('') + pair(0, 'ENDSEC') : '') + pair(0, 'EOF')
  if (!added.length) return text
  if (!start) return done + SCHEMAS + added.join('') + end
  const close = tail.search(/[ \t]*0[ \t]*\r?\nENDSEC[ \t]*(\r?\n|$)/)
  return close < 0 ? text : done + tail.slice(0, close) + added.join('') + tail.slice(close)
}
