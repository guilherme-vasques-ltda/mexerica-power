// Which Linear account a person reads a linked project with: one of their own for that
// organization, and only without any, a team workspace they may use. An own account that cannot
// say its organization counts as theirs; every answer is still checked against the link's.
import { ObjectId } from 'mongodb'

import { canUseBinding } from '@/lib/byos/access'
import { personalCredentials, teamByosBindings } from '@/models'

import { accountOfRef } from '../linear/account-handle'
import { accountsOf, reconnect } from '../linear/connections'

import type { LinearAccessAccount } from '../linear/access'
import type { Owner } from '../linear/connections'
import type { LinearAccountRef } from '../linear/grants'

async function ownRefs(owner: Owner): Promise<LinearAccountRef[]> {
  const keys = await accountsOf(owner)
  const oauth = await personalCredentials()
    .find({ userId: owner.userId, provider: 'linear' })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  return [
    ...keys.map((row) => ({ id: `key:${row._id.toHexString()}`, source: 'key' as const, row })),
    ...oauth
      .filter((credential) => !credential.teamId || credential.teamId === owner.teamId)
      .map((credential) => ({
        id: `oauth:${credential._id.toHexString()}`,
        source: 'oauth' as const,
        credential,
      })),
  ]
}

/** Whether the person connected any Linear of their own, whichever organization it is in. */
export const hasOwnAccount = async (owner: Owner) => (await ownRefs(owner)).length > 0

const orgOf = (ref: LinearAccountRef) => {
  if (ref.source === 'key') return ref.row.organizationId
  if (ref.source === 'oauth')
    return ref.credential.workspaceId?.trim() ? ref.credential.workspaceId : null

  return ref.binding.workspaceId
}

const usable = (ref: LinearAccountRef) => {
  if (ref.source === 'key') return ref.row.status === 'active'
  if (ref.source === 'oauth')
    return !ref.credential.reconnectRequiredAt && Boolean(ref.credential.encryptedAccessToken)

  return true
}

async function teamAccount(owner: Owner, orgId: string) {
  if (!ObjectId.isValid(owner.teamId)) return null
  const doc = await teamByosBindings().findOne(
    { _id: new ObjectId(owner.teamId) },
    { projection: { linearWorkspaces: 1 } },
  )
  const binding = (doc?.linearWorkspaces ?? [])
    .filter((each) => each.workspaceId === orgId)
    .filter((each) => canUseBinding(each.access, owner.userId, owner.teamRole))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]

  if (!binding) return null
  const id = `workspace:${binding.id.toHexString()}`

  return accountOfRef(owner, { id, source: 'workspace', binding })
}

/** Null when the person has no way into that organization; throws linear_reconnect. */
export async function viewerAccount(
  owner: Owner,
  orgId: string,
): Promise<LinearAccessAccount | null> {
  const own = await ownRefs(owner)
  const known = own.filter((ref) => orgOf(ref) === orgId)
  const theirs = known.length > 0 ? known : own.filter((ref) => orgOf(ref) === null)

  if (theirs.length === 0) return teamAccount(owner, orgId)
  const ready = theirs.find(usable)

  if (!ready) throw reconnect()

  return accountOfRef(owner, ready)
}
