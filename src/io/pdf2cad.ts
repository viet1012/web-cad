/**
 * Mở PDF và ảnh scan nhờ dịch vụ pdf2cad (Python: OpenCV, OCR, ezdxf). Trình duyệt không chạy được các thư viện đó,
 * nên app gửi file sang dịch vụ qua đường dẫn /pdf2cad (vite.config.ts và server.mjs chuyển tiếp) rồi nhận DXF về.
 */

/** Gồm cả file mà app chỉ mở được sau khi chuyển. */
export const ACCEPT = '.dwg,.dxf,.pdf,.tif,.tiff,.png,.jpg,.jpeg,.bmp'
const PRIVATE: Record<string, string> = { dft: 'Solid Edge, TopSolid', top: 'TopSolid', sldprt: 'SolidWorks', slddrw: 'SolidWorks', ipt: 'Inventor', idw: 'Inventor' }

export type Kind = 'cad' | 'scan'

const extOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ''
export const isPdf = (name: string) => extOf(name) === 'pdf'
/** Loại file có thể có nhiều trang. */
export const mayHavePages = (name: string) => ['pdf', 'tif', 'tiff'].includes(extOf(name))

/** File này mở bằng cách nào. Không mở được thì báo lỗi kèm cách xử lý. */
export function kindOf(name: string): Kind {
  const ext = extOf(name)
  if (ext === 'dwg' || ext === 'dxf' || ext === 'svg') return 'cad'
  if (ext && ACCEPT.split(',').includes(`.${ext}`)) return 'scan'
  if (PRIVATE[ext]) throw new Error(`"${name}" là định dạng riêng của ${PRIVATE[ext]}. Hãy mở bằng phần mềm đó rồi xuất ra DWG, DXF hoặc PDF.`)
  throw new Error(`"${name}" không mở được. App nhận DWG, DXF, PDF, TIF, PNG, JPG, BMP.`)
}

export interface Service {
  /** Tên máy đang chạy dịch vụ, để người dùng biết file được gửi tới đâu. */
  host: string
  /** Có bộ đọc chữ trên ảnh hay không. */
  ocr: boolean
  /** Số việc đang chạy và đang chờ. */
  waiting: number
  maxMb: number
}

export interface Options {
  /** Ví dụ "1-3,5"; để trống là mọi trang. */
  pages: string
  removeStamps: boolean
  /** Dựng kích thước thật thay cho nét và chữ rời. */
  dimensions: boolean
}

export interface Page {
  page: number
  /** Tên file DXF khi mở trong app. */
  name: string
  scale: string
  /** Có chữ do máy đọc từ ảnh. */
  read: boolean
  warning?: string
  /** Trang này không chuyển được. */
  error?: string
  dxf?: Blob
}

export interface Progress {
  percent: number
  stage: string
}

interface Report {
  page: number
  kind: string
  scale: number
  scale_source: string
  counts: Record<string, number>
  output: string | null
  error: string | null
  warning: string | null
}
interface Job {
  id: string
  status: 'queued' | 'running' | 'done' | 'cancelled' | 'error'
  message: string
  percent: number
  stage: string
  queue_position: number | null
  reports: Report[]
}

const home = () => new URL('pdf2cad/', document.baseURI)

/** Dịch vụ báo lỗi bằng tiếng Việt trong `detail`; còn lại là lỗi của chỗ chuyển tiếp. */
async function read<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => undefined)) as (T & { detail?: unknown }) | undefined
  if (res.ok && body) return body
  if (typeof body?.detail === 'string') throw new Error(body.detail)
  throw new Error(`dịch vụ chuyển file trả về lỗi ${res.status}`)
}

/** Dịch vụ có đang chạy không. */
export async function findService(base: URL = home()): Promise<Service | undefined> {
  try {
    const h = await read<{ ok?: boolean; host?: string; ocr?: boolean; running?: number; queued?: number; max_upload_mb?: number }>(
      await fetch(new URL('api/health', base), { cache: 'no-store', signal: AbortSignal.timeout(6000) })
    )
    return h.ok ? { host: h.host ?? '', ocr: !!h.ocr, waiting: (h.running ?? 0) + (h.queued ?? 0), maxMb: h.max_upload_mb ?? 200 } : undefined
  } catch {
    return undefined
  }
}

