import { reactive } from 'vue'

export type DialogName = 'save' | 'plot' | 'table' | 'rules' | 'scan' | 'hatch' | 'layerstate' | null

export interface CompareSide {
  name: string
  label: string
  data: ArrayBuffer
}

/** Trình duyệt chặn lưu dữ liệu trang thì coi như chưa từng chọn. */
function remembered(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export const state = reactive({
  /** null = màn hình bắt đầu */
  source: null as null | { kind: 'new' } | { kind: 'file'; file: File },
  ready: false,
  fileName: '',
  dirty: false,
  canUndo: false,
  canRedo: false,
  autosavedAt: 0,
  /** Tuỳ chọn tự ghi vào file, nhớ cho những lần sau. */
  autoWrite: remembered('cad.autoWrite') === '1',
  /** Bản vẽ đang mở đã có file để ghi thẳng vào. */
  linked: false,
  writtenAt: 0,
  /** Tự ghi đang tạm dừng cho tới lần bấm Lưu kế tiếp. */
  writePaused: false,
  /** Các nút bật, tắt khi vẽ (F3, F7, F9, F11), nhớ cho những lần sau. */
  osnap: remembered('cad.osnap') !== '0',
  otrack: remembered('cad.otrack') !== '0',
  grid: remembered('cad.grid') === '1',
  snap: remembered('cad.snap') === '1',
  /** Bảng thuộc tính nhỏ hiện cạnh con trỏ khi bấm chọn (Ctrl+Shift+P). */
  quickProps: remembered('cad.quickProps') !== '0',
  /** Khoảng cách mắt lưới, dùng chung cho lưới và Snap. */
  spacing: Number(remembered('cad.spacing')) || 10,
  /** Menu bắt điểm tạm thời (Shift + chuột phải). */
  snapMenu: null as { x: number; y: number } | null,
  keysHelp: false,
  busy: '',
  dialog: null as DialogName,
  /** Hai bản đang so sánh: cũ, mới */
  compare: null as [CompareSide, CompareSide] | null
})
