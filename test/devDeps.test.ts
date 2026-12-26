import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)

test('mọi thư viện mà src dùng đều được chuẩn bị sẵn khi chạy npm run dev', () => {
  const config = readFileSync(new URL('vite.config.ts', root), 'utf8')
  const include = /optimizeDeps: \{\s*include: \[([^\]]*)\]/.exec(config)?.[1] ?? ''
  const listed = new Set([...include.matchAll(/'([^']+)'/g)].map(m => m[1]))
  const used = new Set<string>()
  for (const file of readdirSync(new URL('src/', root), { recursive: true, encoding: 'utf8' })) {
    if (!/\.(ts|vue)$/.test(file)) continue
    const code = readFileSync(new URL(`src/${file.replaceAll('\\', '/')}`, root), 'utf8').replace(/^import type .*$/gm, '')
    for (const [, name] of code.matchAll(/(?:\bfrom|\bimport\(|^import) ?'((?:@[\w-]+\/)?[a-z][^'?:]*)'/gm)) if (!name.endsWith('.css')) used.add(name)
  }
  assert.ok(used.size > 5)
  assert.deepEqual([...used].filter(name => !listed.has(name)), [])
})
