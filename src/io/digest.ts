import { Lines } from './lines.ts'

/** Dấu vân tay của bản vẽ, đủ để biết đối tượng nào thêm, xoá, sửa mà không phải mở lại bản vẽ. */
export interface Digest {
  /** handle -> mã băm, chỉ gồm model space */
  entities: Record<string, number>
  blocks: Record<string, number>
  layers: Record<string, number>
  /** Nội dung các trang layout */
  sheets: number
}

export interface Diff {
  added: number
  removed: number
  changed: number
  /** Tên block có nội dung bên trong thay đổi */
  blocks: string[]
  layers: string[]
  sheets: boolean
}

/** Mã tham chiếu handle, được đánh số lại mỗi lần xuất nên không phản ánh thay đổi thật. */
const isReference = (code: number) => code === 5 || code === 105 || code === 1005 || (code >= 320 && code <= 369) || (code >= 390 && code <= 399)

function mix(hash: number, text: string) {
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return hash
}
const SEED = 2166136261
/** Phần nối tiếp của đối tượng đứng trước, không tính là đối tượng riêng. */
const PARTS = new Set(['VERTEX', 'SEQEND', 'ATTRIB'])

export function digestDxf(dxf: string): Digest {
  const lines = new Lines(dxf)
  const out: Digest = { entities: {}, blocks: {}, layers: {}, sheets: SEED }
  let section = ''
  let table = ''
  let block = ''
  let type = ''
  let hash = SEED
  let handle = ''
  let name = ''
  let paper = false

  const flush = () => {
    if (!type) return
    if (section === 'ENTITIES') {
      if (paper) out.sheets = mix(out.sheets, String(hash))
      else if (handle) out.entities[handle] = hash >>> 0
    } else if (section === 'BLOCKS' && block && type !== 'BLOCK' && type !== 'ENDBLK') {
      if (/^\*paper/i.test(block)) out.sheets = mix(out.sheets, String(hash))
      else if (!block.startsWith('*')) out.blocks[block] = mix(out.blocks[block] ?? SEED, String(hash)) >>> 0
    } else if (section === 'TABLES' && table === 'LAYER' && type === 'LAYER' && name) {
      out.layers[name] = hash >>> 0
    }
    type = ''
  }

  for (;;) {
    const raw = lines.next()
    const value = lines.next()
    if (raw === undefined || value === undefined) break
    const code = Number(raw)
    if (code === 0) {
      if (PARTS.has(value) && type) {
        hash = mix(hash, value)
        continue
      }
      flush()
      if (value === 'SECTION') section = lines.peek(1) ?? ''
      else if (value === 'TABLE') table = lines.peek(1) ?? ''
      else if (value === 'ENDSEC') section = ''
      else if (value === 'ENDBLK') block = ''
      type = value
      hash = mix(SEED, value)
      handle = name = ''
      paper = false
      continue
    }
    if (!type) continue
    if (code === 5 && !handle) handle = value
    if (code === 67 && value.trim() === '1') paper = true
    if (code === 2) {
      if (type === 'BLOCK' && !block) block = value
      if (!name) name = value
      // Tên block ẩn (*D12, *U3) đổi mỗi lần xuất.
      if (value.startsWith('*')) continue
    }
    if (isReference(code)) continue
    hash = mix(mix(hash, raw.trim()), value)
  }
  flush()
  return out
}

function changedKeys(a: Record<string, number>, b: Record<string, number>) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k])
}

export function diffDigests(a: Digest, b: Digest): Diff {
  let added = 0
  let removed = 0
  let changed = 0
  for (const k of changedKeys(a.entities, b.entities)) {
    if (!(k in a.entities)) added++
    else if (!(k in b.entities)) removed++
    else changed++
  }
  return {
    added,
    removed,
    changed,
    // Block mới hoặc bị xoá đã thể hiện qua đối tượng chèn nó; ở đây chỉ nêu block bị sửa bên trong.
    blocks: changedKeys(a.blocks, b.blocks).filter(k => k in a.blocks && k in b.blocks),
    layers: changedKeys(a.layers, b.layers),
    sheets: a.sheets !== b.sheets
  }
}

export const isSame = (d: Diff) => !d.added && !d.removed && !d.changed && !d.blocks.length && !d.layers.length && !d.sheets
