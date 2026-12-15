// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { finishApprovalInChat, finishApprovalWait } from '@/mexerica/decision-cards/store'

import type { PreviewDecision, PreviewWait } from './decision-waiter'

export type PreviewDecisionWait = {
  userId: string
  sessionId: string
  waitId: string
  timeoutMs?: number
  pollMs?: number
  signal?: AbortSignal
}

type Read = { wait: PreviewWait | null; decision: PreviewDecision | null }

export async function waitForPreviewDecision(
  args: PreviewDecisionWait,
  deps: {
    read: (address: PreviewDecisionWait) => Promise<Read>
    settle: (
      args: PreviewDecisionWait & { payload: Record<string, unknown> },
      timeout?: true,
    ) => Promise<boolean>
    expire: (address: PreviewDecisionWait) => Promise<void>
  },
): Promise<
  | { timedOut: false; decision: PreviewDecision }
  | { timedOut: true; reason: 'timeout' | 'vanished' | 'aborted' }
> {
  const localDeadline = Date.now() + (args.timeoutMs ?? 30 * 60_000)

  for (;;) {
    let current = await deps.read(args)
    const deadline = Math.min(localDeadline, current.wait?.deadlineAt ?? localDeadline)

    if (!args.signal?.aborted && current.wait && !current.decision && Date.now() >= deadline) {
      // The runtime's first-write-wins operation arbitrates the click and the deadline.
      // Reading and deleting instead would erase a click that won in between.
      const won = await deps.settle({ ...args, payload: {} }, true)

      current = won
        ? { wait: current.wait, decision: { payload: {}, timedOut: true, resolvedAt: Date.now() } }
        : await deps.read(args)
    }
    if (args.signal?.aborted) {
      if (current.wait?.approvalCard) await finishApprovalWait(args, 'finished')
      await deps.expire(args).catch(() => undefined)

      return { timedOut: true, reason: 'aborted' }
    }
    if (current.decision) {
      if (current.wait?.approvalCard) {
        const { reason, messageId } = current.decision.payload

        if (reason === 'superseded_by_user_message' && typeof messageId === 'string')
          await finishApprovalInChat(args, messageId)
        else await finishApprovalWait(args, current.decision.timedOut ? 'timed_out' : 'finished')
      }
      if (current.decision.timedOut) return { timedOut: true, reason: 'timeout' }

      return { timedOut: false, decision: current.decision }
    }
    // A restarted runtime has no request to answer.
    if (!current.wait) {
      await finishApprovalWait(args, 'finished').catch(() => undefined)

      return { timedOut: true, reason: 'vanished' }
    }
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, Math.min(args.pollMs ?? 500, deadline - Date.now()))),
    )
  }
}
