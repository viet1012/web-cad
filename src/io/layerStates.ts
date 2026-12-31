import { AcCmColor, AcCmTransparency, type AcDbDatabase, AcDbDictionary, type AcDbLayerTableRecord, type AcDbObject, AcDbResultBuffer, AcDbXrecord } from '@mlightcad/data-model'

/**
 * Bộ trạng thái layer (LAYERSTATE).
 * AutoCAD không công bố cách nó ghi bộ của mình, nên bộ lưu ở đây nằm trong ngăn riêng của S-CAD: AutoCAD không thấy,
 * còn bộ do AutoCAD tạo thì chỉ hiện tên và được giữ nguyên khi lưu.
 */
const OURS = 'SCAD_LAYERSTATES'
const THEIRS = 'ACAD_LAYERSTATES'
/** Bộ lọc layer do thư viện tự viết lại mỗi lần lưu. */
const FILTERS = ['ACAD_LAYERFILTERS', 'ACLYDICTIONARY']
const TEXT = 300
const FROZEN = 1
const LOCKED = 4

export interface LayerLook {
  name: string
  off: boolean
  frozen: boolean
  locked: boolean
  plot: boolean
  color: string
  linetype: string
  weight: number
  clear: string
}
export interface LayerState {
  name: string
  note: string
  current: string
  layers: LayerLook[]
}
export const PARTS = ['off', 'frozen', 'locked', 'plot', 'color', 'linetype', 'weight', 'clear', 'current'] as const
export type Part = (typeof PARTS)[number]

const layersOf = (db: AcDbDatabase) => [...db.tables.layerTable.newIterator()]
const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase()

export function capture(db: AcDbDatabase, name: string, note = ''): LayerState {
  return {
    name,
    note,
    current: db.clayer,
    layers: layersOf(db).map(l => ({
      name: l.name,
      off: l.isOff,
      frozen: !!(l.standardFlags & FROZEN),
      locked: !!(l.standardFlags & LOCKED),
      plot: l.isPlottable,
      color: l.color.toString(),
      linetype: l.linetype,
      weight: l.lineWeight,
      clear: l.transparency.toString()
    }))
  }
}

export interface Restored {
  changed: number
  /** Layer có trong bộ nhưng không còn trong bản vẽ. */
  missing: string[]
  /** Kiểu nét không còn trong bản vẽ, nên giữ kiểu nét đang có. */
  linetypes: string[]
  /** Layer hiện hành không đóng băng được. */
  kept?: string
}

/** Trả các layer về như lúc lưu. `write` báo cho bộ Undo trước khi sửa từng layer. */
export function restore(db: AcDbDatabase, state: LayerState, parts: readonly Part[], hideNew: boolean, write: (l: AcDbLayerTableRecord) => void = () => {}): Restored {
  const use = new Set(parts)
  const table = db.tables.layerTable
  const out: Restored = { changed: 0, missing: [], linetypes: [] }
  if (use.has('current') && table.getAt(state.current)) db.clayer = state.current
  for (const look of state.layers) {
    const l = table.getAt(look.name)
    if (!l) {
      out.missing.push(look.name)
      continue
    }
    write(l)
    const before = JSON.stringify(capture1(l))
    let flags = l.standardFlags
    if (use.has('frozen')) {
      if (look.frozen && same(l.name, db.clayer)) out.kept = l.name
      else flags = look.frozen ? flags | FROZEN : flags & ~FROZEN
    }
    if (use.has('locked')) flags = look.locked ? flags | LOCKED : flags & ~LOCKED
    if (flags !== l.standardFlags) l.standardFlags = flags
    if (use.has('off') && l.isOff !== look.off) l.isOff = look.off
    if (use.has('plot') && l.isPlottable !== look.plot) l.isPlottable = look.plot
    if (use.has('color') && l.color.toString() !== look.color) l.color = AcCmColor.fromString(look.color) ?? l.color
    if (use.has('weight') && l.lineWeight !== look.weight) l.lineWeight = look.weight
    if (use.has('clear') && l.transparency.toString() !== look.clear) l.transparency = AcCmTransparency.fromString(look.clear)
    if (use.has('linetype') && !same(l.linetype, look.linetype)) {
      if (db.tables.linetypeTable.getAt(look.linetype)) l.linetype = look.linetype
      else out.linetypes.push(look.linetype)
    }
    if (JSON.stringify(capture1(l)) !== before) out.changed++
  }
  if (hideNew) {
    const known = new Set(state.layers.map(l => l.name.toUpperCase()))
    for (const l of layersOf(db)) {
      if (l.isOff || known.has(l.name.toUpperCase()) || same(l.name, db.clayer)) continue
      write(l)
      l.isOff = true
      out.changed++
    }
  }
  out.linetypes = [...new Set(out.linetypes)]
  return out
}
const capture1 = (l: AcDbLayerTableRecord) => [l.standardFlags, l.isOff, l.isPlottable, l.color.toString(), l.linetype, l.lineWeight, l.transparency.toString()]

