// send_sticker: the bot sends its own Mexeriquinha's sticker in one of five moods, at most one
// per turn. The call only marks the turn; the finished reply carries the sticker as its mood's
// emoji in text, which every client shows, and a `data-sticker` part a newer client draws as
// the art. Only in a person's own chat with the bot: never in a channel, Slack, or a routine.
import { z } from 'zod'

import { config } from '@/config'
import { derivedAvatar } from '@/lib/agent/bot-avatars'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { mexeriquinhaRole } from '@/lib/agent/mexeriquinhas'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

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
    instruction: 'The sticker shows under your reply. Do not type its emoji yourself.',
  })
}

export function stickerToolModule(deps?: StickerDeps): PreviewToolModule {
  return {
    definitions: [
      {
        name: STICKER_TOOL,
        description:
          'Send your own Mexeriquinha sticker in one mood, shown under your reply. At most one ' +
          'per turn, after a light reply or when the person asks for one. It is only shown: ' +
          'never send one in place of an answer, a result, a question or a card someone waits for.',
        inputSchema: toolInputJsonSchema(input),
      },
    ],
    handlers: (ctx) => ({
      [STICKER_TOOL]: async (args) => {
        const parsed = input.safeParse(args)

        if (!parsed.success) return toolError(`mood must be one of: ${  MOODS.join(', ')}`)

        return sendSticker(ctx, parsed.data.mood, deps)
      },
    }),
  }
}

/** The parts a sticker adds to the reply: its emoji for every client, then the art. */
export function stickerParts(sticker: Pick<TurnSticker, 'art' | 'mood'>): UIMessage['parts'] {
  return [
    { type: 'text', text: STICKER_MOODS[sticker.mood] },
    { type: 'data-sticker', data: { art: sticker.art, mood: sticker.mood } },
  ]
}

/**
 * Takes the sticker the turn marked, if any, and the parts it adds to the reply. A turn a
 * channel woke gets none: its reply is not what the channel sees.
 */
export async function takeTurnSticker(
  turn: { sessionId: string; turnKey: string; channelIds?: readonly string[] },
  enabled = () => config.mexericaReactions.enabled,
): Promise<UIMessage['parts']> {
  if (!enabled()) return []
  const taken = await agentConversations().findOneAndUpdate(
    { sessionId: turn.sessionId, [`${FIELD}.turnKey`]: turn.turnKey },
    { $unset: { [FIELD]: '' } },
    { projection: { [FIELD]: 1 } },
  )
  const sticker = (taken as { [FIELD]?: TurnSticker } | null)?.[FIELD]

  if (!sticker || turn.channelIds?.length || !(sticker.mood in STICKER_MOODS)) return []

  return stickerParts(sticker)
}
