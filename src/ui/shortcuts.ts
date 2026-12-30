type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

const WITH_CTRL: Record<string, string> = { a: 'selectall', o: 'open', p: 'plot', 1: 'properties' }

/** Lệnh ứng với phím Ctrl như AutoCAD. Các phím F nằm trong commands/drafting.ts, Ctrl+S trong App.vue. */
export function shortcutFor(e: Keys): string | undefined {
  if (e.altKey || !(e.ctrlKey || e.metaKey)) return undefined
  if (e.shiftKey) return e.key.toLowerCase() === 'p' ? 'qpmode' : undefined
  return WITH_CTRL[e.key.toLowerCase()]
}

/** Đang gõ dở trong một ô thì Ctrl+A là chọn hết chữ trong ô đó. Dòng lệnh còn trống thì không tính. */
const typing = (e: KeyboardEvent) => {
  const box = e.target
  if (box instanceof HTMLInputElement) return !box.classList.contains('ml-cli-text') || !!box.value
  return box instanceof HTMLElement && (box.isContentEditable || box.tagName === 'TEXTAREA')
}

/** `usable`: đang ở khung vẽ, không có hộp thoại hay trang so sánh. */
export function installShortcuts(usable: () => boolean, run: (command: string) => void) {
  window.addEventListener(
    'keydown',
    e => {
      const command = shortcutFor(e)
      if (!command || !usable() || (e.target instanceof Element && e.target.closest('.cm-editor'))) return
      if (command === 'selectall' && typing(e)) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) run(command)
    },
    true
  )
}
