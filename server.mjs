// Máy chủ tĩnh nhỏ, không cần cài thêm gì: node server.mjs [cổng]
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = existsSync(join(here, 'dist')) ? join(here, 'dist') : join(here, 'app')
const port = Number(process.argv[2]) || 4173
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf'
}

createServer((req, res) => {
  let path
  try {
    path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  } catch {
    return res.writeHead(400).end()
  }
  const file = join(root, path.endsWith(sep) ? join(path, 'index.html') : path)
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
}).listen(port, '127.0.0.1', () => console.log(`Web CAD dang chay tai http://localhost:${port}\nNhan Ctrl+C de dung.`))
