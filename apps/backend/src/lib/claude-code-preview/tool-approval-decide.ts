// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  findPreviewWaitByRef,
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from './decision-waiter'

import type { AppClick } from '@/mexerica/berga/autonomy-read-click'

export type ToolApprovalDecision = 'allow' | 'reject'

type Deps = {
  findWait: typeof findPreviewWaitByRef
  resolve: typeof resolvePreviewDecision
  list?: typeof listPendingPreviewWaits
}

const defaultDeps: Deps = {
  findWait: findPreviewWaitByRef,
  resolve: resolvePreviewDecision,
  list: listPendingPreviewWaits,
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
    decision: ToolApprovalDecision
    appClick?: AppClick
  },
  deps: Deps = defaultDeps,
): Promise<'decided' | 'expired' | 'forbidden'> {
  const wait = args.waitId
    ? (await deps.list?.(args.userId, args.sessionId))?.find(
        (candidate) =>
          candidate.waitId === args.waitId &&
          (candidate.ref ?? candidate.waitId) === args.toolCallId &&
          (candidate.kind === 'agent-permission' || candidate.kind === 'authorization-rule'),
      )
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
