// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  findPendingPreviewWait,
  findPreviewWaitByRef,
  resolvePreviewDecision,
} from './decision-waiter'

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
    decision: ToolApprovalDecision
    appClick?: AppClick
  },
  deps: Deps = defaultDeps,
): Promise<'decided' | 'expired' | 'forbidden'> {
  const byId = /^(?:openab:|nuphos-)/.test(args.toolCallId)
    ? await deps.findPendingWait({
        userId: args.userId,
        sessionId: args.sessionId,
        waitId: args.toolCallId.replace(/^openab:/, ''),
      })
    : null
  const wait = byId?.nativeCuaSummary
    ? byId
    : await deps.findWait('agent-permission', args.toolCallId)

  if (wait?.sessionId !== args.sessionId) return 'expired'
  if (wait.userId !== args.userId) return 'forbidden'
  const decided = await deps.resolve({
    userId: wait.userId,
    sessionId: wait.sessionId,
    waitId: wait.waitId,
    payload: {
      decision: args.decision === 'allow' ? 'approved' : 'rejected',
      ...(wait.ref === args.toolCallId ? args.appClick?.(wait, args.decision === 'allow') : {}),
    },
  })

  return decided ? 'decided' : 'expired'
}
