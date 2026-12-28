/** Giữ tối đa chừng này bản mỗi nhóm cho một bản vẽ. Bản do người dùng ghi chú không bao giờ tự xoá. */
export const KEEP = 40

/** Các bản quá hạn, danh sách vào xếp từ mới tới cũ. Mốc của Agent tính riêng để không đẩy mất các bản lưu của người dùng. */
export const outdated = <T extends { note: string; auto?: boolean }>(versions: T[]) => [
  ...versions.filter(v => !v.auto && !v.note).slice(KEEP),
  ...versions.filter(v => v.auto).slice(KEEP)
]
