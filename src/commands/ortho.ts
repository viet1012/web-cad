import {
  AcApDocManager,
  AcEdInputManager,
  type AcEdPromptPointOptions,
  type AcTrView2d,
  constrainToOrtho,
  constrainToTracking,
  isOrthoModeEnabled,
  isPolarTrackingEnabled,
  togglePolarTracking
} from '@mlightcad/cad-simple-viewer'
import { AcDbDatabase, AcDbSystemVariables, AcDbSysVarManager } from '@mlightcad/data-model'

import { planeHit } from '../solid/aim'
import type { Vec } from '../solid/vec'
import { state } from '../state'
import { currentView, rayAt, toVec, ucs } from './space'

type Flat = { x: number; y: number }

/** Ô nhập chạy theo con trỏ của thư viện (lớp này không được xuất ra ngoài). */
interface CursorInput {
  disposed: boolean
  orthoReferencePoint?: Flat & { z?: number }
  lastOsnapPoint?: object | null
  inputs?: {
    xInput: { userTyped: boolean }
    yInput?: { userTyped: boolean }
    validateFn(raw: { x: string; y?: string }): { isValid: boolean; value?: unknown }
  }
  getPosition(client: Flat): Flat
  updateDynamicPreview(p: Flat): void
}
interface Prompt {
  promptOptions: Partial<AcEdPromptPointOptions> & { free?: boolean }
  onFloatingInputCreated?: (input: CursorInput) => void
}

let live: { input: CursorInput; client?: Flat } | undefined

/** Bấm F8: khoá con trỏ theo phương ngang, dọc của hệ trục đang dùng. */
export function toggleOrtho() {
  const { curDocument, editor } = AcApDocManager.instance
  const db = curDocument.database
  db.orthomode = db.orthomode ? 0 : 1
  editor.showMessage(db.orthomode ? '<Ortho on>' : '<Ortho off>')
}

let done = false
export function installOrtho() {
  if (done) return
  done = true
  keepOutOfUndo()

  const db = () => AcApDocManager.instance.curDocument?.database as AcDbDatabase | undefined
  // Ortho và Polar không bật cùng lúc, như AutoCAD.
  AcDbSysVarManager.instance().events.sysVarChanged.addEventListener(({ name, database }) => {
    const mine = db()
    if (!mine || (database && database !== mine)) return
    const which = name.toUpperCase()
    if (which === AcDbSystemVariables.ORTHOMODE) {
      if (isOrthoModeEnabled(mine) && isPolarTrackingEnabled(mine)) togglePolarTracking(mine)
    } else if (which === AcDbSystemVariables.POLARMODE) {
      if (isPolarTrackingEnabled(mine) && mine.orthomode) mine.orthomode = 0
    } else return
    // Đường đang kéo đổi ngay, không phải chờ rê chuột.
    if (live?.client && !live.input.disposed) live.input.updateDynamicPreview(live.input.getPosition(live.client))
  })

  const input = AcEdInputManager.prototype as unknown as {
    makeFloatingInputPromise(p: Prompt): Promise<unknown>
    resolvePointInputContext(o: unknown): { referencePoint?: Flat; cursorPoint: Flat }
  }
  const { makeFloatingInputPromise, resolvePointInputContext } = input
  // Rê hướng rồi gõ chiều dài ở dòng lệnh: đi theo hướng đã khoá, không theo vị trí thật của con trỏ.
  input.resolvePointInputContext = function (options) {
    const found = resolvePointInputContext.call(this, options)
    return live?.client && !live.input.disposed && guided() ? { ...found, cursorPoint: live.input.getPosition(live.client) } : found
  }
  input.makeFloatingInputPromise = function (prompt) {
    const { onFloatingInputCreated } = prompt
    return makeFloatingInputPromise.call(this, {
      ...prompt,
      onFloatingInputCreated(w) {
        guide(w, prompt.promptOptions)
        onFloatingInputCreated?.(w)
      }
    })
  }

  window.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'F8' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
      // Trong khung soạn script, F8 là phím nhảy tới lỗi kế tiếp.
      if (!state.ready || state.compare || state.dialog || (e.target instanceof Element && e.target.closest('.cm-editor'))) return
      e.preventDefault()
      if (!e.repeat) toggleOrtho()
    },
    true
  )
}

