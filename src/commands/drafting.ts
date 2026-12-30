import { AcApDocManager } from '@mlightcad/cad-simple-viewer'

import { state } from '../state'
import { toggleDynamicInput, toggleOrtho, togglePolar } from './ortho'
import { redraw } from './overlay'
import { forgetTracking, refreshPointer } from './pointInput'
import { askDistance, WriteCommand } from './prompt'

type Switch = 'osnap' | 'grid' | 'snap' | 'otrack' | 'quickProps'
const NAMES: Record<Switch, string> = { osnap: 'Osnap', grid: 'Grid', snap: 'Snap', otrack: 'Object Snap Tracking', quickProps: 'Quick Properties' }

function keep(key: string, value: string) {
  try {
    localStorage.setItem(`cad.${key}`, value)
  } catch {
    // Trình duyệt chặn lưu thì lựa chọn chỉ có tác dụng trong lần mở này.
  }
}

/** Bật, tắt một chế độ vẽ; dùng được cả khi lệnh đang chạy. */
export function flip(name: Switch) {
  state[name] = !state[name]
  keep(name, state[name] ? '1' : '0')
  AcApDocManager.instance.editor.showMessage(`<${NAMES[name]} ${state[name] ? 'on' : 'off'}>`)
  if (name === 'otrack' && !state.otrack) forgetTracking()
  if (name === 'grid') redraw()
  refreshPointer()
}

/** Mở, đóng khung xem các dòng lệnh đã chạy. */
const showLog = () => document.querySelector<HTMLElement>('.ml-cli-up')?.click()

export const KEYS: { key: string; name: string; run: () => void }[] = [
  { key: 'F1', name: 'Bảng phím tắt', run: () => (state.keysHelp = true) },
  { key: 'F2', name: 'Xem lại dòng lệnh', run: showLog },
  { key: 'F3', name: 'Bắt điểm (OSNAP)', run: () => flip('osnap') },
  { key: 'F7', name: 'Lưới (GRID)', run: () => flip('grid') },
  { key: 'F8', name: 'Khoá ngang, dọc (ORTHO)', run: toggleOrtho },
  { key: 'F9', name: 'Bước theo mắt lưới (SNAP)', run: () => flip('snap') },
  { key: 'F10', name: 'Dính góc (POLAR)', run: togglePolar },
  { key: 'F11', name: 'Truy bắt điểm (OTRACK)', run: () => flip('otrack') },
  { key: 'F12', name: 'Ô nhập cạnh con trỏ (DYN)', run: toggleDynamicInput }
]

let done = false
export function installFunctionKeys() {
  if (done) return
  done = true
  window.addEventListener(
    'keydown',
    e => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
      const found = KEYS.find(k => k.key === e.key)
      // Trong khung soạn script, các phím này có việc riêng (F8 nhảy tới lỗi kế tiếp).
      if (!found || !state.ready || state.compare || state.dialog || state.keysHelp || (e.target instanceof Element && e.target.closest('.cm-editor'))) return
      e.preventDefault()
      if (!e.repeat) found.run()
    },
    true
  )
}

/** Bật, tắt bảng thuộc tính nhỏ. */
export class QuickPropsCmd extends WriteCommand {
  async execute() {
    flip('quickProps')
  }
}

/** Đặt khoảng cách mắt lưới. */
export class SpacingCmd extends WriteCommand {
  async execute() {
    const v = await askDistance('Specify grid and snap spacing:', state.spacing)
    if (v === undefined) return
    if (!(v > 0)) return this.warn('The spacing must be greater than 0.')
    state.spacing = v
    keep('spacing', String(v))
  }
}
