import { reactive } from 'vue'

/** Quy tắc do người dùng nạp để Agents làm theo. Chỉ nằm trong trình duyệt này. */
export interface Rule {
  name: string
  text: string
  on: boolean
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
export const storeRules = () => localStorage.setItem(KEY, JSON.stringify(rules.list))

/** File cùng tên thì thay bản cũ. */
export function addRule(name: string, text: string) {
  const clean = text.replace(/^\uFEFF/, '').trim()
  if (!clean) throw new Error(`"${name}" không có nội dung.`)
  if (clean.length > MAX_CHARS) throw new Error(`"${name}" dài ${clean.length.toLocaleString('vi-VN')} ký tự, tối đa ${MAX_CHARS.toLocaleString('vi-VN')}. Hãy rút gọn, chỉ giữ phần Agents cần.`)
  const old = rules.list.find(r => r.name === name)
  if (old) Object.assign(old, { text: clean, on: true })
  else rules.list.push({ name, text: clean, on: true })
}

/** Chèn quy tắc đang bật vào cuối prompt hệ thống. Dò theo nội dung nên đúng với mọi nhà cung cấp AI. */
export function withRules(body: unknown, list: Rule[]): { body: unknown; used: string[] } {
  const on = list.filter(r => r.on)
  if (!on.length || typeof body !== 'string' || !body.includes(AGENT_PROMPT)) return { body, used: [] }
  const extra = [
    '\n\n==================================================\nUSER RULES\n==================================================\n',
    'The user installed the rules below. Follow them whenever a request falls in their scope, and ignore them otherwise.',
    'They take precedence over the general drafting guidance above, but never over the tool API and safety limits.',
    ...on.map(r => `\n--- RULE FILE: ${r.name} ---\n${r.text}\n--- END OF ${r.name} ---`)
  ].join('\n')
  let done = false
  try {
    const next = JSON.stringify(JSON.parse(body), (_, value) => {
      if (done || typeof value !== 'string' || !value.startsWith(AGENT_PROMPT)) return value
      done = true
      return value + extra
    })
    return done ? { body: next, used: on.map(r => r.name) } : { body, used: [] }
  } catch {
    return { body, used: [] }
  }
}
