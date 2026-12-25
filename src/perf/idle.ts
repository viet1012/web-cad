let lastInput = -Infinity
let watching = false

export function watchInput() {
  if (watching) return
  watching = true
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown'])
    window.addEventListener(type, () => (lastInput = performance.now()), { capture: true, passive: true })
}

/** Người dùng đã ngơi tay được bao lâu (ms). */
export const idleFor = () => performance.now() - lastInput

const REST = 400
const POLL = 100

/** Việc nền dừng ở đây cho tới khi người dùng ngơi tay, để kéo và phóng bản vẽ không bị giật. */
export async function untilIdle(cancelled: () => boolean) {
  while (!document.hidden && idleFor() < REST && !cancelled()) await new Promise(r => setTimeout(r, POLL))
}
