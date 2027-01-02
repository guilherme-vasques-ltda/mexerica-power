import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { findSecrets } from '@/lib/secrets/scan'

import { ownerAccountAvailable, ownerConversation, ownerMembership } from './access'
import { activityView, audit, messageView, ownerActor } from './audit'
import {
  DEFAULT_LIMITS,
  GUEST_FOLDER_PATH,
  MAX_ACTIVE_GUESTS,
  inviteGuestSchema,
  updateGuestSchema,
} from './contract'
import {
  activeAt,
  credential,
  credentialHash,
  DAY_MS,
  ensureIndexes,
  events,
  retentionEnd,
  revocation,
  shares,
  versions,
} from './store'
import { filterVersion, versionView } from './version'

import type { GuestFolderResponse, GuestFile, GuestView } from './contract'
import type { FolderScope, Share, Version } from './store'
import type { ClientSession } from 'mongodb'
import type { z } from 'zod'

export const missing = () => new AppError(404, 'not_found', 'Not found')

const expiry = (now: Date, days: number) => new Date(now.getTime() + days * DAY_MS)
const inviteUrl = (id: string, token: string) =>
  new URL(
    `${GUEST_FOLDER_PATH}/${id}/enter/${token}`,
    config.agent.publicBackendUrl ?? config.auth.publicBaseUrl,
  ).href

const guestView = (share: Share): GuestView => ({
  id: share._id,
  name: share.name,
  rights: share.rights,
  limits: share.limits,
  used: share.used,
  expiresAt: share.expiresAt.toISOString(),
  revokedAt: share.revokedAt?.toISOString(),
  enteredAt: share.enteredAt?.toISOString(),
})

async function write<T>(
  scope: FolderScope,
  mayRevoke: boolean,
  change: (session: ClientSession, now: Date, title: string) => Promise<T>,
): Promise<T> {
  await ensureIndexes()
  let saved: T | undefined

  await withTransaction(async (session) => {
    const member = {
      userId: new ObjectId(scope.ownerId),
      deletedAt: { $exists: false },
      ...(!mayRevoke && { role: { $in: ['ADMINISTRATOR', 'EDITOR'] } }),
    }
    // Serialize owner changes with each other and with the transaction that removes the member.
    // The same fence covers the active invitation limit and deletion of the last version.
    const fence = await teams().updateOne(
      {
        _id: new ObjectId(scope.teamId),
        deletedAt: { $exists: false },
        members: { $elemMatch: member },
      },
      { $inc: { guestFolderWrites: 1 } },
      { session },
    )

    if (!fence.matchedCount || !(await ownerAccountAvailable(scope, session))) throw missing()
    const conversation = await ownerConversation(scope, session)

    if (!conversation) throw missing()
    saved = await change(session, new Date(), conversation.title)
  })

  if (saved === undefined) throw new Error('Guest folder change did not commit')

  return saved
}

export async function readFolder(scope: FolderScope): Promise<GuestFolderResponse> {
  if (!(await ownerConversation(scope))) throw missing()
  await ensureIndexes()
  const [version, guests, activity] = await Promise.all([
    versions().findOne(scope, { projection: { 'files.patch': 0 } }),
    shares().find(scope).sort({ expiresAt: -1 }).toArray(),
    events()
      .find({ ...scope, purgeAt: { $gt: new Date() } })
      .sort({ lastAt: -1 })
      .toArray(),
  ])
  const view = {
    version: version && versionView(version),
    guests: guests.map(guestView),
    messages: activity.map(messageView).filter((message) => message !== null),
    activity: activity.map(activityView),
  }

  if (
    !(await ownerMembership(scope)) ||
    !(await ownerAccountAvailable(scope)) ||
    !(await ownerConversation(scope))
  )
    throw missing()

  return view
}

export async function publish(scope: FolderScope, input: GuestFile[]) {
  if (!(await ownerConversation(scope))) throw missing()
  const { files, hiddenPaths } = await filterVersion(input)

  return write(scope, false, async (session, now) => {
    const version: Version = {
      ...scope,
      _id: scope.sessionId,
      files,
      publishedAt: now,
      revision: randomUUID(),
      purgeAt: expiry(now, 90),
    }

    await versions().replaceOne({ _id: version._id, ...scope }, version, { upsert: true, session })
    await audit(scope, { ...ownerActor(), action: 'publish' }, session)

    return { version: versionView(version), hiddenPaths }
  })
}

export function invite(scope: FolderScope, input: z.output<typeof inviteGuestSchema>) {
  const id = randomUUID()
  const token = credential()
  const url = inviteUrl(id, token)

  return write(scope, false, async (session, now, title) => {
    if (
      (await shares().countDocuments({ ...scope, ...activeAt(now) }, { session })) >=
      MAX_ACTIVE_GUESTS
    )
      throw new AppError(409, 'guest_folder_limit', 'This folder already has 10 active guests.')

    const expiresAt = expiry(now, input.durationDays)
    const share: Share = {
      ...scope,
      _id: id,
      name: input.name,
      title: typeof title === 'string' && !(await findSecrets(title)).length ? title : '',
      rights: input.rights,
      limits: { ...DEFAULT_LIMITS, ...input.limits },
      used: { day: '', today: 0, total: 0 },
      inviteHash: credentialHash(token),
      expiresAt,
      purgeAt: retentionEnd(expiresAt),
    }

    await shares().insertOne(share, { session })
    await versions().updateOne(scope, { $max: { purgeAt: expiresAt } }, { session })
    await audit(scope, { ...ownerActor(share), action: 'invite' }, session)

    return { guest: guestView(share), url }
  })
}

export function updateGuest(
  scope: FolderScope,
  id: string,
  input: z.output<typeof updateGuestSchema>,
) {
  const token = input.renewLink ? credential() : undefined
  const url = token && inviteUrl(id, token)

  return write(scope, false, async (session, now) => {
    const filter = { ...scope, _id: id, ...activeAt(now) }
    const share = await shares().findOne(filter, { session })

    if (!share) throw missing()
    const expiresAt = input.durationDays ? expiry(now, input.durationDays) : share.expiresAt
    const updated = await shares().findOneAndUpdate(
      filter,
      {
        $set: {
          rights: input.rights ?? share.rights,
          limits: { ...share.limits, ...input.limits },
          expiresAt,
          purgeAt: retentionEnd(expiresAt),
          ...(token && { inviteHash: credentialHash(token) }),
        },
        ...(token && { $unset: { sessionHash: '', enteredAt: '' } }),
      },
      { returnDocument: 'after', session },
    )

    if (!updated) throw missing()
    await versions().updateOne(scope, { $max: { purgeAt: expiresAt } }, { session })
    await audit(scope, { ...ownerActor(updated), action: 'update' }, session)

    return { guest: guestView(updated), url }
  })
}

export function revoke(scope: FolderScope, id: string) {
  return write(scope, true, async (session, now) => {
    const revoked = await shares().findOneAndUpdate(
      { ...scope, _id: id, revokedAt: { $exists: false } },
      revocation(now),
      { session },
    )

    if (!revoked) throw missing()
    if (!(await shares().findOne({ ...scope, ...activeAt(now) }, { session })))
      await versions().deleteOne(scope, { session })
    await audit(scope, { ...ownerActor(revoked), action: 'revoke' }, session)

    return { ok: true } as const
  })
}
