import {
  AcApDocManager,
  AcEdInputManager,
  type AcEdPromptPointOptions,
  constrainToTracking,
  getPolarang,
  isOrthoModeEnabled,
  isPolarTrackingEnabled
} from '@mlightcad/cad-simple-viewer'
import { AcDbOsnapMode } from '@mlightcad/data-model'

import { planeHit } from '../solid/aim'
import { add, dot, gap, mul, sub, unit, type Vec } from '../solid/vec'
import { state } from '../state'
import { guides, redraw } from './overlay'
import { aim, currentView, fromUcs, landOn, lastPress, place, projector, rayAt, toPoint, toUcs, toVec, ucs } from './space'
import { angleOf, blend, directions, follow, middle, type Path, toGrid } from './tracking'

type Flat = { x: number; y: number }
type P = Flat & { z?: number }
type Commit = (this: unknown, value: unknown, at?: Flat) => boolean | void
type Box = { userTyped: boolean; value: string }

/** Ô nhập chạy theo con trỏ của thư viện (lớp này không được xuất ra ngoài). */
interface CursorInput {
  disposed: boolean
  label: HTMLElement
  lastPoint: Flat | null
  orthoReferencePoint?: P
  lastOsnapPoint?: (P & { type: AcDbOsnapMode }) | null
  lastDynamicPoint?: Flat
  inputs?: {
    xInput: Box
    yInput?: Box
    onCommit?: Commit
    validateFn(raw: { x: string; y?: string }): { isValid: boolean; value?: unknown }
  }
  onCommit?: Commit
  getDynamicValue(p: Flat): { value: unknown }
  getPosition(client: Flat): Flat
  updateDynamicPreview(p: Flat): void
  dispose(): void
}
interface Prompt {
  promptOptions: Partial<AcEdPromptPointOptions> & { free?: boolean }
  handler: unknown
  inputCount?: number
  /** false: đang hỏi chữ hoặc con số, không phải chỉ điểm. */
  showMetrics?: boolean
  onFloatingInputCreated?: (input: CursorInput) => void
}
interface Live {
  input: CursorInput
  prompt: Prompt
  client?: Flat
  /** Điểm trước đó, nếu lệnh đang hỏi điểm kế tiếp. */
  base?: Vec
  /** Đường gióng con trỏ đang dính vào. */
  path?: Path
  /** Các phép tính điểm đang làm dở; phép sau cùng xong thì trả kết quả cho phép trước nó. */
  steps: Step[]
  /** Lời nhắc của lệnh, để trả lại khi tính xong. */
  text: string
  /** Chấp nhận một điểm cho phép tính đang làm. `whole`: có cả cao độ (gõ vào, hoặc lấy riêng từng trục). */
  feed(p: Vec, whole?: boolean): void
}

/** Tính một điểm từ hai điểm: M2P, FROM, point filters. */
interface Step {
  kind: 'mid' | 'from' | 'filter'
  ask: [string, string]
  first?: Vec
  /** Những trục lấy từ điểm thứ hai. */
  need?: string
  solve(a: Vec, b: Vec): Vec
}
const filter = (axes: string): Step => {
  const need = [...'XYZ'].filter(a => !axes.includes(a)).join('')
  return { kind: 'filter', ask: [`.${axes} of:`, `(need ${need}):`], need, solve: (a, b) => fromUcs(ucs(), blend(axes, toUcs(ucs(), a), toUcs(ucs(), b))) }
}
function stepFor(name: string): Step | undefined {
  if (name === 'M2P' || name === 'MTP') return { kind: 'mid', ask: ['First point of mid:', 'Second point of mid:'], solve: middle }
  if (name === 'FROM' || name === 'FRO') return { kind: 'from', ask: ['Base point:', 'Offset (@x,y or distance):'], solve: (_, b) => b }
  const axes = /^\.(X|Y|Z|XY|XZ|YZ)$/.exec(name)?.[1]
  return axes ? filter(axes) : undefined
}
/** Điểm gốc của FROM, khi đang hỏi độ lệch. */
const anchor = (l: Live) => {
  const step = l.steps.at(-1)
  return step?.kind === 'from' ? step.first : undefined
}

/** Con trỏ cách đường gióng chừng này pixel thì dính vào. */
const REACH = 10
/** Dừng trên một điểm bao lâu thì điểm đó được truy bắt. */
const PAUSE = 300
const MOST = 7

