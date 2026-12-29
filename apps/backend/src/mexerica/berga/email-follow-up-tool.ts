import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { mailSealingReady } from '../mail/accounts'
import { followUpsEnabled } from '../mail/follow-up-guard'
import { mailActive, mailEnabled } from '../mail/plugin'

import { alwaysLoaded } from './always-loaded'
import { ownerAsked } from './owner-asked'
import { privateTurn } from './private-turn'
import { emailFollowUp } from './tools-input'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

export const FOLLOW_UP_TOOL = 'berga_email_follow_up'
export const FOLLOW_UP_UI = 'berga-email-follow-ups'

async function canOffer(ctx: PreviewToolContext) {
  return (
    ctx.bergaRole === 'leader' &&
    ctx.turnOrigin === 'user' &&
    ctx.turnHuman === true &&
    ownerAsked(ctx) &&
    ctx.conversationOwnerUserId === ctx.userId &&
    !ctx.skybergaChat &&
    !ctx.slackThread &&
    !ctx.botTopicAnswerOnly &&
    (!ctx.callerTurnKey || ctx.callerTurnKey === ctx.turnKey) &&
    (!ctx.callerTurnOrigin || ctx.callerTurnOrigin === 'user') &&
    ctx.uiCatalog?.includes(FOLLOW_UP_UI) &&
    mailEnabled() &&
    followUpsEnabled() &&
    mailSealingReady() &&
    (await privateTurn(ctx)) &&
    (await mailActive({ teamId: ctx.teamId, userId: ctx.userId }))
  )
}

export async function offeredEmailFollowUp(ctx: PreviewToolContext): Promise<PreviewToolModule[]> {
  if (!(await canOffer(ctx))) return []

  return [
    {
      definitions: [
        alwaysLoaded({
          name: FOLLOW_UP_TOOL,
          description:
            'Offer the private email commitments list, or prepare a form for the owner to select and confirm one email. Never reads or saves an email watch. Pass local date and time only when explicit. Do not use for generic waits.',
          inputSchema: toolInputJsonSchema(emailFollowUp),
        }),
      ],
      handlers: (turn) => ({
        [FOLLOW_UP_TOOL]: async (args) => {
          if (!(await canOffer(turn))) return toolError('Private email follow-ups are unavailable.')
          const intent = emailFollowUp.safeParse(args)

          if (!intent.success) return toolError('Invalid email follow-up intent.')

          return toolResult({
            status: intent.data.action === 'list' ? 'list_available' : 'confirmation_required',
          })
        },
      }),
    },
  ]
}
