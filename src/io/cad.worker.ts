import init, { dwg_to_dxf, dxf_to_dwg } from '../dwgio/dwgio.js'
import wasmUrl from '../dwgio/dwgio_bg.wasm?url'
import { type Diff, type Digest, diffDigests, digestDxf } from './digest'
import { fixDxf } from './fixDxf'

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

export interface CadResponse {
  buffer?: ArrayBuffer
  digest?: ArrayBuffer
  diff?: Diff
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
      return { buffer: dxf_to_dwg(encode(fixDxf(await req.dxf.text())), req.version).slice().buffer }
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
