// send_sticker: the bot sends its own Mexeriquinha's sticker in one of five moods, at most one
// per turn. The call only marks the turn; the finished reply ends with the mood's emoji, which
// every client shows, and a `data-sticker` part a newer client draws as the art. Only in a
// person's own chat with the bot: never in a channel, Slack, or a routine.
import { z } from 'zod'

import { config } from '@/config'
import { derivedAvatar } from '@/lib/agent/bot-avatars'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { mexeriquinhaRole } from '@/lib/agent/mexeriquinhas'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { turnReactionMode } from './settings'

import type { ReactionSettingsDeps } from './settings'
import type { AgentConversation } from '@/lib/agent/db'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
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

export type TurnSticker = { turnKey: string; art: string; mood: StickerMood }

/** Where the turn's sticker waits for the reply, on the conversation itself. */
const FIELD = 'mexericaSticker'

const MOODS = Object.keys(STICKER_MOODS) as [StickerMood, ...StickerMood[]]

const input = z
  .object({
    label: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe('Short step label in the conversation language.'),
    mood: z
      .enum(MOODS)
      .describe(
        'comemorar (🎉 celebrate), combinado (👍 agreed), pensando (🤔 thinking), uau (😮 wow) or acenar (👋 hi or bye).',
      ),
  })
  .strict()

export const STICKER_REFUSALS = {
  elsewhere:
    'Stickers go only in a person’s own chat with you, never in a channel, Slack or a routine.',
  again: 'You already sent a sticker this turn: one per turn.',
} as const

/** The art of the conversation's face: its Mexeriquinha, or the one its id derives. */
export function stickerArt(conversation: Pick<AgentConversation, 'sessionId' | 'avatar'>): string {
  return (
    mexeriquinhaRole(conversation.avatar ?? derivedAvatar(conversation.sessionId))?.art ?? 'base'
  )
}

export type StickerDeps = {
  conversation?: (sessionId: string) => Promise<AgentConversation | null>
  mark?: (sessionId: string, sticker: TurnSticker) => Promise<boolean>
}

/** Marks the turn's sticker unless this turn already has one. */
async function markSticker(sessionId: string, sticker: TurnSticker): Promise<boolean> {
  const result = await agentConversations().updateOne(
    { sessionId, [`${FIELD}.turnKey`]: { $ne: sticker.turnKey } },
    { $set: { [FIELD]: sticker } },
  )

  return result.modifiedCount === 1
}

async function sendSticker(ctx: PreviewToolContext, mood: StickerMood, deps: StickerDeps = {}) {
  const conversation = await (deps.conversation ?? getConversationBySessionId)(ctx.sessionId)

  if (
    !ctx.turnKey ||
    ctx.turnOrigin === 'trigger' ||
    ctx.slackThread ||
    !conversation ||
    conversation.kind === 'channel'
  )
    return toolError(STICKER_REFUSALS.elsewhere)
  const sticker = { turnKey: ctx.turnKey, art: stickerArt(conversation), mood }

  if (!(await (deps.mark ?? markSticker)(ctx.sessionId, sticker)))
    return toolError(STICKER_REFUSALS.again)

  return toolResult({
    sent: STICKER_MOODS[mood],
    instruction: 'The sticker shows at the end of your reply. Do not type its emoji yourself.',
  })
}

export function stickerToolModule(deps?: StickerDeps): PreviewToolModule {
  return {
    definitions: [
      {
        name: STICKER_TOOL,
        description:
          'Send your own Mexeriquinha sticker in one mood, shown at the end of your reply. At most one ' +
          'per turn, after a light reply or when the person asks for one. It is only shown: ' +
          'never send one in place of an answer, a result, a question or a card someone waits for.',
        inputSchema: toolInputJsonSchema(input),
      },
    ],
    handlers: (ctx) => ({
      [STICKER_TOOL]: async (args) => {
        const parsed = input.safeParse(args)

        if (!parsed.success)
          return toolError(
            parsed.error.issues
              .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
              .join('; '),
          )

        return sendSticker(ctx, parsed.data.mood, deps)
      },
    }),
  }
}

/**
 * The reply with its sticker: the emoji closes the reply's last text, so every client shows it
 * inline and keeps that text as the answer, and the art follows for a client that draws it.
 */
export function withSticker(
  parts: UIMessage['parts'],
  sticker: Pick<TurnSticker, 'art' | 'mood'>,
): UIMessage['parts'] {
  const emoji = STICKER_MOODS[sticker.mood]
  const last = parts.at(-1)
  const art = { type: 'data-sticker' as const, data: { art: sticker.art, mood: sticker.mood } }

  if (last?.type === 'text' && last.text.trim())
    return [...parts.slice(0, -1), { ...last, text: `${last.text.trimEnd()} ${emoji}` }, art]

  return [...parts, { type: 'text', text: emoji }, art]
}

/**
 * The reply with the sticker the turn marked, taken once. None when reactions are off for the
 * conversation's owner now, or for a turn a channel woke: its reply is not what the channel sees.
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
  if ((await turnReactionMode(turn.ownerUserId, turn.ownerUserId, deps)) !== 'on') return parts

  return withSticker(parts, sticker)
}
