// The sticker service behind send_sticker (preview-tools/sticker.ts): the bot sends its own
// Mexeriquinha's sticker in one of five moods, at most one per turn. The call only marks the turn; the finished reply ends with the mood's emoji, which
// every client shows, and a `data-sticker` part a newer client draws as the art. Only in a
// person's own chat with the bot: never in a channel, Slack, or a routine.
import { config } from '@/config'
import { derivedAvatar } from '@/lib/agent/bot-avatars'
import { agentConversations } from '@/lib/agent/db/shared'
import { mexeriquinhaRole } from '@/lib/agent/mexeriquinhas'

import { turnReactionMode } from './settings'

import type { ReactionSettingsDeps } from './settings'
import type { AgentConversation } from '@/lib/agent/db'
import type { UIMessage } from 'ai'

export const STICKER_TOOL = 'send_sticker'

export const STICKER_MOODS = {
  comemorar: '🎉',
  combinado: '👍',
  pensando: '🤔',
  uau: '😮',
  acenar: '👋',
} as const

export type StickerMood = keyof typeof STICKER_MOODS

/** `actorUserId`: who sent the turn's message, whose own opt-out the reply checks again. */
export type TurnSticker = {
  turnKey: string
  art: string
  mood: StickerMood
  actorUserId?: string
}

/** Where the turn's sticker waits for the reply, on the conversation itself. */
const FIELD = 'mexericaSticker'

/** The art of the conversation's face: its Mexeriquinha, or the one its id derives. */
export function stickerArt(conversation: Pick<AgentConversation, 'sessionId' | 'avatar'>): string {
  return (
    mexeriquinhaRole(conversation.avatar ?? derivedAvatar(conversation.sessionId))?.art ?? 'base'
  )
}

/** Marks the turn's sticker unless this turn already has one. */
export async function markSticker(sessionId: string, sticker: TurnSticker): Promise<boolean> {
  const result = await agentConversations().updateOne(
    { sessionId, [`${FIELD}.turnKey`]: { $ne: sticker.turnKey } },
    { $set: { [FIELD]: sticker } },
  )

  return result.modifiedCount === 1
}

/**
 * The reply with its sticker: the emoji closes the reply's last answer text, so every client shows it
 * inline and keeps that text as the answer, and the art follows for a client that draws it.
 */
export function withSticker(
  parts: UIMessage['parts'],
  sticker: Pick<TurnSticker, 'art' | 'mood'>,
): UIMessage['parts'] {
  const emoji = STICKER_MOODS[sticker.mood]
  const art = { type: 'data-sticker' as const, data: { art: sticker.art, mood: sticker.mood } }
  const at = parts.findLastIndex(isAnswer)
  const answer = parts[at]

  if (answer?.type !== 'text') return [...parts, { type: 'text', text: emoji }, art]
  const text = answer.text.trimEnd()
  const gap = CLOSING_FENCE.test(text) || FILE_CITATION.test(text) ? '\n\n' : ' '

  return [
    ...parts.slice(0, at),
    { ...answer, text: `${text}${gap}${emoji}` },
    art,
    ...parts.slice(at + 1),
  ]
}

/**
 * A last line the emoji must not join: a closing code fence, or a file citation a client draws as a
 * download card.
 */
const CLOSING_FENCE = /(^|\n) {0,3}(`{3,}|~{3,})$/
const FILE_CITATION =
  /!\[[^\]\n]*\]\(https:\/\/(?:nuphos\.ai|mexerica\.app)\/_reply-images\/[0-9a-f]{24}\)$/

/** Text the person reads as the answer: not blank, and not the progress commentary before it. */
function isAnswer(part: UIMessage['parts'][number]): boolean {
  return (
    part.type === 'text' &&
    Boolean(part.text.trim()) &&
    (part as { phase?: string }).phase !== 'commentary'
  )
}

/**
 * The reply with the sticker the turn marked, taken once. None when reactions are off for the
 * conversation's owner or the turn's sender now, for a turn a channel woke (its reply is not what the channel sees), or
 * for a turn with no answer: a sticker never stands in for one.
 */
export async function withTurnSticker(
  turn: { sessionId: string; ownerUserId: string; turnKey: string; channelIds?: readonly string[] },
  parts: UIMessage['parts'],
  deps?: ReactionSettingsDeps,
): Promise<UIMessage['parts']> {
  if (!(deps?.enabled ?? (() => config.mexericaReactions.enabled))()) return parts
  const taken = await agentConversations().findOneAndUpdate(
    { sessionId: turn.sessionId, [`${FIELD}.turnKey`]: turn.turnKey },
    { $unset: { [FIELD]: '' } },
    { projection: { [FIELD]: 1 } },
  )
  const sticker = (taken as { [FIELD]?: TurnSticker } | null)?.[FIELD]

  if (!sticker || turn.channelIds?.length || !(sticker.mood in STICKER_MOODS)) return parts
  if (!parts.some(isAnswer)) return parts
  if (
    (await turnReactionMode(turn.ownerUserId, sticker.actorUserId ?? turn.ownerUserId, deps)) !==
    'on'
  )
    return parts

  return withSticker(parts, sticker)
}
