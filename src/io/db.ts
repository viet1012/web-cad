/** Kho lưu trên trình duyệt: bản dự phòng, lịch sử phiên bản, ảnh scan gốc. */
export type Store = 'backups' | 'versions' | 'contents' | 'names' | 'originals' | 'scans'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('web-cad', 4)
    r.onupgradeneeded = () => {
      const db = r.result
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('versions')) {
        db.createObjectStore('versions', { keyPath: 'id' }).createIndex('drawing', 'drawing')
        db.createObjectStore('contents', { keyPath: 'id' })
        db.createObjectStore('names', { keyPath: 'name' })
      }
      if (!db.objectStoreNames.contains('originals')) db.createObjectStore('originals', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('scans')) db.createObjectStore('scans', { keyPath: 'drawing' })
    }
    r.onsuccess = () => {
      // Tab khác cần nâng cấp kho thì nhường, không chặn.
      r.result.onversionchange = () => r.result.close()
      resolve(r.result)
    }
    r.onerror = () => reject(r.error)
    r.onblocked = () => reject(new Error('Hãy đóng các tab CAD khác rồi thử lại'))
  })
}

/** Chạy một giao dịch trên một hoặc nhiều kho; trả về kết quả của yêu cầu cuối. */
export async function tx<T>(
  stores: Store | Store[],
  mode: IDBTransactionMode,
  fn: (get: (s: Store) => IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(stores, mode)
      const r = fn(s => t.objectStore(s))
      t.oncomplete = () => resolve(r.result)
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
  } finally {
    db.close()
  }
}
