import { type AcDbEntity, AcDbMText, AcDbText } from '@mlightcad/data-model'

import { plainText } from '../drawingText.ts'
import { codeOf, type Product } from './product.ts'
import { fmt } from './sheet.ts'
import { words } from './tables.ts'

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
/** Một đối tượng của tờ gốc, đã đo sẵn vùng chiếm chỗ. */
export interface Item extends Box {
  id: string
  entity: AcDbEntity
  /** Chữ đã đổi mã ký hiệu (%%c thành Ø); chỉ có ở TEXT và MTEXT. */
  text?: string
  h: number
}
export interface SheetLayout {
  items: Item[]
  box: Box
  /** Các nét và chữ của hình cũ, sẽ được thay bằng hình mới. */
  view: Item[]
  /** Chỗ trống đặt được hình mới. */
  room: Box
  /** Cỡ chữ của hình cũ. */
  size: number
}

export const join = (list: Box[]): Box => ({
  x0: Math.min(...list.map(b => b.x0)),
  y0: Math.min(...list.map(b => b.y0)),
  x1: Math.max(...list.map(b => b.x1)),
  y1: Math.max(...list.map(b => b.y1))
})
export const grow = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by })
export const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0)
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]

/** Đo các đối tượng. Đường xây dựng và đối tượng không có kích thước thì bỏ qua. */
export function measure(entities: Iterable<AcDbEntity>): Item[] {
  const out: Item[] = []
  for (const entity of entities) {
    const { min, max } = entity.geometricExtents
    const box = { x0: min.x, y0: min.y, x1: max.x, y1: max.y }
    if (!Object.values(box).every(v => Math.abs(v) < 1e15) || box.x1 < box.x0) continue
    const text = entity instanceof AcDbText ? plainText(entity.textString) : entity instanceof AcDbMText ? plainText(entity.contents, true) : undefined
    // Thư viện tính bề rộng theo cả mã ký hiệu (%%c), nên vùng của chữ rộng hơn thật.
    if (entity instanceof AcDbText && text && !entity.rotation && entity.textString.includes('%%')) box.x1 = box.x0 + ((box.x1 - box.x0) * text.length) / entity.textString.length
    out.push({ id: entity.objectId, entity, text, h: entity instanceof AcDbText || entity instanceof AcDbMText ? entity.height : 0, ...box })
  }
  return out
}

/** Gom những thứ cách nhau không quá `gap` thành từng cụm. Chia ô để bản vẽ hàng chục nghìn nét vẫn nhanh. */
export function clusters(items: Item[], gap: number): Item[][] {
  const parent = items.map((_, i) => i)
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const order = items.map((_, i) => i).sort((a, b) => items[a].x0 - items[b].x0)
  let live: number[] = []
  for (const i of order) {
    const a = grow(items[i], gap)
    live = live.filter(j => items[j].x1 >= a.x0)
    for (const j of live) if (items[j].y0 <= a.y1 && items[j].y1 >= a.y0) parent[root(j)] = root(i)
    live.push(i)
  }
  const out = new Map<number, Item[]>()
  items.forEach((item, i) => out.set(root(i), [...(out.get(root(i)) ?? []), item]))
  return [...out.values()]
}

/** Gộp tiếp các cụm có vùng chồng lên nhau: nét của hình và chữ nằm trong hình. Cụm to đứng trước. */
function unite(lists: Item[][], pad: number): Item[][] {
  let groups = lists.map(list => ({ list, box: join(list) }))
  for (let merged = true; merged; ) {
    merged = false
    const next: typeof groups = []
    for (const g of groups.sort((a, b) => area(b.box) - area(a.box))) {
      const into = next.find(n => meets(grow(n.box, pad), g.box))
      if (!into) next.push(g)
      else {
        into.list = [...into.list, ...g.list]
        into.box = join([into.box, g.box])
        merged = true
      }
    }
    groups = next
  }
  return groups.map(g => g.list)
}

/** Tờ bản vẽ lớn nhất có ghi mã sản phẩm. Chi tiết vẽ thêm bên cạnh nằm cách xa nên thành cụm khác. */
function findSheet(items: Item[], code?: RegExp): Item[] | undefined {
  const sizes = items.filter(i => i.text).map(i => i.h)
  if (!sizes.length) return
  // Khung bao ngoài là một cụm mà vùng của nó trùm lên mọi cụm bên trong.
  const groups = unite(clusters(items, 3 * median(sizes)), 0)
  return groups.find(list => list.some(i => i.text && (!code || code.test(i.text))))
}