const SOURCE: Record<string, string> = {
  dims: 'tính theo số kích thước trên bản vẽ',
  'title-block': 'theo khung tên',
  label: 'theo khung tên',
  ocr: 'theo khung tên',
  free: 'bản vẽ ghi không theo tỷ lệ, tạm lấy 1:1'
}
const tidy = (n: number) => String(Math.round(n * 1000) / 1000)
export function scaleText({ scale, scale_source: from }: Pick<Report, 'scale' | 'scale_source'>) {
  if (from === 'free') return `Tỷ lệ: ${SOURCE.free}`
  if (!SOURCE[from]) return 'Tỷ lệ: không tìm thấy trên bản vẽ, tạm lấy 1:1 theo khổ giấy'
  return `Tỷ lệ ${scale >= 1 ? `1:${tidy(scale)}` : `${tidy(1 / scale)}:1`}, ${SOURCE[from]}`
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    if (signal?.aborted) stop()
    else signal?.addEventListener('abort', stop, { once: true })
  })

/** Chuyển một file thành DXF, mỗi trang một bản. Xong hoặc huỷ thì xoá file khỏi dịch vụ, không để lại ở đó. */
export async function convert(
  file: File,
  options: Options,
  { signal, report, base = home(), every = 1000 }: { signal?: AbortSignal; report?: (p: Progress) => void; base?: URL; every?: number } = {}
): Promise<Page[]> {
  const form = new FormData()
  form.append('files', file, file.name)
  form.append('pages', options.pages.trim())
  form.append('remove_stamps', String(options.removeStamps))
  form.append('dimensions', String(options.dimensions))
  report?.({ percent: 0, stage: 'Đang gửi file' })
  let job = await read<Job>(await fetch(new URL('api/jobs', base), { method: 'POST', body: form, signal }))
  const at = new URL(`api/jobs/${encodeURIComponent(job.id)}`, base)
  try {
    let missed = 0
    while (job.status === 'queued' || job.status === 'running') {
      const ahead = job.status === 'queued' && job.queue_position
      report?.({ percent: job.percent, stage: ahead ? `Đang chờ, thứ ${ahead} trong hàng` : job.stage || 'Đang xử lý' })
      await wait(every, signal)
      try {
        job = await read<Job>(await fetch(at, { cache: 'no-store', signal }))
        missed = 0
      } catch (e) {
        // Mất mạng chốc lát thì hỏi lại; file lớn chạy vài phút, bỏ giữa chừng thì phí.
        if (signal?.aborted || ++missed >= 5) throw e
      }
    }
    if (job.status !== 'done') throw new Error(job.message || 'dịch vụ đã dừng giữa chừng')
    report?.({ percent: 100, stage: 'Đang nhận bản vẽ' })
    const stem = file.name.replace(/\.[^.]+$/, '')
    const reports = [...job.reports].sort((a, b) => a.page - b.page)
    if (!reports.length) throw new Error('không có trang nào được chọn')
    const pages: Page[] = []
    for (const r of reports) {
      const page: Page = {
        page: r.page,
        name: `${stem}${reports.length > 1 ? ` trang ${r.page}` : ''}.dxf`,
        scale: scaleText(r),
        read: !!r.counts?.OCR,
        warning: r.warning ?? undefined,
        error: r.error ?? (r.output ? undefined : 'Trang trống, không có gì để chuyển')
      }
      if (r.output) {
        const res = await fetch(new URL(`${at.pathname}/files/${encodeURIComponent(r.output)}`, base), { signal })
        if (!res.ok) throw new Error(`không tải được trang ${r.page} (lỗi ${res.status})`)
        page.dxf = await res.blob()
      }
      pages.push(page)
    }
    return pages
  } finally {
    void fetch(at, { method: 'DELETE', keepalive: true }).catch(() => undefined)
  }
}
