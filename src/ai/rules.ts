import { reactive } from 'vue'

import { readProduct } from './draw/product.ts'
import { slimPrompt } from './slim.ts'

/** Quy tắc để Agents làm theo: có sẵn trong thư mục agent-rules của dự án, hoặc do người dùng nạp và chỉ nằm trong trình duyệt này. */
export interface Rule {
  name: string
  text: string
  on: boolean
  /** Có sẵn trong dự án: bật tắt được, không xoá được, luôn lấy nội dung mới nhất. */
  builtin?: boolean
}

/** Câu mở đầu prompt của Agents trong thư viện, để không chèn nhầm vào việc AI khác như nhận dạng chữ PDF. */
export const AGENT_PROMPT = 'You are an expert CAD drafting assistant'
const KEY = 'cad.agentRules'
/** Quy tắc đi kèm mọi câu hỏi nên file dài vừa tốn tiền vừa làm mô hình lạc hướng. */
export const MAX_CHARS = 60_000

function stored(): Rule[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter(r => typeof r?.name === 'string' && typeof r.text === 'string').map(r => ({ name: r.name, text: r.text, on: !!r.on })) : []
  } catch {
    return []
  }
}

export const rules = reactive({ list: stored() })

/** Ném lỗi khi trình duyệt không cho lưu, để người dùng biết quy tắc sẽ mất khi tải lại trang. */
export const storeRules = () => localStorage.setItem(KEY, JSON.stringify(rules.list.map(({ name, text, on, builtin }) => ({ name, text: builtin ? '' : text, on }))))

/** Đưa các file có sẵn vào đầu danh sách. File cùng tên từng nạp tay thì bỏ, chỉ giữ lựa chọn bật tắt, để không gửi hai bản. */
export function useBuiltin(files: Record<string, string>) {
  const own = Object.entries(files).map(([path, text]): Rule => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    return { name, text: text.replace(/^\uFEFF/, '').trim(), on: rules.list.find(r => r.name === name)?.on ?? true, builtin: true }
  })
  const usable = own.filter(r => r.text)
  // Mục không có nội dung là file có sẵn đã bị gỡ khỏi dự án.
  rules.list = [...usable, ...rules.list.filter(r => !r.builtin && r.text && !usable.some(b => b.name === r.name))]
}

/** File .json là bảng sản phẩm cho hàm vẽ: Agents chỉ thấy tên và tham số, còn tra bảng do app làm. */
export const isTable = (r: Pick<Rule, 'name'>) => /\.json$/i.test(r.name)

/** File cùng tên thì thay bản cũ. Bảng sản phẩm lấy tên trong file, vì công cụ chuyển PDF sang CAD đặt file nào cũng tên template.json. */
export function addRule(name: string, text: string) {
  const clean = text.replace(/^\uFEFF/, '').trim()
  if (!clean) throw new Error(`"${name}" không có nội dung.`)
  if (clean.length > MAX_CHARS) throw new Error(`"${name}" dài ${clean.length.toLocaleString('vi-VN')} ký tự, tối đa ${MAX_CHARS.toLocaleString('vi-VN')}. Hãy rút gọn, chỉ giữ phần Agents cần.`)
  if (isTable({ name })) {
    try {
      name = `${readProduct(clean).name}.json`
    } catch (e) {
      throw new Error(`"${name}" ${(e as Error).message}.`)
    }
  }
  const old = rules.list.find(r => r.name === name)
  if (old?.builtin) throw new Error(`"${name}" đã có sẵn trong dự án. Muốn đổi thì sửa file trong thư mục agent-rules, hoặc nạp với tên khác.`)
  if (old) Object.assign(old, { text: clean, on: true })
  else rules.list.push({ name, text: clean, on: true })
}

/** Bỏ dấu và viết thường, để gõ không dấu vẫn khớp từ khoá. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase()

/** File có dòng "Từ khoá: a, b" ở đầu thì chỉ gửi khi người dùng nhắc tới một trong các từ đó. Không có dòng này thì luôn gửi. */
export function ruleApplies(rule: Rule, asked: string) {
  const line = rule.text.split('\n').slice(0, 10).map(plain).find(l => /^\W*(tu khoa|keywords?)\W*:/.test(l))
  const words = line?.slice(line.indexOf(':') + 1).split(',').map(w => w.replace(/[*_`.]/g, '').trim()).filter(Boolean)
  if (!words?.length) return true
  const text = ` ${plain(asked).replace(/[^\p{L}\p{N}]+/gu, ' ')} `
  return words.some(w => text.includes(` ${w.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `))
}

/** Chữ của một tin nhắn, theo dạng của từng nhà cung cấp AI. */
export const textOf = (m: { content?: unknown; parts?: unknown }) => [m.content ?? m.parts].flat().map(p => (typeof p === 'string' ? p : ((p as { text?: string } | undefined)?.text ?? ''))).join(' ')

/** Lược prompt hệ thống rồi chèn quy tắc đang bật và phần `more` của app (cách vẽ, chữ trên bản vẽ) vào cuối. `fresh`: người dùng vừa hỏi, không phải Agent đang làm tiếp. Dò theo nội dung nên đúng với mọi nhà cung cấp AI. */
export function withRules(body: unknown, list: Rule[], more: (asked: string[], fresh: boolean) => string = () => ''): { body: unknown; used: string[] } {
  if (typeof body !== 'string' || !body.includes(AGENT_PROMPT)) return { body, used: [] }
  try {
    const request = JSON.parse(body)
    const talk = [request.messages, request.input, request.contents].flat().filter(m => m && m.role !== 'system' && m.role !== 'developer')
    const asked = JSON.stringify(talk.filter(m => m.role === 'user'))
    const on = list.filter(r => r.on && !isTable(r) && ruleApplies(r, asked))
    const tables = list.filter(r => r.on && isTable(r))
    const extra = !on.length
      ? ''
      : [
          '\n\n==================================================\nUSER RULES\n==================================================\n',
          'The user installed the rules below. Follow them whenever a request falls in their scope, and ignore them otherwise.',
          'They take precedence over the general drafting guidance above, but never over the tool API and safety limits.',
          ...on.map(r => `\n--- RULE FILE: ${r.name} ---\n${r.text}\n--- END OF ${r.name} ---`)
        ].join('\n')
    let done = false
    const next = JSON.stringify(request, (_, value) => {
      if (done || typeof value !== 'string' || !value.startsWith(AGENT_PROMPT)) return value
      done = true
      return slimPrompt(value, talk, request.tools) + extra + more(talk.filter(m => m.role === 'user').map(textOf).filter(Boolean), talk.at(-1)?.role === 'user' && !!textOf(talk.at(-1)))
    })
    return done ? { body: next, used: [...on, ...tables].map(r => r.name) } : { body, used: [] }
  } catch {
    return { body, used: [] }
  }
}
