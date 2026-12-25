import { acdbHostApplicationServices, AcDbBlockTableRecord, type AcDbDatabase, AcDbLayout, AcDbOpenMode } from '@mlightcad/data-model'

const manager = () => acdbHostApplicationServices().layoutManager

/**
 * Tạo layout trống, dùng được cả trong lẫn ngoài một bước Undo.
 * Hàm có sẵn của thư viện gán layoutId sau khi block đã vào bảng nên bị từ chối khi đang ghi Undo.
 */
export function createLayout(db: AcDbDatabase, name: string) {
  const layout = new AcDbLayout()
  const btr = new AcDbBlockTableRecord()
  layout.layoutName = name
  layout.tabOrder = Math.max(1, db.objects.layout.maxTabOrder + 1)
  layout.objectId = db.generateHandle()
  let n = layout.tabOrder
  while (db.tables.blockTable.has(`*Paper_Space${n}`)) n++
  btr.name = `*Paper_Space${n}`
  btr.layoutId = layout.objectId
  db.tables.blockTable.add(btr)
  layout.blockTableRecordId = btr.objectId
  db.objects.layout.setAt(name, layout)
  manager().events.layoutCreated.dispatch({ layout })
  return { layout, btr }
}

/** Đổi cả tên lẫn khoá trong từ điển; thư viện chỉ đổi tên nên sau đó không tìm lại được layout theo tên mới. */
export function renameLayout(db: AcDbDatabase, oldName: string, newName: string) {
  const dict = db.objects.layout
  const layout = dict.getAt(oldName)
  if (!layout) return false
  // Báo cho bước Undo biết để chụp lại tên cũ.
  db.transactionManager.currentTransaction()?.getObject(layout.objectId, AcDbOpenMode.kForWrite)
  layout.layoutName = newName
  dict.remove(oldName)
  dict.setAt(newName, layout)
  manager().events.layoutRenamed.dispatch({ layout, oldName, newName })
  return true
}

export function removeLayout(db: AcDbDatabase, name: string) {
  const layout = db.objects.layout.getAt(name)
  if (!layout) return false
  const btr = db.tables.blockTable.getIdAt(layout.blockTableRecordId)
  if (!manager().deleteLayout(name, db)) return false
  if (btr) db.tables.blockTable.remove(btr.name)
  return true
}

/** Undo có thể gỡ mất layout đang mở; khi đó quay về Model. */
export function leaveMissingLayout(db: AcDbDatabase) {
  if (db.tables.blockTable.getIdAt(db.currentSpaceId)) return false
  return manager().setCurrentLayout('Model', db)
}
