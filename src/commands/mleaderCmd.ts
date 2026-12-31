import type { AcApContext } from '@mlightcad/cad-simple-viewer'
import { AcDbMLeader } from '@mlightcad/data-model'

import { gap, sub, type Vec } from '../solid/vec'
import { change } from './geometry'
import { bendOf, landingOf, moveLanding, onLine, parallel, spaced, spread } from './mleaderAlign'
import { askDistance, askEntity, askKeyword, askPoint, askSelection, WriteCommand } from './prompt'

const xyz = ([x, y, z]: Vec) => ({ x, y, z })
const vec = (p: { x: number; y: number; z: number }): Vec => [p.x, p.y, p.z]

export class MLeaderAlignCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = (await askSelection(context, 'Select multileaders:')).filter((e): e is AcDbMLeader => e instanceof AcDbMLeader && !!landingOf(e))
    if (items.length < 2) return this.warn('Select two or more multileaders.')
    const points = items.map(m => landingOf(m)!)
    const mode = await askKeyword('Enter an option (Current = keep the spacing they have now)', ['Current', 'Distribute', 'Parallel', 'Spacing'] as const, 'Current')
    if (!mode) return
    if (mode === 'Distribute') {
      const a = await askPoint('Specify first point:')
      const b = a && (await askPoint('Specify second point:', a))
      if (!b) return
      if (!gap(vec(a), vec(b))) return this.warn('The two points must be different.')
      return this.place(context, items, spread(points, vec(a), vec(b)))
    }
    const step = mode === 'Spacing' ? await askDistance('Specify the distance between text landings:') : 0
    if (step === undefined) return
    if (mode === 'Spacing' && !(step > 0)) return this.warn('Enter a distance greater than 0.')
    const pick = await askEntity(context, mode === 'Parallel' ? 'Select the multileader to be parallel to:' : 'Select the multileader to align to:')
    if (!pick) return
    const at = items.findIndex(m => m.objectId === pick.entity.objectId)
    if (at < 0) return this.warn('Pick one of the selected multileaders.')
    if (mode === 'Parallel') {
      const bend = bendOf(items[at])
      if (!bend) return this.warn('That multileader has no leader line.')
      const along = sub(points[at], bend)
      return this.place(context, items, items.map((m, i) => {
        const from = bendOf(m)
        return from && i !== at ? parallel(from, points[i], along) : points[i]
      }))
    }
    const to = await askPoint('Specify direction:', xyz(points[at]))
    if (!to) return
    const dir = sub([to.x, to.y, points[at][2]], points[at])
    if (!Math.hypot(...dir)) return this.warn('The two points must be different.')
    this.place(context, items, mode === 'Spacing' ? spaced(points, at, dir, step) : onLine(points, points[at], dir))
  }

  private place(context: AcApContext, items: AcDbMLeader[], to: Vec[]) {
    const goal = new Map(items.map((m, i) => [m.objectId, to[i]]))
    const done = change(context, items, m => moveLanding(m, goal.get(m.objectId)!))
    if (done < items.length) this.warn(`${items.length - done} multileader(s) are on a locked layer.`)
    else this.notify(`${done} multileader(s) aligned.`)
  }
}
