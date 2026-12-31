/**
 * Bản vẽ do pdf2cad chuyển dùng font riêng của công ty. Máy không có font đó thì chữ bị thay bằng font rộng hơn, đè lên nhau
 * và tràn khỏi ô. Font nằm ở dịch vụ pdf2cad (không để trong mã nguồn của app): lấy về một lần rồi giữ trong bộ nhớ
 * font của trình duyệt, nên sau này dịch vụ tắt thì chữ vẫn đúng.
 */

interface Listed {
  key: string
  /** Mọi tên mà kiểu chữ trong bản vẽ có thể dùng. */
  names: string[]
  size: number
}
/** Phần cần dùng của FontManager, để kiểm thử thay được. */
export interface FontStore {
  getCachedMeshFontProgram(name: string): Promise<ArrayBuffer | undefined>
  persistMeshFontProgram(data: ArrayBuffer, fileName: string, aliases?: readonly string[]): Promise<void>
}

const isListed = (f: Partial<Listed>): f is Listed =>
  typeof f?.key === 'string' && /^[a-z0-9]+$/.test(f.key) && typeof f.size === 'number' && Array.isArray(f.names) && f.names.length > 0 && f.names.every(n => typeof n === 'string' && n !== '')

/** Trả về số font vừa lấy thêm. Không có dịch vụ thì thôi, bản vẽ vẫn mở được bằng font thay thế. */
export async function fetchFonts(base: URL, store: () => Promise<FontStore>): Promise<number> {
  const listing = await fetch(new URL('fonts/index.json', base), { signal: AbortSignal.timeout(5000) })
  if (!listing.ok) return 0
  const list: unknown = await listing.json()
  const fonts = Array.isArray(list) ? list.filter(isListed) : []
  if (!fonts.length) return 0
  const cache = await store()
  let added = 0
  for (const { key, names, size } of fonts) {
    if ((await cache.getCachedMeshFontProgram(names[0]))?.byteLength === size) continue
    const r = await fetch(new URL(`fonts/${key}.ttf`, base), { signal: AbortSignal.timeout(60000) })
    const data = r.ok ? await r.arrayBuffer() : undefined
    if (data?.byteLength !== size) continue
    await cache.persistMeshFontProgram(data, `${names[0]}.ttf`, names)
    added++
  }
  return added
}

let pending: Promise<unknown> | undefined

/** Bắt đầu lấy font ở nền ngay khi mở app. */
export function prepareFonts() {
  if (typeof document === 'undefined') return
  pending ??= fetchFonts(new URL('pdf2cad/', document.baseURI), async () => (await import('@mlightcad/mtext-renderer')).FontManager.instance).catch(() => 0)
}

/** Phần dựng chữ chỉ tìm mỗi font một lần, nên chờ font về rồi mới đọc bản vẽ. Mạng chậm thì không giữ người dùng quá lâu. */
export const fontsReady = (limit = 6000) => Promise.race([pending, new Promise(r => setTimeout(r, pending ? limit : 0))])
