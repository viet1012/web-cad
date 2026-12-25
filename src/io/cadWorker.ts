import type { CadRequest, CadResponse, StoredDigest } from './cad.worker'
import type { Census } from './census'
import type { Diff } from './digest'

/** Chạy một việc trong worker riêng rồi giải phóng ngay để trả lại bộ nhớ WASM. */
function run(request: CadRequest): Promise<CadResponse> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./cad.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<CadResponse>) => {
      worker.terminate()
      if (e.data.error === undefined) resolve(e.data)
      else reject(new Error(e.data.error || 'Lỗi không xác định'))
    }
    worker.onerror = e => {
      worker.terminate()
      reject(new Error(e.message || 'Không tải được bộ xử lý bản vẽ'))
    }
    worker.postMessage(request)
  })
}

export const dwgToDxf = async (data: ArrayBuffer) => (await run({ op: 'dwg2dxf', data })).buffer!
export const dxfToDwg = async (dxf: Blob, version: string) => (await run({ op: 'dxf2dwg', dxf, version })).buffer!
export const cleanDxf = async (dxf: Blob) => (await run({ op: 'fixdxf', dxf })).buffer!
export const gzipDxf = async (dxf: Blob) => (await run({ op: 'gzip', dxf })).buffer!
export const pack = async (dxf: Blob, previous?: StoredDigest) =>
  (await run({ op: 'pack', dxf, previous })) as { buffer: ArrayBuffer; digest: ArrayBuffer; diff?: Diff }
export const diffStored = async (from: StoredDigest, to: StoredDigest) => (await run({ op: 'diff', from, to })).diff!
/** Đối tượng bị rơi khi ghi DWG. */
export const verifyDwg = async (dxf: Blob, dwg: Blob, version: string): Promise<Census> =>
  (await run({ op: 'verify', dxf, dwg, version })).lost!
/** Đối tượng bị rơi giữa hai bản DXF. */
export const lostBetween = async (before: Blob, after: Blob): Promise<Census> => (await run({ op: 'lost', before, after })).lost!
export const archive = async (data: Blob) => (await run({ op: 'archive', data })) as { buffer: ArrayBuffer; hash: string }
export const diffDxf = async (from: Blob, to: Blob) => (await run({ op: 'compare', from, to })).diff!
