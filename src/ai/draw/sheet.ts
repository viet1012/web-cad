/** Tỷ lệ in 1:k. Hình luôn vẽ đúng kích thước thật, chỉ chữ và khoảng cách phóng theo k để in A4 vẫn đọc được. */
const SCALES = [0.5, 1, 2, 2.5, 4, 5, 10, 20, 50, 100]

/** Sai lệch trên, dưới. [0, -0.2] là 0/−0.2. */
export type Tol = [number, number]
export type Point = [number, number]

export interface Gdt {
  kind: string
  value: string
  datum?: string
  /** bore: gắn vào kích thước lỗ; left_face: mặt đầu trái; bỏ trống: dưới hình chiếu cạnh. */
  at?: string
  note?: string
}

/** Thông tin chung, không thuộc hình dạng. */
export interface Info {
  name?: string
  material?: string
  drawingNo?: string
  notes?: string[]
  roughness?: string
  at?: { x: number; y: number }
}

export const LAYERS = [
  { name: 'OUTLINE', color: 7, linetype: 'Continuous' },
  { name: 'HIDDEN', color: 2, linetype: 'HIDDEN' },
  { name: 'CENTER', color: 1, linetype: 'CENTER' },
  { name: 'DIM', color: 3, linetype: 'Continuous' },
  { name: 'TEXT', color: 7, linetype: 'Continuous' }
]

export const fmt = (v: number) => String(Number(v.toFixed(3)))
/** Dung sai có khi nhỏ hơn 0.001. */
export const fmtTol = (v: number) => String(Number(v.toFixed(5)))
const signed = (v: number) => (v > 0 ? `+${fmtTol(v)}` : fmtTol(v))
/** Dung sai đối xứng ghi ±, còn lại ghi hai dòng chồng nhau. Trong DXF dấu ^ phải kèm một dấu cách, nếu không bị hiểu là ký tự điều khiển. */
export const tolText = (t?: Tol) => (!t ? '' : t[0] === -t[1] ? `%%p${fmtTol(t[0])}` : `{\\H0.7x;\\S${signed(t[0])}^ ${signed(t[1])};}`)

/** Chọn tỷ lệ in nhỏ nhất mà hình và chỗ ghi kích thước vừa khổ A4 ngang. */
export const pickScale = (width: number, height: number) => SCALES.find(k => width / k <= 170 && height / k <= 80) ?? SCALES[SCALES.length - 1]

/** Gom các nét thành một bản mô tả cho `cad.redraw.draw`, đồng thời nhớ vùng đã dùng. */
export class Sheet {
  readonly entities: Record<string, unknown>[] = []
  readonly checks: Record<string, unknown>[] = []
  /** Những gì đã ghi trên hình, để app tự viết câu trả lời. */
  readonly labels: string[] = []
  readonly geometric: Gdt[] = []
  /** Chỗ của từng số trên hình, để khoanh và để biết người dùng bấm vào số nào. */
  readonly spots: { label: string; x0: number; y0: number; x1: number; y1: number }[] = []
  tolerances = 0
  readonly box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  readonly k: number
  constructor(k: number) {
    this.k = k
  }

