import { ElMessage, ElNotification } from 'element-plus'

const SEEN = 'webcad-software-notice'

export const graphicsHooks = {
  onSoftware() {
    try {
      if (sessionStorage.getItem(SEEN)) return
      sessionStorage.setItem(SEEN, '1')
    } catch {
      // Không ghi nhớ được thì cứ báo.
    }
    ElNotification({
      type: 'warning',
      title: 'Trình duyệt đang không dùng card đồ hoạ',
      message:
        'Bản vẽ lớn sẽ cuộn và phóng to chậm. Vào Cài đặt > Hệ thống của Chrome hoặc Edge, bật mục tăng tốc đồ hoạ (graphics/hardware acceleration), rồi mở lại trình duyệt.',
      position: 'top-left',
      offset: 170,
      duration: 20_000
    })
  },
  onLost() {
    ElMessage({
      type: 'warning',
      duration: 0,
      showClose: true,
      grouping: true,
      message: 'Khung vẽ mất kết nối với card đồ hoạ. Bản vẽ vẫn còn nguyên: hãy lưu lại rồi tải lại trang.'
    })
  },
  onRestored() {
    ElMessage.closeAll()
  }
}
