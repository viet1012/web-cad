import { AcApDocManager, isOrthoModeEnabled, isPolarTrackingEnabled, togglePolarTracking } from '@mlightcad/cad-simple-viewer'
import { AcDbDatabase, AcDbSystemVariables, AcDbSysVarManager } from '@mlightcad/data-model'

import { refreshPointer } from './pointInput'

const say = (text: string) => AcApDocManager.instance.editor.showMessage(text)

/** F8: khoá con trỏ theo phương ngang, dọc của hệ trục đang dùng. */
export function toggleOrtho() {
  const db = AcApDocManager.instance.curDocument.database
  db.orthomode = db.orthomode ? 0 : 1
  say(db.orthomode ? '<Ortho on>' : '<Ortho off>')
}

/** F10: dính vào các góc Polar khi con trỏ tới gần. */
export function togglePolar() {
  const db = AcApDocManager.instance.curDocument.database
  togglePolarTracking(db)
  say(isPolarTrackingEnabled(db) ? '<Polar on>' : '<Polar off>')
}

let lastDynamic = 3
/** F12: ô nhập chạy theo con trỏ. */
export function toggleDynamicInput() {
  const vars = AcDbSysVarManager.instance()
  const db = AcApDocManager.instance.curDocument.database
  const now = Number(vars.getVar(AcDbSystemVariables.DYNMODE, db))
  if (now) lastDynamic = now
  vars.setVar(AcDbSystemVariables.DYNMODE, now ? 0 : lastDynamic, db)
  say(now ? '<Dynamic Input off>' : '<Dynamic Input on>')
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
    refreshPointer()
  })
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
