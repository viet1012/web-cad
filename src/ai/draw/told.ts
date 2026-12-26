/** Câu trả lời app đã viết cho lần chạy script gần nhất. Script vẽ nhiều chi tiết thì gộp lại. */
let run: unknown
let replies: { key: string; text: string }[] = []

export const told = {
  /** `key` là đoạn chữ chắc chắn có trong kết quả trả về cho mô hình. */
  add(of: unknown, key: string, text: string) {
    if (of !== run) replies = []
    run = of
    replies.push({ key: JSON.stringify(key).slice(1, -1), text })
  },
  find: (result: string) => (replies.some(r => result.includes(r.key)) ? replies.map(r => r.text).join('\n\n') : undefined)
}