/** Thư viện ghi ORTHOMODE vào bước Undo của lệnh đang chạy: huỷ lệnh thì nó tự nhảy về, và nút ở thanh trạng thái không đổi theo. */
function keepOutOfUndo() {
  type Inside = { _orthomode: number; triggerSysVarChangedEvent(name: string, old: unknown, next: unknown): void }
  Object.defineProperty(AcDbDatabase.prototype, 'orthomode', {
    configurable: true,
    get(this: Inside) {
      return this._orthomode
    },
    set(this: Inside, value: number) {
      const old = this._orthomode
      const next = Number(value) ? 1 : 0
      if (old === next) return
      this._orthomode = next
      this.triggerSysVarChangedEvent(AcDbSystemVariables.ORTHOMODE, old, next)
    }
  })
}

function guide(w: CursorInput, options: Prompt['promptOptions']) {
  // Điểm đầu tiên không có gì để thẳng hàng; góc đối diện của hình chữ nhật mà khoá thì hình bẹp thành một nét.
  const based = options.useBasePoint && options.basePoint
  if (!based || options.free || (options.useDashedLine === false && options.jig)) w.orthoReferencePoint = undefined

  const mine: typeof live = (live = { input: w })
  const { getPosition } = w
  w.getPosition = function (client) {
    mine.client = client
    const from = this.orthoReferencePoint
    this.orthoReferencePoint = undefined
    let p: Flat
    try {
      p = getPosition.call(this, client)
    } finally {
      this.orthoReferencePoint = from
    }
    // Điểm bắt được luôn thắng.
    if (!from || this.lastOsnapPoint) return p
    const db = AcApDocManager.instance.curDocument.database
    if (!guided()) return p
    const ortho = isOrthoModeEnabled(db)
    const seen = onPlane(currentView(), client, toVec(based ? options.basePoint! : from)) ?? p
    const to = ortho ? constrainToOrtho(seen, from, db) : constrainToTracking(seen, from, db)
    return Object.assign(p, { x: to.x, y: to.y })
  }

  // Cũng vậy với ô cạnh con trỏ: chỉ gõ một số rồi Enter là chiều dài; gõ cả X và Y thì vẫn là toạ độ.
  const { inputs } = w
  if (!inputs?.yInput || !based) return
  const { validateFn } = inputs
  inputs.validateFn = raw => {
    const from = w.orthoReferencePoint
    const size = Number(raw.x)
    if (!from || !mine.client || !inputs.xInput.userTyped || inputs.yInput!.userTyped || !raw.x || !Number.isFinite(size) || !guided()) return validateFn(raw)
    const to = w.getPosition(mine.client)
    const [dx, dy] = [to.x - from.x, to.y - from.y]
    const far = Math.hypot(dx, dy)
    if (far < 1e-9) return validateFn(raw)
    return { isValid: true, value: { x: from.x + (dx / far) * size, y: from.y + (dy / far) * size, z: options.basePoint!.z ?? 0 } }
  }
}

function guided() {
  const db = AcApDocManager.instance.curDocument.database
  return isOrthoModeEnabled(db) || isPolarTrackingEnabled(db)
}

/** Khi nhìn nghiêng, tìm vị trí con trỏ trên mặt phẳng đi qua điểm trước, vì thư viện luôn tính ở cao độ 0. */
function onPlane(view: AcTrView2d, client: Flat, through: Vec): Flat | undefined {
  if (view.isPlanView()) return undefined
  const hit = planeHit(rayAt(view, view.viewportToCanvas(client)), through, ucs().z)
  return hit && { x: hit[0], y: hit[1] }
}
