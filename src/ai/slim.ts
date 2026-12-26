/** Phần chỉ dùng khi vẽ lại theo ảnh. */
const IMAGE_PARTS = ['STEP 1 — UNDERSTAND THE DRAWING', 'STEP 2 — IDENTIFY ALL GEOMETRIC VIEWS', 'VISION UNDERSTANDING STRATEGY', 'IMAGE REDRAW (EVIDENCE-TRACKED)', 'IMAGE INTERPRETATION']
const HAS_IMAGE = /"type":\s*"(image|image_url|input_image)"|"(inlineData|inline_data|fileData)":|data:image\//

/**
 * Lược prompt hệ thống của Agents. Mô hình chạy trong máy phải đọc hết prompt mới trả lời, nên phần thừa làm
 * câu nào cũng chậm. Chỉ bỏ những gì chắc chắn không cần: tài liệu lệnh đã có nguyên văn trong mô tả công cụ,
 * và hướng dẫn vẽ theo ảnh khi cuộc trò chuyện chưa có ảnh. Thư viện đổi tên mục thì giữ nguyên mục đó.
 */
export function slimPrompt(prompt: string, conversation: unknown, tools: unknown) {
  // Xen kẽ: lời mở đầu, tên mục, nội dung mục, tên mục, nội dung mục…
  const parts = prompt.split(/\n(={20,}\n.+\n={20,})\n/)
  const image = HAS_IMAGE.test(JSON.stringify(conversation) ?? '')
  const manual = JSON.stringify(tools) ?? ''
  let out = image ? parts[0] : parts[0].replace(/\nROUTING RULE [\s\S]*$/, '\n')
  for (let i = 1; i < parts.length; i += 2) {
    const title = parts[i].split('\n')[1]
    let text = parts[i + 1]
    if (!image && IMAGE_PARTS.includes(title)) continue
    if (title === 'CAD SCRIPT' && text.trim() && manual.includes(JSON.stringify(text.trim()).slice(1, -1))) text = '\nThe full cad.* API reference is in the description of the execute_cad_script tool.\n'
    out += `\n${parts[i]}\n${text}`
  }
  return out
}
