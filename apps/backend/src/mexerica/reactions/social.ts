// A short social note to the bot ("valeu", "ok", "parabéns", "bom dia") is answered with a
// reaction on it, not with a turn: the bot does not run. Only from a person signed in to the
// app, in the bot's own conversation or in its one-to-one chat, only while reactions are on for
// the bot's owner and for the person, and never when the note could be an answer: the bot's
// last message must come right before it and ask nothing, and no decision card may be open.
// Greetings react once per person and conversation in 12 hours.
import { getConversationBySessionId } from '@/lib/agent/db'
import { isChannel } from '@/lib/agent/db/channels'
import { normalizeReactionEmoji, setMessageReaction } from '@/lib/agent/db/message-reactions'
import { agentMessages } from '@/lib/agent/db/shared'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'

import { turnReactionMode } from './settings'
import { GREETING_EMOJI, socialReaction } from './social-phrases'

import type { ReactionSettingsDeps } from './settings'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { UIMessage } from 'ai'

export { socialReaction } from './social-phrases'

export const GREETING_WINDOW_MS = 12 * 60 * 60 * 1000
const textOf = (parts: readonly unknown[]) =>
  parts
    .map((part) => {
      const p = part as { type?: unknown; text?: unknown }

      return p.type === 'text' && typeof p.text === 'string' ? p.text : ''
    })
    .join(' ')
    .trim()

/** Words that make the bot's message wait for an answer, beside a question mark. */
const ASKS = [
  'confirm',
  'aguard',
  'posso',
  'devo',
  'quer que',
  'prefere',
  'shall i',
  'should i',
  'can i',
  'may i',
  'want me',
  'do you want',
  'let me know',
  'me avisa',
  'me diga',
  'me fala',
  'puedo',
  'quieres',
]

function asks(message: Pick<AgentMessage, 'parts'>) {
  const text = textOf(message.parts)
  const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')}`

  return /[?¿]/u.test(text) || ASKS.some((ask) => words.includes(` ${ask}`))
}

/** The note's own message: only text, nothing attached. */
function noteText(message: UIMessage | undefined): string | null {
  if (message?.role !== 'user' || message.parts.length === 0) return null
  if (message.parts.some((part) => part.type !== 'text')) return null

  return textOf(message.parts) || null
}

type Stored = Pick<AgentMessage, 'role' | 'parts' | 'metadata'>
/** Where the note is stored: a conversation, under its owner. */
type Place = { sessionId: string; ownerUserId: string }
type Bot = { sessionId: string; ownerUserId: string; name: string }
type Note = { id: string; text: string; actorUserId: string }

export type SocialDeps = ReactionSettingsDeps & {
  conversation?: (sessionId: string) => Promise<AgentConversation | null>
  previous?: (place: Place, noteId: string) => Promise<Stored | null>
  greetedSince?: (place: Place, bot: Bot, actorUserId: string, since: Date) => Promise<boolean>
  onTeam?: (userId: string, teamId: string) => Promise<boolean>
  react?: typeof setMessageReaction
  now?: () => Date
}

/** The message stored right before the note. */
const previous = (place: Place, noteId: string) =>
  agentMessages().findOne(
    { sessionId: place.sessionId, userId: place.ownerUserId, messageId: { $ne: noteId } },
    { sort: { index: -1 }, projection: { _id: 0, role: 1, parts: 1, metadata: 1 } },
  )

async function greetedSince(place: Place, bot: Bot, actorUserId: string, since: Date) {
  const own = actorUserId === place.ownerUserId ? [{ 'metadata.sender': { $exists: false } }] : []
  const found = await agentMessages().findOne(
    {
      sessionId: place.sessionId,
      userId: place.ownerUserId,
      role: 'user',
      $or: [{ 'metadata.sender.id': actorUserId }, ...own],
      reactions: {
        $elemMatch: {
          'by.type': 'agent',
          'by.id': bot.sessionId,
          emoji: { $in: GREETING_EMOJI },
          at: { $gt: since },
        },
      },
    },
    { projection: { _id: 1 } },
  )

  return found !== null
}

const onTeam = async (userId: string, teamId: string) =>
  (await getTeamMembership(userId, teamId)) !== null

const withLive = (deps?: SocialDeps) => ({
  conversation: deps?.conversation ?? getConversationBySessionId,
  previous: deps?.previous ?? previous,
  greetedSince: deps?.greetedSince ?? greetedSince,
  onTeam: deps?.onTeam ?? onTeam,
  react: deps?.react ?? setMessageReaction,
  now: deps?.now ?? (() => new Date()),
})

/**
 * The bot reacts to a social note right after its own message, which asked nothing: true when
 * it did. `isBots` says whether a stored message is the bot's.
 */
