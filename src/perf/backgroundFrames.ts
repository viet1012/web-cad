/**
 * Trình duyệt ngừng gọi requestAnimationFrame và hãm setTimeout khi tab bị ẩn hoặc cửa sổ bị che.
 * Lõi CAD lại chờ hai hàm này giữa các phần việc, nên đang mở file mà chuyển màn hình là việc đứng lại.
 * Ở đây, khi tab ẩn thì nhịp được lấy từ một worker (worker không bị hãm). Khi tab hiện, mọi thứ
 * chạy bằng hàm gốc của trình duyệt.
 */
const TICK = 30
/** Ẩn quá lâu thì thôi giữ nhịp để đỡ tốn máy; việc còn dở chạy tiếp khi quay lại. */
const MAX_HIDDEN = 15 * 60_000
/** Mã của các hẹn giờ do mình quản lý, tách khỏi mã của trình duyệt. */
const OWN = 1e9

let installed = false

export function keepWorkingInBackground() {
  if (installed) return
  installed = true

  const nativeFrame = window.requestAnimationFrame.bind(window)
  const nativeCancel = window.cancelAnimationFrame.bind(window)
  const nativeTimeout = window.setTimeout.bind(window)
  const nativeClear = window.clearTimeout.bind(window)

  const frames = new Map<number, FrameRequestCallback>()
  const timers = new Map<number, () => void>()
  let nextTimer = OWN
  let ticker: Worker | undefined
  let hiddenAt = 0

  const guarded = (fn: () => void) => {
    try {
      fn()
    } catch (error) {
      // Một lỗi không được chặn các việc còn lại; vẫn báo ra như bình thường.
      nativeTimeout(() => {
        throw error
      })
    }
  }
  const flush = () => {
    if (!document.hidden || performance.now() - hiddenAt > MAX_HIDDEN) return stop()
    const dueTimers = [...timers]
    timers.clear()
    for (const [, fn] of dueTimers) guarded(fn)
    const dueFrames = [...frames]
    frames.clear()
    for (const [id, fn] of dueFrames) {
      nativeCancel(id)
      guarded(() => fn(performance.now()))
    }
  }
  const start = () => {
    if (ticker) return
    hiddenAt = performance.now()
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${TICK})`]))
    ticker = new Worker(url)
    URL.revokeObjectURL(url)
    ticker.onmessage = flush
  }
  function stop() {
    ticker?.terminate()
    ticker = undefined
    // Khung hình còn chờ sẽ do trình duyệt gọi; hẹn giờ của mình thì phải tự chạy nốt.
    const due = [...timers]
    timers.clear()
    for (const [, fn] of due) nativeTimeout(() => guarded(fn))
  }

  window.requestAnimationFrame = callback => {
    const id = nativeFrame(time => {
      if (frames.delete(id)) callback(time)
    })
    frames.set(id, callback)
    return id
  }
  window.cancelAnimationFrame = id => {
    frames.delete(id)
    nativeCancel(id)
  }
  window.setTimeout = ((handler: TimerHandler, delay = 0, ...args: unknown[]) => {
    if (!ticker || delay > TICK || typeof handler !== 'function') return nativeTimeout(handler, delay, ...args)
    const id = nextTimer++
    timers.set(id, () => (handler as (...a: unknown[]) => void)(...args))
    return id
  }) as typeof window.setTimeout
  window.clearTimeout = ((id?: number) => {
    if (id !== undefined && id >= OWN) timers.delete(id)
    else nativeClear(id)
  }) as typeof window.clearTimeout

  document.addEventListener('visibilitychange', () => (document.hidden ? start() : stop()))
  if (document.hidden) start()
}
