/**
 * Hình vẽ của kích thước nằm trong một block ẩn, và được dựng lại mỗi lần sửa.
 * Chỗ ngắt nét (DIMBREAK) và góc chữ (DIMTEDIT) được áp vào ngay lúc dựng, nên không mất khi kéo grip.
 */
import {
  AcDb3PointAngularDimension, AcDbAlignedDimension, AcDbArc, AcDbArcDimension, type AcDbBlockTableRecord, type AcDbDatabase, AcDbDiametricDimension, AcDbDimension, type AcDbEntity,
  AcDbLine, AcDbMText, AcDbOrdinateDimension, AcDbRadialDimension, AcDbResultBuffer, AcDbText, AcGePoint3d, AcGeVector3d
} from '@mlightcad/data-model'

import { piecesOf } from './curves.ts'
import { cut, type Flat, lengthOf, meets, type Piece, roundOf, where } from './region.ts'

const APP = 'SCAD_BREAK'
/** Chỗ ngắt: theo các đối tượng cắt qua (nhớ bằng mã), và theo cặp điểm người dùng tự chỉ. */
export interface Breaks {
  gap: number
  ids: string[]
  spans: [Flat, Flat][]
}

export function readBreaks(d: AcDbDimension): Breaks | undefined {
  if (!d.getXData(APP)) return undefined
  const out: Breaks = { gap: 0, ids: [], spans: [] }
  const points: Flat[] = []
  for (const { code, value } of d.iterateXData(APP)) {
    if (code === 1040) out.gap = Number(value)
    else if (code === 1005) out.ids.push(String(value))
    else if (code === 1010) points.push(value as Flat)
  }
  for (let i = 1; i < points.length; i += 2) out.spans.push([points[i - 1], points[i]])
  return out.gap > 0 ? out : undefined
}
export function writeBreaks(d: AcDbDimension, b: Breaks | undefined) {
  if (!b || !(b.ids.length || b.spans.length)) return void d.removeXData(APP)
  d.setXData(new AcDbResultBuffer([
    { code: 1001, value: APP },
    { code: 1040, value: b.gap },
    ...b.ids.map(value => ({ code: 1005, value })),
    ...b.spans.flat().map(p => ({ code: 1010, value: { x: p.x, y: p.y, z: 0 } }))
  ]))
}

/** Bề rộng chỗ ngắt mặc định: 3,75 với kiểu ISO-25, như AutoCAD. */
export const usualGap = (d: AcDbDimension) => 1.5 * d.dimensionStyle.dimtxt * (d.dimensionStyle.dimscale || 1)

/** Vật cản: các nét, hoặc khung bao của chữ (khi đó bỏ cả đoạn nằm trong khung). */
interface Obstacle {
  pieces: Piece[]
  solid?: { min: Flat; max: Flat }
}
function obstacles(e: AcDbEntity): Obstacle[] {
  if (e instanceof AcDbText || e instanceof AcDbMText) {
    const { min, max } = e.geometricExtents
    if (![min.x, min.y, max.x, max.y].every(Number.isFinite)) return []
    const c = [min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }]
    return [{ pieces: c.map((a, i) => ({ a, b: c[(i + 1) % 4], bulge: 0 })), solid: { min, max } }]
  }
  // Nét và chữ của kích thước khác; mũi tên thì bỏ qua.
  if (e instanceof AcDbDimension) return e.explode().flatMap(p => (p instanceof AcDbLine || p instanceof AcDbArc || p instanceof AcDbMText ? obstacles(p) : []))
  const pieces = piecesOf(e)
  return pieces.length ? [{ pieces }] : []
}
const within = (p: Flat, { min, max }: { min: Flat; max: Flat }) => p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y

