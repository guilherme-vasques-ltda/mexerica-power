import { forgetConnection } from './connections'
import { bytesIn } from './move-items'
import { storageConnectionHeads, storageConnections, storageFiles, storageMoveItems } from './store'

import type { StorageConnection } from './types'

/** A connection is kept this long after it stopped taking files, past any upload still landing. */
const RETIRED_GRACE_MS = 86_400_000

/** Drops the keys of left connections no file uses any more; returns how many went. */
export async function dropRetiredConnections(at = new Date(), limit = 100): Promise<number> {
  const left = storageConnections().find({
    idleSince: { $lte: new Date(at.getTime() - RETIRED_GRACE_MS) },
  })
  let dropped = 0

  for await (const connection of left) {
    if (dropped >= limit) break
    if (await inUse(connection)) continue
    const gone = await storageConnections().deleteOne({
      _id: connection._id,
      idleSince: connection.idleSince,
    })

    forgetConnection(connection._id)
    dropped += gone.deletedCount
  }
  await left.close()

  return dropped
}

async function inUse(connection: StorageConnection) {
  const head = await storageConnectionHeads().findOne(
    { connectionId: connection._id },
    { projection: { _id: 1 } },
  )

  // Files before moves: a move hands a file's old copy to its row in the same write, so one of the
  // two reads always sees it.
  return (
    head !== null ||
    (await storageFiles().countDocuments(
      { 'location.connectionId': connection._id },
      { limit: 1 },
    )) > 0 ||
    (await storageMoveItems().countDocuments(bytesIn(connection._id), { limit: 1 })) > 0
  )
}
