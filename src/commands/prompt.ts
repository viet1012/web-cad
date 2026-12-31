import {
  acapActiveSpace,
  type AcApContext,
  AcApDocManager,
  AcEdCommand,
  AcEdOpenMode,
  AcEdPromptDistanceOptions,
  AcEdPromptEntityOptions,
  AcEdPromptIntegerOptions,
  AcEdPromptKeywordOptions,
  AcEdPromptPointOptions,
  AcEdPromptSelectionOptions,
  AcEdPromptStatus,
  AcEdPromptStringOptions
} from '@mlightcad/cad-simple-viewer'
import type { AcDbEntity, AcGePoint3dLike } from '@mlightcad/data-model'

const ed = () => AcApDocManager.instance.editor
const same = (p: AcGePoint3dLike) => ({ x: p.x, y: p.y, z: p.z ?? 0 })

/** Lệnh có chỉnh sửa bản vẽ: chỉ chạy ở chế độ ghi, gộp thành một bước Undo. */
export abstract class WriteCommand extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }
  protected warn(message: string) {
    this.notify(message, 'warning')
  }
}

/** Ở ô lệnh, thư viện trả lời Esc giống hệt Enter bỏ trống; hàm này phân biệt hai phím. undefined = đã bấm Esc. */
async function unlessEscaped<T>(ask: () => Promise<T>): Promise<T | undefined> {
  let escaped = false
  const watch = (e: KeyboardEvent) => {
    if (e.key === 'Escape') escaped = true
  }
  window.addEventListener('keydown', watch, true)
  try {
    const r = await ask()
    return escaped ? undefined : r
  } finally {
    window.removeEventListener('keydown', watch, true)
  }
}

export async function askPoint(message: string, base?: AcGePoint3dLike) {
  const o = new AcEdPromptPointOptions(message)
  if (base) {
    o.useBasePoint = true
    o.useDashedLine = true
    o.basePoint = base as never
  }
  const r = await ed().getPoint(o)
  return r.status === AcEdPromptStatus.OK && r.value ? same(r.value) : undefined
}

export async function askDistance(message: string, def?: number, base?: AcGePoint3dLike) {
  const o = new AcEdPromptDistanceOptions(message)
  o.allowZero = true
  o.allowNegative = true
  if (def !== undefined) {
    o.defaultValue = def
    o.useDefaultValue = true
    o.allowNone = true
  }
  if (base) {
    o.useBasePoint = true
    o.basePoint = base as never
  }
  const r = await unlessEscaped(() => ed().getDistance(o))
  if (!r) return undefined
  if (r.status === AcEdPromptStatus.OK && r.value !== undefined) return r.value
  return r.status === AcEdPromptStatus.None ? def : undefined
}

export async function askInteger(message: string, min: number, max: number) {
  const r = await ed().getInteger(new AcEdPromptIntegerOptions(message, min, max))
  return r.status === AcEdPromptStatus.OK ? r.value : undefined
}

/** Trả về undefined khi bấm Esc, '' khi bấm Enter bỏ trống. */
export async function askString(message: string) {
  const o = new AcEdPromptStringOptions(message)
  o.allowSpaces = true
  o.allowEmpty = true
  // Thiếu cờ này thì Enter bỏ trống ở ô lệnh bị báo "Invalid input".
  Object.assign(o, { allowNone: true })
  const r = await unlessEscaped(() => ed().getString(o))
  if (!r) return undefined
  if (r.status === AcEdPromptStatus.OK) return r.stringResult ?? ''
  return r.status === AcEdPromptStatus.None ? '' : undefined
}

export async function askKeyword<T extends string>(message: string, words: readonly T[], def: T) {
  const o = new AcEdPromptKeywordOptions(message)
  for (const w of words) {
    const k = o.keywords.add(w, w, w)
    if (w === def) o.keywords.default = k
  }
  o.allowNone = true
  const r = await unlessEscaped(() => ed().getKeywords(o))
  if (!r) return undefined
  if (r.status === AcEdPromptStatus.OK || r.status === AcEdPromptStatus.Keyword) {
    return (words.find(w => w === r.stringResult) ?? def) as T
  }
  return r.status === AcEdPromptStatus.None ? def : undefined
}

/**
 * Trong lúc chọn đối tượng, Enter ở ô lệnh trống nghĩa là chọn xong.
 * Thư viện báo "Invalid input" hoặc chạy lại lệnh trước.
 */
async function picking<T>(ask: () => Promise<T>) {
  const relay = (e: KeyboardEvent) => {
    const box = e.target
    if ((e.key !== 'Enter' && e.key !== ' ') || e.isComposing) return
    if (!(box instanceof HTMLInputElement) || !box.classList.contains('ml-cli-text') || box.value.trim()) return
    e.preventDefault()
    e.stopImmediatePropagation()
    box.blur()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  }
  document.addEventListener('keydown', relay, true)
  try {
    return await ask()
  } finally {
    document.removeEventListener('keydown', relay, true)
  }
}

/** Trả về undefined khi bấm Enter hoặc Esc. */
export async function askEntity(context: AcApContext, message: string) {
  const o = new AcEdPromptEntityOptions(message)
  o.allowNone = true
  const r = await picking(() => ed().getEntity(o))
  if (r.status !== AcEdPromptStatus.OK || !r.objectId) return undefined
  const entity = context.doc.database.tables.blockTable.getEntityById(r.objectId)
  return entity ? { entity, point: same(r.pickedPoint ?? { x: 0, y: 0, z: 0 }) } : undefined
}

/** Dùng các đối tượng đang chọn sẵn, nếu chưa có thì yêu cầu chọn. */
export async function askSelection(context: AcApContext, message: string): Promise<AcDbEntity[]> {
  const set = context.view.selectionSet
  let ids = [...set.ids]
  if (ids.length === 0) {
    const o = new AcEdPromptSelectionOptions(message)
    o.keywords.add('All', 'All', 'All')
    const r = await picking(() => ed().getSelection(o))
    if (r.status === AcEdPromptStatus.Keyword) return selectable(context)
    if (r.status !== AcEdPromptStatus.OK || !r.value) return []
    ids = [...r.value.ids]
  }
  const table = context.doc.database.tables.blockTable
  set.clear()
  return ids.map(id => table.getEntityById(id)).filter((e): e is AcDbEntity => !!e)
}

/** Mọi đối tượng trong không gian đang mở, trừ layer bị khoá, tắt hoặc đóng băng. */
export function selectable(context: AcApContext): AcDbEntity[] {
  const db = context.doc.database
  const skip = new Set(
    [...db.tables.layerTable.newIterator()].filter(l => l.isLocked || l.isOff || l.isFrozen).map(l => l.name.toUpperCase())
  )
  return [...acapActiveSpace(db).newIterator()].filter(e => !skip.has(e.layer.toUpperCase()))
}
