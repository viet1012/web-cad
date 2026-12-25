import { reactive } from 'vue'

import { archive } from './cadWorker'
import { tx } from './db'
import { gunzip } from './history'
import type { Source } from './source'

/** File đúng như lúc mở, từng byte một. Không qua bộ đọc ghi nào nên không thể mất gì. */
export interface Original {
  id: string
  drawing: string
  name: string
  time: number
  size: number
  gz: Blob
}

const PER_DRAWING = 3
const TOTAL = 20

export const originals = reactive({ list: [] as Omit<Original, 'gz'>[] })

const all = async () => (await tx<Original[]>('originals', 'readonly', s => s('originals').getAll())).sort((a, b) => b.time - a.time)

export async function showOriginals(drawing: string) {
  const found = await all().catch(() => [])
  originals.list = found.filter(o => o.drawing === drawing).map(({ gz: _, ...o }) => o)
}

export async function keepOriginal(drawing: string, name: string, source: Source) {
  const { buffer, hash } = await archive(source.data)
  const id = `${drawing}/${hash}`
  const gz = new Blob([buffer])
  await tx('originals', 'readwrite', s => s('originals').put({ id, drawing, name, time: Date.now(), size: source.data.size, gz } satisfies Original))
  const list = await all()
  const same = list.filter(o => o.drawing === drawing)
  // Luôn chừa lại bản cũ nhất của mỗi bản vẽ: đó mới là file trước khi app này đụng vào.
  const extra = new Set([...same.slice(PER_DRAWING - 1, -1), ...list.slice(TOTAL)].map(o => o.id))
  for (const old of extra) await tx('originals', 'readwrite', s => s('originals').delete(old))
}

export async function originalFile(id: string) {
  const o = await tx<Original | undefined>('originals', 'readonly', s => s('originals').get(id))
  if (!o) throw new Error('Không còn file gốc này')
  return { name: o.name, data: await gunzip(o.gz) }
}
