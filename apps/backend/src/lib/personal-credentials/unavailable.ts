import { AppError } from '@/lib/errors'
import { personalCredentials } from '@/models'

import type { PersonalCredential } from '@/models'

/**
 * Accounts the member connected that gave no token: an error, so the caller never takes them for
 * "not connected" and acts as the team. One that failed for now always stops the call, since what
 * it reaches is unknown; one waiting for a reconnection does not when another account `served`.
 * Null when they were all disconnected meanwhile.
 */
export async function refuseUnavailable(docs: PersonalCredential[], served = false): Promise<null> {
  let reconnect = false

  for (const { _id } of docs) {
    const latest = await personalCredentials().findOne({ _id })

    if (!latest) continue
    if (!latest.reconnectRequiredAt && latest.encryptedRefreshToken) {
      throw new AppError(
        503,
        'personal_credential_unavailable',
        'The connected personal account is unavailable right now; try again',
      )
    }
    reconnect = true
  }
  if (reconnect && !served) {
    throw new AppError(
      409,
      'personal_credential_reconnect_required',
      'The connected personal account needs to be reconnected',
    )
  }

  return null
}
