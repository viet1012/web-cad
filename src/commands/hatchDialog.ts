import type { AcApContext } from '@mlightcad/cad-simple-viewer'
import { AcDbHatch } from '@mlightcad/data-model'
import { shallowReactive } from 'vue'

import { state } from '../state'
import { change } from './geometry'
import { type HatchLook, lookOf, problem, restyle } from './hatchEdit'
import { askSelection, WriteCommand } from './prompt'

export const hatchRequest = shallowReactive({
  /** undefined ở ô nào: các mặt cắt đang chọn không giống nhau. */
  initial: {} as HatchLook,
  count: 0,
  check: (_: HatchLook): string | undefined => undefined,
  resolve: undefined as ((look: HatchLook | undefined) => void) | undefined
})

function ask(items: AcDbHatch[]): Promise<HatchLook | undefined> {
  const looks = items.map(lookOf)
  const same = <K extends keyof HatchLook>(k: K) => (looks.every(l => l[k] === looks[0][k]) ? looks[0][k] : undefined)
  hatchRequest.initial = { pattern: same('pattern'), scale: same('scale'), angle: same('angle') }
  hatchRequest.count = items.length
  hatchRequest.check = look => {
    for (const h of items) {
      const why = problem(h, look)
      if (why) return why
    }
  }
  return new Promise(resolve => {
    hatchRequest.resolve = look => {
      hatchRequest.resolve = undefined
      state.dialog = null
      resolve(look)
    }
    state.dialog = 'hatch'
  })
}

export class HatchEditCmd extends WriteCommand {
  async execute(context: AcApContext) {
    const items = (await askSelection(context, 'Select hatches to edit:')).filter((e): e is AcDbHatch => e instanceof AcDbHatch)
    if (!items.length) return this.warn('Select one or more hatches.')
    const look = await ask(items)
    if (!look || !Object.values(look).some(v => v !== undefined)) return
    const done = change(context, items, h => restyle(h, look))
    if (done) this.notify(`${done} hatch(es) updated.`)
    else this.warn('The hatches are on a locked layer.')
  }
}
