// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isHandedOff } from '@/lib/lifecycle'
import {
  finishApprovalWait,
  markApprovalRuntimeReleased,
  persistApprovalDecision,
  wasApprovalTimedOut,
} from '@/mexerica/decision-cards/store'

import { announceDecision } from './decision-heard'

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

type WaitDeps = {
  read: (address: PreviewDecisionWait) => Promise<Read>
  settle: (
    args: PreviewDecisionWait & { payload: Record<string, unknown> },
    timeout?: true,
  ) => Promise<boolean>
  expire: (address: PreviewDecisionWait) => Promise<void>
}

type Outcome =
  | { timedOut: false; decision: PreviewDecision }
  | { timedOut: true; reason: 'timeout' | 'vanished' | 'aborted' }

/** The waits this process is waiting on: one answer goes to one waiter. */
export const awaitedHere = new Set<string>()

export async function waitForPreviewDecision(args: PreviewDecisionWait, deps: WaitDeps) {
  awaitedHere.add(args.waitId)
  try {
    return await pollForDecision(args, deps)
  } finally {
    awaitedHere.delete(args.waitId)
  }
}

/** Ends at once when the signal fires: whoever is asked next about the call takes the request over. */
const untilNextRead = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)

    signal?.addEventListener('abort', done, { once: true })
    if (signal?.aborted) done()
  })

async function pollForDecision(args: PreviewDecisionWait, deps: WaitDeps): Promise<Outcome> {
  const localDeadline = Date.now() + (args.timeoutMs ?? 30 * 60_000)
  const release = async (card: PreviewWait['approvalCard']) => {
    try {
      await deps.expire(args)
      if (card) await markApprovalRuntimeReleased(args)
    } catch {
      // The sweep retries cleanup when the runtime reconnects.
    }
  }

  for (;;) {
    // The runtime keeps the request and asks the next server, which carries this card on.
    if (isHandedOff(args.signal)) return { timedOut: true, reason: 'aborted' }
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
    if (isHandedOff(args.signal)) continue
    if (args.signal?.aborted) {
      if (current.wait?.approvalCard) await finishApprovalWait(args, 'finished')
      await release(current.wait?.approvalCard)

      return { timedOut: true, reason: 'aborted' }
    }
    if (current.decision) {
      // Before the request is deleted: the turn's watcher may not have read it yet.
      if (current.wait) announceDecision(current.wait, current.decision)
      if (current.wait?.approvalCard)
        await persistApprovalDecision(args, current.decision, current.wait.toolCall)
      await release(current.wait?.approvalCard)
      if (current.decision.timedOut) return { timedOut: true, reason: 'timeout' }

      return { timedOut: false, decision: current.decision }
    }
    // A restarted runtime has no request to answer.
    if (!current.wait) {
      await finishApprovalWait(args, 'finished').catch(() => undefined)
      await markApprovalRuntimeReleased(args).catch(() => undefined)
      if (await wasApprovalTimedOut(args).catch(() => false))
        return { timedOut: true, reason: 'timeout' }

      return { timedOut: true, reason: 'vanished' }
    }
    await untilNextRead(
      Math.max(0, Math.min(args.pollMs ?? 500, deadline - Date.now())),
      args.signal,
    )
  }
}
