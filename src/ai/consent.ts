import { ElMessageBox } from 'element-plus'

import { isLocalHost } from './host'
import { rules, withRules } from './rules'

/** Máy chủ, kèm các quy tắc gửi theo, đã được đồng ý; chỉ nhớ tới khi đóng tab. */
const allowed = new Set<string>()
let asking: Promise<unknown> = Promise.resolve()

async function ask(host: string, used: string[]) {
  const key = JSON.stringify([host, ...used])
  if (allowed.has(key)) return true
  const extra = used.length ? ` Kèm theo là toàn bộ quy tắc: ${used.join(', ')}.` : ''
  const ok = await ElMessageBox.confirm(
    `Yêu cầu này có thể kèm nội dung bản vẽ và sẽ được gửi tới ${host}, nằm ngoài máy và mạng nội bộ của bạn.${extra} Chỉ tiếp tục nếu những nội dung này được phép đưa ra ngoài.`,
    'Gửi dữ liệu cho AI bên ngoài?',
    { type: 'warning', confirmButtonText: 'Cho phép tới khi đóng tab', cancelButtonText: 'Không gửi', closeOnClickModal: false }
  ).then(
    () => true,
    () => false
  )
  if (ok) allowed.add(key)
  return ok
}

/** Mọi yêu cầu AI đều đi qua đây, nên cũng là chỗ chèn quy tắc cho Agents. Mô hình chạy trong máy hoặc mạng nội bộ thì không hỏi. */
const guarded: typeof fetch = async (input, init) => {
  const { body, used } = withRules(init?.body, rules.list)
  const url = new URL(input instanceof Request ? input.url : input, location.href)
  if (url.origin !== location.origin && !isLocalHost(url.hostname)) {
    // Nhiều yêu cầu cùng lúc thì chỉ hỏi một lần.
    const answer = asking.then(() => ask(url.host, used))
    asking = answer
    if (!(await answer)) throw new Error('Bạn đã chọn không gửi dữ liệu ra ngoài.')
  }
  return fetch(input, used.length ? { ...init, body: body as string } : init)
}

export async function guardAi() {
  const { acapLlmSetHttpTransport } = await import('@mlightcad/cad-llm-plugin')
  acapLlmSetHttpTransport(guarded)
}
