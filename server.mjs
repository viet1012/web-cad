// Máy chủ tĩnh nhỏ, không cần cài thêm gì: node server.mjs [cổng]
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { request as secureRequest } from 'node:https'
import { extname, join, normalize, sep } from 'node:path'
import { pipeline } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { createGzip } from 'node:zlib'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = existsSync(join(here, 'dist')) ? join(here, 'dist') : join(here, 'app')
const port = Number(process.argv[2]) || 4173
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf'
}
// Chỗ chạy dịch vụ pdf2cad (đổi PDF, ảnh scan sang DXF). Đổi được bằng PDF2CAD_URL trong .env.
try {
  process.loadEnvFile?.(join(here, '.env'))
} catch {
  // Không có .env thì dùng địa chỉ mặc định.
}
const converter = new URL(process.env.PDF2CAD_URL || 'http://127.0.0.1:5020')
const relayed = /^\/pdf2cad(\/api\/(?:health|jobs)(?:\/.*)?|\/fonts\/(?:index\.json|[a-z0-9]+\.ttf))$/

/** Chuyển yêu cầu sang pdf2cad để trình duyệt chỉ phải nói chuyện với một địa chỉ. Chỉ mở đúng phần app cần. */
function relay(req, res, path) {
  const refuse = (status, detail) => {
    if (res.headersSent) return res.destroy()
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ detail }))
  }
  // Trang web khác mở trong cùng trình duyệt không được mượn đường này để gửi file.
  const from = req.headers['sec-fetch-site']
  if (from && from !== 'same-origin') return refuse(403, 'Chỉ dùng được từ S-CAD')
  const { cookie, connection, ...headers } = req.headers
  const send = converter.protocol === 'https:' ? secureRequest : request
  const out = send(new URL(converter.pathname.replace(/\/$/, '') + path, converter), { method: req.method, headers: { ...headers, host: converter.host } }, back => {
    res.writeHead(back.statusCode, back.headers)
    pipeline(back, res, () => {})
  })
  out.on('error', () => refuse(502, 'Dịch vụ pdf2cad chưa chạy'))
  res.on('close', () => out.destroy())
  req.pipe(out)
}

const packable = /\.(html|m?js|css|wasm|json|svg|ttf)$/
// Tên có mã băm thì nội dung không bao giờ đổi, trình duyệt giữ luôn được.
const hashed = /[\\/]assets[\\/].*-[\w-]{8}(\.\w+)+$/

export function handle(req, res) {
  let path
  try {
    const { pathname, search } = new URL(req.url, 'http://x')
    const ask = relayed.exec(pathname)
    if (ask) return relay(req, res, ask[1] + search)
    path = normalize(decodeURIComponent(pathname))
  } catch {
    return res.writeHead(400).end()
  }
  const file = join(root, path.endsWith(sep) ? join(path, 'index.html') : path)
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
  const { size, mtimeMs } = statSync(file)
  const zip = packable.test(file) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
  const etag = `"${size.toString(36)}-${Math.floor(mtimeMs).toString(36)}${zip ? '-gz' : ''}"`
  const headers = {
    'Content-Type': types[extname(file)] ?? 'application/octet-stream', ETag: etag, Vary: 'Accept-Encoding',
    'Cache-Control': hashed.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache'
  }
  if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end()
  res.writeHead(200, zip ? { ...headers, 'Content-Encoding': 'gzip' } : { ...headers, 'Content-Length': size })
  if (req.method === 'HEAD') return res.end()
  const done = () => {}
  if (zip) pipeline(createReadStream(file), createGzip({ level: 6 }), res, done)
  else pipeline(createReadStream(file), res, done)
}

// Chỉ mở cổng khi được chạy thẳng; kiểm thử thì chỉ lấy hàm ở trên.
if (/server\.mjs$/i.test(process.argv[1] ?? '')) createServer(handle).listen(port, '127.0.0.1', () => console.log(`S-CAD dang chay tai http://localhost:${port}\nNhan Ctrl+C de dung.`))
