import { AcApDocManager } from '@mlightcad/cad-simple-viewer'
import { ElMessageBox } from 'element-plus'

import { installDefaultModel } from './defaultModel'
import { agentAsked, agentDone } from '../io/autosave'
import { closing, createDrawer, drawSection, turnNote } from './draw'
import { localAnswer } from './draw/answer'
import { drawingSection, drawingText } from './drawingText'
import { isLocalHost } from './host'
import { rules, useBuiltin, withRules } from './rules'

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

/** Chữ trên bản vẽ đang mở. Đọc hỏng thì vẫn gửi câu hỏi như bình thường. */
function openDrawing() {
  try {
    const db = AcApDocManager.instance.curDocument?.database
    return db ? drawingSection(drawingText(db)) : ''
  } catch (e) {
    console.error('Không đọc được chữ trên bản vẽ cho Agents:', e)
    return ''
  }
}

/** Các câu người dùng đã hỏi trong cuộc trò chuyện gần nhất, để hàm vẽ biết họ nêu mã sản phẩm nào. */
let asked: string[] = []
function more(questions: string[]) {
  asked = questions
  return drawSection(rules.list) + openDrawing() + closing(rules.list, asked, AcApDocManager.instance.curDocument?.database)
}

/** Mô hình còn gọi công cụ, tức là lượt này chưa xong. */
const CALLS_TOOL = /"tool_calls"\s*:\s*\[\s*\{|"finish_reason"\s*:\s*"tool_calls"|"tool_use"|"function_?[cC]all"/

/** Mọi yêu cầu AI đều đi qua đây, nên cũng là chỗ lược prompt và chèn quy tắc cho Agents. Mô hình chạy trong máy hoặc mạng nội bộ thì không hỏi. */
const guarded: typeof fetch = async (input, init) => {
  let agent = false
  const { body, used } = withRules(init?.body, rules.list, (questions, fresh) => {
    agent = true
    if (fresh) agentAsked(turnNote(questions))
    return more(questions)
  })
  if (!agent) return send(input, init, body, used)
  try {
    const res = await send(input, init, body, used)
    void res.clone().text().then(text => CALLS_TOOL.test(text) || agentDone(), agentDone)
    return res
  } catch (e) {
    agentDone()
    throw e
  }
}

async function send(input: RequestInfo | URL, init: RequestInit | undefined, body: unknown, used: string[]): Promise<Response> {
  // Yêu cầu vẽ theo bảng đã đủ rõ thì app tự làm: đúng số, và không phải chờ mô hình.
  const own = localAnswer(init?.body, rules.list, AcApDocManager.instance.curDocument?.database)
  if (own) return own
  const url = new URL(input instanceof Request ? input.url : input, location.href)
  if (url.origin !== location.origin && !isLocalHost(url.hostname)) {
    // Nhiều yêu cầu cùng lúc thì chỉ hỏi một lần.
    const answer = asking.then(() => ask(url.host, used))
    asking = answer
    if (!(await answer)) throw new Error('Bạn đã chọn không gửi dữ liệu ra ngoài.')
  }
  return fetch(input, body === init?.body ? init : { ...init, body: body as string })
}

export async function guardAi() {
  // Không có thư mục này (vừa tải mã nguồn về) thì danh sách rỗng.
  useBuiltin(import.meta.glob<string>('/agent-rules/*.{md,txt,json}', { query: '?raw', import: 'default', eager: true }))
  const llm = await import('@mlightcad/cad-llm-plugin')
  llm.acapLlmSetHttpTransport(guarded)
  // Script của Agents chạy ngay trong trang nên gọi được biến này; phần chặn của thư viện chỉ cấm window, document, fetch…
  Object.assign(globalThis, { scad: createDrawer(() => rules.list, () => AcApDocManager.instance.curDocument?.database, () => asked) })
  const { VITE_AI_URL: url, VITE_AI_MODEL: model, VITE_AI_CONTEXT: context } = import.meta.env
  await installDefaultModel(llm, { url, model, context }).catch(e => console.error('Không khai báo được mô hình AI trong .env:', e))
}
