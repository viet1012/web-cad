import { tabOrder } from '../commands/ribbon'

/** Thư viện luôn xếp tab của app ở cuối và không cho đổi chỗ, nên đặt lại thứ tự hiển thị mỗi khi thanh tab đổi. */
export function keepTabOrder() {
  // Khung ngoài còn nguyên khi ribbon bị ẩn rồi hiện lại.
  const header = document.querySelector('.ml-cad-header')
  if (!header) return
  const arrange = () => {
    const tabs = [...header.querySelectorAll<HTMLElement>('.ml-ribbon-tab')].filter(t => !t.closest('.ml-ribbon-contextual-tabs__ctx'))
    const order = tabOrder(tabs.map(t => t.textContent?.trim() ?? ''))
    tabs.forEach((t, i) => (t.style.order = String(order[i])))
  }
  arrange()
  new MutationObserver(arrange).observe(header, { childList: true, characterData: true, subtree: true })
}
