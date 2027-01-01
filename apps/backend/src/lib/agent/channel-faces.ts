// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { perTranscript } from '@/mexerica/chat-list/per-transcript'
import { newestMessagesOf } from '@/mexerica/chat-list/newest-messages'

import { chatName, isBotChat } from './db/archive'
import { channelAgents, channelAgentSessions } from './db/channel-agents'
import { conversationParticipantIds } from './db/participants'
import { agentMessages } from './db/shared'
import { parseMessageMetadata } from './message-metadata'

import type { AgentConversation } from './db/shared'

/** A member a chat's icon shows: a person, or an agent by its session. */
export type ChannelFace = {
  id: string
  name: string
  avatarURL?: string
  agent?: { avatar?: string; avatarBackground?: string; provider?: string }
}

type Person = { id: string; name: string; avatarURL?: string }

// The design system's group icon clusters up to three members.
const FACES = 3
// Enough recent posts to find who spoke last.
const RECENT_POSTS = 20
const POST_FIELDS = { _id: 0, metadata: 1 }

type Post = { metadata?: unknown }
type AgentSessions = Awaited<ReturnType<typeof channelAgentSessions>>
type FacedConversation = Pick<
  AgentConversation,
  | 'sessionId'
  | 'userId'
  | 'teamId'
  | 'participantIds'
  | 'agentSessionIds'
  | 'kind'
  | 'group'
  | 'groupPhoto'
> & { title?: string }
type FacesField = { faces?: ChannelFace[]; title?: string; groupPhoto?: string }

function speakers(posts: Post[]) {
  return posts.flatMap((post) => parseMessageMetadata(post.metadata)?.sender.id ?? [])
}

const recentSpeakers = perTranscript(async (rows) => {
  const posts = await newestMessagesOf<Post>(rows, { limit: RECENT_POSTS, fields: POST_FIELDS })

  return new Map(Array.from(posts, ([id, messages]) => [id, speakers(messages)]))
})

/**
 * A chat's members other than the viewer, as iMessage orders them: whoever
 * spoke last first, then the rest in the order they joined.
 */
function channelMembers(
  channel: FacedConversation,
  viewerId: string,
  people: Map<string, Person>,
  sessions: AgentSessions,
  spoke: string[],
): ChannelFace[] {
  const members = new Map<string, ChannelFace>()

  for (const agent of channelAgents(channel, sessions))
    members.set(agent.sessionId, {
      id: agent.sessionId,
      name: agent.title,
      agent: {
        avatar: agent.avatar,
        ...(agent.avatarBackground ? { avatarBackground: agent.avatarBackground } : {}),
        provider: agent.provider,
      },
    })
  for (const id of conversationParticipantIds(channel)) {
    const person = people.get(id)

    if (person)
      members.set(id, {
        id,
        name: person.name,
        ...(person.avatarURL ? { avatarURL: person.avatarURL } : {}),
      })
  }
  members.delete(viewerId)
  const order = new Set([...spoke.filter((id) => members.has(id)), ...members.keys()])

  return [...order].flatMap((id) => members.get(id) ?? [])
}

/**
 * What a chat's list row and detail carry for the viewer: the `faces` of its
 * icon and, when no one named it, a `title` of everyone else in it. The name
 * is the viewer's own view, so it is never stored. A Bot's own chat is always
 * named after the Bot, so renaming the Bot renames it. Other conversations carry neither.
 */
export async function channelFacesField(
  conversation: FacedConversation,
  viewerId: string,
  people: Map<string, Person>,
): Promise<FacesField> {
  if (conversation.kind !== 'channel') return {}
  const [sessions, posts] = await Promise.all([
    channelAgentSessions([conversation], conversation.teamId),
    agentMessages()
      .find({ sessionId: conversation.sessionId, userId: conversation.userId })
      .sort({ index: -1 })
      .limit(RECENT_POSTS)
      .project<Post>(POST_FIELDS)
      .toArray(),
  ])

  return facesOf(conversation, viewerId, people, sessions, speakers(posts))
}

/** `channelFacesField` for a page of one team's rows, in their order, with two reads for them all. */
export async function channelFacesFields(
  rows: FacedConversation[],
  viewerId: string,
  people: Map<string, Person>,
): Promise<FacesField[]> {
  const channels = rows.filter((row) => row.kind === 'channel')
  const [sessions, posts] = await Promise.all([
    channelAgentSessions(channels, channels[0]?.teamId),
    recentSpeakers(channels),
  ])

  return rows.map((row) =>
    row.kind === 'channel'
      ? facesOf(row, viewerId, people, sessions, posts.get(row.sessionId) ?? [])
      : {},
  )
}

function facesOf(
  conversation: FacedConversation,
  viewerId: string,
  people: Map<string, Person>,
  sessions: AgentSessions,
  spoke: string[],
): FacesField {
  const members = channelMembers(conversation, viewerId, people, sessions, spoke)
  const agents = members.filter((member) => member.agent)
  // A single Bot identifies the chat even after its human collaborators reply.
  const faces =
    agents.length === 1 ? [...agents, ...members.filter((member) => !member.agent)] : members

  return {
    faces: faces.slice(0, FACES),
    ...(!isBotChat(conversation) &&
      conversation.groupPhoto &&
      conversationParticipantIds(conversation).includes(viewerId) && {
        groupPhoto: conversation.groupPhoto,
      }),
    ...(chatName(conversation)
      ? {}
      : {
          // Alone in it, the viewer sees their own name rather than none.
          title:
            members.length > 0
              ? members
                  .map((member) => member.name)
                  .sort((a, b) => a.localeCompare(b))
                  .join(', ')
              : (people.get(viewerId)?.name ?? ''),
        }),
  }
}
