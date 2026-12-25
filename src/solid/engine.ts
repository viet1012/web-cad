import type { SolidReply, SolidRequest } from './kernelOps'
import { SolidError } from './kernelOps'
import type { SolidAnswer } from './solid.worker'

/** Một bản nhân 3D chạy ở luồng riêng. Chỉ nạp (khoảng 7 MB) khi dùng tới lần đầu. */
export class Engine {
  private worker?: Worker
  private next = 0
  private readonly waiting = new Map<number, { resolve(r: SolidReply): void; reject(e: Error): void }>()

  get busy() {
    return this.waiting.size > 0
  }

  run(request: SolidRequest): Promise<SolidReply> {
    return new Promise((resolve, reject) => {
      const id = ++this.next
      this.waiting.set(id, { resolve, reject })
      this.start().postMessage({ id, request })
    })
  }

  private start() {
    if (this.worker) return this.worker
    const worker = new Worker(new URL('./solid.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<SolidAnswer>) => {
      const job = this.waiting.get(data.id)
      this.waiting.delete(data.id)
      if (data.reply) job?.resolve(data.reply)
      else job?.reject(new SolidError(data.error))
      // Sau một lần sập, bộ nhớ của nhân không còn tin được: lần sau nạp bản mới.
      if (data.crashed) this.stop('The 3D engine had to restart. Please try again.')
    }
    worker.onerror = e => {
      e.preventDefault()
      this.stop('The 3D engine could not be loaded. Check the connection and try again.')
    }
    return (this.worker = worker)
  }

  /** Dừng ngay, mọi việc đang chờ đều báo lỗi này. */
  stop(reason: string) {
    this.worker?.terminate()
    this.worker = undefined
    const jobs = [...this.waiting.values()]
    this.waiting.clear()
    for (const j of jobs) j.reject(new SolidError(reason))
  }
}
