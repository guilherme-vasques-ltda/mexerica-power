// A short social note to the bot ("valeu", "ok", "parabéns", "bom dia") is answered with a
// reaction on it, not with a turn: the bot does not run. Only in a person's own conversation
// with the bot, only while reactions are on for its owner and for the person, and never when
// the note could be an answer: after the bot's question, on an open decision card, or on the
// conversation's first message. Greetings react once per person and conversation in 12 hours.
import { getConversationBySessionId } from '@/lib/agent/db'
import { normalizeReactionEmoji, setMessageReaction } from '@/lib/agent/db/message-reactions'
import { agentMessages } from '@/lib/agent/db/shared'
import { BRAND_NAME } from '@/mexerica/brand'

import { turnReactionMode } from './settings'

import type { ReactionSettingsDeps } from './settings'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db'
import type { UIMessage } from 'ai'

export const GREETING_WINDOW_MS = 12 * 60 * 60 * 1000
const MAX_NOTE = 40

type Kind = 'congrats' | 'thanks' | 'ok' | 'greeting'

const PHRASES: Record<Kind, Record<string, string>> = {
  congrats: Object.fromEntries(
    ['parabens', 'congrats', 'congratulations', 'felicidades', 'felicitaciones', '🎉'].map((p) => [
      p,
      '🎉',
    ]),
  ),
  thanks: Object.fromEntries(
    [
      'valeu',
      'vlw',
      'valeu mesmo',
      'obrigado',
      'obrigada',
      'muito obrigado',
      'muito obrigada',
      'obg',
      'brigado',
      'brigada',
      'thanks',
      'thank you',
      'thanks a lot',
      'thx',
      'ty',
      'gracias',
      'muchas gracias',
      '🙏',
    ].map((p) => [p, '🙏']),
  ),
  ok: Object.fromEntries(
    [
      'ok',
      'okay',
      'beleza',
      'blz',
      'show',
      'perfeito',
      'top',
      'certo',
      'combinado',
      'fechou',
      'fechado',
      'entendi',
      'ta bom',
      'great',
      'cool',
      'nice',
      'perfect',
      'got it',
      'sounds good',
      'vale',
      'de acuerdo',
      'perfecto',
      '👍',
      '👌',
    ].map((p) => [p, '👍']),
  ),
  greeting: {
    oi: '👋',
    ola: '👋',
    opa: '👋',
    hi: '👋',
    hello: '👋',
    hey: '👋',
    hola: '👋',
    'boa tarde': '👋',
    'good afternoon': '👋',
    'buenas tardes': '👋',
    'bom dia': '☀️',
    'good morning': '☀️',
    'buenos dias': '☀️',
    'buen dia': '☀️',
    'boa noite': '🌙',
    'good night': '🌙',
    'buenas noches': '🌙',
  },
}

const ORDER: Kind[] = ['congrats', 'thanks', 'ok', 'greeting']
const GREETING_EMOJI = [...new Set(Object.values(PHRASES.greeting))]

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[!.,;:~]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()

function phraseAt(
  words: string[],
  at: number,
): { kind: Kind; emoji: string; length: number } | null {
  for (const length of [3, 2, 1]) {
    const phrase = words.slice(at, at + length).join(' ')

    if (at + length > words.length) continue
    for (const kind of ORDER) {
      const emoji = PHRASES[kind][phrase]

      if (emoji) return { kind, emoji, length }
    }
  }

  return null
}

/** The reaction a note gets when it is only social words, or null when it says anything else. */
export function socialReaction(text: string): { kind: Kind; emoji: string } | null {
  if (text.length > MAX_NOTE || text.includes('?')) return null
  const words = normalize(text).split(' ').filter(Boolean)
  const found: { kind: Kind; emoji: string }[] = []

  for (let at = 0; at < words.length;) {
    const phrase = phraseAt(words, at)

    if (!phrase) return null
    found.push(phrase)
    at += phrase.length
  }

  return ORDER.flatMap((kind) => found.filter((phrase) => phrase.kind === kind))[0] ?? null
}

const textOf = (parts: readonly unknown[]) =>
  parts
    .map((part) => {
      const p = part as { type?: unknown; text?: unknown }

      return p.type === 'text' && typeof p.text === 'string' ? p.text : ''
    })
    .join(' ')
    .trim()

/** The note's own message: only text, nothing attached. */
function noteText(message: UIMessage | undefined): string | null {
  if (message?.role !== 'user' || message.parts.length === 0) return null
  if (message.parts.some((part) => part.type !== 'text')) return null

  return textOf(message.parts) || null
}

