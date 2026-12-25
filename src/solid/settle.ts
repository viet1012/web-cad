import type { AcDbDatabase } from '@mlightcad/data-model'

import { Engine } from './engine'
import { needsStretch, setStretched } from './entity'

/** Những lần không dựng lại được: không thử lại mỗi lần tự lưu. */
const failed = new WeakSet<object>()

/**
 * Phá block bị co giãn không đều có thể để lại khối có mặt cầu, mặt xuyến bị méo.
 * Loại này phải nhờ nhân 3D đổi hình thì mới sửa tiếp hay lưu được.
 */
export async function settleSolids(db: AcDbDatabase): Promise<void> {
  let engine: Engine | undefined
  try {
    for (const block of db.tables.blockTable.newIterator()) {
      for (const e of block.newIterator()) {
        const job = needsStretch(e)
        if (!job || failed.has(job.key)) continue
        failed.add(job.key)
        engine ??= new Engine()
        const { solids } = await engine.run({ op: 'stretch', body: job.brep, motion: job.motion })
        // Khối vừa bị sửa trong lúc chờ thì để lần sau.
        if (solids && needsStretch(e)?.key === job.key) setStretched(e, solids[0].brep)
      }
    }
  } catch (error) {
    // Lần lưu vẫn tiếp tục; khối này sẽ được báo thiếu nếu không ghi được.
    console.warn('3D:', error)
  } finally {
    engine?.stop('done')
  }
}
