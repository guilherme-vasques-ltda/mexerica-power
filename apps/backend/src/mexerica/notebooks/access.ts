// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  canReply,
  conversationAccess,
  generalAccessOf,
  isBot,
  readableByFilter,
} from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { conversationParticipantIds, notebookMemberKey } from '@/lib/agent/db/participants'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { getTeamMembers } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { allows, digest, preferences } from '@/mexerica/memory-control/settings'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type Identity = { userId: string; teamId: string }
export type Scope = 'bot' | 'channel'
export type Grant = Identity & {
  conversationObjectId?: NonNullable<AgentConversation['_id']>
  target: string
  sessionId: string
  scope: Scope
  title: string
  canWrite: boolean
  owner: boolean
  actor: string
  readers: string[]
  invited: string[]
  publicEpoch: number
  excluded?: string[]
  source?: { sessionId: string; messageId: string; turnKey: string; streamId: string }
}
export type Resolve = () => Promise<Grant | undefined>
export function unavailable(): never {
  throw new AppError(404, 'not_found', 'Notebook or entry not found')
}
export async function confirmed(resolve: Resolve, previous?: Grant) {
  const grant = await resolve()

  if (!grant || (previous && digest(previous) !== digest(grant))) unavailable()

  return grant
}

type Directory = {
  members: Map<string, string>
  bots: Map<string, AgentConversation>
  links: Set<string>
}
function grantFor(
  identity: Identity,
  room: AgentConversation,
  { members, bots, links }: Directory,
): Grant | undefined {
  const { userId, teamId } = identity

  if (!room._id || !members.has(userId) || !internal(room, teamId, links)) return
  const scope = isBot(room)
    ? 'bot'
    : room.kind === 'channel' && !isBotChat(room)
      ? 'channel'
      : undefined

  if (!scope || (scope === 'bot' && room.userId !== userId)) return
  const permission = conversationAccess(room, userId)

  if (!permission) return
  const target = digest(teamId, scope, room.sessionId, room._id)
  const invited = new Set(scope === 'bot' ? [room.userId] : conversationParticipantIds(room))
  const visible =
    scope === 'channel' && generalAccessOf(room) !== 'none' ? [...members.keys()] : [...invited]

  if (![...invited].every((id) => members.has(id))) return
  const epoch = (type: 'bot' | 'person', id: string) =>
    room.notebookEpochs?.[notebookMemberKey(type, id)] ?? 0
  // New invitations never gain an old record. Leaving and rejoining changes
  // the room epoch or joinedAt, even after the UI timeline has rolled over.
  const credential = (id: string) => digest(target, id, members.get(id), epoch('person', id))
  const readers = visible.map(credential)
  const explicit = [...invited].map(credential)

  if (scope === 'channel')
    for (const id of room.agentSessionIds ?? []) {
      const bot = bots.get(id)

      if (!bot?._id || !isBot(bot) || !internal(bot, teamId, links) || !invited.has(bot.userId))
        return
      const reader = digest(target, 'bot', bot._id, id, credential(bot.userId), epoch('bot', id))

      readers.push(reader)
      explicit.push(reader)
    }

  return {
    ...identity,
    conversationObjectId: room._id,
    scope,
    sessionId: room.sessionId,
    title: room.title,
    target,
    canWrite: canReply(permission),
    owner: room.userId === userId,
    actor: credential(userId),
    readers: readers.toSorted((a, b) => a.localeCompare(b, 'en')),
    invited: explicit.toSorted((a, b) => a.localeCompare(b, 'en')),
    publicEpoch: room.notebookPublicEpoch ?? 0,
  }
}

const projection = {
  sessionId: 1,
  teamId: 1,
  userId: 1,
  title: 1,
  kind: 1,
  group: 1,
  avatar: 1,
  generalAccess: 1,
  participantIds: 1,
  agentSessionIds: 1,
  guestAgentIds: 1,
  public: 1,
  archivedAt: 1,
  external: 1,
  webhookId: 1,
  'metadata.source': 1,
  notebookEpochs: 1,
  notebookPublicEpoch: 1,
}

