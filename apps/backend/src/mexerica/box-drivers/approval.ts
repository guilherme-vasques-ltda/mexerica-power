// The card the person answers in the conversation before a Box action that cannot be undone, and
// before a Box is ordered or grown while no account limit applies. It asks even with Full Access
// or an agent that asks for each call, and only runs in a turn a person started, so someone is
// there to answer it. Nothing changes on the Box until the answer is yes.
import { AppError } from '@/lib/errors'
import { askChatCardOutcome, defaultAccessCardDeps } from '@/mexerica/computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '@/mexerica/computer-access/command-approval'
import { savedLanguage } from '@/mexerica/push-copy'

import { boxCardLine } from './card-copy'

import type { BoxCardAction } from './card-copy'
import type { BoxToolCtx } from './tool-types'
import type { CardOutcome } from '@/mexerica/computer-access/access-card'

export type BoxCardRequest = {
  action: BoxCardAction
  deviceId: string
  box: string
  snapshot?: string
  detail?: string
  /** For create: the account that pays for the machine. */
  account?: string
}

export type BoxCard = (ctx: BoxToolCtx, request: BoxCardRequest) => Promise<CardOutcome>

export const BOX_NOT_APPROVED = 'Not done: the person did not approve it in the conversation.'
export const BOX_NOT_ANSWERED =
  'Not done: nobody answered the approval in time. Tell the person they can still answer the ' +
  'card, and do not ask again in this turn.'

export const askBoxCard: BoxCard = async (ctx, request) => {
  const language = (await savedLanguage(ctx.userId).catch(() => null)) ?? 'en'

  return askChatCardOutcome(
    {
      userId: ctx.userId,
      sessionId: ctx.sessionId,
      ...(ctx.conversationOwnerUserId
        ? { conversationOwnerUserId: ctx.conversationOwnerUserId }
        : {}),
    },
    {
      toolName: request.action === 'create' ? 'create_box' : 'update_box',
      line: boxCardLine(request.action, language, request),
      deviceId: request.deviceId,
      access: 'command',
    },
    { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
  ).catch(() => 'rejected' as const)
}

/** Resolves once the person said yes on the card; anything else refuses in words the Bot passes on. */
export async function confirmOnCard(
  ctx: BoxToolCtx,
  request: BoxCardRequest,
  card: BoxCard,
): Promise<void> {
  const outcome = await card(ctx, request)

  if (outcome === 'approved') return
  throw new AppError(
    403,
    'box_not_approved',
    outcome === 'unanswered' ? BOX_NOT_ANSWERED : BOX_NOT_APPROVED,
  )
}
