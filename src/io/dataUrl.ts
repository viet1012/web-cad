const LOCAL = new URL('./cad-data/', document.baseURI).href
const REMOTE = 'https://cdn.jsdelivr.net/gh/mlightcad/cad-data@main/'

/**
 * Nơi lấy phông chữ CAD (SHX) và bản vẽ mẫu.
 * Có mạng thì dùng kho đầy đủ; mạng chặn hoặc offline thì dùng bộ tối thiểu đi kèm app.
 * Đặt VITE_CAD_DATA_URL để trỏ tới kho phông tự host.
 */
export async function resolveDataUrl(): Promise<string> {
  const fixed = import.meta.env.VITE_CAD_DATA_URL as string | undefined
  if (fixed) return new URL(fixed.endsWith('/') ? fixed : `${fixed}/`, document.baseURI).href
  try {
    const r = await fetch(`${REMOTE}fonts/fonts.json`, { signal: AbortSignal.timeout(3000) })
    if (r.ok) return REMOTE
  } catch {
    // Không ra được mạng: dùng bộ đi kèm.
  }
  return LOCAL
}
