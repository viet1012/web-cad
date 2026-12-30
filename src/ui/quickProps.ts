import { AcApDocManager, AcApLayerService, type AcTrView2d, eventBus } from '@mlightcad/cad-simple-viewer'
import type { AcDbEntity } from '@mlightcad/data-model'
import { reactive, watch } from 'vue'

import { change } from '../commands/geometry'
import { assign, summarize, type Summary } from '../commands/quickProps'
import { state } from '../state'
import { check } from './check'
import { revision } from './revision'

export const quick = reactive({
  summary: undefined as Summary | undefined,
  /** Chỗ vừa bấm trên khung vẽ. */
  at: { x: 0, y: 0 },
  /** Chỗ người dùng đã kéo bảng tới; những lần sau hiện ở đó. */
  pinned: undefined as { x: number; y: number } | undefined,
  why: ''
})

const app = () => AcApDocManager.instance
const view = () => app().curView as AcTrView2d | undefined
/** Đang mở bảng Properties lớn thì bảng nhỏ là thừa. */
const paletteOpen = () => !!document.querySelector('.ml-entity-properties')?.getClientRects().length

/** Đối tượng đang chọn là do bấm chuột, không phải do lệnh hay bảng khác chọn hộ. */
let wanted = false
let clickedAt = -Infinity
let timer: ReturnType<typeof setTimeout> | undefined

function selected(): AcDbEntity[] {
  const table = app().curDocument?.database.tables.blockTable
  return (view()?.selectionSet.ids ?? []).map(id => table?.getEntityById(id)).filter((e): e is AcDbEntity => !!e)
}
function refresh() {
  quick.why = ''
  const items = wanted && state.quickProps && !app().editor.isActive && !check.open && !revision.open && !paletteOpen() ? selected() : []
  const db = app().curDocument?.database
  quick.summary = db && summarize(db, items, items.every(e => AcApLayerService.isEntityOnLockedLayer(db, e)))
}
/** Chờ một nhịp: bấm đúp thì mở bảng lớn chứ không nháy bảng nhỏ. */
function later() {
  clearTimeout(timer)
  timer = setTimeout(refresh, 220)
}
function onAdded() {
  if (performance.now() - clickedAt < 1000) wanted = true
  later()
}
function onRemoved() {
  if (view()?.selectionSet.count) return later()
  wanted = false
  quick.summary = undefined
}

/** Ẩn cho lần chọn này. Chọn cái khác thì bảng hiện lại. */
export function dismiss() {
  wanted = false
  quick.summary = undefined
}

/** Sửa mọi đối tượng đang chọn. Trả về false nếu giữ nguyên giá trị cũ. */
export function edit(key: string, text: string): boolean {
  const items = selected()
  if (!items.length || app().editor.isActive) return false
  // Thử trên bản sao trước, để giá trị sai không để lại một bước Undo trống.
  quick.why = assign(items[0].clone(), key, text) ?? ''
  if (quick.why) return false
  const done = change(app().context, items, e => void assign(e, key, text))
  refresh()
  if (done < items.length) quick.why = done ? `${items.length - done} đối tượng nằm trên layer khoá nên giữ nguyên.` : 'Layer đang khoá nên không sửa được.'
  return done > 0
}

let ready = false
export function installQuickProps() {
  if (ready) return
  ready = true
  const seen = new WeakSet<object>()
  const attach = () => {
    const set = view()?.selectionSet
    if (set && !seen.has(set)) {
      seen.add(set)
      set.events.selectionAdded.addEventListener(onAdded)
      set.events.selectionRemoved.addEventListener(onRemoved)
    }
    later()
  }
  const click = (e: PointerEvent) => {
    if (e.button !== 0 || e.target !== view()?.canvas) return
    clickedAt = performance.now()
    quick.at = { x: e.clientX, y: e.clientY }
  }
  window.addEventListener('pointerdown', click, true)
  window.addEventListener('pointerup', click, true)
  const { events } = app().editor
  events.commandWillStart.addEventListener(() => (quick.summary = undefined))
  events.commandEnded.addEventListener(later)
  app().events.documentActivated.addEventListener(() => {
    dismiss()
    attach()
  })
  eventBus.on('undo-stack-changed', attach)
  watch(() => [state.quickProps, check.open, revision.open], refresh)
  attach()
}
