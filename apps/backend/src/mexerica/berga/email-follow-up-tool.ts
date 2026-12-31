import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { mailSealingReady } from '../mail/accounts'
import { FOLLOW_UP_TOOL, FOLLOW_UP_UI } from '../mail/follow-up-capability'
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

async function canOffer(ctx: PreviewToolContext) {
  return (
    ctx.bergaRole === 'leader' &&
    ctx.turnOrigin === 'user' &&
    ctx.turnHuman === true &&
    ownerAsked(ctx) &&
    (ctx.conversationOwnerUserId ?? ctx.userId) === ctx.userId &&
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
  if (!(await canOffer(ctx).catch(() => false))) return []

  return [
    {
      definitions: [
        alwaysLoaded({
          name: FOLLOW_UP_TOOL,
          description:
            'Point to Email commitments for the private list, or offer a form to select and confirm one email. Never reads or saves a watch. Pass local date and time only when explicit. Do not use for generic waits.',
          inputSchema: toolInputJsonSchema(emailFollowUp),
        }),
      ],
      handlers: (turn) => ({
        [FOLLOW_UP_TOOL]: async (args) => {
          if (!(await canOffer(turn).catch(() => false)))
            return toolError('Private email follow-ups are unavailable.')
          const intent = emailFollowUp.safeParse(args)

          if (!intent.success) return toolError('Invalid email follow-up intent.')
          if (intent.data.action === 'list' && Object.keys(intent.data).length !== 1)
            return toolError('Listing does not take preparation fields.')
          if (intent.data.reference !== undefined && intent.data.mode !== 'approval')
            return toolError('A numbered reference is only for approval.')

          return toolResult({
            status: intent.data.action === 'list' ? 'list_available' : 'confirmation_required',
          })
        },
      }),
    },
  ]
}