  private add(type: string, layer: string, fields: Record<string, unknown>, ...reach: Point[]) {
    const id = `e${this.entities.length}`
    // Khai báo kiểu nét ở từng đối tượng để độ dài gạch theo tỷ lệ in, kể cả khi layer đã có sẵn.
    const linetype = layer === 'HIDDEN' || layer === 'CENTER' ? { linetype: layer } : {}
    this.entities.push({ id, type, layer, evidence: 'known', ...linetype, ...fields })
    for (const [x, y] of reach) {
      this.box.x0 = Math.min(this.box.x0, x)
      this.box.x1 = Math.max(this.box.x1, x)
      this.box.y0 = Math.min(this.box.y0, y)
      this.box.y1 = Math.max(this.box.y1, y)
    }
    return id
  }
  line(a: Point, b: Point, layer = 'OUTLINE') {
    return this.add('line', layer, { start: a, end: b }, a, b)
  }
  poly(points: Point[], closed = true, layer = 'OUTLINE') {
    return this.add('polyline', layer, { points, closed }, ...points)
  }
  circle(c: Point, radius: number, layer = 'OUTLINE') {
    return this.add('circle', layer, { center: c, radius }, [c[0] - radius, c[1] - radius], [c[0] + radius, c[1] + radius])
  }
  arc(c: Point, radius: number, startAngle: number, endAngle: number, layer = 'OUTLINE') {
    return this.add('arc', layer, { center: c, radius, startAngle, endAngle })
  }
  /** `position` là góc trên bên trái của chữ. */
  text(text: string, x: number, y: number, size = 3) {
    const height = size * this.k
    this.add('text', 'TEXT', { position: [x, y], text, height }, [x, y - height], [x + text.length * height * 0.7, y])
  }
  /** Đường dẫn, chữ nằm trên đoạn ngang. */
  leader(tip: Point, elbow: Point, text: string) {
    const [x0, x1] = this.shelf(tip, elbow, text)
    this.labels.push(text.replace(/%%c/g, 'Ø'))
    this.spots.push({ label: text.replace(/%%c/g, 'Ø'), x0, y0: elbow[1], x1, y1: elbow[1] + 4 * this.k })
    this.add('leader', 'DIM', { points: [tip, elbow, [elbow[0] === x0 ? x1 : x0, elbow[1]]] }, [x0, elbow[1]], [x1, elbow[1] + 4 * this.k])
    this.text(text, x0 + 0.5 * this.k, elbow[1] + 3.8 * this.k)
  }
  /** Khoảng ngang mà chữ của đường dẫn chiếm. */
  shelf(tip: Point, elbow: Point, text: string): Point {
    const width = (text.replace(/%%\w/g, '0').length * 2.2 + 1) * this.k
    return elbow[0] >= tip[0] ? [elbow[0], elbow[0] + width] : [elbow[0] - width, elbow[0]]
  }
  /** Kích thước thẳng. `value` là số người dùng yêu cầu; thư viện đo lại hình rồi so với số này. */
  dim(p1: Point, p2: Point, at: number, vertical: boolean, value: number, prefix = '', tol?: Tol) {
    this.labels.push(`${prefix.replace('%%c', 'Ø')}${fmt(value)}${!tol ? '' : tol[0] === -tol[1] ? `±${fmtTol(tol[0])}` : ` (${signed(tol[0])}/${signed(tol[1])})`}`)
    if (tol) this.tolerances++
    const dimLine: Point = vertical ? [at, (p1[1] + p2[1]) / 2] : [(p1[0] + p2[0]) / 2, at]
    const k = this.k
    const half = (this.labels[this.labels.length - 1].replace(/\(([^/]*)\/[^)]*\)/, '$1').length * 2.1 * k) / 2
    const [mx, my] = dimLine
    this.spots.push({ label: this.labels[this.labels.length - 1], ...(vertical ? { x0: at - 5 * k, x1: at, y0: my - half, y1: my + half } : { x0: mx - half, x1: mx + half, y0: at, y1: at + 5 * k }) })
    const edge: Point = vertical ? [at - 4 * this.k, dimLine[1]] : [dimLine[0], at + 4 * this.k]
    return this.add('linear_dimension', 'DIM', { p1, p2, dimLine, rotation: vertical ? 90 : 0, value, text: `${prefix}<>${tolText(tol)}` }, dimLine, edge)
  }
  check(name: string, measure: 'radius' | 'length', entity: string, expected: number) {
    this.checks.push({ name, measure, entity, expected, tolerance: 1e-3 })
  }

  cross(c: Point, r: number) {
    const e = r + 3 * this.k
    this.line([c[0] - e, c[1]], [c[0] + e, c[1]], 'CENTER')
    this.line([c[0], c[1] - e], [c[0], c[1] + e], 'CENTER')
  }

  /** Khung dung sai hình học, góc dưới trái tại (x, y). Trả về điểm giữa cạnh phải. */
  frame(x: number, y: number, g: Gdt): Point {
    this.geometric.push(g)
    const k = this.k
    const h = 5 * k
    const widths = [6 * k, Math.max(8, 1.9 * g.value.length + 2.5) * k, ...(g.datum ? [5 * k] : [])]
    const right = x + widths.reduce((a, b) => a + b, 0)
    this.spots.push({ label: g.value, x0: x, y0: y, x1: right, y1: y + h })
    this.poly([[x, y], [right, y], [right, y + h], [x, y + h]], true, 'DIM')
    let at = x
    for (const w of widths.slice(0, -1)) {
      at += w
      this.line([at, y], [at, y + h], 'DIM')
    }
    const cx = x + 3 * k
    const cy = y + h / 2
    const l = (a: number, b: number, c: number, d: number) => this.line([cx + a * k, cy + b * k], [cx + c * k, cy + d * k], 'DIM')
    if (g.kind === 'concentricity') {
      this.circle([cx, cy], 1.6 * k, 'DIM')
      this.circle([cx, cy], 0.8 * k, 'DIM')
    } else if (g.kind === 'roundness') this.circle([cx, cy], 1.5 * k, 'DIM')
    else if (g.kind === 'cylindricity') {
      this.circle([cx, cy], 1.2 * k, 'DIM')
      l(-1.8, -1.8, 0, 1.8)
      l(0, -1.8, 1.8, 1.8)
    } else if (g.kind === 'perpendicularity') {
      l(-1.6, -1.4, 1.6, -1.4)
      l(0, -1.4, 0, 1.8)
    } else throw new Error(`Chưa vẽ được ký hiệu dung sai hình học "${g.kind}"`)
    this.text(g.value, x + 7 * k, cy + 1.4 * k, 2.8)
    if (g.datum) this.text(g.datum, right - 3.6 * k, cy + 1.4 * k, 2.8)
    return [right, cy]
  }
  /** Ký hiệu chuẩn, chân tam giác đặt trên bề mặt. */
  datum(x: number, y: number, name: string) {
    const k = this.k
    this.poly([[x - 1.5 * k, y], [x + 1.5 * k, y], [x, y + 2.6 * k]], true, 'DIM')
    this.line([x, y + 2.6 * k], [x, y + 6 * k], 'DIM')
    this.poly([[x - 2.5 * k, y + 6 * k], [x + 2.5 * k, y + 6 * k], [x + 2.5 * k, y + 11 * k], [x - 2.5 * k, y + 11 * k]], true, 'DIM')
    this.text(name, x - k, y + 10 * k, 3)
  }

  /** Ghi chú và bảng tên, đặt dưới hình. */
  footer(info: Info) {
    const k = this.k
    const x = this.box.x0
    let y = this.box.y0 - 8 * k
    if (info.roughness) {
      const at: Point = [x + 14 * k, y - 10 * k]
      const p = (a: number, b: number): Point => [at[0] + a * k, at[1] + b * k]
      this.line(p(-3, 5), at, 'DIM')
      this.line(at, p(6, 10), 'DIM')
      this.line(p(-11, 5), p(3, 5), 'DIM')
      this.text(info.roughness, at[0] - 11 * k, at[1] + 9 * k)
      y -= 15 * k
    }
    for (const note of info.notes ?? []) {
      this.text(`- ${note}`, x, y, 2.5)
      y -= 5 * k
    }
    const cells = ([['PARTS NAME', info.name], ['MATERIAL', info.material], ['DRAWING NO.', info.drawingNo], ['UNIT', 'mm']] as const).filter(c => c[1])
    if (cells.length < 2) return
    y -= 3 * k
    const columnWidths = cells.map(([a, b]) => Math.max(a.length, b!.length) * 2.3 * k + 6 * k)
    this.entities.push({
      id: `e${this.entities.length}`,
      type: 'table',
      evidence: 'known',
      origin: [x, y],
      columnWidths,
      rowHeights: [6 * k, 8 * k],
      cells: [cells.map(c => c[0]), cells.map(c => c[1])],
      textHeight: 2.5 * k,
      layer: 'TEXT',
      textLayer: 'TEXT'
    })
    this.box.y0 = Math.min(this.box.y0, y - 14 * k)
    this.box.x1 = Math.max(this.box.x1, x + columnWidths.reduce((a, b) => a + b, 0))
  }

  spec() {
    return { profile: 'general', units: 'mm', textHeight: 3 * this.k, linetypeScale: 0.5 * this.k, layers: LAYERS, entities: this.entities, checks: this.checks }
  }
}

