import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { composioRevoker } from './composio-connection-revoke'
import { adoptSlot, releaseSlot } from './composio-connection-slots'
import {
  EXPIRED_SWEEP_BATCH,
  composioConnections,
  composioUserIdFor,
  pendingConnections,
  ready,
  sha256,
  verifiedComposioAccount,
} from './composio-connections'
import { normalizeId } from './composio-departure-marks'
import { canCompleteGenericKey, isGenericKeyPending } from './composio-generic-keys'
import {
  canCompletePersonalKey,
  personalKeyNeedsSetup,
  redactPersonalKeyError,
} from './composio-personal-key'
import { teamAdoption } from './composio-team-reconnect'
import { leavingAmong } from './composio-team-connections'
import { botAccessAdoption } from './connection-bot-access'
import { closeAuthorizedBy } from './team-data/sign-in-erasure'

import type { ComposioConnection, Request } from './composio-connections'
import type { PersonalKeyConfigs } from './composio-personal-key'

type CompletionContext = Pick<ReturnType<typeof composioRevoker>, 'retire' | 'revokePending'> & {
  request: Request
  keyConfigs: PersonalKeyConfigs
  genericKeys: () => boolean
}

export async function completeConnection(
  ctx: CompletionContext,
  args: {
    teamId: string
    userId: string
    state: string
    code: string
    asNew?: boolean
    space?: 'team'
  },
): Promise<ComposioConnection> {
  const { request, keyConfigs, genericKeys, revokePending, retire } = ctx

  await ready()
  await revokePending({}, EXPIRED_SWEEP_BATCH)
  // Claimed, not removed: the account stays referenced until it is a connection or revoked.
  const hash = sha256(args.code)
  const owner = `${normalizeId(args.teamId)}:${normalizeId(args.userId)}`
  const pending = await pendingConnections().findOneAndUpdate(
    {
      _id: args.state,
      $expr: { $eq: [{ $toLower: { $concat: ['$teamId', ':', '$userId'] } }, owner] },
      ...(args.space
        ? { space: args.space, teamCodeHash: hash }
        : {
            space: { $exists: false },
            $or: [
              { personalKey: { $ne: true }, codeHash: hash },
              { personalKey: true, genericKey: { $ne: true }, personalKeyCodeHash: hash },
              { genericKey: true, genericCodeHash: hash },
            ],
          }),
      composioAccountId: { $ne: '' },
      processing: { $ne: true },
      cancelled: { $ne: true },
      revokingAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    },
    { $set: { processing: true } },
    { returnDocument: 'after' },
  )

  if (!pending) {
    throw new AppError(404, 'composio_connection_not_ready', 'No connection is waiting')
  }
  if (!canCompletePersonalKey(keyConfigs, pending)) {
    await retire(pending)
    throw personalKeyNeedsSetup()
  }
  if (!(await canCompleteGenericKey(pending, genericKeys()))) {
    await retire(pending)
    throw personalKeyNeedsSetup()
  }
  const verified = await verifiedComposioAccount(request, pending).catch(async (error: unknown) => {
    await releaseSlot(pending)
    throw pending.personalKey ? redactPersonalKeyError(error) : error
  })

  if (!verified) {
    await retire(pending)
    throw new AppError(400, 'composio_not_connected', 'The account was not connected')
  }
  const team = pending.space === 'team'
  const previous =
    pending.reconnectOf && !args.asNew
      ? await composioConnections().findOne({
          _id: pending.reconnectOf,
          teamId: normalizeId(pending.teamId),
          userId: normalizeId(pending.userId),
        })
      : null

  if (
    previous &&
    previous.identity !== null &&
    verified.identity !== null &&
    previous.identity !== verified.identity
  ) {
    await releaseSlot(pending)
    throw new AppError(
      409,
      'composio_identity_mismatch',
      'Another account was connected; add it as a new connection instead',
    )
  }
  const now = new Date()
  const connection: ComposioConnection = {
    _id: new ObjectId(),
    teamId: normalizeId(pending.teamId),
    // A team row has no owner: every read of a server without team connections names one,
    // so it never takes the row for someone's own. Who authorized it is kept apart.
    ...(team
      ? { authorizedBy: normalizeId(pending.userId), memberAllowList: [] }
      : { userId: normalizeId(pending.userId) }),
    space: team ? 'team' : 'personal',
    toolkit: pending.toolkit,
    serviceName: pending.serviceName,
    composioUserId: composioUserIdFor(pending.teamId, pending.userId),
    composioAccountId: pending.composioAccountId,
    authConfigId: pending.authConfigId,
    ...(isGenericKeyPending(pending)
      ? { genericKey: true as const }
      : pending.projectCandidate || pending.personalKey
        ? { projectCandidate: true as const }
        : {}),
    identity: verified.identity,
    status: isGenericKeyPending(pending) ? 'active_key' : 'active',
    createdAt: now,
    updatedAt: now,
  }
  // A personal reconnection never touches the record it replaces: only the member removes it.
  // A team one takes the place of the stopped row it names, unless asked for as a new one.
  // A new personal one takes along the Bots its member confirmed before signing in.
  const write =
    (await teamAdoption(pending, connection, args.asNew)) ??
    (await botAccessAdoption(pending, connection))
  const refused = await adoptSlot(pending, connection, write).catch(async (error: unknown) => {
    await releaseSlot(pending)
    throw error
  })

  if (refused) {
    await retire(pending)
    throw refused
  }
  // A deletion request saved while it was adopted: the row is closed and its account queued.
  // One saved after this check leaves a row no bot can use until the hourly sweep closes it.
  if (team && (await leavingAmong([pending.userId])).size) {
    await closeAuthorizedBy(pending.userId)
    throw new AppError(403, 'forbidden', 'This account is being deleted')
  }

  return connection
}