/** Các khoảng phải bỏ trên một nét, tính bằng độ dài. */
function gapsOn(p: Piece, blocks: Obstacle[], spans: [Flat, Flat][], gap: number): [number, number][] {
  const size = lengthOf(p)
  const tol = size * 1e-7
  const out: [number, number][] = []
  for (const { pieces, solid } of blocks) {
    const hits = pieces.flatMap(q => meets(p, q, tol)).map(t => t * size)
    if (solid) {
      if (within(p.a, solid)) hits.push(0)
      if (within(p.b, solid)) hits.push(size)
      if (hits.length > 1) out.push([Math.min(...hits) - gap / 2, Math.max(...hits) + gap / 2])
      continue
    }
    // Chạm đúng đầu nét thì không phải cắt ngang: các kích thước nối tiếp dùng chung đường gióng.
    for (const h of hits) if (h > gap * 0.05 && h < size - gap * 0.05) out.push([h - gap / 2, h + gap / 2])
  }
  const off = (t: number, q: Flat) => {
    const c = cut(p, 0, Math.min(1, Math.max(1e-9, t))).b
    return Math.hypot(c.x - q.x, c.y - q.y)
  }
  for (const [a, b] of spans) {
    const [t, u] = [where(p, a), where(p, b)]
    if (Math.max(off(t, a), off(u, b)) < gap * 0.02) out.push([Math.min(t, u) * size, Math.max(t, u) * size])
  }
  return out
}
/** Phần còn lại của một nét sau khi bỏ các khoảng. */
export function remains(p: Piece, gaps: [number, number][]): Piece[] {
  const size = lengthOf(p)
  const out: Piece[] = []
  let from = 0
  for (const [a, b] of [...gaps, [size, size] as [number, number]].sort((x, y) => x[0] - y[0])) {
    if (Math.min(a, size) - from > size * 1e-6) out.push(cut(p, from / size, Math.min(a, size) / size))
    from = Math.max(from, b)
  }
  return out
}

const arcPiece = (e: AcDbArc): Piece => {
  const turn = 2 * Math.PI
  const sweep = (((e.endAngle - e.startAngle) % turn) + turn) % turn || turn
  return { a: e.startPoint, b: e.endPoint, bulge: Math.tan(sweep / 4) }
}
/** Kéo nét về đúng phần còn lại. */
function shape(e: AcDbLine | AcDbArc, p: Piece) {
  if (e instanceof AcDbLine) {
    const z = e.startPoint.z
    e.startPoint = new AcGePoint3d(p.a.x, p.a.y, z)
    e.endPoint = new AcGePoint3d(p.b.x, p.b.y, z)
    return
  }
  const o = roundOf(p)!
  e.startAngle = o.from
  e.endAngle = o.from + o.sweep
}

function refine(d: AcDbDimension, block: AcDbBlockTableRecord) {
  if (d.textRotation) {
    for (const e of block.newIterator()) {
      if (!(e instanceof AcDbMText)) continue
      e.rotation = d.textRotation
      e.direction = new AcGeVector3d(Math.cos(d.textRotation), Math.sin(d.textRotation), 0)
    }
  }
  const b = readBreaks(d)
  if (!b) return
  const table = d.database.tables.blockTable
  const blocks = b.ids.filter(id => id !== d.objectId).map(id => table.getEntityById(id)).filter(e => !!e).flatMap(obstacles)
  for (const e of [...block.newIterator()]) {
    if (!(e instanceof AcDbLine || e instanceof AcDbArc)) continue
    const p = e instanceof AcDbLine ? { a: e.startPoint.clone(), b: e.endPoint.clone(), bulge: 0 } : arcPiece(e)
    // Cung quá nửa vòng thì bulge lớn hơn 1, các phép tính vẫn đúng; gần trọn vòng thì bỏ qua.
    if (!(lengthOf(p) > 0) || Math.abs(p.bulge) > 50) continue
    const gaps = gapsOn(p, blocks, b.spans, b.gap)
    if (!gaps.length) continue
    const [first, ...rest] = remains(p, gaps)
    if (!first) {
      block.removeEntity(e.objectId)
      continue
    }
    const more = rest.map(q => {
      const c = e.clone() as AcDbLine | AcDbArc
      shape(c, q)
      return c
    })
    shape(e, first)
    if (more.length) block.appendEntity(more)
  }
}

let done = false
export function installDimBlocks() {
  if (done) return
  done = true
  for (const type of [AcDbAlignedDimension, AcDbRadialDimension, AcDbDiametricDimension, AcDb3PointAngularDimension, AcDbArcDimension, AcDbOrdinateDimension]) {
    const proto = type.prototype as AcDbDimension
    const { createDimBlock } = proto
    proto.createDimBlock = function (name) {
      const block = createDimBlock.call(this, name)
      try {
        refine(this, block)
      } catch (error) {
        // Thà kích thước không có chỗ ngắt còn hơn không vẽ được.
        console.error(error)
      }
      return block
    }
  }
}

/** Các nét của kích thước khi chưa ngắt: hình đang hiện có thể đã mất đúng chỗ cần dò. */
function wholeLines(d: AcDbDimension): Piece[] {
  const c = d.clone() as AcDbDimension
  writeBreaks(c, undefined)
  return [...c.createDimBlock('*DTEMP').newIterator()].flatMap(e =>
    e instanceof AcDbLine ? [{ a: e.startPoint, b: e.endPoint, bulge: 0 }] : e instanceof AcDbArc ? [arcPiece(e)] : []
  )
}