let live: Live | undefined
const say = (text: string) => AcApDocManager.instance.editor.showMessage(text)
const database = () => AcApDocManager.instance.curDocument.database

const NAMES: Partial<Record<AcDbOsnapMode, string>> = {
  [AcDbOsnapMode.EndPoint]: 'Endpoint',
  [AcDbOsnapMode.MidPoint]: 'Midpoint',
  [AcDbOsnapMode.Center]: 'Center',
  [AcDbOsnapMode.Node]: 'Node',
  [AcDbOsnapMode.Quadrant]: 'Quadrant',
  [AcDbOsnapMode.Intersection]: 'Intersection',
  [AcDbOsnapMode.Insertion]: 'Insertion',
  [AcDbOsnapMode.Perpendicular]: 'Perpendicular',
  [AcDbOsnapMode.Tangent]: 'Tangent',
  [AcDbOsnapMode.Nearest]: 'Nearest'
}
const WORDS: Record<string, AcDbOsnapMode | 'none'> = {
  END: AcDbOsnapMode.EndPoint,
  MID: AcDbOsnapMode.MidPoint,
  INT: AcDbOsnapMode.Intersection,
  CEN: AcDbOsnapMode.Center,
  QUA: AcDbOsnapMode.Quadrant,
  PER: AcDbOsnapMode.Perpendicular,
  TAN: AcDbOsnapMode.Tangent,
  NEA: AcDbOsnapMode.Nearest,
  INS: AcDbOsnapMode.Insertion,
  NOD: AcDbOsnapMode.Node,
  NON: 'none'
}

/** Lệnh đang chờ chỉ điểm. */
export const pointing = () => !!live && !live.input.disposed