/** Các số bắt buộc. Báo hết những gì thiếu trong một lần để Agent hỏi người dùng một câu. */
export function need(what: string, values: Record<string, unknown>) {
  const missing = Object.keys(values).filter(k => values[k] === undefined || values[k] === null)
  if (missing.length) throw new Error(`Thiếu kích thước của ${what}: ${missing.join(', ')}. Hãy hỏi người dùng, không tự đặt số.`)
  const bad = Object.keys(values).filter(k => !(typeof values[k] === 'number' && Number.isFinite(values[k]) && (values[k] as number) > 0))
  if (bad.length) throw new Error(`Kích thước của ${what} phải là số lớn hơn 0: ${bad.map(k => `${k}=${String(values[k])}`).join(', ')}`)
}

/** Tên tham số lạ thì báo ngay, nếu bỏ qua thì bản vẽ thiếu mà không ai biết. */
export function only(what: string, value: object, names: string[]) {
  const odd = Object.keys(value).filter(k => !names.includes(k))
  if (odd.length) throw new Error(`${what} không có tham số ${odd.join(', ')}. Dùng được: ${names.join(', ')}`)
}
export const INFO = ['name', 'material', 'drawingNo', 'notes', 'roughness', 'at']

/** Đường kính lỗ mồi của ren hệ mét bước thô. */
const TAP: Record<string, number> = { 2: 1.6, 2.5: 2.05, 3: 2.5, 4: 3.3, 5: 4.2, 6: 5, 8: 6.8, 10: 8.5, 12: 10.2, 14: 12, 16: 14, 20: 17.5 }
export const tapDrill = (m: number) => TAP[m] ?? 0.85 * m
