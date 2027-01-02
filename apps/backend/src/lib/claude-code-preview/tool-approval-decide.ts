// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  findPendingPreviewWait,
  findPreviewWaitByRef,
  resolvePreviewDecision,
} from './decision-waiter'
import { isCutInput } from '@/mexerica/decision-cards/resumed-wait'

import type { AppClick } from '@/mexerica/berga/autonomy-read-click'

export type ToolApprovalDecision = 'allow' | 'reject'

type Deps = {
  findWait: typeof findPreviewWaitByRef
  findPendingWait: typeof findPendingPreviewWait
  resolve: typeof resolvePreviewDecision
}

const defaultDeps: Deps = {
  findWait: findPreviewWaitByRef,
  findPendingWait: findPendingPreviewWait,
  resolve: resolvePreviewDecision,
}

/**
 * Answers a tool approval a conversation's turn is waiting on, from outside its
 * panel, such as the owner's Bot chat. Only the person the request waits for may
 * answer it, the same rule as the Slack and Discord buttons.
 */
export async function decideToolApproval(
  args: {
    userId: string
    sessionId: string
    toolCallId: string
    waitId?: string
    resolutionId?: string
    decision: ToolApprovalDecision
    appClick?: AppClick
    /** Mexerica: the app offers no yes to a call it shows cut. */
    readsWhole?: boolean
  },
  deps: Deps = defaultDeps,
): Promise<'decided' | 'expired' | 'forbidden' | 'cut'> {
  const nativeId = /^(?:openab:|nuphos-)/.test(args.toolCallId)
    ? args.toolCallId.replace(/^openab:/, '')
    : undefined
  const waitId = args.waitId ?? nativeId
  const byId = waitId
    ? await deps.findPendingWait({
        userId: args.userId,
        sessionId: args.sessionId,
        waitId,
      })
    : null
  const nativeWait = byId?.nativeCuaSummary && byId.waitId === nativeId ? byId : null
  const matchedWait =
    byId &&
    (byId.kind === 'agent-permission' || byId.kind === 'authorization-rule') &&
    (byId.ref ?? byId.waitId) === args.toolCallId
      ? byId
      : null
  const wait =
    nativeWait ??
    (args.waitId ? matchedWait : await deps.findWait('agent-permission', args.toolCallId))

  if (wait?.sessionId !== args.sessionId) return 'expired'
  if (wait.userId !== args.userId) return 'forbidden'
  if (args.decision === 'allow' && !args.readsWhole && isCutInput(wait.toolCall?.input))
    return 'cut'
  const decided = await deps.resolve({
    userId: wait.userId,
    sessionId: wait.sessionId,
    waitId: wait.waitId,
    payload: {
      decision: args.decision === 'allow' ? 'approved' : 'rejected',
      ...(args.resolutionId && { resolutionId: args.resolutionId }),
      ...(wait.ref === args.toolCallId ? args.appClick?.(wait, args.decision === 'allow') : {}),
    },
  })

  return decided ? 'decided' : 'expired'
}
