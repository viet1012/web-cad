import { reactive } from 'vue'

export type DialogName = 'save' | 'plot' | 'table' | null

export interface CompareSide {
  name: string
  label: string
  data: ArrayBuffer
}

export const state = reactive({
  /** null = màn hình bắt đầu */
  source: null as null | { kind: 'new' } | { kind: 'file'; file: File },
  ready: false,
  fileName: '',
  dirty: false,
  autosavedAt: 0,
  busy: '',
  dialog: null as DialogName,
  /** Hai bản đang so sánh: cũ, mới */
  compare: null as [CompareSide, CompareSide] | null
})
