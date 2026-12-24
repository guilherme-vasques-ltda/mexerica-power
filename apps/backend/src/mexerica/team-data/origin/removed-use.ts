// Ends what an account removed by the server's operators could still use elsewhere: its own GitHub,
// Linear or Google credentials and its connected apps. Marked on the deletion request until it is
// all done, so a step that failed is tried again on every pass.
import { endAccountUse } from '@/lib/identity/account-deletion'
import { logError } from '@/lib/observability'

import { deletionRequests } from './account-teams'

export async function endRemovedUse(userId: string, endUse = endAccountUse): Promise<boolean> {
  try {
    await endUse(userId)
  } catch (error) {
    logError('gestao.removal.cleanup_failed', error)

    return false
  }
  await deletionRequests().updateOne({ _id: userId }, { $unset: { cleanupPending: '' } })

  return true
}

export async function finishRemovedUse(endUse = endAccountUse): Promise<void> {
  const waiting = await deletionRequests()
    .find({ cleanupPending: true }, { projection: { _id: 1 } })
    .toArray()

  for (const { _id } of waiting) await endRemovedUse(_id, endUse)
}
