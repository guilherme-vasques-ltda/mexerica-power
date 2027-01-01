// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { pauseComposioTriggersForAccount } from '@/lib/agent/trigger-service/composio'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { deleteAllComposioConnections } from '@/mexerica/composio-connection-flow'
import { forgetMigratedConnection } from '@/mexerica/composio-google-migrated'
import { queueRevocation } from '@/mexerica/composio-revocation-queue'
import { revokeOrQueueGoogleAccount } from '@/mexerica/google-direct-revocations'
import { endAccountImages } from '@/mexerica/images/bot-gone'
import { eraseAccountResearch } from '@/mexerica/research/store'
import { deleteAllVoiceKeys } from '@/mexerica/voice/key-store'
import { legacyGmailAccount, removeGmailAccountMetadata } from '@/mexerica/gmail-accounts'
import { personalCredentials } from '@/models'

import { deleteComposioAccount } from './composio'
import { revokeGithubToken } from './github'
import { GOOGLE_PROVIDERS, isGoogleProvider } from './google'
import { isMicrosoftProvider } from './microsoft'
import { isTeamScoped } from './team-scoped'
import { open } from './seal'

import type { PersonalCredential, PersonalCredentialProvider } from '@/models'

const LINEAR_REVOKE_URL = 'https://api.linear.app/oauth/revoke'

async function revokeAtProvider(doc: PersonalCredential): Promise<void> {
  if (doc.composioAccountId) {
    await forgetMigratedConnection(doc)
    // Pausing is best effort: the connection is deleted either way, and an
    // event for a deleted account no longer matches its credential.
    await pauseComposioTriggersForAccount(
      doc.composioAccountId,
      'The account this Trigger watched was disconnected. The Trigger was paused.',
    ).catch((error: unknown) => {
      logError('composio_trigger.pause_on_disconnect_failed', error, { provider: doc.provider })
    })

    // The record is already gone: one the provider did not end is asked again from the queue.
    return deleteComposioAccount(doc.composioAccountId).catch(async (error: unknown) => {
      await queueRevocation(
        doc.composioAccountId!,
        { teamId: doc.teamId ?? '', userId: doc.userId },
        'connection_removed',
      )
      throw error
    })
  }
  if (!doc.encryptedAccessToken) return
  const token = open(doc.provider, doc.encryptedAccessToken)

  if (doc.provider === 'github') return revokeGithubToken(token)
  await revokeLinearToken(token)
}

/** Linear answers 400 for a token it had already revoked. */
export async function revokeLinearToken(token: string): Promise<void> {
  const response = await fetch(LINEAR_REVOKE_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  })

  if (!response.ok && response.status !== 400)
    throw new Error(`Linear revoke answered ${String(response.status)}`)
}

/** Best-effort: deletes the grant at its provider. */
export function revokeQuietly(doc: PersonalCredential): Promise<void> {
  return revokeAtProvider(doc).catch((error: unknown) => {
    logError('personal_credential.revoke_failed', error, { provider: doc.provider })
  })
}

/**
 * Removes one of a member's connections. A member may hold several accounts of a provider, so
 * removing one names the connection when there is more than one. Google accounts are per team.
 * False when Google did not confirm that the access ended; it is then asked again later.
 */
export async function deletePersonalCredential(
  userId: string,
  provider: PersonalCredentialProvider,
  teamId?: string,
  connectionId?: string,
): Promise<boolean> {
  if (connectionId !== undefined && !ObjectId.isValid(connectionId)) {
    throw new AppError(404, 'personal_credential_account_not_found', 'No such connected account')
  }
  const filter = {
    userId,
    provider,
    ...(isTeamScoped(provider) ? { teamId } : {}),
    ...(connectionId ? { _id: ObjectId.createFromHexString(connectionId) } : {}),
  }

  if (provider === 'gmail' && teamId) {
    const legacy = await legacyGmailAccount(userId, teamId)

    if (legacy && !connectionId) {
      const matches = await personalCredentials()
        .find(filter, { projection: { _id: 1 } })
        .toArray()

      if (!matches.length) return true
      if (matches.length === 1 && matches[0]!._id.toHexString() === legacy.accountId) {
        return deletePersonalCredential(userId, provider, teamId, matches[0]!._id.toHexString())
      }
      throw new AppError(
        409,
        'personal_credential_account_required',
        'Specify the Gmail connection to disconnect',
      )
    }
  }
  // Older clients omit the id. Pin the one account found before deleting so a concurrent
  // removal or addition cannot redirect the request to a different mailbox.
  if (!connectionId && isMicrosoftProvider(provider)) {
    if (!teamId) throw new AppError(400, 'team_required', 'Choose a team')
    const accounts = await personalCredentials()
      .find(filter, { projection: { _id: 1 } })
      .toArray()

    if (!accounts.length) return true
    if (accounts.length !== 1)
      throw new AppError(
        409,
        'personal_credential_account_required',
        'Specify the Microsoft connection to disconnect',
      )

    return deletePersonalCredential(userId, provider, teamId, accounts[0]!._id.toHexString())
  }
  if (!connectionId && (await personalCredentials().countDocuments(filter)) > 1) {
    throw new AppError(
      409,
      'personal_credential_account_required',
      'Several accounts are connected: name the one to disconnect with connectionId',
    )
  }
  const doc = await personalCredentials().findOneAndDelete(filter)

  if (!doc) return true
  // One Google revoke ends both grants of that Google account from the team's client, so keep
  // it while another provider of the same account remains. Each Composio connection is its own
  // and always goes.
  if (
    !doc.composioAccountId &&
    isGoogleProvider(provider) &&
    (await personalCredentials().countDocuments({
      userId,
      teamId: doc.teamId,
      providerUserId: doc.providerUserId,
      provider: { $in: [...GOOGLE_PROVIDERS] },
    }))
  ) {
    return true
  }
  if (!doc.composioAccountId && isGoogleProvider(provider)) {
    return revokeOrQueueGoogleAccount([doc], doc.providerUserId).catch((error: unknown) => {
      logError('personal_credential.revoke_failed', error, { provider })

      return false
    })
  }
  await revokeQuietly(doc)

  return true
}

export async function deleteAllPersonalCredentials(userId: string): Promise<void> {
  // First: these need no provider, so one that fails below cannot leave these keys behind.
  await deleteAllVoiceKeys(userId)
  await eraseAccountResearch(userId)
  await endAccountImages(userId)
  const docs = await personalCredentials()
    .find({ userId }, { projection: { provider: 1, teamId: 1 } })
    .toArray()

  // In turn, so the last Google grant of each team still sees it is the last and revokes.
  for (const doc of docs) {
    await deletePersonalCredential(userId, doc.provider, doc.teamId, doc._id.toHexString())
  }
  await removeGmailAccountMetadata(userId)
  await deleteAllComposioConnections(userId)
}