async function resolveRooms(identity: Identity, sessionId?: string) {
  const { userId, teamId } = identity
  const roster = await getTeamMembers(teamId)
  const members = new Map(roster.map((m) => [m.id, m.joinedAt]))

  if (!members.has(userId)) return []
  const rooms = await agentConversations()
    .find(
      {
        teamId,
        archivedAt: { $exists: false },
        ...(sessionId ? { sessionId } : {}),
        $and: [
          readableByFilter(userId),
          { $or: [{ kind: 'channel' }, { userId, avatar: { $exists: true } }] },
        ],
      },
      { projection },
    )
    .sort({ lastActiveAt: -1 })
    .toArray()

  if (!rooms.length) return []
  const ids = [...new Set(rooms.flatMap((room) => room.agentSessionIds ?? []))]
  const [links, agents] = await Promise.all([
    externalLinks([...rooms.map((room) => room.sessionId), ...ids]),
    ids.length
      ? agentConversations()
          .find({ teamId, sessionId: { $in: ids } }, { projection })
          .toArray()
      : [],
  ])
  const bots = new Map<string, AgentConversation>(agents.map((bot) => [bot.sessionId, bot]))

  return rooms.flatMap((room) => grantFor(identity, room, { members, bots, links }) ?? [])
}

export async function humanGrant(identity: Identity, sessionId: string) {
  const [grant] = await resolveRooms(identity, sessionId)

  if (!grant) return
  const prefs = await preferences(identity)

  if (!allows(prefs, sessionId)) return

  return { ...grant, excluded: [...prefs.ignoredSources, ...prefs.temporaryTasks] }
}

export async function hasOwnedBotAudience(identity: Identity, sessionId: string) {
  const [grant] = await resolveRooms(identity, sessionId)

  return grant?.scope === 'bot' && grant.owner
}

export async function targets(identity: Identity) {
  const rooms = await resolveRooms(identity)
  const prefs = await preferences(identity)

  return rooms
    .filter(({ sessionId }) => allows(prefs, sessionId))
    .map(({ scope, sessionId, title, canWrite }) => ({ scope, sessionId, title, canWrite }))
}

type PriorAudience = Pick<Grant, 'readers' | 'invited' | 'publicEpoch'> & {
  _id: string
  version: number
  expiresAt: Date | null
  forgottenAt: Date | null
}

// Bind consent to this visible revision and the full live roster. A changed
// invitation or membership epoch invalidates the preview even at the same size.
export function audienceOffer(grant: Grant, row: PriorAudience) {
  if (
    grant.source ||
    grant.scope !== 'channel' ||
    row.forgottenAt ||
    (row.expiresAt && row.expiresAt <= new Date())
  )
    return
  const known = new Set(row.publicEpoch === grant.publicEpoch ? row.readers : row.invited)

  if (grant.readers.every((id) => known.has(id))) return
  const audience = digest(
    grant.target,
    grant.actor,
    grant.title,
    grant.readers,
    grant.invited,
    grant.publicEpoch,
    row._id,
    row.version,
  )

  return { audience, readers: grant.readers.length }
}

export function visible(grant: Grant) {
  // A model's answer can reach everyone in the room. One new human or bot
  // means that old entry is no longer safe to return to this turn.
  const audience = { $all: grant.source ? grant.readers : [grant.actor] }

  return {
    teamId: grant.teamId,
    target: grant.target,
    purged: { $ne: true },
    ...(grant.excluded?.length ? { 'source.sessionId': { $nin: grant.excluded } } : {}),
    // Entering an already team-readable room preserves continuous access.
    // Once it closes, only the explicitly invited readers retain it.
    $and: [{ $or: [{ publicEpoch: grant.publicEpoch, readers: audience }, { invited: audience }] }],
  }
}