/** Trong số `others`, những cái thật sự cắt qua nét của kích thước. */
export function crossing(d: AcDbDimension, others: Iterable<AcDbEntity>, gap: number): string[] {
  const lines = wholeLines(d)
  const box = d.geometricExtents
  const out: string[] = []
  for (const e of others) {
    if (e.objectId === d.objectId) continue
    const { min, max } = e.geometricExtents
    // Tia và đường vô hạn không có khung bao; thứ nằm ngoài hẳn thì khỏi tính.
    if (max.x < box.min.x || min.x > box.max.x || max.y < box.min.y || min.y > box.max.y) continue
    const o = obstacles(e)
    if (o.length && lines.some(p => gapsOn(p, o, [], gap).length)) out.push(e.objectId)
  }
  return out
}

/** Đưa hai điểm người dùng chỉ về đúng nét gần nhất của kích thước. */
export function spanOn(d: AcDbDimension, a: Flat, b: Flat, reach: number): [Flat, Flat] | undefined {
  let best: { off: number; span: [Flat, Flat] } | undefined
  for (const p of wholeLines(d)) {
    if (!(lengthOf(p) > 0)) continue
    const span = [a, b].map(q => cut(p, 0, Math.min(1, Math.max(1e-9, where(p, q)))).b) as [Flat, Flat]
    const off = Math.max(Math.hypot(span[0].x - a.x, span[0].y - a.y), Math.hypot(span[1].x - b.x, span[1].y - b.y))
    if (!best || off < best.off) best = { off, span }
  }
  const wide = best && Math.hypot(best.span[0].x - best.span[1].x, best.span[0].y - best.span[1].y)
  return best && best.off <= reach && wide! > 1e-9 ? best.span : undefined
}

export type Side = 'Left' | 'Right' | 'Center' | 'Home'
/** Đặt chữ sang trái, phải theo chiều đọc, hay về giữa. Trả về lý do nếu loại này không có. */
export function placeText(d: AcDbDimension, side: Side): string | undefined {
  if (side === 'Home') d.textRotation = 0
  if (d instanceof AcDbRadialDimension || d instanceof AcDbDiametricDimension) {
    if (side === 'Left' || side === 'Right') return 'Left and Right only work with linear and aligned dimensions.'
    const span = d instanceof AcDbRadialDimension ? d.center.distanceTo(d.chordPoint) : d.chordPoint.distanceTo(d.farChordPoint)
    const arrow = d.dimensionStyle.dimasz * (d.dimensionStyle.dimscale || 1)
    // Lòng tròn không đủ chỗ thì để chữ ở ngoài.
    d.leaderLength = span > textWidth(d) + 2 * arrow ? 0 : 2 * arrow
    d.isUsingDefaultTextPosition = true
    return undefined
  }
  d.isUsingDefaultTextPosition = true
  if (side === 'Center' || side === 'Home') return undefined
  if (!(d instanceof AcDbAlignedDimension)) return 'Left and Right only work with linear and aligned dimensions.'
  // Dựng thử để biết chỗ mặc định của chữ.
  d.createDimBlock('*DTEMP')
  const [p, q] = [d.xLine1Point, d.xLine2Point]
  const angle = (d as unknown as { dimLineAngle: number }).dimLineAngle
  let [dx, dy] = [Math.cos(angle), Math.sin(angle)]
  // Chiều đọc: từ trái sang phải, đứng thì từ dưới lên.
  if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0)) [dx, dy] = [-dx, -dy]
  const half = Math.abs((q.x - p.x) * dx + (q.y - p.y) * dy) / 2
  const s = d.dimensionStyle
  const room = half - textWidth(d) / 2 - (s.dimasz + Math.abs(s.dimgap)) * (s.dimscale || 1)
  if (room <= 0) return 'There is no room to move the text that way.'
  const by = side === 'Left' ? -room : room
  const at = d.textPosition
  d.textPosition = new AcGePoint3d(at.x + dx * by, at.y + dy * by, at.z)
  d.isUsingDefaultTextPosition = false
  return undefined
}
function textWidth(d: AcDbDimension) {
  const text = [...d.createDimBlock('*DTEMP').newIterator()].find((e): e is AcDbMText => e instanceof AcDbMText)
  if (!text) return 0
  const plain = text.contents.replace(/\\[A-Za-z][^;\\{}]*;|[{}]/g, '').replace(/%%[a-z]/gi, 'x')
  return plain.length * text.height * 0.75
}

/** Các đối tượng cùng không gian với kích thước. */
export const neighbours = (db: AcDbDatabase, d: AcDbDimension) => db.tables.blockTable.getIdAt(d.ownerId)?.newIterator() ?? []