export type SocialTurn = {
  sessionId: string
  /** The conversation's owner: the bot's. */
  userId: string
  actorUserId?: string
  humanTurn?: boolean
  messages: UIMessage[]
  resume?: unknown
  decisionReplyTo?: string
  slackThread?: unknown
  channelTurn?: boolean
  queued?: unknown
  direct?: boolean
}

export type SocialDeps = ReactionSettingsDeps & {
  conversation?: (sessionId: string) => Promise<AgentConversation | null>
  lastReply?: (
    sessionId: string,
    ownerUserId: string,
  ) => Promise<Pick<AgentMessage, 'parts'> | null>
  greetedSince?: (turn: SocialTurn, actorUserId: string, since: Date) => Promise<boolean>
  react?: typeof setMessageReaction
  now?: () => Date
}

const lastReply = (sessionId: string, ownerUserId: string) =>
  agentMessages().findOne(
    { sessionId, userId: ownerUserId, role: 'assistant' },
    { sort: { index: -1 }, projection: { _id: 0, parts: 1 } },
  )

async function greetedSince(turn: SocialTurn, actorUserId: string, since: Date) {
  const own = actorUserId === turn.userId ? [{ 'metadata.sender': { $exists: false } }] : []
  const found = await agentMessages().findOne(
    {
      sessionId: turn.sessionId,
      userId: turn.userId,
      role: 'user',
      $or: [{ 'metadata.sender.id': actorUserId }, ...own],
      reactions: {
        $elemMatch: {
          'by.type': 'agent',
          'by.id': turn.sessionId,
          emoji: { $in: GREETING_EMOJI },
          at: { $gt: since },
        },
      },
    },
    { projection: { _id: 1 } },
  )

  return found !== null
}

const answersSomething = (turn: SocialTurn) =>
  !turn.humanTurn ||
  turn.resume !== undefined ||
  turn.decisionReplyTo !== undefined ||
  turn.slackThread !== undefined ||
  turn.channelTurn === true ||
  (turn.queued !== undefined && !turn.direct)

/** The note and its reaction, when the turn is a person's social note and nothing else. */
function socialNote(turn: SocialTurn) {
  if (answersSomething(turn)) return null
  const message = turn.messages.at(-1)
  const text = noteText(message)
  const social = text ? socialReaction(text) : null
  const emoji = social ? normalizeReactionEmoji(social.emoji) : null

  return message && social && emoji ? { message, kind: social.kind, emoji } : null
}

/** Not a channel, no open decision card, and the bot's last reply asked nothing. */
const nothingAsked = (
  turn: SocialTurn,
  conversation: AgentConversation | null,
  reply: Pick<AgentMessage, 'parts'> | null,
): conversation is AgentConversation =>
  conversation !== null &&
  conversation.kind !== 'channel' &&
  conversation.userId === turn.userId &&
  !conversation.inputRequests?.length &&
  reply !== null &&
  !textOf(reply.parts).endsWith('?')

const withLive = (deps?: SocialDeps) => ({
  ...deps,
  conversation: deps?.conversation ?? getConversationBySessionId,
  lastReply: deps?.lastReply ?? lastReply,
  greetedSince: deps?.greetedSince ?? greetedSince,
  react: deps?.react ?? setMessageReaction,
  now: deps?.now ?? (() => new Date()),
})

/** Reacts to the turn's note in place of running it: true when it did, and the turn is done. */
export async function reactInsteadOfTurn(turn: SocialTurn, given?: SocialDeps): Promise<boolean> {
  const deps = withLive(given)
  const note = socialNote(turn)
  const actorUserId = turn.actorUserId ?? turn.userId

  if (!note || (await turnReactionMode(turn.userId, actorUserId, given)) !== 'on') return false
  const [conversation, reply] = await Promise.all([
    deps.conversation(turn.sessionId),
    deps.lastReply(turn.sessionId, turn.userId),
  ])

  if (!nothingAsked(turn, conversation, reply)) return false
  const since = new Date(deps.now().getTime() - GREETING_WINDOW_MS)

  if (note.kind === 'greeting' && (await deps.greetedSince(turn, actorUserId, since))) return false
  const result = await deps.react({
    sessionId: turn.sessionId,
    ownerUserId: turn.userId,
    messageId: note.message.id,
    emoji: note.emoji,
    actor: { type: 'agent', id: turn.sessionId, name: conversation.title || BRAND_NAME },
    action: 'add',
  })

  return result.ok
}
