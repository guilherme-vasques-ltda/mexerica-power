import { conversationAccess, isBot, readableByFilter } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations } from '@/lib/agent/db/shared'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { getTeamMembers, getTeamMembership } from '@/lib/identity'
import { isTeamIdShape } from '@/lib/team-id'

import { storageSpaces } from '../bot-storage/store'

import type { DriveChoices, DriveGrant, DriveTarget } from './contract'
import type { AgentConversation } from '@/lib/agent/db/shared'

export type Actor = {
  teamId: string
  userId: string
  teamOwner: string
  teamAdmin: boolean
  teamWriter: boolean
  botId?: string
}

type Audience = DriveTarget & {
  _id?: string
  ownerId: string
  grants: DriveGrant[]
  archived: boolean
}

export function missing(): never {
  throw new AppError(404, 'not_found', 'Document not found')
}
export function denied(): never {
  throw new AppError(403, 'drive_forbidden', 'You cannot make this change')
}

export async function actorFor(teamId: string, userId: string, botId?: string): Promise<Actor> {
  const m = isTeamIdShape(teamId) ? await getTeamMembership(userId, teamId) : null

  if (!m?.team.ownerID) return missing()
  const actor = {
    teamId: m.team.id.toLowerCase(),
    userId,
    teamOwner: m.team.ownerID,
    teamAdmin: m.role === 'ADMINISTRATOR',
    teamWriter: m.role === 'ADMINISTRATOR' || m.role === 'EDITOR',
    botId,
  }

  if (botId && !(await ownedBot(actor, botId))) return missing()

  return actor
}

const projection = {
  sessionId: 1,
  title: 1,
  userId: 1,
  teamId: 1,
  avatar: 1,
  kind: 1,
  group: 1,
  participantIds: 1,
  agentSessionIds: 1,
  archivedAt: 1,
  generalAccess: 1,
  external: 1,
}

async function ownedBot(actor: Actor, id: string) {
  const found = await agentConversations().findOne(
    { teamId: actor.teamId, sessionId: id, userId: actor.userId, archivedAt: { $exists: false } },
    { projection },
  )

  return found && isBot(found) && !found.external
}

function visibleGroup(actor: Actor, c: AgentConversation) {
  return (
    c.kind === 'channel' && !isBotChat(c) && conversationAccess(c, actor.userId, false) !== null
  )
}

export async function choices(actor: Actor): Promise<DriveChoices> {
  const query: Record<string, unknown> = {
    teamId: actor.teamId,
    archivedAt: { $exists: false },
    external: { $exists: false },
    $and: [
      readableByFilter(actor.userId),
      { $or: [{ kind: 'channel' }, { avatar: { $exists: true }, userId: actor.userId }] },
    ],
  }
  const [chats, people] = await Promise.all([
    agentConversations().find(query, { projection }).toArray(),
    getTeamMembers(actor.teamId),
  ])
  const option = (c: AgentConversation) => ({ id: c.sessionId, name: c.title || c.sessionId })

  return {
    users: people
      .filter((p) => p.id !== actor.userId)
      .map((p) => ({ id: p.id, name: p.name || p.username })),
    bots: chats.filter((c) => isBot(c) && !c.external && c.userId === actor.userId).map(option),
    groups: chats.filter((c) => visibleGroup(actor, c)).map(option),
  }
}

export async function verifyGrants(actor: Actor, grants: DriveGrant[], current: DriveGrant[]) {
  const prior = new Map<string, DriveGrant['role']>(
    current.map((g) => [`${g.kind}:${g.id}`, g.role]),
  )
  const seen = new Set<string>()
  let allowed: DriveChoices | undefined

  for (const g of grants) {
    const key = `${g.kind}:${g.id}`

    if (seen.has(key)) return denied()
    seen.add(key)
    // An unchanged grant may refer to an archived bot. It must not block
    // revocations. The document sequence fences this exact previous grant set.
    if (prior.get(key) === g.role) continue
    allowed ??= await choices(actor)
    if (!(g.kind === 'user' ? allowed.users : allowed.bots).some((c) => c.id === g.id))
      return denied()
  }
}

