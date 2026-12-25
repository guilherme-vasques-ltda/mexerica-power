// Ending every member's Google grant when a team replaces or removes its own OAuth client.
import { GOOGLE_PROVIDERS } from '@/lib/personal-credentials/google'
import { revokeQuietly } from '@/lib/personal-credentials/revoke'
import { personalCredentials } from '@/models'

import { googleRevocations, revokeOrQueueGoogleAccount } from './google-direct-revocations'

import type { PersonalCredential } from '@/models'

const MAX_CLEAR_ROUNDS = 3

/**
 * Ends the team's Google credentials created before `createdBefore`: Composio connections are
 * deleted there, and each direct Google account is revoked once or queued. Only the versions
 * that were ended are deleted; one rewritten meanwhile is read and ended again, and one added
 * meanwhile is left for whoever owns it.
 */
export async function endTeamGoogleGrants(teamId: string, createdBefore: Date): Promise<void> {
  // Members reconnect through the next client, so a grant of this one is ended even so.
  await googleRevocations().updateMany({ teamId }, { $unset: { account: '' } })
  let filter: Record<string, unknown> = {
    teamId,
    provider: { $in: [...GOOGLE_PROVIDERS] },
    createdAt: { $lt: createdBefore },
  }

  for (let round = 0; round < MAX_CLEAR_ROUNDS; round++) {
    const docs = await personalCredentials().find(filter).toArray()

    if (!docs.length) return
    const accounts = new Map<string, PersonalCredential[]>()

    for (const doc of docs) {
      if (doc.composioAccountId) {
        await revokeQuietly(doc)
        continue
      }
      const account = `${doc.userId}:${doc.providerUserId}`

      accounts.set(account, [...(accounts.get(account) ?? []), doc])
    }
    for (const group of accounts.values()) await revokeOrQueueGoogleAccount(group)
    const ended = await personalCredentials().deleteMany({
      $or: docs.map((doc) => ({ _id: doc._id, updatedAt: doc.updatedAt })),
    })

    if (ended.deletedCount === docs.length) return
    filter = {
      teamId,
      provider: { $in: [...GOOGLE_PROVIDERS] },
      _id: { $in: docs.map((doc) => doc._id) },
    }
  }
  throw new Error('Google credentials kept changing while they were ended')
}
