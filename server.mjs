// Máy chủ tĩnh nhỏ, không cần cài thêm gì: node server.mjs [cổng]
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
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
const packable = /\.(html|m?js|css|wasm|json|svg|ttf)$/
// Tên có mã băm thì nội dung không bao giờ đổi, trình duyệt giữ luôn được.
const hashed = /[\\/]assets[\\/].*-[\w-]{8}(\.\w+)+$/

createServer((req, res) => {
  let path
  try {
    path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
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
}).listen(port, '127.0.0.1', () => console.log(`Web CAD dang chay tai http://localhost:${port}\nNhan Ctrl+C de dung.`))
