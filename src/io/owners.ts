import { AcDbDatabase, type AcDbObject } from '@mlightcad/data-model'

interface Plan {
  records: { object: AcDbObject }[]
}
type Planner = { planDxfObjectsSection?: (this: AcDbDatabase, ...args: unknown[]) => Plan }

const ownerless = (o: AcDbObject) => o.getAttrWithoutException('ownerId') === undefined

/** Mọi đối tượng có thể mang từ điển mở rộng. */
function* holders(db: AcDbDatabase, plan: Plan): Generator<AcDbObject> {
  for (const { object } of plan.records) yield object
  for (const table of Object.values(db.tables) as (AcDbObject & { newIterator(): Iterable<AcDbObject> })[]) {
    yield table
    yield* table.newIterator()
  }
  for (const block of db.tables.blockTable.newIterator()) yield* block.newIterator()
}

/** Chủ của từ điển mở rộng là đối tượng trỏ tới nó; không ai trỏ tới thì coi như thuộc về bản vẽ. */
function repair(db: AcDbDatabase, plan: Plan) {
  const lost = new Map(plan.records.filter(r => ownerless(r.object)).map(r => [r.object.objectId, r.object]))
  if (!lost.size) return
  for (const holder of holders(db, plan)) {
    const child = holder.extensionDictionary && lost.get(holder.extensionDictionary)
    if (!child) continue
    child.ownerId = holder.objectId
    lost.delete(child.objectId)
    if (!lost.size) return
  }
  for (const object of lost.values()) object.ownerId = '0'
}

let done = false

/** Có file thiếu mã chủ sở hữu ở vài từ điển phụ; chỉ một mục như vậy là thư viện bỏ dở cả lần xuất. */
export function installOwnerRepair() {
  const proto = AcDbDatabase.prototype as unknown as Planner
  const plan = proto.planDxfObjectsSection
  if (done || !plan) return
  done = true
  proto.planDxfObjectsSection = function (...args) {
    const result = plan.apply(this, args)
    repair(this, result)
    return result
  }
}
