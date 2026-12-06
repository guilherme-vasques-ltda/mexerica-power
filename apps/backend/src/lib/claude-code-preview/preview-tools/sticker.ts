// send_sticker, the tool: checks where the turn runs and marks it; the sticker service
// (mexerica/reactions/sticker.ts) closes the reply with it.
import { z } from 'zod'

import { getConversationBySessionId } from '@/lib/agent/db'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { STICKER_MOODS, STICKER_TOOL, markSticker, stickerArt } from '@/mexerica/reactions/sticker'

import { toolInputJsonSchema } from './ai-sdk-adapter'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { AgentConversation } from '@/lib/agent/db'
import type { StickerMood, TurnSticker } from '@/mexerica/reactions/sticker'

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

export type StickerDeps = {
  conversation?: (sessionId: string) => Promise<AgentConversation | null>
  mark?: (sessionId: string, sticker: TurnSticker) => Promise<boolean>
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
  const sticker = {
    turnKey: ctx.turnKey,
    art: stickerArt(conversation),
    mood,
    actorUserId: ctx.userId,
  }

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
