import type { AcDbDatabase } from '@mlightcad/data-model'

const XREF = 4 | 8
const RESOLVED = 32

/**
 * Block thường còn sót đường dẫn file bị thư viện coi là tham chiếu ngoài (xref), và bộ ghi DWG luôn bỏ nội dung của xref.
 * Nội dung đã nằm sẵn trong bản vẽ thì trả nó về block thường. Xref thật do lệnh XATTACH nạp có cờ RESOLVED, giữ nguyên.
 */
export function keepEmbeddedBlocks(db: AcDbDatabase) {
  for (const block of db.tables.blockTable.newIterator()) {
    if (!block.isXref || block.flags & RESOLVED || block.newIterator().next().done) continue
    block.flags &= ~XREF
    block.pathName = ''
  }
}
