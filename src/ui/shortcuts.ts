type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

const WITH_CTRL: Record<string, string> = { o: 'open', p: 'plot', 1: 'properties' }

/** Lệnh ứng với phím Ctrl như AutoCAD. Các phím F nằm trong commands/drafting.ts, Ctrl+S trong App.vue. */
export function shortcutFor(e: Keys): string | undefined {
  if (e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey)) return undefined
  return WITH_CTRL[e.key.toLowerCase()]
}

/** `usable`: đang ở khung vẽ, không có hộp thoại hay trang so sánh. */
export function installShortcuts(usable: () => boolean, run: (command: string) => void) {
  window.addEventListener(
    'keydown',
    e => {
      const command = shortcutFor(e)
      if (!command || !usable() || (e.target instanceof Element && e.target.closest('.cm-editor'))) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) run(command)
    },
    true
  )
}
