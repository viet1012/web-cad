import { AcApDocManager } from '@mlightcad/cad-simple-viewer'

let shown = ''
export const layoutTabs = { refreshing: false }

const signature = () =>
  [...AcApDocManager.instance.curDocument.database.objects.layout.newIterator()]
    .map(l => `${l.layoutName}|${l.blockTableRecordId}`)
    .join('\n')

/** Thanh tab chỉ đọc lại danh sách layout khi bản vẽ được kích hoạt, nên báo lại khi danh sách đổi. */
export function refreshLayoutTabs() {
  const now = signature()
  if (now === shown) return
  shown = now
  const { curDocument: doc, events } = AcApDocManager.instance
  layoutTabs.refreshing = true
  try {
    events.documentActivated.dispatch({ doc, mode: doc.openMode })
  } finally {
    layoutTabs.refreshing = false
  }
}

export const rememberLayouts = () => (shown = signature())
