export interface WritableHandle {
  name: string
  createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>
  getFile(): Promise<File>
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>
}

/** Lý do không tự ghi được, để báo cho người dùng. */
export class WriteBlocked extends Error {}

const hashOf = async (data: Blob | ArrayBuffer) => {
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].join()
}

/** Tăng mỗi khi người dùng tự bấm Lưu. Dùng chung vì hai lần "Lưu thành" có thể chọn cùng một file. */
let manual = 0
let turn: Promise<unknown> = Promise.resolve()
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const result = turn.then(job)
  turn = result.catch(() => {})
  return result
}

/** Một file trên máy mà người dùng đã chọn để lưu vào. */
export class FileTarget {
  private seen?: { time: number; size: number; hash: string }
  readonly handle: WritableHandle
  constructor(handle: WritableHandle) {
    this.handle = handle
  }

  /** Người dùng bấm Lưu: luôn ghi. */
  async save<T extends { bytes: ArrayBuffer }>(make: () => Promise<T>): Promise<T> {
    manual++
    const made = await make()
    await inTurn(() => this.put(made.bytes))
    return made
  }

  /**
   * App tự ghi. Trả về false khi không còn cần nữa: người dùng vừa tự lưu, hoặc đã chuyển sang bản vẽ khác.
   * Có gì bất thường thì báo WriteBlocked và để nguyên file.
   */
  async autoSave(make: () => Promise<ArrayBuffer>, wanted: () => boolean): Promise<boolean> {
    const at = manual
    const current = () => at === manual && wanted()
    if (!current()) return false
    await this.check()
    const bytes = await make()
    return inTurn(async () => {
      if (!current()) return false
      // Kiểm tra lại sát lúc ghi, vì tạo DWG lớn có thể mất cả phút.
      await this.check()
      if (!current()) return false
      try {
        await this.put(bytes)
      } catch (error) {
        throw new WriteBlocked(`Không ghi được vào file (${(error as Error).message}). File có thể đang mở trong chương trình khác.`)
      }
      return true
    })
  }

  private async put(bytes: ArrayBuffer) {
    // Trình duyệt ghi ra file tạm, tới lúc close() mới thay file thật, nên lỗi giữa chừng không làm hỏng file.
    const writer = await this.handle.createWritable()
    try {
      await writer.write(new Blob([bytes]))
      await writer.close()
    } catch (error) {
      await writer.abort?.().catch(() => {})
      throw error
    }
    const hash = await hashOf(bytes)
    const file = await this.handle.getFile().catch(() => undefined)
    this.seen = { time: file?.size === bytes.byteLength ? file.lastModified : 0, size: bytes.byteLength, hash }
  }

  private async check() {
    const { handle, seen } = this
    if (handle.queryPermission && (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      throw new WriteBlocked('Trình duyệt không còn cho phép ghi vào file này. Bấm Lưu để cho phép lại.')
    }
    let file: File
    try {
      file = await handle.getFile()
    } catch {
      throw new WriteBlocked('Không tìm thấy file. Có thể nó đã bị xoá, đổi tên hoặc ổ đĩa mất kết nối. Bấm "Lưu thành…" để chọn lại.')
    }
    if (!seen || (file.lastModified === seen.time && file.size === seen.size)) return
    // Phần mềm đồng bộ có thể chỉ đổi giờ của file, nên so cả nội dung.
    if (file.size !== seen.size || (await hashOf(file)) !== seen.hash) {
      throw new WriteBlocked('File đã bị chương trình khác sửa, nên app không ghi đè. Bấm "Lưu thành…" để lưu ra file khác, hoặc bấm Lưu nếu chắc chắn muốn ghi đè.')
    }
    seen.time = file.lastModified
  }
}
