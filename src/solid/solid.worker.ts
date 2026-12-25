import init from 'replicad-opencascadejs'
import wasmUrl from 'virtual:kernel-wasm'

import { solidKernel, type SolidReply, type SolidRequest } from './kernelOps'

export type SolidAnswer = { id: number; reply?: SolidReply; error?: string; crashed?: boolean }

// Nạp một lần rồi giữ lại: các lệnh sau chạy ngay.
const ready = download()
  .then(wasmBinary => init({ wasmBinary, print() {}, printErr() {} }))
  .then(solidKernel)
ready.catch(error => {
  // Báo ra ngoài để luồng này được thay bằng bản mới, lần sau tải lại.
  setTimeout(() => {
    throw error
  })
})

/** Bản phát hành nén sẵn file này, nên máy chủ tĩnh nào cũng gửi bản nhỏ mà không cần cấu hình. */
async function download(): Promise<ArrayBuffer> {
  const res = await fetch(wasmUrl)
  if (!res.ok) throw new Error(`${res.status} ${wasmUrl}`)
  const bytes = await res.arrayBuffer()
  const [a, b] = new Uint8Array(bytes, 0, 2)
  // Có máy chủ tự khai báo file .gz là đã nén, khi đó trình duyệt đã giải nén rồi.
  if (a !== 0x1f || b !== 0x8b) return bytes
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

self.onmessage = async (e: MessageEvent<{ id: number; request: SolidRequest }>) => {
  const post = (a: SolidAnswer) => (self as unknown as Worker).postMessage(a)
  const { id, request } = e.data
  const kernel = await ready.catch(() => undefined)
  if (!kernel) return
  try {
    post({ id, reply: kernel(request) })
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined
    if (cause) console.warn('3D:', cause)
    post({ id, error: error instanceof Error ? error.message : String(error), crashed: cause === 'crash' })
  }
}
