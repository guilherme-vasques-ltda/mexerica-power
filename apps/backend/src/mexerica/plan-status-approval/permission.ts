import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'

import { identified, unambiguousOnce } from '../berga/autonomy-read'
import { planWaitId, readWaitId, verifiedPlanClick } from '../berga/autonomy-read-click'

import { planStatus } from './live'
import { statusCall } from './target'

import type { StatusCall } from './live'
import type { ReadPermissions } from '../berga/autonomy-read'

const TOOL = 'plugin_status'
const defaults = { approval: planStatus, context: resolvePreviewToolContext }

/**
 * A plan-progress read in the owner's chat: allowed without a card while a standing consent
 * covers it, else asked with the durations beside the call. Anything it cannot vouch for
 * answers nothing, and the ordinary card stays.
 */
export function planStatusPermissions(
  turn: { teamId: string; userId: string; sessionId: string },
  deps: {
    approval: Pick<typeof planStatus, 'offer' | 'decide' | 'reserve'>
    context: typeof resolvePreviewToolContext
  } = defaults,
): ReadPermissions {
  return async (args, pending) => {
    const { request, signal, userId } = args
    const input = statusCall.safeParse(request.toolCall.rawInput)

    if (
      !identified(args, TOOL) ||
      !unambiguousOnce(request) ||
      !input.success ||
      userId !== turn.userId ||
      args.conversationId !== turn.sessionId ||
      args.conversationOwnerUserId !== turn.userId
    )
      return
    const proof: StatusCall = {
      ctx: await deps.context({ ...turn, conversationOwnerUserId: turn.userId }),
      call: request.toolCall.toolCallId,
      planId: input.data.planId,
    }
    const offer = await deps.approval.offer(proof)

    if (signal?.aborted || (await pending())) return
    if (offer.kind === 'reuse')
      return (await deps.approval.reserve(proof, offer.waitId))
        ? { allowed: true, waitId: readWaitId(), observe: () => Promise.resolve() }
        : undefined
    if (offer.kind !== 'ask') return
    const { kind: _kind, waitId, ...shown } = offer
    const address = {
      userId,
      sessionId: turn.sessionId,
      waitId: planWaitId(waitId),
      ref: proof.call,
    }

    return {
      allowed: false,
      waitId: address.waitId,
      shown: { planStatus: shown },
      async observe(payload) {
        const answer = verifiedPlanClick(turn.teamId, address, payload)

        if (!answer) return
        const login = { teamId: turn.teamId, userId, sessionId: address.waitId }

        if ((await deps.approval.decide(login, proof, waitId, answer)) && answer === 'sevenDays')
          await deps.approval.reserve(proof, waitId)
      },
    }
  }
}
