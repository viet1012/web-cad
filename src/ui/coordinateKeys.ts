/**
 * Cho gõ toạ độ liền mạch như AutoCAD trong ô nhập cạnh con trỏ:
 *  - `100,50`  : dấu phẩy nhảy sang ô Y;
 *  - `100<45`  : chuyển cả phần đã gõ xuống dòng lệnh (khoảng cách < góc).
 * (`@10,20` và `#10,20` thư viện đã tự chuyển xuống dòng lệnh.)
 */
export function installCoordinateKeys() {
  document.addEventListener(
    'keydown',
    e => {
      const input = e.target as HTMLInputElement
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      if (!(input instanceof HTMLInputElement) || !input.matches('.ml-floating-input input')) return
      const boxes = [...(input.closest('.ml-floating-input')?.querySelectorAll('input') ?? [])]
      const first = boxes.length === 2 && boxes[0] === input
      if (!first || !/^-?[\d.]+$/.test(input.value.trim())) return
      if (e.key === ',') {
        e.preventDefault()
        e.stopPropagation()
        boxes[1].focus()
        boxes[1].select()
      } else if (e.key === '<') {
        const line = document.querySelector<HTMLInputElement>('.ml-cli-text')
        if (!line) return
        e.preventDefault()
        e.stopPropagation()
        line.focus()
        line.value = `${input.value.trim()}<`
        line.dispatchEvent(new Event('input', { bubbles: true }))
      }
    },
    true
  )
}
