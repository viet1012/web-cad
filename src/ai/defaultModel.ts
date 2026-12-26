import type * as Llm from '@mlightcad/cad-llm-plugin'

const ID = 'local-ai'
const KEY = 'cad.defaultModel'

export interface DefaultModel {
  url?: string
  model?: string
  /** Số token ngữ cảnh đã đặt ở máy chủ, để thanh báo mức dùng trong Agents hiện đúng. */
  context?: string
}

/**
 * Khai báo sẵn mô hình AI đặt trong .env, để người dùng khỏi tự nhập. Mỗi cấu hình chỉ áp dụng một lần
 * trên một trình duyệt: sau đó người dùng sửa, xoá hay chọn mô hình khác thì app không ghi đè.
 */
export async function installDefaultModel(
  llm: Pick<typeof Llm, 'acapLlmLoadConfig' | 'acapLlmSaveConfig' | 'acapLlmUpsertProvider' | 'acapLlmCreateCustomProvider' | 'acapLlmResolveActiveSettings'>,
  { url, model, context }: DefaultModel
) {
  if (!url || !model) return
  const wanted = JSON.stringify([url, model, context])
  if (localStorage.getItem(KEY) === wanted) return
  const config = await llm.acapLlmLoadConfig()
  const old = config.providers.find(p => p.id === ID)
  const next = llm.acapLlmUpsertProvider(config, {
    ...llm.acapLlmCreateCustomProvider(),
    id: ID,
    displayName: 'AI nội bộ',
    baseUrl: url,
    // Thư viện bắt buộc có khoá. Máy chủ nội bộ không kiểm tra nên chữ gì cũng được; khoá thật thì người dùng tự nhập.
    apiKey: old?.apiKey || 'local',
    models: [{ id: model, vision: false, ...(Number(context) > 0 ? { contextWindow: Number(context) } : {}) }]
  })
  // Đang dùng mô hình khác đã có khoá thì chỉ thêm vào danh sách, không tự đổi.
  const busy = config.activeProviderId !== ID && llm.acapLlmResolveActiveSettings(config).apiKey.trim()
  await llm.acapLlmSaveConfig(busy ? { ...next, activeProviderId: config.activeProviderId, activeModel: config.activeModel } : next)
  localStorage.setItem(KEY, wanted)
}
