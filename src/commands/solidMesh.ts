import { AcApDocManager, type AcTrView2d } from '@mlightcad/cad-simple-viewer'
import { AcDbBlockTableRecord, type AcDbEntity } from '@mlightcad/data-model'

import { untilIdle } from '../perf/idle'
import type { Brep } from '../solid/brep'
import { Engine } from '../solid/engine'
import { brepOf, forget, hasMesh, onMeshWanted, setMesh } from '../solid/entity'

const BATCH = 8
/** Vẽ lại theo từng đợt, vì mỗi lần vẽ lại đều phải sắp xếp cả màn hình. */
const SHOW_EVERY = 600

const waiting = new Set<AcDbEntity>()
const hopeless = new WeakSet<AcDbEntity>()
let running = false

/** Dựng bề mặt cho các khối cần tô bóng, chạy nền ở luồng khác. */
export function installSolidShading() {
  onMeshWanted(e => {
    if (hopeless.has(e)) return
    waiting.add(e)
    begin()
  })
}
function begin() {
  if (running || !waiting.size) return
  running = true
  setTimeout(() => {
    void work()
      .catch(e => console.error('Không dựng được bề mặt khối 3D:', e))
      .finally(() => {
        running = false
        begin()
      })
  }, 30)
}

async function work() {
  const engines = Array.from({ length: waiting.size > 40 ? Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)) : 1 }, () => new Engine())
  const ready: AcDbEntity[] = []
  let nested = false
  let shown = performance.now()

  const show = () => {
    shown = performance.now()
    const { database } = AcApDocManager.instance.curDocument
    const list = ready.splice(0).filter(e => e.database === database && database.getObjectById(e.objectId))
    // Khối nằm trong block được vẽ cùng block đó, nên để tới cuối rồi vẽ lại một lần.
    const own = list.filter(e => {
      const owner = database.getObjectById(e.ownerId)
      const direct = owner instanceof AcDbBlockTableRecord && (owner.isModelSapce || owner.isPaperSapce)
      if (!direct) nested = true
      return direct
    })
    if (own.length) (AcApDocManager.instance.curView as AcTrView2d).updateEntity(own)
  }

  const loop = async (engine: Engine) => {
    while (waiting.size) {
      const jobs: { e: AcDbEntity; brep: Brep }[] = []
      for (const e of waiting) {
        waiting.delete(e)
        if (hasMesh(e)) continue
        try {
          jobs.push({ e, brep: brepOf(e) })
        } catch {
          hopeless.add(e)
        }
        if (jobs.length >= BATCH) break
      }
      if (!jobs.length) continue
      const mesh = async (list: typeof jobs): Promise<void> => {
        try {
          const { meshes } = await engine.run({ op: 'mesh', bodies: list.map(j => j.brep) })
          list.forEach(({ e, brep }, i) => {
            // Khối vừa bị dời hoặc sửa trong lúc chờ: lần vẽ tới sẽ xin lại.
            if (brepOf(e) !== brep) return
            setMesh(e, meshes![i])
            forget(e)
            ready.push(e)
          })
        } catch {
          // Một khối hỏng không được kéo theo cả nhóm.
          if (list.length === 1) hopeless.add(list[0].e)
          else for (const j of list) await mesh([j])
        }
      }
      await mesh(jobs)
      if (performance.now() - shown > SHOW_EVERY) {
        const since = performance.now()
        await untilIdle(() => performance.now() - since > 1500)
        show()
      }
    }
  }
  try {
    await Promise.all(engines.map(loop))
    show()
    if (nested) AcApDocManager.instance.regen()
  } finally {
    engines.forEach(e => e.stop('done'))
  }
}
