import type { ClientSession, Collection, Document, Filter } from 'mongodb'

/** Changes the parent so concurrent updates conflict, without leaving a field after commit. */
export async function fenceRow<T extends Document>(
  rows: Collection<T>,
  filter: Filter<T>,
  session: ClientSession,
) {
  const { matchedCount } = await rows.updateOne(
    filter,
    { $inc: { mexericaErasureFence: 1 } } as never,
    { session },
  )

  if (matchedCount !== 1) return false
  await rows.updateOne(filter, { $unset: { mexericaErasureFence: '' } } as never, { session })

  return true
}