export function permissions(actor: Actor) {
  const cache = new Map<
    string,
    Promise<{
      write: boolean
      payer: string
      recovery?: boolean
      payerLeft?: boolean
      outsider?: boolean
    } | null>
  >()

  async function resolve(target: DriveTarget) {
    if (target.scope === 'team') return { write: actor.teamWriter, payer: actor.teamOwner }
    if (target.scope === 'personal') return { write: true, payer: actor.userId }
    if (!target.ref) return null
    const group = await agentConversations().findOne({
      teamId: actor.teamId,
      sessionId: target.ref,
    })

    if (!group || group.external) return null
    if (target.scope === 'bot') {
      if (!isBot(group) || group.userId !== actor.userId) return null
    }
    // The team owner reaches a group whose owner left only to move it, even outside the channel.
    const outsider = target.scope === 'group' && !visibleGroup(actor, group)

    if (outsider && !(await ownerLeft(actor, group))) return null
    // An archived space is recoverable only by its current human owner. It
    // cannot be a create target, a source of bot context or a route to sharing.
    if (group.archivedAt)
      return !actor.botId && group.userId === actor.userId
        ? { write: false, payer: actor.userId, recovery: true }
        : null
    if (target.scope === 'bot') return { write: true, payer: actor.userId }

    // A group whose owner left the team is paid by the team owner, and stays read-only until its
    // documents are moved there: the person who left never receives new text (MEP-427).
    if (!(await getTeamMembership(group.userId, actor.teamId)))
      return {
        write: await canReplyIn(group, actor.userId),
        payer: actor.teamOwner,
        payerLeft: true,
        ...(outsider ? { outsider: true } : {}),
      }

    return { write: await canReplyIn(group, actor.userId), payer: group.userId }
  }

  return async (doc: Audience) => {
    const owner = doc.ownerId === actor.userId && !actor.botId
    const grant =
      doc.scope === 'personal' &&
      doc.grants.find((g) =>
        actor.botId
          ? g.kind === 'bot' && g.id === actor.botId
          : g.kind === 'user' && g.id === actor.userId,
      )

    if (doc.scope === 'personal' && !owner && !grant) return null
    if (actor.botId && !grant && !(doc.scope === 'bot' && doc.ref === actor.botId)) return null
    const key = `${doc.scope}:${doc.ref ?? ''}`

    if (!cache.has(key)) cache.set(key, resolve(doc))
    const space = await cache.get(key)

    if (!space) return null
    // Read-only only until this document's files moved to the team owner's place.
    const left = Boolean(space.payerLeft) && (await notMoved(actor, doc))
    const write = space.write && !left

    if (space.recovery)
      return {
        canEdit: false,
        canManage: false,
        canPublish: false,
        canMove: false,
        recovery: true,
        payer: space.payer,
      }
    const canManage =
      write &&
      !actor.botId &&
      (owner ||
        (doc.scope === 'team' && actor.teamWriter) ||
        (doc.scope === 'group' && actor.userId === space.payer))

    if (doc.archived && !canManage) return null
    const canEdit =
      !doc.archived &&
      write &&
      (doc.scope !== 'personal' || owner || (grant && grant.role === 'editor') === true)
    const canPublish =
      canManage &&
      actor.teamWriter &&
      !doc.archived &&
      (doc.scope === 'personal' || doc.scope === 'team')

    const payer = doc.scope === 'personal' ? doc.ownerId : space.payer

    return {
      canEdit,
      canPublish,
      canManage,
      // Only the payer moves a document's files to their place (MEP-427).
      canMove: !actor.botId && payer === actor.userId,
      payer,
      ...(left ? { payerLeft: true } : {}),
      // Until the move, the team owner outside the channel sees the title alone, no text.
      ...(left && space.outsider ? { titleOnly: true } : {}),
    }
  }
}

/** The team owner pays for a group whose owner left, and may reach it to move its documents. */
async function ownerLeft(actor: Actor, group: AgentConversation) {
  return (
    !actor.botId &&
    actor.userId === actor.teamOwner &&
    !(await getTeamMembership(group.userId, actor.teamId))
  )
}

/**
 * Whether a document of a group whose owner left still has files paid by someone other than the
 * team owner. A new document counts as moved only once every document of the group moved.
 */
async function notMoved(actor: Actor, doc: Audience) {
  const space = doc._id
    ? await storageSpaces().findOne({ teamId: actor.teamId, kind: 'document', ref: doc._id })
    : null

  if (space) return space.payerUserId !== actor.teamOwner
  const ids = (
    await db()
      .collection<{ _id: string }>('mexerica_drive_documents')
      .find({ teamId: actor.teamId, scope: 'group', ref: doc.ref }, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)

  return (
    (await storageSpaces().countDocuments(
      {
        teamId: actor.teamId,
        kind: 'document',
        ref: { $in: ids },
        payerUserId: { $ne: actor.teamOwner },
      },
      { limit: 1 },
    )) > 0
  )
}
