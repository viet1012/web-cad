/** Đếm đối tượng theo loại để biết có gì rơi mất qua một chặng đọc hoặc ghi. */
export type Census = Record<string, number>

/** Phần nối tiếp của đối tượng khác hoặc mốc cấu trúc. */
const SKIP = new Set(['SECTION', 'ENDSEC', 'BLOCK', 'ENDBLK', 'VERTEX', 'SEQEND', 'EOF'])

/** Cùng một thứ nhưng các bộ đọc ghi gọi tên khác nhau. */
function family(type: string) {
  if (type === 'LWPOLYLINE') return 'POLYLINE'
  if (type === 'MLEADER') return 'MULTILEADER'
  if (type === 'OLE2FRAME') return 'OLEFRAME'
  if (type.endsWith('POINTCLOUD')) return 'POINTCLOUD'
  return type.endsWith('DIMENSION') ? 'DIMENSION' : type
}

/** Đọc tới đâu đếm tới đó: file vài trăm MB mà tách sẵn thành mảng dòng thì hết bộ nhớ. */
export async function countEntities(dxf: Blob): Promise<Census> {
  const out: Census = {}
  let section = ''
  let block = ''
  /** Mục vừa mở, đang chờ tên ở mã 2. */
  let naming = ''
  const pair = (code: string, value: string) => {
    if (code === '2' && naming) {
      if (naming === 'SECTION') section = value.trim()
      else block = value
      naming = ''
    }
    if (code !== '0') return
    const type = value.trim()
    naming = type === 'SECTION' || type === 'BLOCK' ? type : ''
    if (type === 'ENDSEC') section = ''
    if (SKIP.has(type)) return
    // Nội dung block ẩn (*D, *T, *U) được dựng lại nên số lượng thay đổi là bình thường.
    if (section === 'ENTITIES' || (section === 'BLOCKS' && !block.startsWith('*'))) {
      const name = family(type)
      out[name] = (out[name] ?? 0) + 1
    }
  }

  const reader = dxf.stream().getReader()
  // Chỉ quan tâm tên loại và tên block bắt đầu bằng *, đều là ASCII, nên không cần đúng bảng mã.
  const decoder = new TextDecoder('latin1')
  let rest = ''
  let code: string | undefined
  for (;;) {
    const { done, value } = await reader.read()
    const text = done ? rest + '\n' : rest + decoder.decode(value, { stream: true })
    let from = 0
    for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', from)) {
      if (code === undefined) code = text.slice(from, end).trim()
      else {
        if (code === '0' || code === '2') pair(code, text.slice(from, end).replace(/\r$/, ''))
        code = undefined
      }
      from = end + 1
    }
    if (done) return out
    rest = text.slice(from)
  }
}

/** Những loại bị hụt và hụt bao nhiêu. */
export function missing(before: Census, after: Census): Census {
  const out: Census = {}
  for (const [type, n] of Object.entries(before)) {
    const lost = n - (after[type] ?? 0)
    if (lost > 0) out[type] = lost
  }
  return out
}

export const describe = (lost: Census) =>
  Object.entries(lost)
    .sort((a, b) => b[1] - a[1])
    .map(([type, n]) => `${type} (${n})`)
    .join(', ')
