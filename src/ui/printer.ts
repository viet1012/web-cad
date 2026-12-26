import { ElNotification } from 'element-plus'

import { download } from '../io/save'

let last: { frame: HTMLIFrameElement; url: string } | undefined

function clear() {
  last?.frame.remove()
  if (last) URL.revokeObjectURL(last.url)
  last = undefined
}

/**
 * Mở hộp thoại in của trình duyệt cho một file PDF. Trang web không được đọc danh sách máy in,
 * nên máy in và khổ giấy thật do người dùng chọn ở hộp thoại đó.
 */
export function printPdf(bytes: Uint8Array, name: string, sheet: { paper: string; portrait: boolean }) {
  // Lần in trước có thể vẫn đang gửi tới máy in, nên chỉ dọn khi in lần nữa.
  clear()
  if (navigator.pdfViewerEnabled === false) return instead(bytes, name)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const frame = document.createElement('iframe')
  // Dùng display: none thì có trình duyệt in ra trang trắng.
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  frame.title = name
  const print = () => {
    try {
      frame.contentWindow!.focus()
      frame.contentWindow!.print()
    } catch (error) {
      console.error(error)
      clear()
      return instead(bytes, name)
    }
    ElNotification({
      title: 'Hộp thoại in của trình duyệt',
      message: `Chọn máy in, khổ ${sheet.paper} ${sheet.portrait ? 'dọc' : 'ngang'}, và để tỉ lệ 100% (kích thước thật) thì bản in mới đúng tỉ lệ. Không thấy hộp thoại? Bấm vào đây để mở PDF rồi in.`,
      duration: 15_000,
      onClick: () => void window.open(url, '_blank')
    })
  }
  frame.addEventListener('load', print, { once: true })
  frame.src = url
  last = { frame, url }
  document.body.append(frame)
}

/** Trình duyệt không cho in thẳng thì đưa file PDF để người dùng tự mở và in. */
function instead(bytes: Uint8Array, name: string) {
  download(bytes.slice().buffer, name)
  ElNotification({ type: 'warning', title: 'Trình duyệt không in thẳng được', message: `Đã tải ${name} về máy. Hãy mở file đó rồi in.`, duration: 0 })
}
