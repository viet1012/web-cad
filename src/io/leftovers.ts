import { type AcDbDatabase, AcDbDictionary, type AcDbObject } from '@mlightcad/data-model'

/**
 * Trước khi đọc file, thư viện xoá các bảng nhưng quên từ điển gốc, rồi bỏ qua mọi ngăn của file trùng tên với ngăn đang có.
 * App luôn đọc file đầu tiên đè lên bản vẽ trống, nên màu, vật liệu, kiểu in... riêng của file bị thay bằng của mẫu.
 */
export function dropLeftovers(db: AcDbDatabase) {
  const root = db.objects.dictionary as unknown as AcDbDictionary<AcDbObject>
  // Các ngăn có sẵn chỗ trong thư viện (layout, group...) thì nó tự dọn và gắn lại.
  const own = new Set<unknown>(Object.values(db.objects))
  const release = (o: AcDbObject | undefined, depth = 0) => {
    if (!o || own.has(o) || depth > 20) return
    if (o instanceof AcDbDictionary) for (const [, child] of o.entries()) release(child as AcDbObject, depth + 1)
    ;(db as unknown as { releaseObjectHandle(x: AcDbObject): void }).releaseObjectHandle(o)
  }
  for (const [, child] of root.entries()) release(child)
  ;(root as unknown as { _recordsByName: Map<string, AcDbObject> })._recordsByName.clear()
  db.tables.layerTable.extensionDictionary = undefined
}
