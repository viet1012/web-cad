/** Địa chỉ nằm trong máy hoặc mạng nội bộ. */
export function isLocalHost(hostname: string) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1') return true
  if (h.includes(':')) return /^f[cd][0-9a-f]{2}:|^fe80:/.test(h)
  const ip = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h)
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])]
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  }
  // Tên máy không có dấu chấm chỉ tra được trong mạng nội bộ.
  return !h.includes('.') || /\.(local|lan|internal)$/.test(h)
}