/** Dùng một kiểu bắt điểm cho lần bấm kế tiếp, hoặc tính điểm bằng M2P, FROM, point filters. Trả về false nếu không phải từ khoá bắt điểm. */
export function useSnap(word: string): boolean {
  if (!live || live.input.disposed) return false
  const name = word.trim().replace(/^'/, '').toUpperCase()
  const step = stepFor(name)
  if (step) {
    aim.once = undefined
    if (!live.steps.length) live.text = live.input.label.textContent ?? ''
    live.steps.push(step)
    ask(live, step.ask[0])
  } else if (name in WORDS) {
    const mode = WORDS[name]
    if ((mode === AcDbOsnapMode.Perpendicular || mode === AcDbOsnapMode.Tangent) && !live.base) {
      say('<PER and TAN need a previous point>')
      return true
    }
    aim.once = mode
    say(mode === 'none' ? '<No snap for the next point>' : `<${NAMES[mode]} for the next point>`)
  } else return false
  refreshPointer()
  return true
}

function ask(l: Live, text: string) {
  l.input.label.textContent = text
  say(text)
}

/** Vẽ lại đường đang kéo ngay, không phải chờ rê chuột. */
export function refreshPointer() {
  if (live?.client && !live.input.disposed) live.input.updateDynamicPreview(live.input.getPosition(live.client))
}

let done = false
export function installPointInput() {
  if (done) return
  done = true
  const input = AcEdInputManager.prototype as unknown as {
    makeFloatingInputPromise(p: Prompt): Promise<unknown>
    parseCommandLineInput(text: string, handler: unknown, count: number, options: unknown): unknown
    resolvePointInputContext(o: unknown): { referencePoint?: P; cursorPoint: Flat }
  }
  const { makeFloatingInputPromise, parseCommandLineInput, resolvePointInputContext } = input
  let lone = false
  input.parseCommandLineInput = function (text, ...rest) {
    lone = /^-?(\d+\.?\d*|\.\d+)$/.test(text.trim())
    try {
      return parseCommandLineInput.call(this, text, ...rest)
    } finally {
      lone = false
    }
  }
  // Rê hướng rồi gõ chiều dài ở dòng lệnh: đi theo hướng đã khoá hay đường gióng, không theo vị trí thật của con trỏ.
  input.resolvePointInputContext = function (options) {
    const found = resolvePointInputContext.call(this, options)
    if (!live || live.input.disposed) return found
    const from = anchor(live)
    if (from) found.referencePoint = toPoint(from)
    if (!lone || !live.client) return found
    const cursorPoint = live.input.getPosition(live.client)
    return { referencePoint: live.path ? toPoint(live.path.origin) : found.referencePoint, cursorPoint }
  }
  input.makeFloatingInputPromise = function (prompt) {
    const { onFloatingInputCreated } = prompt
    return makeFloatingInputPromise.call(this, {
      ...prompt,
      onFloatingInputCreated(w) {
        guide(w, prompt)
        onFloatingInputCreated?.(w)
      }
    })
  }

  // Các từ như M2P, END gõ ở dòng lệnh; đứng trước thư viện vì nó sẽ báo sai cú pháp.
  window.addEventListener(
    'keydown',
    e => {
      const box = e.target
      if ((e.key !== 'Enter' && e.key !== ' ') || e.isComposing || !live || live.input.disposed) return
      if (!(box instanceof HTMLInputElement) || !box.classList.contains('ml-cli-text')) return
      const text = box.value.trim()
      if (!text || live.prompt.promptOptions.keywords?.findByName(text)) return
      if (!useSnap(text)) {
        const step = live.steps.at(-1)
        if (!step) return
        // Còn thiếu đúng một trục thì gõ thẳng con số của trục đó.
        const axis = step.first && step.need?.length === 1 ? 'XYZ'.indexOf(step.need) : -1
        const size = Number(text)
        // Toạ độ gõ trong lúc tính điểm.
        const manager = AcApDocManager.instance.editor.inputManager as unknown as typeof input
        const p = pointParser && (manager.parseCommandLineInput(text, new pointParser(live.prompt.promptOptions), 2, live.prompt.promptOptions) as P | null)
        if (axis >= 0 && Number.isFinite(size)) live.feed(fromUcs(ucs(), [size, size, size]), true)
        else if (p) live.feed(toVec(p), true)
        else say('<Invalid point>')
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      box.value = ''
      box.dispatchEvent(new Event('input', { bubbles: true }))
    },
    true
  )

  // Shift + chuột phải mở menu bắt điểm; không để thư viện hiểu là Enter.
  let opening = false
  const opens = (target: EventTarget | null) => {
    const view = currentView() as ReturnType<typeof currentView> | undefined
    // Lệnh đang hỏi thứ khác thì chuột phải giữ nghĩa cũ; đang xoay 3D thì Shift và nút phải là kéo bản vẽ.
    if (!view || (!pointing() && (AcApDocManager.instance.editor.isActive || view.mouseBindingMode === '3d'))) return false
    return target instanceof Node && !!(view.canvas === target || view.canvas.parentElement?.contains(target))
  }
  const menu = (e: MouseEvent) => {
    if (e.button !== 2) return
    // Chỉ quyết định lúc nhấn nút: chuột phải là Enter nên lệnh có thể kết thúc trước các sự kiện sau.
    if (e.type === 'pointerdown') opening = e.shiftKey && opens(e.target)
    if (!opening) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.type !== 'contextmenu') return
    opening = false
    state.snapMenu = { x: e.clientX, y: e.clientY }
  }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick', 'contextmenu'] as const) window.addEventListener(type, menu, true)
}

let over: { key: string; timer: ReturnType<typeof setTimeout> } | undefined
const names = new Map<string, string>()
const keyOf = (v: Vec) => v.map(n => n.toPrecision(12)).join()

/** Dừng con trỏ trên một điểm bắt được thì giữ lại điểm đó để gióng; dừng lần nữa thì bỏ. */
function hover(p?: P & { type: AcDbOsnapMode }) {
  const at = p && toVec(p)
  const key = at && state.otrack && p.type !== AcDbOsnapMode.Nearest ? keyOf(at) : ''
  if (over?.key === key) return
  clearTimeout(over?.timer)
  over = undefined
  if (!key) return
  const timer = setTimeout(() => {
    const i = guides.held.findIndex(h => keyOf(h) === key)
    if (i >= 0) guides.held.splice(i, 1)
    else {
      guides.held.push(at!)
      names.set(key, NAMES[p!.type] ?? 'Point')
      if (guides.held.length > MOST) guides.held.shift()
    }
    redraw()
  }, PAUSE)
  over = { key, timer }
}

/** Bỏ mọi điểm đang truy bắt. */
export function forgetTracking() {
  clearTimeout(over?.timer)
  over = undefined
  names.clear()
  Object.assign(guides, { held: [], paths: [], point: undefined, label: '', mid: undefined, link: undefined })
  redraw()
}

/** Kiểu xử lý điểm của thư viện không được xuất ra ngoài, nên lấy lại từ lần hỏi điểm gần nhất. */
let pointParser: (new (o: unknown) => unknown) | undefined

function guide(w: CursorInput, prompt: Prompt) {
  const options = prompt.promptOptions
  live = undefined
  aim.once = aim.base = undefined
  forgetTracking()
  if (prompt.inputCount === 2) pointParser = (prompt.handler as object).constructor as typeof pointParser
  if (prompt.showMetrics === false) return

  // Điểm đầu tiên không có gì để thẳng hàng; góc đối diện của hình chữ nhật mà khoá thì hình bẹp thành một nét.
  const based = options.useBasePoint && options.basePoint
  if (!based || options.free || (options.useDashedLine === false && options.jig)) w.orthoReferencePoint = undefined

  const { onCommit, updateDynamicPreview, dispose, getPosition } = w
  const commit: Commit = function (value, at) {
    if (at && aim.once && aim.once !== 'none' && !w.lastOsnapPoint) {
      say(`<No ${NAMES[aim.once]?.toLowerCase()} here>`)
      return false
    }
    // Gõ hẳn một độ dài thì không cần tính điểm nữa.
    if (!mine.steps.length || (!at && typeof value === 'number')) {
      if (at) aim.once = undefined
      return onCommit?.call(w, value, at)
    }
    if (at) mine.feed(place(currentView(), at, lastPress() ?? currentView().curMousePos, anchor(mine) ?? mine.base))
    else mine.feed(toVec(value as P), true)
    return false
  }
  const mine: Live = (live = {
    input: w,
    prompt,
    base: based ? toVec(options.basePoint!) : undefined,
    steps: [],
    text: '',
    feed(p, whole) {
      const step = mine.steps.at(-1)
      if (!step) return
      aim.once = undefined
      for (const box of [w.inputs?.xInput, w.inputs?.yInput]) if (box) box.userTyped = false
      if (!step.first) {
        step.first = p
        guides[step.kind === 'mid' ? 'mid' : 'link'] = [p]
        ask(mine, step.ask[1])
        redraw()
        return
      }
      const m = step.solve(step.first, p)
      mine.steps.pop()
      guides.mid = guides.link = undefined
      if (mine.steps.length) {
        mine.feed(m, whole || step.kind === 'filter')
        return
      }
      w.label.textContent = mine.text
      landOn(m, true)
      const at = { x: m[0], y: m[1] }
      const last = w.lastPoint
      w.lastPoint = at
      const { value } = w.getDynamicValue(at)
      const flat = !(whole || step.kind === 'filter') || !value || typeof value !== 'object'
      if (onCommit?.call(w, flat ? value : { ...value, z: m[2] }, at) === false && w.disposed) w.lastPoint = last
      redraw()
    }
  })
  aim.base = mine.base
  w.onCommit = commit
  if (w.inputs) w.inputs.onCommit = commit

  w.dispose = function () {
    dispose.call(this)
    if (live !== mine) return
    live = undefined
    aim.once = aim.base = undefined
    state.snapMenu = null
    forgetTracking()
  }
  // Hình đang kéo chạy theo điểm sẽ tính ra chứ không theo con trỏ.
  w.updateDynamicPreview = function (p) {
    const step = mine.steps.at(-1)
    const first = step?.first
    const last = this.lastDynamicPoint
    if (!first || (last && last.x === p.x && last.y === p.y)) return updateDynamicPreview.call(this, p)
    const cursor: Vec = [p.x, p.y, first[2]]
    guides[step!.kind === 'mid' ? 'mid' : 'link'] = [first, cursor]
    redraw()
    const [x, y] = mine.steps.reduceRight<Vec>((to, s) => (s.first ? s.solve(s.first, to) : to), cursor)
    updateDynamicPreview.call(this, { x, y })
  }
  w.getPosition = function (client) {
    mine.client = client
    const from = this.orthoReferencePoint
    aim.base = mine.base ?? (from && toVec(from))
    this.orthoReferencePoint = undefined
    let p: Flat
    try {
      p = getPosition.call(this, client)
    } finally {
      this.orthoReferencePoint = from
    }
    mine.path = undefined
    const shown = guides.paths.length
    Object.assign(guides, { paths: [], point: undefined, label: '' })
    // Điểm bắt được luôn thắng.
    const found = this.lastOsnapPoint
    hover(found ?? undefined)
    if (shown) redraw()
    if (found) return p
    // Đang chỉ điểm để tính (M2P, point filters) thì không khoá theo điểm trước của lệnh.
    const to = steer(client, p, mine.steps.length ? anchor(mine) : from && aim.base, mine)
    return to ? Object.assign(p, { x: to[0], y: to[1] }) : p
  }

  // Cũng vậy với ô cạnh con trỏ: chỉ gõ một số rồi Enter là chiều dài; gõ cả X và Y thì vẫn là toạ độ.
  const { inputs } = w
  if (!inputs?.yInput) return
  const { validateFn } = inputs
  inputs.validateFn = raw => {
    const size = Number(raw.x)
    if (!mine.client || !inputs.xInput.userTyped || inputs.yInput!.userTyped || !raw.x || !Number.isFinite(size)) return validateFn(raw)
    const to = w.getPosition(mine.client)
    const root = anchor(mine)
    const from = mine.path?.origin ?? root ?? (w.orthoReferencePoint && guided() ? mine.base : undefined)
    if (!from) return validateFn(raw)
    const [dx, dy] = [to.x - from[0], to.y - from[1]]
    const far = Math.hypot(dx, dy)
    if (far < 1e-9) return validateFn(raw)
    return { isValid: true, value: { x: from[0] + (dx / far) * size, y: from[1] + (dy / far) * size, z: (root ?? mine.base ?? from)[2] } }
  }
}

function guided() {
  return isOrthoModeEnabled(database()) || isPolarTrackingEnabled(database())
}

/** Đưa con trỏ về mắt lưới, phương Ortho, góc Polar hay đường gióng. undefined = để nguyên. */
function steer(client: Flat, p: Flat, base: Vec | undefined, mine: Live): Vec | undefined {
  const view = currentView()
  const mouse = view.viewportToCanvas(client)
  const m = ucs()
  const ray = rayAt(view, mouse)
  let seen: Vec = [p.x, p.y, base?.[2] ?? 0]
  let moved = false
  if (!view.isPlanView()) {
    // Thư viện luôn tính ở cao độ 0; tìm lại vị trí trên mặt phẳng đi qua điểm trước.
    const hit = planeHit(ray, base ?? m.t, m.z)
    if (hit) seen = hit
  }
  if (state.snap && state.spacing > 0) {
    const u = toUcs(m, seen)
    seen = add(m.t, add(add(mul(m.x, toGrid(u[0], state.spacing)), mul(m.y, toGrid(u[1], state.spacing))), mul(m.z, u[2])))
    moved = true
  }

  const db = database()
  const paths: Path[] = []
  let held: Path | undefined
  if (base && isOrthoModeEnabled(db)) {
    const d = sub(seen, base)
    held = { origin: base, dir: Math.abs(dot(d, m.x)) >= Math.abs(dot(d, m.y)) ? m.x : m.y, name: 'Ortho' }
  } else if (base && isPolarTrackingEnabled(db)) {
    const to = constrainToTracking({ x: seen[0], y: seen[1] }, { x: base[0], y: base[1] }, db)
    const d: Vec = [to.x - base[0], to.y - base[1], 0]
    if (Math.hypot(...d) > 1e-12) paths.push({ origin: base, dir: unit(d), name: 'Polar' })
  }
  if (state.otrack && guides.held.length) {
    const ways = directions(m.x, m.y, isPolarTrackingEnabled(db) ? getPolarang(db) : 90)
    for (const origin of guides.held) for (const dir of ways) paths.push({ origin, dir, name: names.get(keyOf(origin)) ?? 'Point' })
  }

  if (held) seen = add(held.origin, mul(held.dir, dot(sub(seen, held.origin), held.dir)))
  const project = projector(view)
  const on = follow(paths, { ray, mouse: [mouse.x, mouse.y], project, reach: REACH }, held)
  // Chỉ có Ortho mà không gặp đường gióng nào thì không cần vẽ gì thêm.
  if (!on || (held && on.on.length === 1)) return held || moved ? seen : undefined
  const { point, on: shown } = on
  if (shown.length === 1) mine.path = shown[0]
  const format = (v: number) => String(Number(v.toFixed(4)))
  guides.label = shown.map(q => `${q.name}: ${shown.length > 1 ? '' : `${format(gap(point, q.origin))} `}< ${angleOf(q.dir, m.x, m.y)}°`).join(', ')
  guides.paths = shown
  guides.point = point
  redraw()
  // Khi nhìn nghiêng thì giữ luôn cao độ của đường gióng.
  if (!view.isPlanView()) landOn(point)
  return point
}
