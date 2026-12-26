import { ElMessage } from 'element-plus'
import { reactive } from 'vue'

import { expectConverted } from '../io/autosave'
import { convert, findService, kindOf, type Options, type Page, type Progress, type Service } from '../io/pdf2cad'
import { state } from '../state'

/** Hộp thoại đổi PDF, ảnh scan sang bản vẽ. */
export const scan = reactive({
  file: undefined as File | undefined,
  step: 'ask' as 'ask' | 'work' | 'pick',
  /** undefined = đang tìm, null = không thấy. */
  service: undefined as Service | null | undefined,
  options: { pages: '', removeStamps: true, dimensions: false } as Options,
  progress: { percent: 0, stage: '' } as Progress,
  pages: [] as Page[],
  error: ''
})

let open: (file: File) => void = () => undefined
/** Mở một file DXF, DWG tuỳ đang ở màn hình bắt đầu hay đang có bản vẽ. */
export const onScanned = (fn: typeof open) => (open = fn)

let running: AbortController | undefined

/** Trả về true nếu đây là file cần chuyển và hộp thoại đã mở; false là bản vẽ mở thẳng được. Loại khác thì báo lỗi. */
export function offer(file: File): boolean {
  if (kindOf(file.name) === 'cad') return false
  const old = scan.file
  const same = old && old.name === file.name && old.size === file.size && old.lastModified === file.lastModified
  scan.file = file
  scan.error = ''
  // Bản nhiều trang: mở trang khác của file vừa chuyển thì không phải chuyển lại.
  scan.step = same && scan.pages.length ? 'pick' : 'ask'
  if (scan.step === 'ask') {
    scan.pages = []
    scan.options.pages = ''
    void look()
  }
  state.dialog = 'scan'
  return true
}

export async function look() {
  scan.service = undefined
  scan.service = (await findService()) ?? null
}

export async function begin() {
  const { file, service } = scan
  if (!file || !service) return
  scan.error = ''
  if (file.size > service.maxMb * 1e6) {
    scan.error = `File nặng ${Math.ceil(file.size / 1e6)} MB, dịch vụ chỉ nhận tới ${service.maxMb} MB.`
    return
  }
  const mine = (running = new AbortController())
  scan.step = 'work'
  try {
    const pages = await convert(file, scan.options, { signal: mine.signal, report: p => (scan.progress = p) })
    if (mine.signal.aborted) return
    scan.pages = pages
    scan.step = 'pick'
    if (pages.length === 1 && pages[0].dxf && !pages[0].warning) openPage(pages[0])
  } catch (e) {
    if (mine.signal.aborted) return
    console.error(e)
    scan.step = 'ask'
    scan.error = `Chưa chuyển được: ${(e as Error).message}`
    void look()
  }
}

export function stop() {
  running?.abort(new Error('Đã huỷ'))
  running = undefined
  if (scan.step === 'work') scan.step = 'ask'
}

export function openPage(page: Page) {
  if (!page.dxf) return
  state.dialog = null
  expectConverted(page.name)
  open(new File([page.dxf], page.name))
  if (page.read) ElMessage({ type: 'info', duration: 15000, showClose: true, message: 'Chữ trên bản này do máy đọc từ ảnh. Hãy so lại số kích thước với bản gốc, nhất là chữ ở layer TEXT_CHECK.' })
}
