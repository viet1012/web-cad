import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'

import { convert, findService, kindOf, scaleText } from '../src/io/pdf2cad.ts'
import { fetchFonts } from '../src/io/scanFonts.ts'

// Dịch vụ giả, trả lời theo đúng dạng của src/pdf2cad/web/app.py bên dự án pdf2cad.
const seen: string[] = []
let sent = ''
let polls = 0
let behave: 'ok' | 'fail' | 'slow' | 'reject' | 'blind' = 'ok'
const ID = 'a'.repeat(32)
const report = (page: number, more = {}) => ({ page, kind: 'raster', scale: 2, scale_source: 'dims', counts: { OCR: 5 }, output: `Bản vẽ số 1_p00${page}.dxf`, error: null, warning: null, view_rotated: 90, ...more })
const job = (more = {}) => ({ id: ID, status: 'running', message: '', percent: 40, stage: 'Nhận dạng chữ (OCR)', queue_position: null, reports: [], ...more })

const body = async (req: IncomingMessage) => {
  const parts: Buffer[] = []
  for await (const p of req) parts.push(p as Buffer)
  return Buffer.concat(parts).toString()
}
const fake = createServer(async (req, res) => {
  const path = decodeURIComponent(req.url!)
  seen.push(`${req.method} ${path}`)
  const json = (o: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(o))
  if (path === '/api/health') return json({ ok: true, host: 'MAY-CAD', ocr: true, running: 1, queued: 0, max_upload_mb: 200 })
  if (path === '/fonts/index.json') return json([{ key: 'latin', names: ['Font A', 'Font A Regular'], size: 5 }, { key: 'kana', names: ['Font B'], size: 9 }, { key: '../api/bot', names: ['x'], size: 1 }, { key: 'none' }])
  if (path === '/fonts/latin.ttf') return res.writeHead(200, { 'content-type': 'font/ttf' }).end('abcde')
  if (path === '/fonts/kana.ttf') return res.writeHead(200, { 'content-type': 'font/ttf' }).end('cut')
  if (path === '/api/jobs') {
    sent = await body(req)
    if (behave === 'reject') return json({ detail: 'x.pdf: file hỏng, có mật khẩu hoặc không đọc được' }, 400)
    polls = 0
    return json(job({ status: 'queued', percent: 0, queue_position: 2 }), 201)
  }
  if (req.method === 'DELETE') return json({ ok: true })
  if (path === `/api/jobs/${ID}`) {
    polls++
    if (behave === 'slow' || polls < 2) return json(job())
    if (behave === 'fail') return json(job({ status: 'error', message: 'hết bộ nhớ' }))
    return json(job({ status: 'done', percent: 100, reports: [report(2, { output: null, error: 'trang hỏng' }), report(1)] }))
  }
  if (path === `/api/jobs/${ID}/files/Bản vẽ số 1_p001.dxf`) return res.writeHead(200, { 'content-type': 'application/dxf' }).end('0\nEOF\n')
  const picture = /^\/api\/jobs\/a+\/pdf\/0\/1\.png\?dpi=(\d+)$/.exec(path)
  if (picture && behave !== 'blind') return res.writeHead(200, { 'content-type': 'image/png' }).end(png((22 * Number(picture[1])), 17 * Number(picture[1])))
  json({ detail: 'Không có file' }, 404)
})
/** Phần đầu của một ảnh PNG, đủ để biết khổ ảnh. */
function png(width: number, height: number) {
  const b = Buffer.alloc(33)
  b.writeUInt32BE(0x89504e47, 0)
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

let app: Server
let base: URL
const listen = (s: Server) => new Promise<number>(r => s.listen(0, '127.0.0.1', () => r((s.address() as AddressInfo).port)))
before(async () => {
  process.env.PDF2CAD_URL = `http://127.0.0.1:${await listen(fake)}`
  // Đi qua đúng chỗ chuyển tiếp mà app dùng khi chạy thật.
  const { handle } = (await import('../server.mjs' as string)) as { handle: Parameters<typeof createServer>[1] }
  app = createServer(handle)
  base = new URL(`http://127.0.0.1:${await listen(app)}/pdf2cad/`)
})
after(() => {
  for (const s of [app, fake]) {
    s.closeAllConnections()
    s.close()
  }
})

const file = new File(['%PDF-1.7 nội dung'], 'Bản vẽ số 1.pdf')
const options = { pages: ' 1-2 ', removeStamps: false, dimensions: true }

test('nhận ra file mở thẳng, file cần chuyển và file không mở được', () => {
  for (const n of ['a.dwg', 'b.DXF', 'c.svg']) assert.equal(kindOf(n), 'cad', n)
  for (const n of ['a.pdf', 'b.TIF', 'c.tiff', 'd.png', 'e.JPG', 'f.jpeg', 'g.bmp', 'DR-XX-1.v2.pdf']) assert.equal(kindOf(n), 'scan', n)
  assert.throws(() => kindOf('hop.dft'), /Solid Edge.*xuất ra DWG/)
  for (const n of ['a.docx', 'khong-duoi', 'pdf']) assert.throws(() => kindOf(n), /không mở được/, n)
})

test('ghi tỷ lệ dễ hiểu, không đoán bừa', () => {
  assert.match(scaleText({ scale: 2, scale_source: 'dims' }), /^Tỷ lệ 1:2, tính theo số kích thước/)
  assert.match(scaleText({ scale: 0.5, scale_source: 'title-block' }), /^Tỷ lệ 2:1, theo khung tên/)
  assert.match(scaleText({ scale: 1, scale_source: 'free' }), /tạm lấy 1:1$/)
  assert.match(scaleText({ scale: 1, scale_source: 'default' }), /không tìm thấy/)
})

test('chuyển file qua máy chủ của app: gửi đúng lựa chọn, nhận từng trang, xong thì xoá', async () => {
  behave = 'ok'
  seen.length = 0
  const steps: string[] = []
  const pages = await convert(file, options, { base, every: 5, report: p => steps.push(p.stage) })
  assert.deepEqual(pages.map(p => [p.page, p.name, p.error, p.read]), [[1, 'Bản vẽ số 1 trang 1.dxf', undefined, true], [2, 'Bản vẽ số 1 trang 2.dxf', 'trang hỏng', true]])
  assert.equal(await pages[0].dxf!.text(), '0\nEOF\n')
  assert.match(sent, /name="files"; filename="Bản vẽ số 1\.pdf"[\s\S]*%PDF-1\.7 nội dung/)
  for (const [k, v] of [['pages', '1-2'], ['remove_stamps', 'false'], ['dimensions', 'true']]) assert.match(sent, new RegExp(`name="${k}"\\r\\n\\r\\n${v}\\r\\n`))
  assert.deepEqual([...new Set(steps)], ['Đang gửi file', 'Đang chờ, thứ 2 trong hàng', 'Nhận dạng chữ (OCR)', 'Đang nhận bản vẽ'])
  await new Promise(r => setTimeout(r, 50))
  assert.equal(seen.at(-1), `DELETE /api/jobs/${ID}`)
})

test('lấy ảnh trang gốc để soát chữ; trang khổ lớn thì giảm độ nét, không có ảnh thì vẫn mở được', async () => {
  behave = 'ok'
  const { picture, dxf } = (await convert(file, options, { base, every: 5 }))[0]
  // Khổ 22 × 17 inch ở 300 dpi là 34 triệu điểm, quá mức cho phép.
  assert.ok(dxf && picture && picture.width * picture.height <= 20e6 && picture.width * picture.height > 19e6)
  assert.ok(Math.abs(picture.mm * picture.width - 22 * 25.4 * 2) < 1e-6)
  assert.equal(picture.turns, 1)
  behave = 'blind'
  const blind = (await convert(file, options, { base, every: 5 }))[0]
  assert.ok(blind.dxf && !blind.picture)
})

test('báo đúng lý do khi dịch vụ từ chối hoặc hỏng giữa chừng', async () => {
  behave = 'reject'
  await assert.rejects(convert(file, options, { base, every: 5 }), /có mật khẩu/)
  behave = 'fail'
  await assert.rejects(convert(file, options, { base, every: 5 }), /hết bộ nhớ/)
})

test('bấm dừng thì thôi chờ và xoá việc đang chạy', async () => {
  behave = 'slow'
  seen.length = 0
  const c = new AbortController()
  setTimeout(() => c.abort(new Error('Đã huỷ')), 60)
  await assert.rejects(convert(file, options, { base, every: 5, signal: c.signal }), /Đã huỷ/)
  await new Promise(r => setTimeout(r, 50))
  assert.ok(seen.includes(`DELETE /api/jobs/${ID}`))
})

test('font của bản chuyển lấy một lần rồi giữ lại, file font tải dở thì bỏ', async () => {
  const kept = new Map<string, { data: ArrayBuffer, aliases?: readonly string[] }>()
  const store = async () => ({
    getCachedMeshFontProgram: async (name: string) => kept.get(`${name}.ttf`)?.data,
    persistMeshFontProgram: async (data: ArrayBuffer, name: string, aliases?: readonly string[]) => void kept.set(name, { data, aliases })
  })
  seen.length = 0
  assert.equal(await fetchFonts(base, store), 1)
  assert.deepEqual([...kept].map(([name, v]) => [name, Buffer.from(v.data).toString(), v.aliases]), [['Font A.ttf', 'abcde', ['Font A', 'Font A Regular']]])
  assert.deepEqual(seen, ['GET /fonts/index.json', 'GET /fonts/latin.ttf', 'GET /fonts/kana.ttf'])
  seen.length = 0
  assert.equal(await fetchFonts(base, store), 0)
  assert.ok(!seen.includes('GET /fonts/latin.ttf'))
})

test('chỗ chuyển tiếp chỉ mở phần cần dùng và chặn trang web khác', async () => {
  assert.deepEqual(await findService(base), { host: 'MAY-CAD', ocr: true, waiting: 1, maxMb: 200 })
  seen.length = 0
  for (const p of ['api/bot', 'api/templates', 'api/jobs/../../api/bot', 'api/jobs/%2e%2e/%2e%2e/api/bot', 'api/docs', 'fonts/', 'fonts/a.exe', 'fonts/../api/bot', 'fonts/x/index.json', '']) assert.equal((await fetch(new URL(p, base))).status, 404, p)
  assert.equal((await fetch(new URL('api/health', base), { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  assert.deepEqual(seen, [])
})

test('dịch vụ tắt thì báo không thấy, không treo', async () => {
  fake.closeAllConnections()
  await new Promise(r => fake.close(r))
  assert.equal((await fetch(new URL('api/health', base))).status, 502)
  assert.equal(await findService(base), undefined)
  assert.equal(await fetchFonts(base, () => assert.fail('không cần tới bộ nhớ font')), 0)
})