async function reactToNote(
  place: Place,
  bot: Bot,
  note: Note,
  isBots: (message: Stored) => boolean,
  given?: SocialDeps,
): Promise<boolean> {
  const social = socialReaction(note.text)
  const emoji = social ? normalizeReactionEmoji(social.emoji) : null

  if (!social || !emoji) return false
  if ((await turnReactionMode(bot.ownerUserId, note.actorUserId, given)) !== 'on') return false
  const deps = withLive(given)
  const before = await deps.previous(place, note.id)

  if (!before || !isBots(before) || asks(before)) return false
  const since = new Date(deps.now().getTime() - GREETING_WINDOW_MS)

  if (social.kind === 'greeting' && (await deps.greetedSince(place, bot, note.actorUserId, since)))
    return false
  const result = await deps.react({
    sessionId: place.sessionId,
    ownerUserId: place.ownerUserId,
    messageId: note.id,
    emoji,
    actor: { type: 'agent', id: bot.sessionId, name: bot.name },
    action: 'add',
  })

  return result.ok
}

export type SocialTurn = {
  sessionId: string
  /** The conversation's owner: the bot's. */
  userId: string
  actorUserId?: string
  /** Sent by a person signed in to the app: never a token or an agent run. */
  signedIn?: boolean
  humanTurn?: boolean
  messages: UIMessage[]
  resume?: unknown
  decisionReplyTo?: string
  slackThread?: unknown
  channelTurn?: boolean
  queued?: unknown
  direct?: boolean
}

const answersSomething = (turn: SocialTurn) =>
  turn.signedIn !== true ||
  turn.humanTurn !== true ||
  turn.resume !== undefined ||
  turn.decisionReplyTo !== undefined ||
  turn.slackThread !== undefined ||
  turn.channelTurn === true ||
  (turn.queued !== undefined && turn.direct !== true)

/** In the bot's own conversation: reacts in place of running the turn, true when it did. */
export async function reactInsteadOfTurn(turn: SocialTurn, given?: SocialDeps): Promise<boolean> {
  const message = turn.messages.at(-1)
  const text = noteText(message)

  if (answersSomething(turn) || !message || !text || !socialReaction(text)) return false
  const conversation = await withLive(given).conversation(turn.sessionId)

  if (
    !conversation ||
    isChannel(conversation) ||
    conversation.userId !== turn.userId ||
    conversation.inputRequests?.length
  )
    return false

  return reactToNote(
    { sessionId: turn.sessionId, ownerUserId: turn.userId },
    { sessionId: turn.sessionId, ownerUserId: turn.userId, name: conversation.title || BRAND_NAME },
    { id: message.id, text, actorUserId: turn.actorUserId ?? turn.userId },
    (before) => before.role === 'assistant',
    given,
  )
}

export type ChannelPost = { id: string; text: string; metadata: MessageMetadata; files?: object[] }

/** A person's chat with one bot: a channel of theirs with that bot only and no one else. */
function oneToOneBot(channel: AgentConversation): string | null {
  const [bot, ...others] = channel.agentSessionIds ?? []

  if (!isChannel(channel) || channel.external || !bot || others.length > 0) return null
  if ((channel.participantIds ?? []).some((id) => id !== channel.userId)) return null

  return bot
}

/** A social post typed in the app by the chat's own person: nothing attached, quoted or mentioned. */
const plainNote = (channel: AgentConversation, post: ChannelPost) =>
  post.metadata.source === 'nuphos' &&
  post.metadata.sender.type === 'user' &&
  post.metadata.sender.id === channel.userId &&
  !post.metadata.replyTo &&
  !post.metadata.mentions?.length &&
  !post.files?.length &&
  socialReaction(post.text) !== null

/**
 * In a person's one-to-one chat with a bot: the bot reacts to their social post instead of
 * being woken, true when it did.
 */
export async function reactInChannelInstead(
  channel: AgentConversation & { teamId: string },
  post: ChannelPost,
  given?: SocialDeps,
): Promise<boolean> {
  const botId = oneToOneBot(channel)

  if (!botId || !plainNote(channel, post) || channel.inputRequests?.length) return false
  const deps = withLive(given)
  const bot = await deps.conversation(botId)

  if (!bot || bot.archivedAt || bot.teamId !== channel.teamId || isChannel(bot)) return false
  if (!(await deps.onTeam(bot.userId, channel.teamId))) return false

  return reactToNote(
    { sessionId: channel.sessionId, ownerUserId: channel.userId },
    { sessionId: bot.sessionId, ownerUserId: bot.userId, name: bot.title || BRAND_NAME },
    { id: post.id, text: post.text, actorUserId: channel.userId },
    (before) =>
      before.metadata?.sender.type === 'agent' && before.metadata.sender.id === bot.sessionId,
    given,
  )
}

/** reactInChannelInstead for the channel's post path: a failure wakes the bot as before. */
export function reactedInChannel(
  channel: AgentConversation & { teamId: string },
  post: ChannelPost,
): Promise<boolean> {
  return reactInChannelInstead(channel, post).catch((error: unknown) => {
    logError('mexerica.social_reaction.failed', error, { session_id: channel.sessionId })

    return false
  })
}
