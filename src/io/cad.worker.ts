import init, { dwg_to_dxf, dxf_to_dwg } from '../dwgio/dwgio.js'
import wasmUrl from '../dwgio/dwgio_bg.wasm?url'
import { type Diff, type Digest, diffDigests, digestDxf } from './digest'
import { type Census, countEntities, missing } from './census'
import { fixDxf } from './fixDxf'
import { splitUnicode } from './unicode'
import { convertSolids } from '../solid/dxfPayloads'

/** Dấu vân tay đã nén; bản ghi trước đây lưu thẳng đối tượng. */
export type StoredDigest = ArrayBuffer | Digest

export type CadRequest =
  | { op: 'dwg2dxf'; data: ArrayBuffer }
  | { op: 'dxf2dwg'; dxf: Blob; version: string }
  | { op: 'fixdxf'; dxf: Blob }
  | { op: 'gzip'; dxf: Blob }
  /** Nén và so với bản trước */
  | { op: 'pack'; dxf: Blob; previous?: StoredDigest }
  | { op: 'diff'; from: StoredDigest; to: StoredDigest }
  | { op: 'compare'; from: Blob; to: Blob }
  /** Đọc lại DWG vừa ghi, xem thiếu gì so với bản DXF đã đưa vào */
  | { op: 'verify'; dxf: Blob; dwg: Blob; version: string }
  /** Tìm đối tượng có trong bản trước mà không có trong bản sau */
  | { op: 'lost'; before: Blob; after: Blob }
  /** Nén file gốc và tính mã nhận dạng nội dung */
  | { op: 'archive'; data: Blob }

export interface CadResponse {
  buffer?: ArrayBuffer
  digest?: ArrayBuffer
  diff?: Diff
  lost?: Census
  hash?: string
  error?: string
}

const loadDwg = () => init({ module_or_path: wasmUrl })
const encode = (s: string) => new TextEncoder().encode(s)
const gzip = (s: string | Blob) =>
  new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
const digestOf = async (dxf: Blob) => digestDxf(fixDxf(await dxf.text()))
const unpack = async (d: StoredDigest): Promise<Digest> =>
  d instanceof ArrayBuffer ? new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('gzip'))).json() : d

async function handle(req: CadRequest): Promise<CadResponse> {
  switch (req.op) {
    case 'dwg2dxf':
      await loadDwg()
      return { buffer: dwg_to_dxf(new Uint8Array(req.data)).slice().buffer }
    case 'dxf2dwg':
      await loadDwg()
      return { buffer: dxf_to_dwg(encode(splitUnicode(convertSolids(fixDxf(await req.dxf.text(), { dwg: req.version }), req.version))), req.version).slice().buffer }
    case 'fixdxf':
      return { buffer: encode(fixDxf(await req.dxf.text())).buffer as ArrayBuffer }
    case 'gzip':
      return { buffer: await gzip(req.dxf) }
    case 'pack': {
      const text = fixDxf(await req.dxf.text())
      const digest = digestDxf(text)
      return {
        buffer: await gzip(text),
        digest: await gzip(JSON.stringify(digest)),
        diff: req.previous && diffDigests(await unpack(req.previous), digest)
      }
    }
    case 'diff':
      return { diff: diffDigests(await unpack(req.from), await unpack(req.to)) }
    case 'compare':
      return { diff: diffDigests(await digestOf(req.from), await digestOf(req.to)) }
    case 'verify': {
      await loadDwg()
      const written = dwg_to_dxf(new Uint8Array(await req.dwg.arrayBuffer()))
      const before = await countEntities(req.dxf)
      // DWG 2000 giữ bảng dưới dạng block.
      if (req.version === 'AC1015' && before.ACAD_TABLE) {
        before.INSERT = (before.INSERT ?? 0) + before.ACAD_TABLE
        delete before.ACAD_TABLE
      }
      return { lost: missing(before, await countEntities(new Blob([written as BlobPart]))) }
    }
    case 'lost': {
      if ((await req.before.slice(0, 18).text()) === 'AutoCAD Binary DXF') return { lost: {} }
      return { lost: missing(await countEntities(req.before), await countEntities(req.after)) }
    }
    case 'archive': {
      const bytes = new Uint8Array(await req.data.arrayBuffer())
      let hash = 2166136261
      for (const b of bytes) hash = Math.imul(hash ^ b, 16777619)
      return { buffer: await gzip(req.data), hash: `${bytes.length}-${(hash >>> 0).toString(16)}` }
    }
  }
}

self.onmessage = async (e: MessageEvent<CadRequest>) => {
  const post = (self as unknown as Worker).postMessage.bind(self)
  try {
    const res = await handle(e.data)
    post(res, [res.buffer, res.digest].filter(b => !!b))
  } catch (error) {
    post({ error: error instanceof Error ? error.message : String(error) } satisfies CadResponse)
  }
}
