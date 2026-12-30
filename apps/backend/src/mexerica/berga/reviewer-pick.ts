import { config } from '@/config'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { AppError } from '@/lib/errors'

import { isBerga, isBergaSession } from './marker'

import type { AgentConversation } from '@/lib/agent/db'

export type ReviewerPick = { runtimeId: string; modelId: string }

export const reviewerTurnRefused = () =>
  new AppError(
    409,
    'berga_reviewer_turn',
    'Send the review as a new message in your private Berga chat.',
  )

type OwnerTurn = {
  sessionId: string
  userId: string
  actorUserId?: string
  signedIn?: boolean
  humanTurn?: boolean
  origin?: string
  resume?: unknown
  run: { channelIds?: string[] }
}

/** Read only the server-attributed composer message that opens this turn. */
export async function requiredReviewerForTurn(
  args: OwnerTurn,
  messages: readonly { metadata?: unknown }[],
): Promise<ReviewerPick | undefined> {
  const metadata = parseMessageMetadata(messages.at(-1)?.metadata)
  const hint = metadata?.modelHint

  if (!metadata || !hint?.required) return
  if (
    !config.mexericaBergaRequiredReviewer ||
    !args.signedIn ||
    !args.humanTurn ||
    args.origin !== 'user' ||
    args.actorUserId !== args.userId ||
    args.resume ||
    args.run.channelIds?.length ||
    metadata.cliTokenId ||
    metadata.sender.type !== 'user' ||
    metadata.sender.id !== args.userId ||
    !hint.runtimeId ||
    hint.model === 'default' ||
    !(await isBergaSession(args.sessionId))
  )
    throw reviewerTurnRefused()

  return { runtimeId: hint.runtimeId, modelId: hint.model }
}

export function reviewerOfOwnerTurn(
  origin: AgentConversation,
  ownerMessageId: string,
  callerTurnKey: string | undefined,
) {
  const current = origin.claudeCodePreviewContext
  const pick = current?.requiredReviewer

  if (isBerga(origin) && callerTurnKey && current?.activeTurnKey !== callerTurnKey)
    throw reviewerTurnRefused()
  if (!pick) return
  if (
    !isBerga(origin) ||
    !current.ownerRequestId ||
    current.ownerRequestId !== ownerMessageId ||
    current.unsignedText ||
    current.activeTurnOrigin !== 'user' ||
    current.activeTurnHuman !== true ||
    !callerTurnKey ||
    current.activeTurnKey !== callerTurnKey
  )
    throw reviewerTurnRefused()

  return pick
}
