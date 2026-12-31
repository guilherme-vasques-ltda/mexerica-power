import { canReply, readableConversationScope } from '@/lib/agent/db/access'
import { channelAgents, channelAgentSessions } from '@/lib/agent/db/channel-agents'
import { after, decodeCursor, encodeCursor } from '@/lib/agent/db/conversations-cursor'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { agentConversations } from '@/lib/agent/db/shared'
import { channelFacesFields } from '@/lib/agent/channel-faces'
import { resolveConversationAccessList } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { escapeRegExp } from '@/lib/identity/shared'

import { canSeeProject } from '../projects/access'
import { projects } from '../projects/store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ObjectId } from 'mongodb'

const PAGE_SIZE = 50
const MAX_SEARCH_LENGTH = 200

/** The people of a team by user id, which name an unnamed channel. */
export type PeopleOf = (
  teamId: string,
  userIds: readonly string[],
) => Promise<Parameters<typeof channelFacesFields>[2]>

type Found = Parameters<typeof channelFacesFields>[0][number] &
  Pick<AgentConversation, 'generalAccess' | 'lastActiveAt'> & { _id: ObjectId }

async function visibleProjects(viewerId: string, teamId: string): Promise<string[]> {
  const found = await projects()
    .find({ teamId }, { projection: { visibility: 1, createdBy: 1, memberIds: 1 } })
    .toArray()

  return found.filter((project) => canSeeProject(project, viewerId)).map((project) => project._id)
}

async function openFilter(viewerId: string, teamId: string, search: string) {
  if (search.length > MAX_SEARCH_LENGTH)
    throw new AppError(
      400,
      'invalid_request',
      `search must be at most ${String(MAX_SEARCH_LENGTH)} characters`,
    )
  const shown = {
    kind: 'channel',
    group: true,
    // Stored, not `generalAccessOf`: a channel nobody chose to show is not listed.
    generalAccess: { $in: ['view', 'reply'] },
    archivedAt: { $exists: false },
    [`memberArchivedAt.${viewerId}`]: { $exists: false },
    botTopicOf: { $exists: false },
    externalBotPrivateRoom: { $ne: true },
    externalBotDirectLink: { $exists: false },
    // null is a channel in no project.
    mexericaProjectId: { $in: [null, ...(await visibleProjects(viewerId, teamId))] },
    ...(search ? { title: { $regex: escapeRegExp(search), $options: 'i' } } : {}),
  }

  return {
    ...readableConversationScope(shown, viewerId, teamId),
    userId: { $ne: viewerId },
    participantIds: { $ne: viewerId },
  }
}

function pageFilter(filter: Record<string, unknown>, cursor: string | undefined) {
  if (!cursor) return filter
  const from = decodeCursor(cursor)

  if (Number.isNaN(from.time.getTime()))
    throw new AppError(400, 'invalid_request', 'cursor is not valid')

  return after(filter, 'lastActiveAt', from)
}

/** A page of the channels someone chose to show the team that the viewer is not in. */
export async function findOpenChannels(
  viewerId: string,
  teamId: string,
  query: { search?: string; cursor?: string },
  peopleOf: PeopleOf,
) {
  const filter = await openFilter(viewerId, teamId, query.search?.trim() ?? '')
  const found = await agentConversations()
    .find(pageFilter(filter, query.cursor))
    .sort({ lastActiveAt: -1, _id: -1 })
    .limit(PAGE_SIZE + 1)
    .project<Found>({
      sessionId: 1,
      userId: 1,
      teamId: 1,
      title: 1,
      kind: 1,
      group: 1,
      participantIds: 1,
      agentSessionIds: 1,
      generalAccess: 1,
      lastActiveAt: 1,
    })
    .toArray()
  const page = found.slice(0, PAGE_SIZE)
  const last = page.at(-1)
  const nextCursor =
    last && found.length > PAGE_SIZE ? encodeCursor(last.lastActiveAt, last._id) : null

  return { channels: await describeChannels(page, viewerId, teamId, peopleOf), nextCursor }
}

/** What a person may know of a channel before joining it: its name and how many are in it. */
async function describeChannels(
  channels: Found[],
  viewerId: string,
  teamId: string,
  peopleOf: PeopleOf,
) {
  if (channels.length === 0) return []
  const people = await peopleOf(teamId, channels.flatMap(conversationParticipantIds))
  const [faces, sessions, access] = await Promise.all([
    channelFacesFields(channels, viewerId, people),
    channelAgentSessions(channels, teamId),
    resolveConversationAccessList(channels, viewerId),
  ])

  return channels.map((channel, index) => ({
    sessionId: channel.sessionId,
    title: faces[index]?.title ?? channel.title ?? '',
    people: conversationParticipantIds(channel).length,
    agents: channelAgents(channel, sessions).length,
    canReply: canReply(access[index] ?? null),
  }))
}
