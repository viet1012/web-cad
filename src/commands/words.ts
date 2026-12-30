export const CASES = ['Upper', 'Lower', 'Title', 'Sentence'] as const
export type Case = (typeof CASES)[number]

/** Mã định dạng của MTEXT và ký hiệu %%c, \U+00D8: không phải chữ, đổi hoa thường sẽ hỏng. */
const CODES = /(\\U\+[0-9A-Fa-f]{4}|\\M\+\w{5}|%%\d{3}|%%[A-Za-z]|\\[LlOoKkPXN~\\{}]|\\[A-Za-z][^;\\{}]*;|[{}])/

export function changeCase(text: string, to: Case): string {
  let fresh = true
  return text
    .split(CODES)
    .map((part, i) => {
      if (i % 2) {
        // Xuống dòng thì bắt đầu câu mới.
        if (part === '\\P') fresh = true
        return part
      }
      if (to === 'Upper') return part.toLocaleUpperCase('vi')
      const low = part.toLocaleLowerCase('vi')
      if (to === 'Lower') return low
      if (to === 'Title') return low.replace(/(^|[^\p{L}\p{M}\p{N}'’])(\p{L})/gu, (_, before: string, c: string) => before + c.toLocaleUpperCase('vi'))
      return low.replace(/[\p{L}\p{N}]|[.!?](?=\s|$)/gu, c => {
        if (/[.!?]/.test(c)) return (fresh = true), c
        const out = fresh ? c.toLocaleUpperCase('vi') : c
        fresh = false
        return out
      })
    })
    .join('')
}

/** Bảng CSV mở được bằng Excel: có BOM để đúng dấu tiếng Việt, và không để Excel hiểu ô chữ là công thức. */
export function toCsv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    const text = typeof v === 'string' && /^[=+\-@\t]/.test(v) && !/^[-+]?[\d.,]+$/.test(v) ? `'${v}` : String(v)
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return `\uFEFF${rows.map(r => r.map(cell).join(',')).join('\r\n')}`
}