// ---------- lưu trong bản vẽ ----------

const root = (db: AcDbDatabase) => db.objects.dictionary as unknown as AcDbDictionary<AcDbObject>
function drawer(db: AcDbDatabase, make = false): AcDbDictionary<AcDbObject> | undefined {
  const found = root(db).getAt(OURS)
  if (found instanceof AcDbDictionary) return found
  if (!make) return undefined
  const dict = new AcDbDictionary<AcDbObject>(db)
  root(db).setAt(OURS, dict)
  return dict
}

function encode(s: LayerState): AcDbXrecord {
  const record = new AcDbXrecord()
  record.data = new AcDbResultBuffer([s.note, s.current, ...s.layers.map(l => JSON.stringify([l.name, l.off, l.frozen, l.locked, l.plot, l.color, l.linetype, l.weight, l.clear]))].map(value => ({ code: TEXT, value })))
  return record
}
function decode(name: string, record: unknown): LayerState | undefined {
  if (!(record instanceof AcDbXrecord)) return undefined
  const texts = [...((record.data ?? []) as Iterable<{ code: number; value: unknown }>)].filter(d => d.code === TEXT).map(d => String(d.value))
  const [note = '', current = '0', ...rest] = texts
  try {
    const layers = rest.map(t => {
      const [n, off, frozen, locked, plot, color, linetype, weight, clear] = JSON.parse(t)
      return { name: n, off, frozen, locked, plot, color, linetype, weight, clear } as LayerLook
    })
    return { name, note, current, layers }
  } catch {
    return undefined
  }
}

export function savedStates(db: AcDbDatabase): LayerState[] {
  const list = [...(drawer(db)?.entries() ?? [])].map(([name, r]) => decode(name, r)).filter(s => !!s)
  return list.sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))
}
/** Lưu bộ mới, hoặc ghi đè bộ cùng tên. */
export function storeState(db: AcDbDatabase, state: LayerState) {
  dropState(db, state.name)
  drawer(db, true)!.setAt(state.name, encode(state))
}
export function dropState(db: AcDbDatabase, name: string) {
  const dict = drawer(db)
  const key = dict && [...dict.entries()].map(([k]) => k).find(k => same(k, name))
  if (key !== undefined) dict!.remove(key)
}

/** Lý do không dùng được tên này. */
export function nameProblem(name: string, taken: string[]): string | undefined {
  if (!name.trim()) return 'Cần đặt tên.'
  if (/[<>/\\":;?*|=`,]/.test(name)) return 'Tên không được có các ký tự < > / \\ " : ; ? * | = ` ,'
  if (name.length > 255) return 'Tên dài quá 255 ký tự.'
  if (taken.some(t => same(t, name))) return 'Tên này đã có.'
}

// ---------- bộ do AutoCAD tạo ----------

function* dictionaries(db: AcDbDatabase) {
  for (const o of (db as unknown as { _handleRegistry: Map<string, AcDbObject> })._handleRegistry.values()) if (o instanceof AcDbDictionary) yield o as AcDbDictionary<AcDbObject>
}

export function autocadStates(db: AcDbDatabase): string[] {
  const id = db.tables.layerTable.extensionDictionary
  const inside = id && (db.getObjectById(id) as unknown)
  const dict = inside instanceof AcDbDictionary ? inside.getAt(THEIRS) : undefined
  return dict instanceof AcDbDictionary ? [...dict.entries()].map(([k]) => k).sort() : []
}

/** Thư viện đọc được ngăn này nhưng quên nó thuộc về bảng layer, nên lần lưu sau sẽ mất. Gắn lại ngay khi mở. */
export function keepLayerStates(db: AcDbDatabase) {
  const table = db.tables.layerTable
  if (table.extensionDictionary) return
  for (const dict of dictionaries(db)) {
    if (!(dict.getAt(THEIRS) instanceof AcDbDictionary)) continue
    for (const key of FILTERS) dict.remove(key)
    dict.ownerId = table.objectId
    table.extensionDictionary = dict.objectId
    return
  }
}
