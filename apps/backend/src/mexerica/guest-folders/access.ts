import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity/teams'
import { outsideRequestReads } from '@/mexerica/request-reads/reads'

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

export const ownerConversation = (
  { teamId, ownerId, sessionId }: FolderScope,
  session?: ClientSession,
) =>
  agentConversations().findOne(
    { sessionId, teamId, userId: ownerId, archivedAt: { $exists: false } },
    { projection: { title: 1 }, session },
  )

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

  if (!share || !(await ownerMembership(share)) || !(await ownerConversation(share))) return null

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