/** Chữ chỉ có ở hình vẽ của sản phẩm này: ký hiệu ØD, dung sai, khung dung sai hình học. */
function tokens(p: Product) {
  const names = Object.entries(p.params).filter(([, d]) => !d.info && !d.derived).map(([k]) => k)
  const dims = Object.values(p.drawing?.dims ?? {}).flatMap(d => {
    if (!d.tol) return []
    const pairs = (Array.isArray(d.tol[0]) ? (d.tol as [string, number, number][]).map(t => [t[1], t[2]]) : [d.tol]) as [number, number][]
    // Dung sai đối xứng (±0.1) còn có trong bảng dung sai chung ở khung tên.
    return pairs.filter(([a, b]) => a !== -b).flat().filter(Boolean).map(v => (v > 0 ? `+${fmt(v)}` : fmt(v)))
  })
  const exact = new Set([...dims, ...(p.drawing?.gdt ?? []).map(g => g.value)])
  const diameter = new RegExp(`[ØøΦφ⌀]\\s*(${names.join('|')})(?![\\p{L}\\d])`, 'u')
  return (text: string) => exact.has(text.trim()) || diameter.test(text) || /^\d+\s*-\s*[CR]\s*[\d.]*$/.test(text.trim())
}

/** Nới vùng trống ra bốn phía cho tới khi sắp chạm thứ khác. */
function spread(start: Box, others: Item[], limit: Box, margin: number): Box {
  const box = { ...start }
  const step = margin / 2
  const free = (b: Box) => b.x0 >= limit.x0 && b.x1 <= limit.x1 && b.y0 >= limit.y0 && b.y1 <= limit.y1 && !others.some(o => meets(grow(b, margin), o))
  const sides: [keyof Box, number][] = [['x0', -step], ['x1', step], ['y1', step], ['y0', -step]]
  const open = new Set(sides)
  while (open.size)
    for (const side of open) {
      const next = { ...box, [side[0]]: box[side[0]] + side[1] }
      if (free(next)) box[side[0]] = next[side[0]]
      else open.delete(side)
    }
  return box
}

/** Nhận ra tờ gốc và hình cũ trên tờ đó. Không có `p` thì chỉ tìm tờ, để sửa chữ. Trả về undefined khi không chắc, khi đó app vẽ riêng bên cạnh như trước. */
export function readLayout(all: Item[], p?: Product): SheetLayout | undefined {
  const items = findSheet(all, p && words(codeOf(p)))
  if (!items) return
  const box = join(items)
  if (!p) return { items, box, view: [], room: box, size: median(items.filter(i => i.text).map(i => i.h)) }
  const [w, h] = [box.x1 - box.x0, box.y1 - box.y0]
  const isToken = tokens(p)
  const size = median(items.filter(i => i.text && isToken(i.text)).map(i => i.h))
  if (!size) return
  // Khung ngoài và khung tên dính liền nhau; hình vẽ luôn đứng riêng.
  const inside = unite(clusters(items, size / 2).filter(list => {
    const b = join(list)
    return b.x1 - b.x0 < 0.75 * w && b.y1 - b.y0 < 0.75 * h
  }), size / 2)
  const marked = inside.filter(list => list.some(i => i.text && isToken(i.text)))
  // Cụm có nét mới là hình; cụm chỉ có chữ là ghi chú kèm theo.
  const drawn = marked.filter(list => list.filter(i => i.text === undefined).length >= 4)
  if (!drawn.length) return
  // Chỉ tính theo nét: dòng ghi chú dưới hình có thể nằm sát con dấu hoặc bảng khác.
  const core = join(drawn.flat().filter(i => i.text === undefined))
  // Chữ và nét lẻ nằm gọn giữa các hình (ký hiệu chuẩn A) cũng thuộc hình cũ.
  const within = (i: Item) => i.x0 >= core.x0 && i.x1 <= core.x1 && i.y0 >= core.y0 && i.y1 <= core.y1
  const gone = new Set(marked.flat())
  const view = items.filter(i => gone.has(i) || within(i))
  for (const i of view) gone.add(i)
  // Ghi chú nhiều dòng: dòng sau nằm ngay dưới dòng đã nhận ra.
  for (const line of view.filter(i => i.text)) {
    const next = items.find(i => i.text && !gone.has(i) && Math.abs(i.x0 - line.x0) < i.h && line.y0 - i.y1 > -i.h / 2 && line.y0 - i.y1 < i.h)
    if (next) {
      gone.add(next)
      view.push(next)
    }
  }
  const others = items.filter(i => !gone.has(i))
  if (others.some(o => meets(core, o))) return
  return { items, box, view, room: spread(core, others, box, 1.5 * size), size }
}
