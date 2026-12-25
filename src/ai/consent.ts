import { ElMessageBox } from 'element-plus'

import { isLocalHost } from './host'

/** Máy chủ đã được đồng ý, chỉ nhớ tới khi đóng tab. */
const allowed = new Set<string>()
let asking: Promise<unknown> = Promise.resolve()

async function ask(host: string) {
  if (allowed.has(host)) return true
  const ok = await ElMessageBox.confirm(
    `Yêu cầu này có thể kèm nội dung bản vẽ và sẽ được gửi tới ${host}, nằm ngoài máy và mạng nội bộ của bạn. Chỉ tiếp tục nếu bản vẽ được phép đưa ra ngoài.`,
    'Gửi dữ liệu cho AI bên ngoài?',
    { type: 'warning', confirmButtonText: 'Cho phép tới khi đóng tab', cancelButtonText: 'Không gửi', closeOnClickModal: false }
  ).then(
    () => true,
    () => false
  )
  if (ok) allowed.add(host)
  return ok
}

/** Mọi yêu cầu AI đều đi qua đây. Mô hình chạy trong máy hoặc mạng nội bộ thì không hỏi. */
const guarded: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href)
  if (url.origin !== location.origin && !isLocalHost(url.hostname)) {
    // Nhiều yêu cầu cùng lúc thì chỉ hỏi một lần.
    const answer = asking.then(() => ask(url.host))
    asking = answer
    if (!(await answer)) throw new Error('Bạn đã chọn không gửi dữ liệu ra ngoài.')
  }
  return fetch(input, init)
}

export async function guardAi() {
  const { acapLlmSetHttpTransport } = await import('@mlightcad/cad-llm-plugin')
  acapLlmSetHttpTransport(guarded)
}
