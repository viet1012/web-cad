/** Đọc lần lượt từng dòng của một chuỗi lớn mà không tách sẵn thành mảng (file 300 MB sẽ tốn thêm vài GB). */
export class Lines {
  private readonly text: string
  private at = 0
  private ahead: string[] = []

  constructor(text: string) {
    this.text = text
  }

  private read(): string | undefined {
    const { text, at } = this
    if (at > text.length) return undefined
    const end = text.indexOf('\n', at)
    this.at = (end < 0 ? text.length : end) + 1
    if (end < 0) return text.slice(at)
    return text.slice(at, end > at && text.charCodeAt(end - 1) === 13 ? end - 1 : end)
  }

  next(): string | undefined {
    return this.ahead.length ? this.ahead.shift() : this.read()
  }

  /** Nhìn trước, 0 là dòng kế tiếp. */
  peek(n: number): string | undefined {
    while (this.ahead.length <= n) {
      const line = this.read()
      if (line === undefined) return undefined
      this.ahead.push(line)
    }
    return this.ahead[n]
  }
}
