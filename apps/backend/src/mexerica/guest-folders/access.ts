import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { db, withTransaction } from '@/lib/db'
import { users } from '@/lib/identity/shared'
import { getTeamMembership } from '@/lib/identity/teams'
import { outsideRequestReads } from '@/mexerica/request-reads/reads'
import { fenceRow } from '@/mexerica/team-data/fence'

import { audit, guestActor } from './audit'
import {
  activeAt,
  credential,
  credentialHash,
  credentialPattern,
  ensureIndexes,
  shareIdPattern,
  shares,
} from './store'

import type { FolderScope, Share } from './store'
import type { ClientSession } from 'mongodb'

export async function ownerConversation(
  { teamId, ownerId, sessionId }: FolderScope,
  session?: ClientSession,
) {
  const filter = { sessionId, teamId, userId: ownerId, archivedAt: { $exists: false as const } }

  if (session && !(await fenceRow(agentConversations(), filter, session))) return null

  return agentConversations().findOne(filter, { projection: { title: 1 }, session })
}

export async function ownerAccountAvailable({ ownerId }: FolderScope, session?: ClientSession) {
  const filter = { _id: new ObjectId(ownerId), deletedAt: { $exists: false as const } }
  const account = session
    ? await fenceRow(users(), filter, session)
    : await users().findOne(filter, { projection: { _id: 1 } })

  return (
    Boolean(account) &&
    !(await db()
      .collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
      .findOne({ _id: ownerId, dueAt: { $lte: new Date() } }, { projection: { _id: 1 }, session }))
  )
}

export const ownerMembership = ({ ownerId, teamId }: FolderScope) =>
  outsideRequestReads(() => getTeamMembership(ownerId, teamId))

type HashField = 'inviteHash' | 'sessionHash'
async function byCredential(id: string, value: string | undefined, field: HashField) {
  if (
    !config.mexericaGuestFolders ||
    !shareIdPattern.test(id) ||
    !value ||
    !credentialPattern.test(value)
  )
    return null

  await ensureIndexes()
  const filter = { _id: id, [field]: credentialHash(value) }
  const share = await shares().findOne({ ...filter, ...activeAt(new Date()) })

  if (
    !share ||
    !(await ownerMembership(share)) ||
    !(await ownerAccountAvailable(share)) ||
    !(await ownerConversation(share))
  )
    return null

  // Rights and credentials can change while the owner and the conversation are being checked.
  return shares().findOne({ ...filter, ...activeAt(new Date()) })
}

export const admit = (id: string, cookie?: string) => byCredential(id, cookie, 'sessionHash')
export const invitation = (id: string, token: string) => byCredential(id, token, 'inviteHash')

export async function enter(share: Share) {
  if (!share.inviteHash) return null
  const value = credential()
  let entered = false

  await withTransaction(async (session) => {
    const now = new Date()
    const accepted = await shares().findOneAndUpdate(
      { _id: share._id, inviteHash: share.inviteHash, ...activeAt(now) },
      {
        $set: { sessionHash: credentialHash(value), enteredAt: now },
        $unset: { inviteHash: '' },
      },
      { session },
    )

    entered = accepted !== null
    if (accepted) await audit(accepted, { ...guestActor(accepted), action: 'enter' }, session)
  })

  return entered && (await admit(share._id, value)) ? value : null
}
